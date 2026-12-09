import type { TreeNode } from '@daybreak/core'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Fragment, useCallback, useEffect, useMemo, useRef } from 'react'
import { api } from '../api/client'
import { useMutate, useStatus, useTree } from '../api/hooks'
import type { Command } from '../keyboard/keymap'
import { reportWriteError, useCommandRunner } from '../keyboard/useKeyboard'
import { CONFIRM_NOTE_ID, ConfirmNote } from '../shell/ConfirmNote'
import { KeyHints } from '../shell/KeyHints'
import { finishedInTree, useVisibleTree } from '../ui/finished'
import { useUi } from '../ui/store'
import {
  DragRow,
  DropHeading,
  DropLabel,
  DropLine,
  dndId,
  STAY_PUT,
  useDrag,
  usePaneDrop,
} from './Dnd'
import {
  buildTreeEntries,
  type FlatRow,
  flatten,
  type HeaderKind,
  INBOX_HEAD,
  isTopLevelProject,
  parseHeaderId,
  type TreeHeader,
} from './flatten'
import { rowKey } from './optimistic'
import { INBOX_EMPTY, withoutDescendants } from './projectDrop'
import { rowControlClick } from './rowControlClick'
import { TreeRow } from './TreeRow'

function collapsedParents(nodes: TreeNode[], topLevel = false, out: string[] = []): string[] {
  for (const n of nodes) {
    // An empty top-level project folds too.
    if (n.children.length > 0 || topLevel) {
      if (n.collapsed) out.push(n.id)
      collapsedParents(n.children, false, out)
    }
  }
  return out
}

function expandedParents(nodes: TreeNode[], topLevel = false, out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.children.length > 0 || topLevel) {
      if (!n.collapsed) out.push(n.id)
      expandedParents(n.children, false, out)
    }
  }
  return out
}

/** The ancestors of task `id`, root first; null when it is not in the tree. */
function ancestorsOf(nodes: TreeNode[], id: string, above: TreeNode[] = []): TreeNode[] | null {
  for (const n of nodes) {
    if (n.id === id) return above
    const found = ancestorsOf(n.children, id, [...above, n])
    if (found) return found
  }
  return null
}

const isInTree = (nodes: TreeNode[], id: string) => ancestorsOf(nodes, id) !== null

/** The collapsed ancestors of task `id`, root first; empty when it is not in the tree. */
export function collapsedAncestors(nodes: TreeNode[], id: string): string[] {
  return (ancestorsOf(nodes, id) ?? []).filter((n) => n.collapsed).map((n) => n.id)
}

const sameIds = (a: ReadonlySet<string>, b: string[]) =>
  a.size === b.length && b.every((x) => a.has(x))

const PLUS = (
  <svg aria-hidden="true" width="10" height="10" viewBox="0 0 16 16">
    <path d="M8 2.5v11M2.5 8h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
)

const ADD_LABEL: Record<HeaderKind, string> = {
  inbox: 'Add to Inbox (I)',
  projects: 'Add to Projects',
  projectInbox: "Add to this project's inbox (P)",
  projectTasks: "Add to this project's tasks",
}

/**
 * A selectable header: INBOX and PROJECTS at the top level, INBOX and TASKS in a project. Click
 * or arrow to it, Enter or "+" adds a task at the top of its list, and a task can be dropped on it.
 */
function HeaderRow({
  header,
  label,
  selected,
  dropping,
  onSelect,
  onAdd,
}: {
  header: TreeHeader
  label: string
  selected: boolean
  /** A dragged task would land at the top of this header's list. */
  dropping: boolean
  onSelect: (id: string) => void
  /** Omitted for a nested project's carried-over inbox, which takes no new tasks. */
  onAdd?: (id: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [selected])
  const top = header.headerKind === 'inbox' || header.headerKind === 'projects'
  const cls = [
    'tree__head-row',
    top ? 'tree__section' : 'tree__pinbox',
    selected && 'tree__head-row--selected',
    dropping && 'tree__head-row--drop',
  ]
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: keys are handled by the one global listener (useKeyboard)
    <div
      ref={ref}
      role="treeitem"
      aria-level={header.depth + 1}
      aria-selected={selected}
      aria-label={label}
      className={cls.filter(Boolean).join(' ')}
      data-id={header.id}
      style={top ? undefined : { paddingLeft: 76 + header.depth * 22 }}
      onClick={() => onSelect(header.id)}
    >
      <span>{header.title}</span>
      <span className="tree__section-count">{header.count}</span>
      {onAdd && (
        <button
          type="button"
          className="tree__section-add"
          aria-label={ADD_LABEL[header.headerKind]}
          title={ADD_LABEL[header.headerKind]}
          onClick={(e) => rowControlClick(e, () => onAdd(header.id))}
        >
          {PLUS}
        </button>
      )}
    </div>
  )
}

/**
 * Where an empty Inbox's rows would be: a hint, a click target that adds a task, and a drop
 * target. While a drop would land in Inbox it shows the insertion line, as between rows.
 */
function EmptyInbox({ onAdd, dropping }: { onAdd: () => void; dropping: boolean }) {
  const { setNodeRef } = useDroppable({ id: dndId('tree', INBOX_EMPTY) })
  return (
    <div ref={setNodeRef} role="none" className="tree__empty-slot">
      <button
        type="button"
        className={`tree__empty${dropping ? ' tree__empty--drop' : ''}`}
        onClick={(e) => rowControlClick(e, onAdd)}
      >
        {dropping ? 'Moves to Inbox' : 'Inbox is empty · I or click to add a task'}
      </button>
      {dropping && <DropLine depth={0} />}
    </div>
  )
}

export function TreePane() {
  const active = useUi((s) => s.pane === 'tree')
  const showCompleted = useUi((s) => s.showCompleted)
  const treeSel = useUi((s) => s.treeSel)
  const draft = useUi((s) => s.draft)
  const revealed = useUi((s) => s.revealed)
  // Linked selection: the task selected in My Day, while My Day has the keyboard.
  const linkedId = useUi((s) => (s.pane === 'day' && s.detailId === null ? s.daySel : null))
  // A task listed in both panes is edited in the one that is active.
  const editingId = useUi((s) => (s.pane === 'tree' ? s.editing?.id : undefined))
  const confirmId = useUi((s) => (s.pane === 'tree' ? s.confirm?.id : undefined))
  const setUi = useUi((s) => s.set)
  const dragOff = useUi((s) => s.editing !== null || s.picker !== null || s.projectAction !== null)
  const drag = useDrag()
  const paneDrop = usePaneDrop('tree')
  const { data: sourceTree, isError } = useTree(showCompleted ? 'all' : 'recent')
  const tree = useVisibleTree(sourceTree)
  const { data: status } = useStatus()
  const mutate = useMutate()
  const runCommand = useCommandRunner()
  const today = status?.today ?? tree?.today ?? ''

  // Linked selection: while My Day has the keyboard, its selected task's collapsed ancestors are
  // shown open. They fold back up when the selection moves on; switching to the tree keeps them.
  const daySel = useUi((s) => s.daySel)
  const dayActive = useUi((s) => s.pane === 'day')
  // Worked out once per selection, so a refetch doesn't reopen a row folded since. A task not in
  // the tree yet (just added) is looked for again when the tree changes.
  const linkedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!dayActive || !tree) return
    if (daySel !== null && linkedFor.current === daySel) return
    const nodes = [...tree.inbox, ...tree.projects]
    const ids = daySel === null ? [] : collapsedAncestors(nodes, daySel)
    linkedFor.current = daySel !== null && isInTree(nodes, daySel) ? daySel : null
    if (!sameIds(useUi.getState().revealed, ids)) setUi({ revealed: new Set(ids) })
  }, [dayActive, daySel, tree, setUi])

  const finished = useMemo(() => finishedInTree(tree), [tree])
  const clearFinished = () => {
    const clearedTree = new Map([...useUi.getState().clearedTree, ...finished])
    setUi({
      clearedTree,
      showCompleted: false,
      ...(treeSel !== null && finished.has(treeSel) && { treeSel: null }),
    })
  }
  const allRows = useMemo(
    () => (tree ? flatten(tree, draft, revealed) : []),
    [tree, draft, revealed],
  )
  // A dragged parent's children travel in the card under the pointer.
  const dragged = drag.active?.pane === 'tree' ? drag.active.id : null
  const rows = useMemo(
    () => (dragged ? withoutDescendants(allRows, dragged) : allRows),
    [allRows, dragged],
  )
  const firstProject = rows.findIndex((r) => r.section === 'projects')
  const projectsAt = firstProject < 0 ? rows.length : firstProject
  // The dragged project's own INBOX and TASKS headers go with it.
  const entries = useMemo(
    () => buildTreeEntries(rows, { skipHeadersFor: dragged }),
    [rows, dragged],
  )
  // The headers are in the list too: rows sort around them, and dropping on one lands at the top
  // of its list (the Projects heading crosses sections).
  const dndIds = useMemo(
    () => entries.filter((e) => e.kind === 'row' || !e.readOnly).map((e) => dndId('tree', e.id)),
    [entries],
  )
  const firstTopProject = rows.find((r) => r.section === 'projects' && r.depth === 0)?.id
  // Into an empty Inbox the line is drawn in the empty slot; the rows stay where they are.
  const intoEmptyInbox =
    dragged !== null &&
    drag.over === 'tree' &&
    drag.tree?.section === 'inbox' &&
    drag.tree.parentId === null &&
    drag.overTreeId !== INBOX_HEAD &&
    projectsAt === 0
  const stayPut = (dragged !== null && drag.over === 'tree' && !drag.tree) || intoEmptyInbox
  // Over Inbox, a project's INBOX or TASKS: the header is lit instead of a line at the row's slot.
  const overKind = parseHeaderId(drag.overTreeId)?.headerKind
  const overBucket =
    dragged !== null &&
    drag.over === 'tree' &&
    drag.tree !== null &&
    overKind !== undefined &&
    overKind !== 'projects'
  const dropLabel =
    drag.over !== 'tree'
      ? null
      : drag.removing
        ? 'Remove from My Day · the task stays in the tree'
        : drag.tree
          ? drag.tree.label
          : stayPut
            ? "Can't drop here · Inbox only takes tasks without subtasks"
            : null

  const run = useCallback(
    (fn: () => Promise<unknown>) => {
      mutate(fn).catch(reportWriteError)
    },
    [mutate],
  )

  // Handlers read the latest rows through a ref so their identity never changes
  // and memoised rows are not re-rendered by selection changes.
  const latest = useRef({ rows: allRows })
  latest.current = { rows: allRows }
  const find = (id: string): TreeNode | undefined =>
    latest.current.rows.find((r) => r.id === id)?.node

  const onSelect = useCallback((id: string) => setUi({ treeSel: id, pane: 'tree' }), [setUi])
  // Clicks on a row's checkbox and quick actions select the row and run the same command as
  // the key, so a click follows the same rules (e.g. the double press on a parent).
  const onRowCommand = useCallback(
    (id: string, cmd: Command) => {
      setUi({ treeSel: id, pane: 'tree' })
      runCommand(cmd)
    },
    [setUi, runCommand],
  )
  const onToggleDone = useCallback((id: string) => onRowCommand(id, 'status.done'), [onRowCommand])
  // biome-ignore lint/correctness/useExhaustiveDependencies: find reads a ref, so it never goes stale.
  const onToggleCollapse = useCallback(
    (id: string) => {
      // Opened only to show the task linked from My Day: folding it just stops showing it so.
      const shown = useUi.getState().revealed
      if (shown.has(id)) {
        setUi({ revealed: new Set([...shown].filter((x) => x !== id)) })
        return
      }
      const collapsed = find(id)?.collapsed === true
      run(() => api.send('PATCH', `/api/tasks/${id}`, { collapsed: !collapsed }))
    },
    [run, setUi],
  )
  const onScheduleToday = useCallback(
    (id: string) => onRowCommand(id, 'schedule.today'),
    [onRowCommand],
  )
  const onDoing = useCallback((id: string) => onRowCommand(id, 'mark.doing'), [onRowCommand])
  const onPickDay = useCallback((id: string) => onRowCommand(id, 'schedule.pick'), [onRowCommand])
  // A draft after the selected task's subtree, or at the end of Inbox.
  const onNewTask = useCallback(() => {
    setUi({ pane: 'tree' })
    runCommand('new.below')
  }, [setUi, runCommand])
  // Same as I: a draft at the end of Inbox.
  const onNewInbox = useCallback(() => runCommand('new.inbox'), [runCommand])
  // "+" on a header selects it and runs Enter's command there: a draft at the top of its list.
  const onAddHeader = useCallback(
    (id: string) => {
      setUi({ treeSel: id, pane: 'tree' })
      runCommand('edit.start')
    },
    [setUi, runCommand],
  )
  // Double-click on a title edits it (Enter); elsewhere on a row, folds or unfolds it.
  const onEditTitle = useCallback((id: string) => onRowCommand(id, 'edit.start'), [onRowCommand])
  // Blur from the title editor; one that comes after editing moved elsewhere is ignored.
  const onLeaveEdit = useCallback(
    (id: string) => {
      if (useUi.getState().editing?.id === id) runCommand('edit.exit')
    },
    [runCommand],
  )
  // One button: collapses every open parent, or, once nothing is open, expands them all.
  const anyExpanded = tree
    ? expandedParents(tree.inbox).length + expandedParents(tree.projects, true).length > 0
    : false
  const toggleAll = () => {
    if (!tree) return
    if (anyExpanded) setUi({ revealed: new Set() })
    const ids = anyExpanded
      ? [...expandedParents(tree.inbox), ...expandedParents(tree.projects, true)]
      : [...collapsedParents(tree.inbox), ...collapsedParents(tree.projects, true)]
    for (const id of ids) {
      run(() => api.send('PATCH', `/api/tasks/${id}`, { collapsed: anyExpanded }))
    }
  }

  const projectTitle = (id: string | null) => rows.find((r) => r.id === id)?.node.title ?? ''
  const renderHeader = (h: TreeHeader) => {
    const label = h.parentId === null ? h.title : `${h.title} of ${projectTitle(h.parentId)}`
    const el = (
      <HeaderRow
        header={h}
        label={label}
        selected={active && treeSel === h.id}
        dropping={overBucket && drag.overTreeId === h.id}
        onSelect={onSelect}
        onAdd={h.readOnly ? undefined : onAddHeader}
      />
    )
    return h.readOnly ? el : <DropHeading id={h.id}>{el}</DropHeading>
  }

  const renderRow = (r: FlatRow) => {
    const isDragged = r.id === dragged
    return (
      // Keyed by the placeholder a new row was first shown under, so it isn't remounted (and its
      // editor reset) when the server's answer gives it its real id.
      <Fragment key={rowKey(r.id)}>
        <DragRow
          pane="tree"
          id={r.id}
          disabled={dragOff || r.isDraft === true}
          indicator={
            isDragged && drag.over === 'tree' && drag.tree && !intoEmptyInbox && !overBucket
              ? { depth: drag.tree.depth, project: isTopLevelProject(drag.tree) }
              : undefined
          }
          activeClass={drag.over === 'day' ? 'dragrow--origin' : 'dragrow--source'}
          className={
            r.section === 'projects' && r.depth === 0 && r.id !== firstTopProject
              ? 'dragrow--project-gap'
              : undefined
          }
        >
          <TreeRow
            row={r}
            today={today}
            selected={active && treeSel === r.id}
            onSelect={onSelect}
            onToggleCollapse={onToggleCollapse}
            onToggleDone={onToggleDone}
            onScheduleToday={onScheduleToday}
            onDoing={onDoing}
            onPickDay={onPickDay}
            onEditTitle={onEditTitle}
            describedBy={confirmId === r.id ? CONFIRM_NOTE_ID : undefined}
            editing={editingId === r.id}
            linked={linkedId === r.id}
            onLeaveEdit={onLeaveEdit}
            previewToday={isDragged && drag.over === 'day'}
          />
        </DragRow>
        {confirmId === r.id && <ConfirmNote depth={r.depth} />}
      </Fragment>
    )
  }

  return (
    <section
      ref={paneDrop}
      className={`pane pane--tree${drag.removing ? ' pane--remove' : ''}`}
      data-active={active}
      tabIndex={-1}
      onFocus={() => setUi({ pane: 'tree' })}
      aria-label="Task tree"
    >
      <div className="pane__head tree__head">
        <h1>Tasks</h1>
        <span className="tree__grow" />
        <button
          type="button"
          className="btn"
          disabled={finished.size === 0}
          onClick={clearFinished}
        >
          Clear finished
        </button>
        <button
          type="button"
          className="btn btn--toggle"
          aria-pressed={showCompleted}
          onClick={() => setUi({ showCompleted: !showCompleted })}
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16">
            <rect
              x="2.5"
              y="2.5"
              width="11"
              height="11"
              rx="3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
            />
            <path
              d="M5.2 8.2 7.2 10.2 10.8 6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Show completed{!showCompleted && tree ? ` (${tree.hiddenCompletedCount})` : ''}
        </button>
        <button
          type="button"
          className="btn btn--icon"
          aria-label={anyExpanded ? 'Collapse all' : 'Expand all'}
          title={anyExpanded ? 'Collapse all' : 'Expand all'}
          onClick={toggleAll}
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16">
            <path
              d={
                // Collapse keeps the design's icon; Expand turns its chevrons round.
                anyExpanded
                  ? 'M4.5 6 8 2.5 11.5 6M4.5 10 8 13.5 11.5 10'
                  : 'M4.5 2.5 8 6 11.5 2.5M4.5 13.5 8 10 11.5 13.5'
              }
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button type="button" className="btn btn--primary" onClick={onNewTask}>
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16">
            <path
              d="M8 2.5v11M2.5 8h11"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
          New below
        </button>
      </div>

      <div className="tree" role="tree" aria-label="Tasks">
        {isError && <p className="tree__msg">Could not load tasks.</p>}
        {!tree && !isError && <p className="tree__msg">Loading…</p>}
        {tree && (
          <SortableContext
            items={dndIds}
            strategy={stayPut ? STAY_PUT : verticalListSortingStrategy}
          >
            {entries.map((e) => {
              if (e.kind === 'row') return renderRow(e.row)
              return (
                <Fragment key={e.id}>
                  {renderHeader(e)}
                  {e.id === INBOX_HEAD && projectsAt === 0 && (
                    <EmptyInbox onAdd={onNewInbox} dropping={intoEmptyInbox} />
                  )}
                </Fragment>
              )
            })}
          </SortableContext>
        )}
      </div>
      {/* The hints keep their place under the drop label, so the tree doesn't resize mid-drag. */}
      <div className={`tree__foot${dropLabel ? ' tree__foot--drop' : ''}`}>
        <KeyHints pane="tree" />
        {dropLabel && <DropLabel label={dropLabel} />}
      </div>
    </section>
  )
}
