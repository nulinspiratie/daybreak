import type { TreeView } from '@daybreak/core'
import { describe, expect, it } from 'vitest'
import { flatten, isProjectInbox } from '../src/tree/flatten'
import { insertNode, moveNode } from '../src/tree/optimistic'
import { isUnchanged, PROJECTS_HEAD, projectDrop } from '../src/tree/projectDrop'
import { collapsedAncestors } from '../src/tree/TreePane'
import { isDistant } from '../src/tree/TreeRow'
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
