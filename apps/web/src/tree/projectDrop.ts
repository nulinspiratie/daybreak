import type { Section } from '@daybreak/core'
import { type FlatRow, INBOX_HEAD, isProjectInbox, PROJECTS_HEAD, parseHeaderId } from './flatten'

/** Where a dragged tree task lands, as sent to POST /move, plus what the drop indicator shows. */
export interface DropProjection {
  parentId: string | null
  section: Section
  depth: number
  afterId?: string
  beforeId?: string
  /** e.g. "Level 3 · becomes a sibling of 'Write loader for…'" */
  label: string
}

const TITLE_MAX = 16
const short = (title: string) =>
  title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX)}…` : title
const SECTION_NAME: Record<Section, string> = { inbox: 'Inbox', projects: 'Projects' }

/**
 * The Projects heading's id in the tree's sortable list. Dropped onto it, a task crosses the
 * boundary: an Inbox task (moving down) to the top of Projects, a Projects task (moving up) to
 * the end of Inbox. It is also the only target in an empty section.
 */
export { INBOX_HEAD, PROJECTS_HEAD }

/** The empty-Inbox line, a drop target only while Inbox has no rows: dropped there, a task goes to Inbox. */
export const INBOX_EMPTY = 'empty:inbox'

/** Inbox's own rows, as opposed to a project's inbox. */
const inInbox = (r: FlatRow) => r.section === 'inbox' && r.parentId === null

/** Inbox is flat. A task's counts include subtasks the recent view hides, so they are checked too. */
const hasSubtasks = (r: FlatRow) => r.hasChildren || r.node.totalCount > 0

/** `rows` without the descendants of `id`: they travel with it, so they are never drop targets. */
export function withoutDescendants(rows: FlatRow[], id: string): FlatRow[] {
  const i = rows.findIndex((r) => r.id === id)
  if (i < 0) return rows
  let j = i + 1
  while (j < rows.length && rows[j]!.depth > rows[i]!.depth) j++
  return [...rows.slice(0, i + 1), ...rows.slice(j)]
}

/** Walking up from `rows[i - 1]`: the nearest row at `depth` (the previous sibling) and the parent. */
function placeAbove(rows: FlatRow[], i: number, depth: number, section: Section) {
  let sibling: FlatRow | undefined
  for (let j = i - 1; j >= 0; j--) {
    const r = rows[j]!
    if (r.section !== section) break
    if (r.depth === depth && !sibling) {
      sibling = r
      if (depth === 0) break
    }
    if (r.depth < depth) return { sibling, parent: r }
  }
  return { sibling, parent: undefined }
}

/**
 * Where `activeId` lands when dropped over `overId` with the pointer `offsetX` px right of where
 * the drag started. It takes over's slot (after it when moving down, before it when moving up, as
 * a sortable list does); every `indent` px of offset is one level, clamped to what the rows
 * around the slot allow. Null when nothing can be dropped there.
 */
export function projectDrop(
  rows: FlatRow[],
  activeId: string,
  overId: string,
  offsetX: number,
  indent = 22,
): DropProjection | null {
  const kept = withoutDescendants(
    rows.filter((r) => !r.isDraft),
    activeId,
  )
  const from = kept.findIndex((r) => r.id === activeId)
  if (from < 0) return null
  const active = kept[from]!
  if (overId === PROJECTS_HEAD) return acrossHeading(kept, active)
  if (overId === INBOX_HEAD) return ontoInboxHeader(kept, active)
  const header = parseHeaderId(overId)
  if (header?.parentId) return ontoProjectHeader(kept, active, header.section, header.parentId)
  if (overId === INBOX_EMPTY) {
    if (hasSubtasks(active) || kept.some(inInbox)) return null
    return { parentId: null, section: 'inbox', depth: 0, label: 'Level 1 · goes to Inbox' }
  }
  const over = kept.find((r) => r.id === overId)
  if (!over) return null
  if (isProjectInbox(over)) return intoProjectInbox(kept, from, kept.indexOf(over), active)
  // A project's inbox rows play no part in placing a task elsewhere: without them, a project sits
  // right above its subtasks.
  const tree = kept.filter((r) => !isProjectInbox(r) || r.id === activeId)
  const to = tree.indexOf(over)
  const section = over.section
  const moved = [...tree]
  moved.splice(tree.indexOf(active), 1)
  moved.splice(to, 0, active)
  const inSection = (r: FlatRow | undefined) => (r?.section === section ? r : undefined)
  const prev = inSection(moved[to - 1])
  const next = inSection(moved[to + 1])

  let depth = 0
  if (section === 'inbox') {
    if (hasSubtasks(active)) return null
  } else {
    const min = next?.depth ?? 0
    const max = prev ? prev.depth + 1 : 0
    depth = Math.min(max, Math.max(min, active.depth + Math.round(offsetX / indent)))
  }

  const { sibling, parent } = placeAbove(moved, to, depth, section)
  const p: DropProjection = { parentId: depth === 0 ? null : parent!.id, section, depth, label: '' }
  let relation: string
  if (sibling) {
    p.afterId = sibling.id
    relation = `becomes a sibling of '${short(sibling.node.title)}'`
  } else if (parent) {
    // A collapsed parent hides its children, so the task goes after the last of them.
    const last = parent.node.collapsed
      ? parent.node.children.filter((c) => c.id !== activeId && c.section === 'projects').at(-1)
      : undefined
    if (last) p.afterId = last.id
    else if (next && next.depth === depth) p.beforeId = next.id
    relation = `becomes a child of '${short(parent.node.title)}'`
  } else {
    if (next) p.beforeId = next.id
    relation = `goes to the top of ${SECTION_NAME[section]}`
  }
  p.label = `Level ${depth + 1} · ${relation}`
  return p
}

/** Dropped over a row of a project's inbox: into that inbox, in the row's slot. Flat tasks only. */
function intoProjectInbox(
  rows: FlatRow[],
  from: number,
  to: number,
  active: FlatRow,
): DropProjection | null {
  if (hasSubtasks(active)) return null
  const { parentId, depth } = rows[to]!
  const project = rows.find((r) => r.id === parentId)
  // Only top-level projects take new inbox tasks; a nested one's carried inbox only reorders.
  const staying = active.section === 'inbox' && active.parentId === parentId
  if (project && project.parentId !== null && !staying) return null
  const moved = [...rows]
  moved.splice(from, 1)
  moved.splice(to, 0, active)
  const mate = (r: FlatRow | undefined) =>
    r && r.id !== active.id && isProjectInbox(r) && r.parentId === parentId ? r : undefined
  const prev = mate(moved[to - 1])
  const next = mate(moved[to + 1])
  const p: DropProjection = { parentId, section: 'inbox', depth, label: '' }
  if (prev) {
    p.afterId = prev.id
    p.label = `Level ${depth + 1} · becomes a sibling of '${short(prev.node.title)}'`
  } else {
    if (next) p.beforeId = next.id
    p.label = `Level ${depth + 1} · goes to the top of the inbox of '${short(project?.node.title ?? '')}'`
  }
  return p
}

/** Dropped on the Inbox header: the top of Inbox. Flat tasks only. */
function ontoInboxHeader(rows: FlatRow[], active: FlatRow): DropProjection | null {
  if (hasSubtasks(active)) return null
  const first = rows.find((r) => inInbox(r) && r.id !== active.id)
  return {
    parentId: null,
    section: 'inbox',
    depth: 0,
    ...(first && { beforeId: first.id }),
    label: 'Level 1 · goes to the top of Inbox',
  }
}

/** Dropped on a top-level project's Inbox or Tasks header: the top of that list. */
function ontoProjectHeader(
  rows: FlatRow[],
  active: FlatRow,
  section: Section,
  projectId: string,
): DropProjection | null {
  const project = rows.find((r) => r.id === projectId)
  if (!project || project.id === active.id || project.parentId !== null) return null
  if (section === 'inbox' && hasSubtasks(active)) return null
  const first = rows.find(
    (r) => r.parentId === projectId && r.section === section && r.id !== active.id,
  )
  const name = short(project.node.title)
  return {
    parentId: projectId,
    section,
    depth: 1,
    ...(first && { beforeId: first.id }),
    label:
      section === 'inbox'
        ? `Level 2 · goes to the top of the inbox of '${name}'`
        : `Level 2 · goes to the top of '${name}' tasks`,
  }
}

/** Dropped on the Projects heading: just past it, into the other section, at the top level. */
function acrossHeading(rows: FlatRow[], active: FlatRow): DropProjection | null {
  const base = { parentId: null, depth: 0 }
  if (inInbox(active)) {
    const first = rows.find((r) => r.section === 'projects')
    return {
      ...base,
      section: 'projects',
      ...(first && { beforeId: first.id }),
      label: 'Level 1 · goes to the top of Projects',
    }
  }
  if (hasSubtasks(active)) return null
  const last = rows.filter(inInbox).at(-1)
  return last
    ? {
        ...base,
        section: 'inbox',
        afterId: last.id,
        label: `Level 1 · becomes a sibling of '${short(last.node.title)}'`,
      }
    : { ...base, section: 'inbox', label: 'Level 1 · goes to the top of Inbox' }
}

/** True when `p` puts the task back where it is: the same parent, after the same sibling. */
export function isUnchanged(rows: FlatRow[], activeId: string, p: DropProjection): boolean {
  const i = rows.findIndex((r) => r.id === activeId)
  const active = rows[i]
  if (!active || active.parentId !== p.parentId || active.section !== p.section) return false
  const { sibling } = placeAbove(rows, i, active.depth, active.section)
  return sibling?.id === p.afterId
}

/**
 * Where a task lands in the day list `ids` when dropped `side` of `overId` (null: below the
 * list, so at the end). Null when the order would not change.
 */
export function projectDayDrop(
  ids: string[],
  activeId: string,
  overId: string | null,
  side: 'before' | 'after',
): { afterId?: string; beforeId?: string } | null {
  const others = ids.filter((id) => id !== activeId)
  let at: { afterId?: string; beforeId?: string }
  let index: number
  if (overId === null || !others.includes(overId)) {
    if (overId === activeId) return null
    const last = others.at(-1)
    at = last === undefined ? {} : { afterId: last }
    index = others.length
  } else {
    const k = others.indexOf(overId)
    at = side === 'after' ? { afterId: overId } : { beforeId: overId }
    index = side === 'after' ? k + 1 : k
  }
  const from = ids.indexOf(activeId)
  return from >= 0 && from === index ? null : at
}
