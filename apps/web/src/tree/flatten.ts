import type { Section, Task, TreeNode, TreeView } from '@daybreak/core'
import type { Draft } from '../ui/store'

export interface FlatRow {
  id: string
  node: TreeNode
  depth: number
  section: Section
  parentId: string | null
  hasChildren: boolean
  isDraft?: boolean
}

export const DRAFT_ID = 'draft'

export const isTopLevelProject = (task: Pick<Task, 'section' | 'parentId'>): boolean =>
  task.section === 'projects' && task.parentId === null

/** A task in a project's inbox: section 'inbox' under a project (Inbox's own tasks have no parent). */
export const isProjectInbox = (t: { section: Section; parentId: string | null }): boolean =>
  t.section === 'inbox' && t.parentId !== null

function walk(
  nodes: TreeNode[],
  depth: number,
  parentId: string | null,
  out: FlatRow[],
  open: ReadonlySet<string>,
): void {
  for (const raw of nodes) {
    // Shown open for linked selection, without saving the fold.
    const n = raw.collapsed && open.has(raw.id) ? { ...raw, collapsed: false } : raw
    const hasChildren = n.children.length > 0
    out.push({ id: n.id, node: n, depth, section: n.section, parentId, hasChildren })
    if (!n.collapsed) walk(n.children, depth + 1, n.id, out, open)
  }
}

/** Index just past the row at `i` and everything nested under it. */
function afterSubtree(rows: FlatRow[], i: number): number {
  const depth = rows[i]!.depth
  let j = i + 1
  while (j < rows.length && rows[j]!.depth > depth) j++
  return j
}

/** A task with no title, children or schedule: the draft row, or a new task the server has not answered for yet. */
export function blankNode(id: string, section: Section, parentId: string | null): TreeNode {
  return {
    id,
    parentId,
    section,
    position: '',
    title: '',
    notes: '',
    link: null,
    scheduledOn: null,
    dayPosition: null,
    status: 'open',
    closedAt: null,
    deletedAt: null,
    collapsed: false,
    tags: [],
    createdAt: '',
    updatedAt: '',
    children: [],
    mark: null,
    doneCount: 0,
    totalCount: 0,
  }
}

function draftRow(draft: Draft, depth: number): FlatRow {
  const node = blankNode(DRAFT_ID, draft.section, draft.parentId)
  return {
    id: DRAFT_ID,
    node,
    depth,
    section: draft.section,
    parentId: draft.parentId,
    hasChildren: false,
    isDraft: true,
  }
}

/**
 * Visible rows in display order (Inbox, then Projects, each project's inbox before its subtasks),
 * with the draft row spliced in. Tasks in `open` show their children even when collapsed: the
 * ancestors linked selection reveals without saving a fold.
 */
export function flatten(
  view: TreeView,
  draft?: Draft | null,
  open: ReadonlySet<string> = new Set(),
): FlatRow[] {
  const rows: FlatRow[] = []
  walk(view.inbox, 0, null, rows, open)
  walk(view.projects, 0, null, rows, open)
  if (!draft) return rows

  const parentIdx = draft.parentId === null ? -1 : rowIndex(rows, draft.parentId)
  const depth = parentIdx >= 0 ? rows[parentIdx]!.depth + 1 : 0
  let at: number
  const afterIdx = draft.afterId === undefined ? -1 : rowIndex(rows, draft.afterId)
  const beforeIdx = draft.beforeId === undefined ? -1 : rowIndex(rows, draft.beforeId)
  if (afterIdx >= 0) at = afterSubtree(rows, afterIdx)
  else if (beforeIdx >= 0) at = beforeIdx
  else if (parentIdx >= 0 && draft.section === 'inbox') {
    // The end of the project's inbox, which sits right under the project.
    at = parentIdx + 1
    while (rows[at] && isProjectInbox(rows[at]!) && rows[at]!.parentId === draft.parentId) at++
  } else if (parentIdx >= 0) at = afterSubtree(rows, parentIdx)
  else {
    // End of the section's top level: after the section's last row.
    let last = -1
    // A project's inbox rows are in section 'inbox' but belong to Projects' part of the tree.
    const global = (r: FlatRow) => r.section === 'inbox' && r.parentId === null
    rows.forEach((r, i) => {
      if (draft.section === 'inbox' ? global(r) : !global(r)) last = i
    })
    at = last + 1
    if (last < 0 && draft.section === 'projects') at = rows.length
  }
  rows.splice(at, 0, draftRow(draft, depth))
  return rows
}

export function rowIndex(rows: FlatRow[], id: string): number {
  return rows.findIndex((r) => r.id === id)
}

export const INBOX_HEAD = 'head:inbox'
export const PROJECTS_HEAD = 'head:projects'
const PINBOX = 'pinbox:'
const PTASKS = 'ptasks:'

export const projectInboxHeadId = (projectId: string): string => `${PINBOX}${projectId}`
export const projectTasksHeadId = (projectId: string): string => `${PTASKS}${projectId}`

export type HeaderKind = 'inbox' | 'projects' | 'projectInbox' | 'projectTasks'

export type ParsedHeader =
  | { headerKind: 'inbox'; section: 'inbox'; parentId: null }
  | { headerKind: 'projects'; section: 'projects'; parentId: null }
  | { headerKind: 'projectInbox'; section: 'inbox'; parentId: string }
  | { headerKind: 'projectTasks'; section: 'projects'; parentId: string }

export function parseHeaderId(id: string | null | undefined): ParsedHeader | null {
  if (!id) return null
  if (id === INBOX_HEAD) return { headerKind: 'inbox', section: 'inbox', parentId: null }
  if (id === PROJECTS_HEAD) return { headerKind: 'projects', section: 'projects', parentId: null }
  if (id.startsWith(PINBOX) && id.length > PINBOX.length) {
    return { headerKind: 'projectInbox', section: 'inbox', parentId: id.slice(PINBOX.length) }
  }
  if (id.startsWith(PTASKS) && id.length > PTASKS.length) {
    return { headerKind: 'projectTasks', section: 'projects', parentId: id.slice(PTASKS.length) }
  }
  return null
}

export const isHeaderId = (id: string | null | undefined): boolean => parseHeaderId(id) !== null

/** `from` becomes `to`, as do the headers of task `from`. Anything else is returned as is. */
export function swapTreeId(id: string, from: string, to: string): string {
  if (id === from) return to
  if (id === projectInboxHeadId(from)) return projectInboxHeadId(to)
  if (id === projectTasksHeadId(from)) return projectTasksHeadId(to)
  return id
}

/** Rows with a fold: any task with children, and every real top-level project (even an empty one). */
export function isFoldable(row: FlatRow): boolean {
  return row.hasChildren || (row.section === 'projects' && row.depth === 0 && !row.isDraft)
}

export interface TreeHeader {
  kind: 'header'
  id: string
  headerKind: HeaderKind
  title: 'Inbox' | 'Projects' | 'Tasks'
  section: Section
  parentId: string | null
  depth: number
  count: number
  readOnly?: boolean
}

export type TreeEntry = { kind: 'row'; id: string; depth: number; row: FlatRow } | TreeHeader

const isOpenReal = (r: FlatRow): boolean => !r.isDraft && r.node.status === 'open'

const asEntry = (row: FlatRow): TreeEntry => ({ kind: 'row', id: row.id, depth: row.depth, row })

/**
 * The tree as shown and walked: `flatten`'s rows with the Inbox and Projects headers, and under each
 * expanded top-level project an INBOX and a TASKS header. A nested project's carried-over inbox
 * gets a read-only INBOX header. `skipHeadersFor` leaves out one project's INBOX and TASKS headers
 * (the one being dragged).
 */
export function buildTreeEntries(
  rows: FlatRow[],
  opts: { skipHeadersFor?: string | null } = {},
): TreeEntry[] {
  const out: TreeEntry[] = []
  const isGlobalInbox = (r: FlatRow) => r.section === 'inbox' && r.parentId === null
  const header = (h: Omit<TreeHeader, 'kind'>): void => {
    out.push({ kind: 'header', ...h })
  }

  const global = rows.filter(isGlobalInbox)
  header({
    id: INBOX_HEAD,
    headerKind: 'inbox',
    title: 'Inbox',
    section: 'inbox',
    parentId: null,
    depth: 0,
    count: global.filter(isOpenReal).length,
  })
  for (const r of global) out.push(asEntry(r))

  const rest = rows.filter((r) => !isGlobalInbox(r))
  header({
    id: PROJECTS_HEAD,
    headerKind: 'projects',
    title: 'Projects',
    section: 'projects',
    parentId: null,
    depth: 0,
    count: rest.filter((r) => !r.isDraft && r.section === 'projects' && r.parentId === null).length,
  })

  let i = 0
  while (i < rest.length) {
    const row = rest[i]!
    out.push(asEntry(row))
    i++
    const top = row.section === 'projects' && row.parentId === null && !row.isDraft
    let end = i
    while (end < rest.length && rest[end]!.depth > row.depth) end++
    if (!top || (end === i && row.node.collapsed)) continue
    pushProject(row, rest.slice(i, end))
    i = end
  }
  return out

  function pushProject(project: FlatRow, sub: FlatRow[]): void {
    const childDepth = project.depth + 1
    const isOwnInbox = (r: FlatRow) =>
      r.depth === childDepth && r.section === 'inbox' && r.parentId === project.id
    const skip = opts.skipHeadersFor === project.id
    let k = 0
    if (!skip) {
      header({
        id: projectInboxHeadId(project.id),
        headerKind: 'projectInbox',
        title: 'Inbox',
        section: 'inbox',
        parentId: project.id,
        depth: childDepth,
        count: sub.filter((r) => isOwnInbox(r) && isOpenReal(r)).length,
      })
    }
    while (k < sub.length && isOwnInbox(sub[k]!)) out.push(asEntry(sub[k++]!))
    if (!skip) {
      header({
        id: projectTasksHeadId(project.id),
        headerKind: 'projectTasks',
        title: 'Tasks',
        section: 'projects',
        parentId: project.id,
        depth: childDepth,
        count: sub.filter(
          (r) =>
            r.depth === childDepth &&
            r.section === 'projects' &&
            r.parentId === project.id &&
            isOpenReal(r),
        ).length,
      })
    }
    let prev: FlatRow | null = null
    for (; k < sub.length; k++) {
      const r = sub[k]!
      const carried = r.section === 'inbox' && r.parentId !== null
      if (carried && !(prev && prev.section === 'inbox' && prev.parentId === r.parentId)) {
        header({
          id: projectInboxHeadId(r.parentId!),
          headerKind: 'projectInbox',
          title: 'Inbox',
          section: 'inbox',
          parentId: r.parentId,
          depth: r.depth,
          count: sub.filter(
            (c) => c.section === 'inbox' && c.parentId === r.parentId && isOpenReal(c),
          ).length,
          readOnly: true,
        })
      }
      out.push(asEntry(r))
      prev = r
    }
  }
}
