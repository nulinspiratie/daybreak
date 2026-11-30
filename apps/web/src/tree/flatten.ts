import type { Section, TreeNode, TreeView } from '@daybreak/core'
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
