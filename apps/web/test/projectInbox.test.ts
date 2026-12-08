import type { TreeView } from '@daybreak/core'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildTreeEntries,
  flatten,
  INBOX_HEAD,
  isFoldable,
  isHeaderId,
  isProjectInbox,
  parseHeaderId,
  projectInboxHeadId,
  projectTasksHeadId,
  swapTreeId,
} from '../src/tree/flatten'
import { insertNode, moveNode } from '../src/tree/optimistic'
import { isUnchanged, PROJECTS_HEAD, projectDrop } from '../src/tree/projectDrop'
import { collapsedAncestors } from '../src/tree/TreePane'
import { isDistant } from '../src/tree/TreeRow'
import { useUi } from '../src/ui/store'
import { node } from './helpers'

const pi = (id: string, parentId: string) => node(id, [], { section: 'inbox', parentId })

// Rows (id@depth): i1@0 | p@0 [l1@1 l2@1] a@1 a1@2 b@1 | q@0 [m1@1] q1@1 | z@0
function view(): TreeView {
  return {
    today: '2026-11-09',
    inbox: [node('i1', [], { section: 'inbox' })],
    projects: [
      node('p', [pi('l1', 'p'), pi('l2', 'p'), node('a', [node('a1')]), node('b')]),
      node('q', [pi('m1', 'q'), node('q1')]),
      node('z'),
    ],
    hiddenCompletedCount: 0,
  }
}
const ids = (v: TreeView, d?: Parameters<typeof flatten>[1]) => flatten(v, d).map((r) => r.id)

describe('flatten with project inboxes', () => {
  it("lists a project's inbox right under it, keeping each row's own section", () => {
    const rows = flatten(view())
    expect(rows.map((r) => [r.id, r.depth, r.section])).toEqual([
      ['i1', 0, 'inbox'],
      ['p', 0, 'projects'],
      ['l1', 1, 'inbox'],
      ['l2', 1, 'inbox'],
      ['a', 1, 'projects'],
      ['a1', 2, 'projects'],
      ['b', 1, 'projects'],
      ['q', 0, 'projects'],
      ['m1', 1, 'inbox'],
      ['q1', 1, 'projects'],
      ['z', 0, 'projects'],
    ])
    expect(rows.filter(isProjectInbox).map((r) => r.id)).toEqual(['l1', 'l2', 'm1'])
  })

  it('a draft for a project inbox goes to its end; one for Inbox to the end of Inbox', () => {
    expect(ids(view(), { section: 'inbox', parentId: 'p' })).toEqual([
      'i1',
      'p',
      'l1',
      'l2',
      'draft',
      'a',
      'a1',
      'b',
      'q',
      'm1',
      'q1',
      'z',
    ])
    expect(ids(view(), { section: 'inbox', parentId: 'z' }).slice(-2)).toEqual(['z', 'draft'])
    expect(ids(view(), { section: 'inbox', parentId: null }).slice(0, 3)).toEqual([
      'i1',
      'draft',
      'p',
    ])
    expect(ids(view(), { section: 'projects', parentId: null }).at(-1)).toBe('draft')
  })

  it('tasks in `open` show their children although collapsed, without changing the task', () => {
    const v = view()
    v.projects[0] = { ...v.projects[0]!, collapsed: true }
    expect(ids(v)).toEqual(['i1', 'p', 'q', 'm1', 'q1', 'z'])
    const rows = flatten(v, null, new Set(['p']))
    expect(rows.map((r) => r.id).slice(0, 4)).toEqual(['i1', 'p', 'l1', 'l2'])
    expect(rows[1]!.node.collapsed).toBe(false)
    expect(v.projects[0]!.collapsed).toBe(true)
  })
})

describe('optimistic edits keep a project inbox first', () => {
  it('a new inbox task without an anchor goes after the last inbox task', () => {
    const v = insertNode(view(), pi('l3', 'p'), { section: 'inbox', parentId: 'p' })
    expect(v.projects[0]!.children.map((c) => c.id)).toEqual(['l1', 'l2', 'l3', 'a', 'b'])
  })

  it('moving a project leaves its inbox in section inbox', () => {
    const v = moveNode(view(), 'q', { section: 'projects', parentId: 'p', afterId: 'b' })
    const q = v.projects[0]!.children.find((c) => c.id === 'q')!
    expect(q.children.map((c) => [c.id, c.section])).toEqual([
      ['m1', 'inbox'],
      ['q1', 'projects'],
    ])
  })
})

describe('dragging and project inboxes', () => {
  const rows = flatten(view())

  it('over a project inbox row: into that inbox, at its slot', () => {
    expect(projectDrop(rows, 'i1', 'l1', 0)).toMatchObject({
      parentId: 'p',
      section: 'inbox',
      depth: 1,
      afterId: 'l1',
    })
    expect(projectDrop(rows, 'b', 'l1', 0)).toMatchObject({
      parentId: 'p',
      section: 'inbox',
      beforeId: 'l1',
      label: "Level 2 · goes to the top of the inbox of 'p'",
    })
    expect(projectDrop(rows, 'q1', 'l2', 0)).toMatchObject({ section: 'inbox', afterId: 'l1' })
  })

  it('a task with subtasks cannot go into a project inbox', () => {
    expect(projectDrop(rows, 'a', 'm1', 0)).toBeNull()
  })

  it('a project inbox row dragged into the tree', () => {
    // Over the first subtask, moving down: just under it, above its child, so its first child.
    expect(projectDrop(rows, 'l2', 'a', 0)).toMatchObject({
      parentId: 'a',
      section: 'projects',
      depth: 2,
    })
    // Over b, moving down: after b, at b's level.
    expect(projectDrop(rows, 'l2', 'b', 0)).toMatchObject({
      parentId: 'p',
      section: 'projects',
      depth: 1,
      afterId: 'b',
    })
    // Over the next project's first subtask, moving down, nudged deeper: still a child of q.
    expect(projectDrop(rows, 'l1', 'q1', 0)).toMatchObject({
      parentId: 'q',
      section: 'projects',
      afterId: 'q1',
    })
  })

  it("inbox rows don't count as the row above: a project's first subtask can be placed under it", () => {
    // z dragged up over a (p's first subtask): it lands before a, still under p.
    expect(projectDrop(rows, 'z', 'a', 0)).toMatchObject({
      parentId: 'p',
      section: 'projects',
      depth: 1,
      beforeId: 'a',
    })
  })

  it('onto the Projects heading, a project inbox task goes to the end of Inbox', () => {
    expect(projectDrop(rows, 'l1', PROJECTS_HEAD, 0)).toMatchObject({
      parentId: null,
      section: 'inbox',
      afterId: 'i1',
    })
  })

  it('dropping a project inbox task back where it was is unchanged', () => {
    const p = projectDrop(rows, 'l2', 'l2', 0)!
    expect(p).toMatchObject({ section: 'inbox', parentId: 'p', afterId: 'l1' })
    expect(isUnchanged(rows, 'l2', p)).toBe(true)
  })
})

describe('dropping onto a project inbox header', () => {
  const rows = flatten(view())

  it('into an empty inbox: no anchor', () => {
    expect(projectDrop(rows, 'i1', projectInboxHeadId('z'), 0)).toEqual({
      parentId: 'z',
      section: 'inbox',
      depth: 1,
      label: "Level 2 · goes to the top of the inbox of 'z'",
    })
  })

  it('into a non-empty inbox: before its first task', () => {
    expect(projectDrop(rows, 'b', projectInboxHeadId('p'), 0)).toMatchObject({
      parentId: 'p',
      section: 'inbox',
      depth: 1,
      beforeId: 'l1',
    })
    expect(projectDrop(rows, 'l2', projectInboxHeadId('p'), 0)).toMatchObject({ beforeId: 'l1' })
    expect(projectDrop(rows, 'l1', projectInboxHeadId('p'), 0)).toMatchObject({ beforeId: 'l2' })
  })

  it('refuses a task with subtasks, itself, and a project inside the dragged one', () => {
    expect(projectDrop(rows, 'a', projectInboxHeadId('z'), 0)).toBeNull()
    expect(projectDrop(rows, 'z', projectInboxHeadId('z'), 0)).toBeNull()
    expect(projectDrop(rows, 'p', projectInboxHeadId('p'), 0)).toBeNull()
  })

  it("refuses a nested project's carried-over inbox", () => {
    const nested = flatten({
      today: '2026-11-09',
      inbox: [node('i1', [], { section: 'inbox' })],
      projects: [node('P', [node('Q', [pi('n1', 'Q')], { parentId: 'P' })])],
      hiddenCompletedCount: 0,
    })
    expect(projectDrop(nested, 'i1', projectInboxHeadId('Q'), 0)).toBeNull()
  })
})

describe('dropping onto a project Tasks header', () => {
  const rows = flatten(view())

  it('a task out of the project inbox lands at the top of an empty Tasks list', () => {
    const only = flatten({
      today: '2026-11-09',
      inbox: [],
      projects: [node('p', [pi('l1', 'p')])],
      hiddenCompletedCount: 0,
    })
    const drop = projectDrop(only, 'l1', projectTasksHeadId('p'), 0)
    expect(drop).toEqual({
      parentId: 'p',
      section: 'projects',
      depth: 1,
      label: "Level 2 · goes to the top of 'p' tasks",
    })
    expect(isUnchanged(only, 'l1', drop!)).toBe(false)
  })

  it('a project inbox task goes before the first regular task', () => {
    const drop = projectDrop(rows, 'l1', projectTasksHeadId('p'), 0)!
    expect(drop).toMatchObject({ parentId: 'p', section: 'projects', depth: 1, beforeId: 'a' })
    expect(isUnchanged(rows, 'l1', drop)).toBe(false)
  })

  it('takes a task with subtasks from outside', () => {
    expect(projectDrop(rows, 'q', projectTasksHeadId('p'), 0)).toMatchObject({
      parentId: 'p',
      section: 'projects',
      depth: 1,
      beforeId: 'a',
    })
  })

  it('moves the second task above the first; the first stays unchanged', () => {
    const second = projectDrop(rows, 'b', projectTasksHeadId('p'), 0)!
    expect(second).toMatchObject({ beforeId: 'a' })
    expect(isUnchanged(rows, 'b', second)).toBe(false)
    const first = projectDrop(rows, 'a', projectTasksHeadId('p'), 0)!
    expect(first).toMatchObject({ parentId: 'p', section: 'projects', beforeId: 'b' })
    expect(isUnchanged(rows, 'a', first)).toBe(true)
  })

  it('refuses itself, a nested project and a project inside the dragged one', () => {
    expect(projectDrop(rows, 'p', projectTasksHeadId('p'), 0)).toBeNull()
    const nested = flatten({
      today: '2026-11-09',
      inbox: [node('i1', [], { section: 'inbox' })],
      projects: [node('P', [node('Q', [node('q1')], { parentId: 'P' })])],
      hiddenCompletedCount: 0,
    })
    expect(projectDrop(nested, 'i1', projectTasksHeadId('Q'), 0)).toBeNull()
    expect(projectDrop(nested, 'P', projectTasksHeadId('Q'), 0)).toBeNull()
  })
})

describe("a nested project's carried-over inbox", () => {
  // P > Q > [inbox: n1, n2]; Inbox: i1.
  const nested: TreeView = {
    today: '2026-11-09',
    inbox: [node('i1', [], { section: 'inbox' })],
    projects: [node('P', [node('Q', [pi('n1', 'Q'), pi('n2', 'Q')], { parentId: 'P' })])],
    hiddenCompletedCount: 0,
  }
  const rows = flatten(nested)

  it('takes no drops from elsewhere', () => {
    expect(projectDrop(rows, 'i1', 'n1', 0)).toBeNull()
  })

  it('still reorders its own tasks', () => {
    expect(projectDrop(rows, 'n1', 'n2', 0)).toMatchObject({
      parentId: 'Q',
      section: 'inbox',
      afterId: 'n2',
    })
  })
})

describe('dim distant tasks', () => {
  const row = (scheduledOn: string | null, status: 'open' | 'done' = 'open') =>
    flatten({
      ...view(),
      inbox: [node('t', [], { section: 'inbox', scheduledOn, status })],
      projects: [],
    })[0]!

  it('dims open tasks scheduled more than 7 days ahead', () => {
    expect(isDistant(row('2026-11-16'), '2026-11-09')).toBe(false)
    expect(isDistant(row('2026-11-17'), '2026-11-09')).toBe(true)
    expect(isDistant(row('2027-02-01'), '2026-11-09')).toBe(true)
  })

  it('never dims unscheduled, closed or overdue tasks', () => {
    expect(isDistant(row(null), '2026-11-09')).toBe(false)
    expect(isDistant(row('2026-12-01', 'done'), '2026-11-09')).toBe(false)
    expect(isDistant(row('2026-11-01'), '2026-11-09')).toBe(false)
  })
})

describe('linked selection', () => {
  it("reveals a task's collapsed ancestors, root first", () => {
    const v = view()
    const tree = [{ ...v.projects[0]!, collapsed: true }, ...v.projects.slice(1)]
    expect(collapsedAncestors(tree, 'a1')).toEqual(['p'])
    tree[0] = {
      ...tree[0]!,
      children: tree[0]!.children.map((c) => (c.id === 'a' ? { ...c, collapsed: true } : c)),
    }
    expect(collapsedAncestors(tree, 'a1')).toEqual(['p', 'a'])
    expect(collapsedAncestors(tree, 'l1')).toEqual(['p'])
    expect(collapsedAncestors(tree, 'q1')).toEqual([])
    expect(collapsedAncestors(tree, 'gone')).toEqual([])
  })
})

describe('buildTreeEntries', () => {
  // Inbox: i1 | p [inbox l1; a, a1], q (empty), r (collapsed, inbox r1)
  function headersView(): TreeView {
    return {
      today: '2026-11-09',
      inbox: [node('i1', [], { section: 'inbox' })],
      projects: [
        node('p', [pi('l1', 'p'), node('a', [node('a1')])]),
        node('q'),
        node('r', [pi('r1', 'r')], { collapsed: true }),
      ],
      hiddenCompletedCount: 0,
    }
  }
  const shape = (entries: ReturnType<typeof buildTreeEntries>) =>
    entries.map((e) => (e.kind === 'header' ? `${e.id}@${e.depth}#${e.count}` : e.id))

  it('puts a header above each section and above every expanded top-level project part', () => {
    const entries = buildTreeEntries(flatten(headersView()))
    expect(shape(entries)).toEqual([
      'head:inbox@0#1',
      'i1',
      'head:projects@0#3',
      'p',
      'pinbox:p@1#1',
      'l1',
      'ptasks:p@1#1',
      'a',
      'a1',
      'q',
      'pinbox:q@1#0',
      'ptasks:q@1#0',
      'r',
    ])
    expect(entries.find((e) => e.id === 'ptasks:p')).toMatchObject({
      kind: 'header',
      headerKind: 'projectTasks',
      title: 'Tasks',
      section: 'projects',
      parentId: 'p',
    })
    expect(entries.find((e) => e.id === 'head:inbox')).toMatchObject({
      headerKind: 'inbox',
      title: 'Inbox',
      section: 'inbox',
      parentId: null,
    })
  })

  it('places a draft in an empty project by its section', () => {
    const v = headersView()
    expect(shape(buildTreeEntries(flatten(v, { section: 'inbox', parentId: 'q' })))).toEqual(
      expect.arrayContaining(['pinbox:q@1#0', 'draft', 'ptasks:q@1#0']),
    )
    const inbox = buildTreeEntries(flatten(v, { section: 'inbox', parentId: 'q' })).map((e) => e.id)
    expect(inbox.slice(inbox.indexOf('pinbox:q'))).toEqual(['pinbox:q', 'draft', 'ptasks:q', 'r'])
    const tasks = buildTreeEntries(flatten(v, { section: 'projects', parentId: 'q' })).map(
      (e) => e.id,
    )
    expect(tasks.slice(tasks.indexOf('pinbox:q'))).toEqual(['pinbox:q', 'ptasks:q', 'draft', 'r'])
  })

  it("marks a nested project's carried-over inbox read-only, without a Tasks header", () => {
    const nested: TreeView = {
      today: '2026-11-09',
      inbox: [],
      projects: [node('P', [node('Q', [pi('n1', 'Q')], { parentId: 'P' })])],
      hiddenCompletedCount: 0,
    }
    const entries = buildTreeEntries(flatten(nested))
    const ids = entries.map((e) => e.id)
    expect(ids).toEqual([
      'head:inbox',
      'head:projects',
      'P',
      'pinbox:P',
      'ptasks:P',
      'Q',
      'pinbox:Q',
      'n1',
    ])
    expect(entries.find((e) => e.id === 'pinbox:Q')).toMatchObject({
      readOnly: true,
      depth: 2,
      count: 1,
    })
    expect(ids).not.toContain('ptasks:Q')
  })

  it('omits the headers of the project being dragged', () => {
    const ids = buildTreeEntries(flatten(headersView()), { skipHeadersFor: 'p' }).map((e) => e.id)
    expect(ids).not.toContain('pinbox:p')
    expect(ids).not.toContain('ptasks:p')
    expect(ids).toContain('pinbox:q')
  })

  it('only top-level projects, and rows with children, fold', () => {
    const rows = flatten(headersView(), { section: 'projects', parentId: null })
    const row = (id: string) => rows.find((r) => r.id === id)!
    expect(isFoldable(row('q'))).toBe(true)
    expect(isFoldable(row('a'))).toBe(true)
    expect(isFoldable(row('a1'))).toBe(false)
    expect(isFoldable(row('i1'))).toBe(false)
    expect(isFoldable(row('draft'))).toBe(false)
  })
})

describe('header ids', () => {
  it('parses each header kind and nothing else', () => {
    expect(parseHeaderId(INBOX_HEAD)).toEqual({
      headerKind: 'inbox',
      section: 'inbox',
      parentId: null,
    })
    expect(parseHeaderId(PROJECTS_HEAD)).toEqual({
      headerKind: 'projects',
      section: 'projects',
      parentId: null,
    })
    expect(parseHeaderId(projectInboxHeadId('p'))).toEqual({
      headerKind: 'projectInbox',
      section: 'inbox',
      parentId: 'p',
    })
    expect(parseHeaderId(projectTasksHeadId('p'))).toEqual({
      headerKind: 'projectTasks',
      section: 'projects',
      parentId: 'p',
    })
    expect(parseHeaderId('p')).toBeNull()
    expect(parseHeaderId('pinbox:')).toBeNull()
    expect(parseHeaderId(null)).toBeNull()
    expect(isHeaderId('ptasks:p')).toBe(true)
    expect(isHeaderId('draft')).toBe(false)
  })

  it('swaps a task id and the headers of that task', () => {
    expect(swapTreeId('new:1', 'new:1', 'abc')).toBe('abc')
    expect(swapTreeId('pinbox:new:1', 'new:1', 'abc')).toBe('pinbox:abc')
    expect(swapTreeId('ptasks:new:1', 'new:1', 'abc')).toBe('ptasks:abc')
    expect(swapTreeId('pinbox:other', 'new:1', 'abc')).toBe('pinbox:other')
    expect(swapTreeId('head:inbox', 'new:1', 'abc')).toBe('head:inbox')
  })
})

describe('store header ids', () => {
  beforeEach(() => useUi.setState({ treeSel: null, draft: null }))

  it('replaceId follows a new project into its header selection and draft', () => {
    useUi.setState({
      treeSel: 'pinbox:new:1',
      draft: { section: 'inbox', parentId: 'new:1', returnTo: 'pinbox:new:1' },
    })
    useUi.getState().replaceId('new:1', 'abc123')
    expect(useUi.getState().treeSel).toBe('pinbox:abc123')
    expect(useUi.getState().draft).toEqual({
      section: 'inbox',
      parentId: 'abc123',
      returnTo: 'pinbox:abc123',
    })
  })

  it('dropId moves a header selection of a refused project to the anchor', () => {
    useUi.setState({
      treeSel: 'ptasks:new:1',
      draft: { section: 'projects', parentId: 'new:1', returnTo: 'ptasks:new:1' },
    })
    useUi.getState().dropId('new:1', { parentId: null, afterId: 'z' })
    expect(useUi.getState().treeSel).toBe('z')
    expect(useUi.getState().draft?.returnTo).toBeUndefined()
  })
})
