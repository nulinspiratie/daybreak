import { describe, expect, it } from 'vitest'
import {
  createTask,
  DaybreakError,
  dayView,
  getTask,
  indent,
  moveDown,
  moveTask,
  moveUp,
  outdent,
  pathOf,
  setStatus,
  softDelete,
  treeView,
} from '../src/index'
import { build, makeCtx, outline } from './helpers'

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn()
  } catch (e) {
    return e instanceof DaybreakError ? e.code : 'other'
  }
  return undefined
}

const TREE = `projects:
  A
    > a1
    > a2
    A1
      A1x
    A2
  B
    > b1
    B1
  C
inbox:
  i1
  i2`

async function setup(text = TREE) {
  const ctx = await makeCtx()
  // biome-ignore lint/suspicious/noExplicitAny: test ids are looked up by name and always exist.
  return { ctx, ids: build(ctx, text) as Record<string, any> }
}

const titles = (nodes: { title: string }[]) => nodes.map((n) => n.title)

describe('project inbox: create', () => {
  it('a top-level project takes inbox tasks; a nested task or Inbox task does not', async () => {
    const { ctx, ids } = await setup()
    const t = createTask(ctx, { title: 'c1', section: 'inbox', parentId: ids.C })
    expect(t).toMatchObject({ section: 'inbox', parentId: ids.C })
    expect(codeOf(() => createTask(ctx, { title: 'x', section: 'inbox', parentId: ids.A1 }))).toBe(
      'invalid',
    )
    expect(codeOf(() => createTask(ctx, { title: 'x', section: 'inbox', parentId: ids.i1 }))).toBe(
      'invalid',
    )
    // An inbox task cannot be a parent.
    expect(
      codeOf(() => createTask(ctx, { title: 'x', section: 'projects', parentId: ids.a1 })),
    ).toBe('invalid')
  })

  it('created at the end of the project inbox, scheduled when asked', async () => {
    const { ctx, ids } = await setup()
    const t = createTask(ctx, {
      title: 'a3',
      section: 'inbox',
      parentId: ids.A,
      scheduledOn: '2026-11-10',
    })
    expect(outline(ctx).split('\n').slice(1, 5)).toEqual([
      '  A',
      '    > a1',
      '    > a2',
      '    > a3',
    ])
    expect(dayView(ctx, '2026-11-10').items.map((i) => [i.task.id, i.path])).toEqual([
      [t.id, ['A']],
    ])
  })
})

describe('project inbox: tree view and paths', () => {
  it('lists the inbox before the subtasks, with counts over both', async () => {
    const { ctx } = await setup()
    const a = treeView(ctx, 'recent').projects[0]!
    expect(titles(a.children)).toEqual(['a1', 'a2', 'A1', 'A2'])
    expect(a.children.map((c) => c.section)).toEqual(['inbox', 'inbox', 'projects', 'projects'])
    expect(a.totalCount).toBe(5)
  })

  it('path is the project, Inbox tasks stay "Inbox"', async () => {
    const { ctx, ids } = await setup()
    expect(pathOf(ctx, ids.a1)).toEqual(['A'])
    expect(pathOf(ctx, ids.i1)).toEqual(['Inbox'])
  })

  it('deleting or closing the project includes its inbox', async () => {
    const { ctx, ids } = await setup()
    setStatus(ctx, ids.B, 'done', { withOpenDescendants: true })
    expect(getTask(ctx, ids.b1).status).toBe('done')
    softDelete(ctx, ids.A)
    expect(codeOf(() => getTask(ctx, ids.a1))).toBe('not_found')
  })
})

describe('project inbox: moveTask', () => {
  it('moves an Inbox task into a project inbox and back', async () => {
    const { ctx, ids } = await setup()
    moveTask(ctx, ids.i1, { parentId: ids.C, section: 'inbox' })
    expect(getTask(ctx, ids.i1)).toMatchObject({ parentId: ids.C, section: 'inbox' })
    moveTask(ctx, ids.i1, { parentId: null, section: 'inbox' })
    expect(getTask(ctx, ids.i1)).toMatchObject({ parentId: null, section: 'inbox' })
  })

  it('a project with an inbox cannot go into Inbox', async () => {
    const { ctx, ids } = await setup('projects:\n  P\n    > p1\ninbox:\n  i1')
    expect(codeOf(() => moveTask(ctx, ids.P, { parentId: null, section: 'inbox' }))).toBe('invalid')
  })

  it('nesting a project keeps its inbox; a task moved out can be put back (undo)', async () => {
    const { ctx, ids } = await setup()
    indent(ctx, ids.B)
    expect(getTask(ctx, ids.b1)).toMatchObject({ parentId: ids.B, section: 'inbox' })
    // Out to Inbox and back, as undo does it: the inbox was emptied in between.
    moveTask(ctx, ids.b1, { parentId: null, section: 'inbox' })
    moveTask(ctx, ids.b1, { parentId: ids.B, section: 'inbox' })
    expect(getTask(ctx, ids.b1)).toMatchObject({ parentId: ids.B, section: 'inbox' })
    // New tasks are still only created in top-level project inboxes.
    expect(codeOf(() => createTask(ctx, { title: 'x', section: 'inbox', parentId: ids.B }))).toBe(
      'invalid',
    )
  })
})

describe('project inbox: Tab', () => {
  it('Tab does nothing; Shift+Tab makes it a top-level project after its project', async () => {
    const { ctx, ids } = await setup()
    const before = outline(ctx)
    indent(ctx, ids.a2)
    expect(outline(ctx)).toBe(before)
    outdent(ctx, ids.a1)
    expect(getTask(ctx, ids.a1)).toMatchObject({ parentId: null, section: 'projects' })
    expect(titles(treeView(ctx, 'recent').projects)).toEqual(['A', 'a1', 'B', 'C'])
  })
})

describe('project inbox: Mod+↑↓', () => {
  it('down from the end of the inbox to the top of the subtasks, and back up', async () => {
    const { ctx, ids } = await setup()
    moveDown(ctx, ids.a2)
    expect(outline(ctx).split('\n').slice(1, 6)).toEqual([
      '  A',
      '    > a1',
      '    a2',
      '    A1',
      '      A1x',
    ])
    moveUp(ctx, ids.a2)
    expect(outline(ctx)).toBe(TREE.replace('inbox:\n', 'inbox:\n'))
  })

  it('a first subtask with subtasks of its own skips the inbox', async () => {
    const { ctx, ids } = await setup()
    // A1 has a child, so it can't go into the inbox; A is the first project, so nowhere to go.
    const before = outline(ctx)
    moveUp(ctx, ids.A1)
    expect(outline(ctx)).toBe(before)
  })

  it('down from the last subtask into the next project lands at the top of its inbox', async () => {
    const { ctx, ids } = await setup()
    moveDown(ctx, ids.A2)
    expect(getTask(ctx, ids.A2)).toMatchObject({ parentId: ids.B, section: 'inbox' })
    expect(titles(treeView(ctx, 'recent').projects[1]!.children)).toEqual(['A2', 'b1', 'B1'])
  })

  it('up from the top of an inbox lands at the end of the previous project', async () => {
    const { ctx, ids } = await setup()
    moveUp(ctx, ids.b1)
    expect(getTask(ctx, ids.b1)).toMatchObject({ parentId: ids.A, section: 'projects' })
    expect(titles(treeView(ctx, 'recent').projects[0]!.children).at(-1)).toBe('b1')
  })

  it('into a project with only an inbox, from below and above', async () => {
    const { ctx, ids } = await setup('projects:\n  P\n    > p1\n  Q\n    q1')
    // Up: Q's empty inbox, then P's tasks, then P's inbox.
    moveUp(ctx, ids.q1)
    expect(getTask(ctx, ids.q1)).toMatchObject({ parentId: ids.Q, section: 'inbox' })
    moveUp(ctx, ids.q1)
    expect(getTask(ctx, ids.q1)).toMatchObject({ parentId: ids.P, section: 'projects' })
    moveUp(ctx, ids.q1)
    expect(getTask(ctx, ids.q1)).toMatchObject({ parentId: ids.P, section: 'inbox' })
    expect(outline(ctx)).toBe('projects:\n  P\n    > p1\n    > q1\n  Q\ninbox:')
    // Down retraces it: P's tasks, Q's inbox, Q's tasks.
    moveDown(ctx, ids.q1)
    expect(getTask(ctx, ids.q1)).toMatchObject({ parentId: ids.P, section: 'projects' })
    moveDown(ctx, ids.q1)
    expect(getTask(ctx, ids.q1)).toMatchObject({ parentId: ids.Q, section: 'inbox' })
    moveDown(ctx, ids.q1)
    expect(getTask(ctx, ids.q1)).toMatchObject({ parentId: ids.Q, section: 'projects' })
  })

  it('up from a first subtask with an empty inbox enters the inbox, then the previous project', async () => {
    const { ctx, ids } = await setup('projects:\n  A\n    a1\n  B\n    b1\n    b2')
    moveUp(ctx, ids.a1)
    expect(getTask(ctx, ids.a1)).toMatchObject({ parentId: ids.A, section: 'inbox' })
    moveUp(ctx, ids.a1)
    expect(getTask(ctx, ids.a1)).toMatchObject({ parentId: null, section: 'inbox' })
    moveUp(ctx, ids.b1)
    expect(getTask(ctx, ids.b1)).toMatchObject({ parentId: ids.B, section: 'inbox' })
    moveUp(ctx, ids.b1)
    expect(getTask(ctx, ids.b1)).toMatchObject({ parentId: ids.A, section: 'projects' })
  })

  it('down into a project with an empty inbox enters the inbox, then the subtasks', async () => {
    const { ctx, ids } = await setup('projects:\n  A\n    a1\n  B\n    b1')
    moveDown(ctx, ids.a1)
    expect(getTask(ctx, ids.a1)).toMatchObject({ parentId: ids.B, section: 'inbox' })
    moveDown(ctx, ids.a1)
    expect(getTask(ctx, ids.a1)).toMatchObject({ parentId: ids.B, section: 'projects' })
    expect(outline(ctx)).toBe('projects:\n  A\n  B\n    a1\n    b1\ninbox:')
  })

  it('a task with subtasks skips project inboxes in both directions', async () => {
    const { ctx, ids } = await setup('projects:\n  A\n    a1\n      a1x\n  B\n    b1\n      b1x')
    moveDown(ctx, ids.a1)
    expect(getTask(ctx, ids.a1)).toMatchObject({ parentId: ids.B, section: 'projects' })
    moveUp(ctx, ids.a1)
    expect(getTask(ctx, ids.a1)).toMatchObject({ parentId: ids.A, section: 'projects' })
    moveUp(ctx, ids.b1)
    expect(getTask(ctx, ids.b1)).toMatchObject({ parentId: ids.A, section: 'projects' })
  })

  it('Tab on a project below a project with only an inbox lands in its tasks', async () => {
    const { ctx, ids } = await setup('projects:\n  P\n    > p1\n  Q')
    ctx.db.run('UPDATE tasks SET collapsed = 1 WHERE id = ?', ids.P)
    indent(ctx, ids.Q)
    expect(getTask(ctx, ids.Q)).toMatchObject({ parentId: ids.P, section: 'projects' })
    expect(getTask(ctx, ids.P).collapsed).toBe(false)
  })

  it('up from the top of the first project inbox goes to the end of Inbox', async () => {
    const { ctx, ids } = await setup()
    moveUp(ctx, ids.a1)
    expect(getTask(ctx, ids.a1)).toMatchObject({ parentId: null, section: 'inbox' })
    expect(outline(ctx).split('\n').slice(-3)).toEqual(['  i1', '  i2', '  a1'])
  })

  it("a nested project's carried-over inbox takes no new tasks from Mod+↑↓", async () => {
    const { ctx, ids } = await setup('projects:\n  P\n    p1\n  Q\n    > q0\n    q1\n    q2')
    indent(ctx, ids.Q) // Q, with its inbox, is now under P, after p1
    // Up from Q's first subtask: past the inbox, to the end of p1.
    moveUp(ctx, ids.q1)
    expect(getTask(ctx, ids.q1)).toMatchObject({ parentId: ids.p1, section: 'projects' })
    // Down again: Q's first subtask, not the top of its inbox.
    moveDown(ctx, ids.q1)
    expect(getTask(ctx, ids.q1)).toMatchObject({ parentId: ids.Q, section: 'projects' })
    expect(getTask(ctx, ids.q0)).toMatchObject({ parentId: ids.Q, section: 'inbox' })
  })

  it('a childless project with an inbox does not move up into Inbox', async () => {
    const { ctx, ids } = await setup('projects:\n  P\n    > p1\ninbox:\n  i1')
    const before = outline(ctx)
    moveUp(ctx, ids.P)
    expect(outline(ctx)).toBe(before)
  })
})
