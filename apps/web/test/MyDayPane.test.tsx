// @vitest-environment happy-dom
import type { DayItem, DayView, Mark, Task } from '@daybreak/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/client'
import { queue, useDrainInvalidation } from '../src/api/hooks'
import { IS_MAC } from '../src/keyboard/platform'
import { useKeyboard } from '../src/keyboard/useKeyboard'
import { MyDayPane } from '../src/myday/MyDayPane'
import { ConfirmLive } from '../src/shell/ConfirmNote'
import { toast } from '../src/shell/toastStore'
import { resetPendingIds } from '../src/tree/optimistic'
import { TreePane } from '../src/tree/TreePane'
import { useUi } from '../src/ui/store'
import { type FakeApi, node } from './helpers'

const shared = vi.hoisted(() => ({ fake: null as FakeApi | null }))
vi.mock('../src/api/client', async (importOriginal) => {
  const { createFakeApi } = await import('./helpers')
  shared.fake = createFakeApi()
  return { ...(await importOriginal<typeof import('../src/api/client')>()), api: shared.fake.api }
})
const fake = () => shared.fake!

const TODAY = '2026-11-09'

function item(
  id: string,
  over: Partial<Task> = {},
  path: string[] = ['Inbox'],
  mark: Mark | null = null,
): DayItem {
  const {
    children: _c,
    mark: _m,
    doneCount: _d,
    totalCount: _t,
    ...task
  } = node(id, [], { scheduledOn: TODAY, title: `Title ${id}`, ...over })
  return { task: task as Task, path, mark, doneCount: 0, totalCount: 0 }
}

let items: DayItem[]
/** While set, PATCHes wait for it, so a test can look at the screen before the server answers. */
/** Also mount the tree, listing every day item in Inbox. */
let withTree = false
let projects: ReturnType<typeof node>[] = []
let gate: Promise<void> | null = null
// The counts as core gives them: cancelled items are left out of both.
const day = (): DayView => ({
  date: TODAY,
  items,
  doneCount: items.filter((i) => i.task.status === 'done').length,
  totalCount: items.filter((i) => i.task.status !== 'cancelled').length,
})

function Harness() {
  useDrainInvalidation()
  useKeyboard()
  const detailId = useUi((s) => s.detailId)
  return (
    <>
      {detailId === null && <MyDayPane />}
      {withTree && <TreePane />}
      <ConfirmLive />
    </>
  )
}

const ui = () => useUi.getState()
const writes = () => fake().calls.filter((c) => c[0] !== 'GET')
const MOD = IS_MAC ? { altKey: true } : { ctrlKey: true }
const addField = () => screen.getByRole('combobox', { name: 'Add to My Day' }) as HTMLInputElement

async function press(key: string, init: KeyboardEventInit = {}) {
  await act(async () => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init })
  })
}
async function flush() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  })
}

async function start(rows: DayItem[], selected: string | null = null) {
  items = rows
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  )
  await screen.findByText('Monday 9 November')
  if (rows.length > 0) await within(screen.getByRole('list')).findByText(rows[0]!.task.title)
  else await screen.findByText(/Drag tasks in/)
  act(() => ui().set({ pane: 'day', daySel: selected }))
  return client
}

beforeEach(() => {
  gate = null
  withTree = false
  projects = []
  resetPendingIds()
  fake().calls.length = 0
  fake().reply = async (method, path, body) => {
    if (method === 'GET' && path === '/api/status')
      return { today: TODAY, needsReview: false, dayStartsAt: '04:00' }
    if (method === 'GET' && path.startsWith('/api/day/')) return day()
    if (method === 'GET' && path.startsWith('/api/tree')) {
      const inbox = withTree
        ? items.map((i) => node(i.task.id, [], { ...i.task, section: 'inbox' }))
        : []
      return { today: TODAY, inbox, projects, hiddenCompletedCount: 0 }
    }
    if (method === 'POST' && path === '/api/tasks') {
      if (gate) await gate
      const task = item(`new${items.length}`, {
        title: (body as { title: string }).title,
        section: 'inbox',
      })
      items = [...items, task]
      return task.task
    }
    if (method === 'PATCH' && gate) await gate
    if (method === 'PATCH' && typeof body === 'object' && body !== null && 'status' in body)
      return { changedIds: [path.split('/').at(-1)] }
    return {}
  }
  useUi.getState().set({
    pane: 'tree',
    treeSel: null,
    daySel: null,
    editing: null,
    draft: null,
    confirm: null,
    projectAction: null,
    detailId: null,
    reviewOpen: false,
    picker: null,
    dragging: false,
    dayAdding: false,
    showCompleted: false,
    clearedTree: new Map(),
    clearedDay: null,
  })
  toast.dismiss()
})
afterEach(async () => {
  await act(async () => {
    await queue.idle()
  })
  cleanup()
})

describe('header', () => {
  it('opens the clicked task link from either pane without changing selection or editing', async () => {
    withTree = true
    await start(
      [
        item('a'),
        item('b', { link: 'https://example.com/?a=1&b=2' }),
        item('empty', { link: '   ' }),
      ],
      'a',
    )
    const tree = within(screen.getByRole('region', { name: 'Task tree' }))
    await tree.findByText('Title b')
    act(() => ui().set({ treeSel: 'a' }))
    for (const pane of [within(screen.getByRole('region', { name: 'My Day' })), tree]) {
      const button = pane.getByRole('button', { name: 'Open link' })
      expect(button.getAttribute('title')).toBe('https://example.com/?a=1&b=2')
      fireEvent.pointerDown(button)
      fireEvent.click(button, { detail: 1 })
      fireEvent.click(button, { detail: 2 })
      fireEvent.doubleClick(button)
      await flush()
      expect(ui().pane).toBe('day')
      expect(ui().daySel).toBe('a')
      expect(ui().treeSel).toBe('a')
      expect(ui().editing).toBeNull()
      expect(ui().dragging).toBe(false)
    }
    expect(writes()).toEqual([
      ['POST', '/api/tasks/b/open-link', undefined],
      ['POST', '/api/tasks/b/open-link', undefined],
    ])
  })

  it('reports a failed link opening through the existing error toast', async () => {
    await start([item('a', { link: 'C:\\missing' })])
    const reply = fake().reply
    fake().reply = async (method, path, body) => {
      if (path === '/api/tasks/a/open-link')
        throw new ApiError(400, 'invalid', 'Could not open link')
      return reply(method, path, body)
    }
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Open link' }))
      await flush()
      expect(toast.current()?.message).toBe('Could not open link')
    } finally {
      error.mockRestore()
    }
  })

  it('shows "2 of 5 done" with cancelled excluded, and the date', async () => {
    await start([
      item('a', { status: 'done' }),
      item('b', { status: 'done' }),
      item('c'),
      item('d'),
      item('e'),
      item('f', { status: 'cancelled' }),
    ])
    expect(screen.getByText('2 of 5 done')).toBeTruthy()
    expect(screen.getByText('Monday 9 November')).toBeTruthy()
    const bar = screen.getByRole('progressbar')
    expect(bar.getAttribute('aria-valuenow')).toBe('2')
    expect(bar.getAttribute('aria-valuemax')).toBe('5')
  })

  it('clears finished rows independently without changing progress or writing tasks', async () => {
    withTree = true
    await start([item('a', { status: 'done' }), item('b', { status: 'cancelled' }), item('c')], 'a')
    const myDay = within(screen.getByRole('region', { name: 'My Day' }))
    const tree = within(screen.getByRole('region', { name: 'Task tree' }))
    await tree.findByText('Title a')

    fireEvent.click(myDay.getByRole('button', { name: 'Clear finished' }))
    expect(myDay.queryByText('Title a')).toBeNull()
    expect(myDay.queryByText('Title b')).toBeNull()
    expect(myDay.getByText('Title c')).toBeTruthy()
    expect(myDay.getByText('1 of 2 done')).toBeTruthy()
    expect(tree.getByText('Title a')).toBeTruthy()
    expect(tree.getByText('Title b')).toBeTruthy()

    await press('Home')
    expect(ui().daySel).toBe('c')

    fireEvent.click(tree.getByRole('button', { name: 'Clear finished' }))
    expect(tree.queryByText('Title a')).toBeNull()
    expect(tree.queryByText('Title b')).toBeNull()
    expect(tree.getByText('Title c')).toBeTruthy()
    expect(writes()).toEqual([])

    fireEvent.click(tree.getByRole('button', { name: 'Show completed (2)' }))
    expect(await tree.findByText('Title a')).toBeTruthy()
    expect(tree.getByText('Title b')).toBeTruthy()
    expect(myDay.queryByText('Title a')).toBeNull()
  })

  it('keeps finished tree parents with open descendants and leaves My Day alone', async () => {
    withTree = true
    projects = [
      node('parent', [node('child'), node('finished', [], { status: 'done' })], {
        status: 'done',
      }),
    ]
    await start([item('a', { status: 'done' })])
    const tree = within(screen.getByRole('region', { name: 'Task tree' }))
    await tree.findByText('finished')

    fireEvent.click(tree.getByRole('button', { name: 'Clear finished' }))
    expect(tree.queryByText('finished')).toBeNull()
    expect(tree.getByText('parent')).toBeTruthy()
    expect(tree.getByText('child')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'My Day' })).getByText('Title a')).toBeTruthy()
  })

  it('moves past cleared items when reordering My Day by keyboard', async () => {
    await start([item('a'), item('b', { status: 'done' }), item('c')], 'c')
    fireEvent.click(screen.getByRole('button', { name: 'Clear finished' }))

    await press('ArrowUp', MOD)
    await flush()

    expect(writes()).toContainEqual([
      'POST',
      '/api/tasks/c/schedule',
      { date: TODAY, beforeId: 'a' },
    ])
  })

  it('keeps new completions visible after clearing', async () => {
    withTree = true
    const client = await start([item('a', { status: 'done' }), item('b')])
    const myDay = within(screen.getByRole('region', { name: 'My Day' }))
    const tree = within(screen.getByRole('region', { name: 'Task tree' }))
    await tree.findByText('Title a')
    fireEvent.click(myDay.getByRole('button', { name: 'Clear finished' }))
    fireEvent.click(tree.getByRole('button', { name: 'Clear finished' }))

    items = [items[0]!, item('b', { status: 'done' })]
    await act(() => client.invalidateQueries())

    expect(await myDay.findByText('2 of 2 done')).toBeTruthy()
    const dayButton = myDay.getByRole<HTMLButtonElement>('button', { name: 'Clear finished' })
    const treeButton = tree.getByRole<HTMLButtonElement>('button', { name: 'Clear finished' })
    await waitFor(() => expect(treeButton.disabled).toBe(false))
    expect(dayButton.disabled).toBe(false)
    expect(myDay.getByText('Title b')).toBeTruthy()
    expect(tree.getByText('Title b')).toBeTruthy()
  })
})

describe('rows', () => {
  it('shows the empty state copy', async () => {
    await start([])
    expect(
      screen.getByText('Drag tasks in from the tree, or press T on a selected task'),
    ).toBeTruthy()
  })

  it('hides the empty state when there are items', async () => {
    await start([item('a')])
    expect(screen.queryByText(/Drag tasks in from the tree/)).toBeNull()
  })

  it('shows the path above the title: Inbox, or ancestors joined with " › "', async () => {
    await start([item('a', {}, ['Inbox']), item('b', {}, ['Roadmap', 'Milestone 2'])])
    expect(screen.getByText('Inbox')).toBeTruthy()
    expect(screen.getByText('Roadmap › Milestone 2')).toBeTruthy()
  })

  it('a Doing row has the doing class', async () => {
    await start([item('a', {}, ['Inbox'], 'doing'), item('b')])
    const rows = screen.getAllByRole('listitem')
    expect(rows[0]!.className).toContain('row--doing')
    expect(rows[1]!.className).not.toContain('row--doing')
  })

  it('the Start action is offered on open rows only', async () => {
    await start([item('a'), item('b', { status: 'done' })])
    const [a, b] = screen.getAllByRole('listitem')
    expect(within(a!).getByRole('button', { name: /Start/ })).toBeTruthy()
    expect(within(b!).queryByRole('button', { name: /Start/ })).toBeNull()
  })

  it('clicking a row selects it and makes My Day the active pane', async () => {
    await start([item('a'), item('b')])
    act(() => ui().set({ pane: 'tree' }))
    fireEvent.click(screen.getByText('Title b'))
    expect(ui()).toMatchObject({ pane: 'day', daySel: 'b' })
    expect(screen.getAllByRole('listitem')[1]!.className).toContain('row--selected')
  })
})

describe('keys in the day pane', () => {
  it('Mod+ArrowUp on the second item posts schedule with beforeId of the first', async () => {
    await start([item('a'), item('b')], 'b')
    await press('ArrowUp', MOD)
    await flush()
    expect(writes()).toContainEqual([
      'POST',
      '/api/tasks/b/schedule',
      { date: TODAY, beforeId: 'a' },
    ])
  })

  it('ArrowDown moves the selection', async () => {
    await start([item('a'), item('b')], 'a')
    await press('ArrowDown')
    expect(ui().daySel).toBe('b')
  })

  it('Space on the selected row sends done', async () => {
    await start([item('a', { section: 'inbox' })], 'a')
    await press(' ')
    await flush()
    expect(writes()).toContainEqual(['PATCH', '/api/tasks/a', { status: 'done' }])
  })

  it('Space on a project in My Day requests confirmation without writing', async () => {
    await start([item('a')], 'a')
    await press(' ')
    await flush()
    expect(writes()).toEqual([])
    expect(ui().projectAction).toEqual({ taskId: 'a', action: 'finish' })
  })

  it('clicking the checkbox runs the same command, so a parent asks for a second press', async () => {
    fake().reply = async (method, path, body) => {
      if (method === 'GET' && path === '/api/status')
        return { today: TODAY, needsReview: false, dayStartsAt: '04:00' }
      if (method === 'GET' && path.startsWith('/api/day/')) return day()
      if (method === 'GET')
        return { today: TODAY, inbox: [], projects: [], hiddenCompletedCount: 0 }
      const b = body as { withOpenDescendants?: boolean } | undefined
      if (method === 'PATCH' && !b?.withOpenDescendants)
        throw new ApiError(409, 'needs_confirmation', 'x', { openCount: 2 })
      return { changedIds: ['a'] }
    }
    await start([item('a', { parentId: 'p' })])
    const box = screen.getByRole('button', { name: 'Tick off' })
    fireEvent.click(box)
    await flush()
    expect(ui().confirm).toMatchObject({ id: 'a', openCount: 2 })
    expect(document.querySelector('#confirm-note')?.textContent).toBe(
      '2 open subtasks. Press Space again to close them all.',
    )
    fireEvent.click(box)
    await flush()
    expect(writes().at(-1)).toEqual([
      'PATCH',
      '/api/tasks/a',
      { status: 'done', withOpenDescendants: true },
    ])
  })

  it('clicking Start marks the row Doing', async () => {
    await start([item('a')])
    fireEvent.click(screen.getByRole('button', { name: /Start/ }))
    await flush()
    expect(writes()).toContainEqual(['POST', '/api/tasks/a/mark', { mark: 'doing' }])
  })

  it('B takes the row off today', async () => {
    await start([item('a'), item('b')], 'a')
    await press('b')
    await flush()
    expect(writes()).toContainEqual(['POST', '/api/tasks/a/schedule', { date: null }])
    expect(ui().daySel).toBe('b')
  })
})

describe('add field', () => {
  it('returning to the window focuses capture without changing either selection', async () => {
    await start([item('a')], 'a')
    act(() => ui().set({ pane: 'tree', treeSel: 'a' }))
    expect(document.activeElement).not.toBe(addField())
    fireEvent.focus(window)
    await waitFor(() => expect(document.activeElement).toBe(addField()))
    expect(ui()).toMatchObject({ pane: 'day', treeSel: 'a', daySel: 'a' })
    expect(writes()).toEqual([])
  })

  it('returning preserves an unfinished capture and its caret', async () => {
    await start([])
    const input = addField()
    act(() => input.focus())
    fireEvent.change(input, { target: { value: 'Finish the draft' } })
    input.setSelectionRange(6, 6)
    fireEvent.blur(window)
    fireEvent.focus(window)
    await flush()
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('Finish the draft')
    expect(input.selectionStart).toBe(6)
  })

  it.each([
    { editing: { id: 'a', initial: 'Title a', text: 'Updated title' } },
    { draft: { section: 'inbox' as const, parentId: null } },
    { detailId: 'a' },
    { reviewOpen: true },
    { picker: { taskId: 'a', allowNoDay: true } },
    { dragging: true },
    { confirm: { id: 'a', status: 'done' as const, openCount: 2, until: 0 } },
    { projectAction: { taskId: 'a', action: 'delete' as const } },
  ])('returning does not interrupt an active interaction: %j', async (state) => {
    await start([item('a')])
    const interaction =
      state.confirm !== undefined
        ? { ...state, confirm: { ...state.confirm, until: Date.now() + 4000 } }
        : state
    act(() => ui().set(interaction))
    fireEvent.focus(window)
    await flush()
    expect(document.activeElement).not.toBe(
      screen.queryByRole('combobox', { name: 'Add to My Day' }),
    )
    expect(ui()).toMatchObject(interaction)
  })

  it('returning leaves another focused text field alone', async () => {
    await start([item('a')])
    const other = document.createElement('textarea')
    document.body.append(other)
    try {
      other.focus()
      fireEvent.focus(window)
      await flush()
      expect(document.activeElement).toBe(other)
    } finally {
      other.remove()
    }
  })

  it('a click that activates the window keeps its task selection instead of focusing capture', async () => {
    await start([item('a'), item('b')], 'a')
    const row = screen.getByText('Title b')
    fireEvent.pointerDown(row)
    fireEvent.focus(window)
    fireEvent.click(row)
    await flush()
    expect(document.activeElement).not.toBe(addField())
    expect(ui().daySel).toBe('b')
  })

  it.each([
    'pointerdown',
    'keydown',
    'blur',
  ])('%s while the return status is loading cancels automatic capture', async (event) => {
    await start([item('a'), item('b')], 'a')
    const reply = fake().reply
    let finish = () => {}
    const pending = new Promise<void>((resolve) => {
      finish = resolve
    })
    fake().reply = async (method, path, body) => {
      if (path === '/api/status') await pending
      return reply(method, path, body)
    }
    const statusCalls = fake().calls.filter(([, path]) => path === '/api/status').length
    fireEvent.focus(window)
    await waitFor(() =>
      expect(fake().calls.filter(([, path]) => path === '/api/status').length).toBe(
        statusCalls + 1,
      ),
    )
    if (event === 'pointerdown') {
      fireEvent.pointerDown(screen.getByText('Title b'))
      fireEvent.click(screen.getByText('Title b'))
    } else if (event === 'keydown') {
      await press('ArrowDown')
    } else {
      fireEvent.blur(window)
    }
    finish()
    await flush()
    expect(document.activeElement).not.toBe(addField())
    if (event !== 'blur') expect(ui().daySel).toBe('b')
  })

  it('checks the current day before capture and gives a due review precedence', async () => {
    await start([item('a')])
    const reply = fake().reply
    fake().reply = (method, path, body) =>
      path === '/api/status'
        ? { today: '2026-11-10', needsReview: true, dayStartsAt: '04:00' }
        : reply(method, path, body)
    fireEvent.focus(window)
    await waitFor(() => expect(screen.getByText('Tuesday 10 November')).toBeTruthy())
    expect(document.activeElement).not.toBe(addField())
  })

  it('Enter adds to Inbox for today, then S starts the new row rather than the old selection', async () => {
    await start([item('a')], 'a')
    const input = addField()
    input.focus()
    fireEvent.change(input, { target: { value: 'Order a spare SMA torque wrench' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    await flush()
    expect(writes()).toEqual([
      [
        'POST',
        '/api/tasks',
        { title: 'Order a spare SMA torque wrench', section: 'inbox', scheduledOn: TODAY },
      ],
    ])
    expect(addField().value).toBe('')
    await waitFor(() =>
      expect(
        screen.getByText('Order a spare SMA torque wrench').closest('[aria-current=true]'),
      ).not.toBeNull(),
    )
    await press('s')
    expect(writes().at(-1)).toEqual(['POST', '/api/tasks/new1/mark', { mark: 'doing' }])
  })

  it('@ lists projects; Enter picks one, strips the @ text, and files the task in its inbox', async () => {
    projects = [node('fr3', [], { title: 'Fridge 3' }), node('twpa', [], { title: 'TWPA' })]
    await start([item('a')], 'a')
    const input = addField()
    input.focus()
    // Wait for the tree, which lists the projects.
    await flush()
    const type = (value: string) =>
      fireEvent.change(input, { target: { value, selectionStart: value.length } })
    type('Message X @fr')
    const list = await screen.findByRole('listbox', { name: 'Projects' })
    expect(
      within(list)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Fridge 3'])
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input.value).toBe('Message X ')
    expect(screen.getByText('Fridge 3')).toBeTruthy()
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    await flush()
    expect(writes()).toEqual([
      [
        'POST',
        '/api/tasks',
        { title: 'Message X', section: 'inbox', parentId: 'fr3', scheduledOn: TODAY },
      ],
    ])
    // The chip goes with the add: the next task goes to Inbox again.
    expect(screen.queryByText('Fridge 3')).toBeNull()
  })

  it('files the new task before the first task of the target inbox, so it lands on top', async () => {
    withTree = true
    projects = [
      node('fr3', [node('old', [], { section: 'inbox', parentId: 'fr3' })], { title: 'Fridge 3' }),
    ]
    await start([item('a')], 'a')
    const input = addField()
    input.focus()
    await flush()
    await screen.findAllByText('Title a')
    fireEvent.change(input, { target: { value: 'Plain', selectionStart: 5 } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    await flush()
    fireEvent.change(input, { target: { value: 'Filed @fr', selectionStart: 9 } })
    await screen.findByRole('listbox', { name: 'Projects' })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    await flush()
    expect(writes()).toEqual([
      [
        'POST',
        '/api/tasks',
        { title: 'Plain', section: 'inbox', beforeId: 'a', scheduledOn: TODAY },
      ],
      [
        'POST',
        '/api/tasks',
        { title: 'Filed', section: 'inbox', parentId: 'fr3', beforeId: 'old', scheduledOn: TODAY },
      ],
    ])
  })

  it('Esc closes the @ list and keeps the text; Backspace at the start drops a picked project', async () => {
    projects = [node('fr3', [], { title: 'Fridge 3' })]
    await start([item('a')], 'a')
    const input = addField()
    input.focus()
    await flush()
    fireEvent.change(input, { target: { value: '@f', selectionStart: 2 } })
    await screen.findByRole('listbox', { name: 'Projects' })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input.value).toBe('@f')
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: 'x @f', selectionStart: 4 } })
    await screen.findByRole('listbox', { name: 'Projects' })
    fireEvent.keyDown(input, { key: 'Tab' })
    expect(input.value).toBe('x ')
    input.setSelectionRange(0, 0)
    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(screen.queryByText('Fridge 3')).toBeNull()
  })

  it.each([
    false,
    true,
  ])('N from Tasks opens the My Day field (detail open: %s)', async (detailOpen) => {
    withTree = true
    await start([item('a')])
    act(() => ui().set({ pane: 'tree', treeSel: 'a', detailId: detailOpen ? 'a' : null }))
    await press('n')
    expect(document.activeElement).toBe(addField())
    expect(ui()).toMatchObject({ pane: 'day', treeSel: 'a', draft: null })
    expect(writes()).toEqual([])
  })

  it('a slow add does not take the selection back after leaving the field', async () => {
    await start([item('a'), item('b')], 'a')
    let finish = () => {}
    gate = new Promise<void>((resolve) => {
      finish = resolve
    })
    try {
      await press('n')
      fireEvent.change(addField(), { target: { value: 'New task for today' } })
      await press('Enter')
      await press('Escape')
      await press('ArrowDown')
    } finally {
      finish()
    }
    await screen.findByText('New task for today')
    expect(ui().daySel).toBe('b')
  })

  it('an empty or blank title does nothing', async () => {
    await start([item('a')])
    const input = addField()
    fireEvent.change(input, { target: { value: '   ' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    await flush()
    expect(writes()).toEqual([])
  })

  it('N in the day pane focuses it, and Esc blurs it back to navigate mode', async () => {
    await start([item('a'), item('b')], 'a')
    await press('n')
    expect(document.activeElement).toBe(addField())
    await act(async () => {
      fireEvent.keyDown(addField(), { key: 'Escape' })
    })
    expect(document.activeElement).not.toBe(addField())
    expect(ui().pane).toBe('day')
    await press('ArrowDown')
    expect(ui().daySel).toBe('b')
  })

  it('a refused add shows the toast and puts the title back for a retry', async () => {
    fake().reply = async (method, path) => {
      if (method === 'POST' && path === '/api/tasks') throw new ApiError(400, 'invalid', 'nope')
      if (method === 'GET' && path === '/api/status')
        return { today: TODAY, needsReview: false, dayStartsAt: '04:00' }
      if (method === 'GET' && path.startsWith('/api/day/')) return day()
      if (method === 'GET')
        return { today: TODAY, inbox: [], projects: [], hiddenCompletedCount: 0 }
      return {}
    }
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await start([item('a')])
    const input = addField()
    input.focus()
    fireEvent.change(input, { target: { value: 'Order a spare SMA torque wrench' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    await flush()
    expect(toast.current()?.message).toBe("Couldn't save 'Order a spare SMA torque wrench'")
    expect(addField().value).toBe('Order a spare SMA torque wrench')
    err.mockRestore()
  })

  it('a refused add does not overwrite what was typed since', async () => {
    fake().reply = async (method, path) => {
      if (method === 'POST' && path === '/api/tasks') throw new ApiError(400, 'invalid', 'nope')
      if (method === 'GET' && path === '/api/status')
        return { today: TODAY, needsReview: false, dayStartsAt: '04:00' }
      if (method === 'GET' && path.startsWith('/api/day/')) return day()
      if (method === 'GET')
        return { today: TODAY, inbox: [], projects: [], hiddenCompletedCount: 0 }
      return {}
    }
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await start([item('a')])
    const input = addField()
    input.focus()
    fireEvent.change(input, { target: { value: 'first' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.change(input, { target: { value: 'second' } })
    await flush()
    expect(addField().value).toBe('second')
    err.mockRestore()
  })

  it('a refused filed add puts back its title and project only into an empty, unfiled field', async () => {
    let refuse = true
    fake().reply = async (method, path) => {
      if (method === 'POST' && path === '/api/tasks' && refuse)
        throw new ApiError(400, 'invalid', 'nope')
      if (method === 'GET' && path === '/api/status')
        return { today: TODAY, needsReview: false, dayStartsAt: '04:00' }
      if (method === 'GET' && path.startsWith('/api/day/')) return day()
      if (method === 'GET')
        return {
          today: TODAY,
          inbox: [],
          projects: [node('fr3', [], { title: 'Fridge 3' })],
          hiddenCompletedCount: 0,
        }
      return {}
    }
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await start([item('a')])
    const input = addField()
    input.focus()
    await flush()
    const file = async (title: string) => {
      fireEvent.change(input, {
        target: { value: `${title} @fr`, selectionStart: title.length + 4 },
      })
      await screen.findByRole('listbox', { name: 'Projects' })
      fireEvent.keyDown(input, { key: 'Enter' }) // pick
      fireEvent.keyDown(input, { key: 'Enter' }) // add
    }
    // Typed on before the refusal arrives: neither the title nor the project comes back.
    await file('first')
    fireEvent.change(input, { target: { value: 'second' } })
    await flush()
    expect(addField().value).toBe('second')
    expect(screen.queryByText('Fridge 3')).toBeNull()
    // Left empty: both come back, so Enter retries it in the same place.
    fireEvent.change(input, { target: { value: '' } })
    await file('third')
    await flush()
    expect(addField().value).toBe('third')
    expect(screen.getByText('Fridge 3')).toBeTruthy()
    refuse = false
    err.mockRestore()
  })

  it('fast repeated adds are posted in the order typed', async () => {
    await start([item('a')])
    const input = addField()
    input.focus()
    for (const title of ['one', 'two', 'three']) {
      fireEvent.change(input, { target: { value: title } })
      fireEvent.keyDown(input, { key: 'Enter' })
    }
    await flush()
    expect(writes().map((c) => (c[2] as { title: string }).title)).toEqual(['one', 'two', 'three'])
  })

  it('typing letters in it never runs commands', async () => {
    await start([item('a')], 'a')
    await press('n')
    await press('b')
    await press(' ')
    expect(writes()).toEqual([])
  })
})

describe('inline title edit', () => {
  const editor = () => screen.getByRole('combobox', { name: 'Task title' }) as HTMLInputElement
  const type = (text: string) =>
    act(async () => {
      fireEvent.change(editor(), { target: { value: text } })
    })

  it.each([
    'Enter',
    'Tab',
    'click',
  ])('%s picks a project for an existing task without recreating or rescheduling it', async (pick) => {
    projects = [node('fr3', [], { title: 'Fridge 3' })]
    await start([item('a', { notes: 'Keep these notes' }), item('b')], 'a')
    await press('Enter')
    fireEvent.change(editor(), { target: { value: 'Title a @fr', selectionStart: 11 } })
    const option = await screen.findByRole('option', { name: 'Fridge 3' })
    if (pick === 'click') fireEvent.click(option)
    else await press(pick)
    await flush()

    expect(editor().value).toBe('Title a')
    expect(ui().editing?.id).toBe('a')
    expect(ui().daySel).toBe('a')
    expect(writes()).toEqual([['POST', '/api/tasks/a/move', { parentId: 'fr3', section: 'inbox' }]])
    await press('Escape')
    await flush()
    expect(writes()).toHaveLength(1)
  })

  it('Esc dismisses project suggestions before leaving the existing title editor', async () => {
    projects = [node('fr3', [], { title: 'Fridge 3' })]
    await start([item('a')], 'a')
    await press('Enter')
    fireEvent.change(editor(), { target: { value: 'Title a @fr', selectionStart: 11 } })
    await screen.findByRole('listbox', { name: 'Projects' })
    await press('Escape')
    expect(screen.queryByRole('listbox', { name: 'Projects' })).toBeNull()
    expect(editor().value).toBe('Title a @fr')
    expect(writes()).toEqual([])
    await press('Escape')
    await flush()
    expect(writes()).toEqual([['PATCH', '/api/tasks/a', { title: 'Title a @fr' }]])
  })

  it('reassigns an existing project task, updates its path and can undo the move', async () => {
    const original = item('a', { parentId: 'old', dayPosition: 'a0', notes: 'Keep me' }, ['Old'])
    projects = [
      node('old', [node('a', [], original.task)], { title: 'Old' }),
      node('fr3', [], { title: 'Fridge 3' }),
    ]
    const reply = fake().reply
    fake().reply = async (method, path, body) => {
      if (method === 'POST' && path === '/api/tasks/a/move') {
        const { parentId, section } = body as Pick<Task, 'parentId' | 'section'>
        items = items.map((i) =>
          i.task.id === 'a'
            ? {
                ...i,
                task: { ...i.task, parentId, section },
                path: [parentId === 'fr3' ? 'Fridge 3' : 'Old'],
              }
            : i,
        )
        return items[0]!.task
      }
      return reply(method, path, body)
    }
    await start([original, item('b')], 'a')
    await press('Enter')
    fireEvent.change(editor(), { target: { value: 'Title a @', selectionStart: 9 } })
    await screen.findByRole('option', { name: 'Old' })
    await press('ArrowDown')
    expect(screen.getByRole('option', { name: 'Fridge 3' }).getAttribute('aria-selected')).toBe(
      'true',
    )
    await press('Enter')
    await flush()
    expect(screen.getByText('Fridge 3', { selector: '.dayrow__path' })).toBeTruthy()
    expect(items.map((i) => i.task.id)).toEqual(['a', 'b'])
    expect(items[0]!.task).toEqual({ ...original.task, parentId: 'fr3', section: 'inbox' })
    await press('Escape')
    await press('z')
    await flush()
    expect(writes()).toEqual([
      ['POST', '/api/tasks/a/move', { parentId: 'fr3', section: 'inbox' }],
      ['POST', '/api/tasks/a/move', { parentId: 'old', section: 'projects' }],
    ])
    expect(screen.getByText('Old', { selector: '.dayrow__path' })).toBeTruthy()
  })

  it('reports a refused inbox move for a task with subtasks', async () => {
    projects = [node('fr3', [], { title: 'Fridge 3' })]
    const reply = fake().reply
    fake().reply = async (method, path, body) => {
      if (method === 'POST' && path === '/api/tasks/a/move')
        throw new ApiError(400, 'invalid', 'Inbox only takes tasks without subtasks')
      return reply(method, path, body)
    }
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await start([{ ...item('a'), totalCount: 1 }], 'a')
      await press('Enter')
      fireEvent.change(editor(), { target: { value: 'Title a @fr', selectionStart: 11 } })
      await screen.findByRole('option', { name: 'Fridge 3' })
      await press('Enter')
      await flush()
      expect(toast.current()?.message).toBe('Inbox only takes tasks without subtasks')
      expect(editor().value).toBe('Title a')
      expect(screen.getByText('Inbox', { selector: '.dayrow__path' })).toBeTruthy()
    } finally {
      error.mockRestore()
    }
  })

  it('Enter opens the editor, Esc saves a changed title with one PATCH', async () => {
    await start([item('a'), item('b')], 'a')
    await press('Enter')
    expect(editor().value).toBe('Title a')
    expect(document.activeElement).toBe(editor())
    await type('Renamed')
    await press('Escape')
    await flush()
    expect(writes()).toEqual([['PATCH', '/api/tasks/a', { title: 'Renamed' }]])
    expect(screen.queryByRole('combobox', { name: 'Task title' })).toBeNull()
    expect(ui().editing).toBeNull()
    expect(ui().daySel).toBe('a')
  })

  it('Enter saves and leaves edit mode without opening a new row', async () => {
    await start([item('a')], 'a')
    await press('F2')
    await type('Renamed')
    await press('Enter')
    await flush()
    expect(writes()).toEqual([['PATCH', '/api/tasks/a', { title: 'Renamed' }]])
    expect(screen.queryByRole('combobox', { name: 'Task title' })).toBeNull()
    expect(ui().draft).toBeNull()
  })

  it('an unchanged title sends nothing', async () => {
    await start([item('a')], 'a')
    await press('Enter')
    await press('Escape')
    await flush()
    expect(writes()).toEqual([])
  })

  it('an empty title reverts and sends nothing', async () => {
    await start([item('a')], 'a')
    await press('Enter')
    await type('')
    await press('Escape')
    await flush()
    expect(writes()).toEqual([])
    expect(screen.getByText('Title a')).toBeTruthy()
  })

  it('shows the new title at once, before the server answers', async () => {
    let open = () => {}
    gate = new Promise((r) => {
      open = r
    })
    await start([item('a')], 'a')
    await press('Enter')
    await type('Renamed')
    await press('Escape')
    expect(screen.getByText('Renamed')).toBeTruthy()
    gate = null
    open()
  })

  it('blurring to another control saves', async () => {
    await start([item('a')], 'a')
    await press('Enter')
    await type('Renamed')
    await act(async () => {
      fireEvent.blur(editor(), { relatedTarget: addField() })
    })
    await flush()
    expect(writes()).toEqual([['PATCH', '/api/tasks/a', { title: 'Renamed' }]])
    expect(ui().editing).toBeNull()
  })

  it('arrows, Mod+arrows and Backspace on an empty title do nothing but edit text', async () => {
    await start([item('a'), item('b')], 'a')
    await press('Enter')
    await type('')
    for (const [key, init] of [
      ['ArrowDown', {}],
      ['ArrowUp', {}],
      ['ArrowUp', MOD],
      ['ArrowDown', MOD],
      ['Backspace', {}],
    ] as const) {
      await press(key, init)
    }
    await flush()
    expect(writes()).toEqual([])
    expect(ui().editing).toMatchObject({ id: 'a' })
    expect(ui().daySel).toBe('a')
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })

  it('Backspace on a non-empty title is left to the input', async () => {
    await start([item('a')], 'a')
    await press('Enter')
    await press('Backspace')
    expect(ui().editing).toMatchObject({ id: 'a' })
  })
})

describe('a task listed in both panes', () => {
  it('switching panes moves the highlight, remembers each selection and leaves local hints in place', async () => {
    withTree = true
    await start([item('a'), item('b')], 'b')
    const tree = screen.getByRole('region', { name: 'Task tree' })
    const day = screen.getByRole('region', { name: 'My Day' })
    fireEvent.click(within(tree).getByText('Title a'))
    expect(within(tree).getByRole('treeitem', { selected: true }).dataset.id).toBe('a')
    expect(day.querySelector('[aria-current=true]')).toBeNull()
    const treeHints = within(tree).getByRole('group', { name: /shortcuts/i })
    const dayHints = within(day).getByRole('group', { name: /shortcuts/i })
    expect(within(treeHints).getByText('Indent')).toBeTruthy()
    expect(within(dayHints).queryByText('Indent')).toBeNull()
    expect(within(dayHints).getByText('Off today')).toBeTruthy()
    fireEvent.click(within(dayHints).getByRole('button', { name: 'More shortcuts' }))
    expect(within(dayHints).getByText('Delete task')).toBeTruthy()
    expect(within(treeHints).queryByText('Open link')).toBeNull()
    const treeButton = within(tree).getByRole('button', { name: /Show completed/ })
    act(() => treeButton.focus())
    await press(' ', { ctrlKey: true })
    expect(document.activeElement).toBe(day)
    expect(within(tree).queryByRole('treeitem', { selected: true })).toBeNull()
    expect(day.querySelector<HTMLElement>('[aria-current=true]')?.dataset.id).toBe('b')
    await press(' ', { ctrlKey: true })
    expect(document.activeElement).toBe(tree)
    expect(within(tree).getByRole('treeitem', { selected: true }).dataset.id).toBe('a')
  })

  it('is edited only in the active pane, with one editor and focus kept', async () => {
    withTree = true
    await start([item('a')], 'a')
    await screen.findAllByText('Title a')
    await press('Enter')
    await flush()
    const editors = screen.getAllByRole('combobox', { name: 'Task title' })
    expect(editors).toHaveLength(1)
    expect(editors[0]!.closest('.dayrow')).not.toBeNull()
    expect(document.activeElement).toBe(editors[0])
    expect(ui().editing).toMatchObject({ id: 'a' })
  })
})

describe('the edited task leaves the list', () => {
  it('ends editing so keys go back to navigate mode', async () => {
    await start([item('a'), item('b')], 'a')
    await press('Enter')
    expect(ui().editing).toMatchObject({ id: 'a' })
    items = [items[1]!]
    await act(async () => {
      await queue.enqueue(async () => {})
    })
    await waitFor(() => expect(ui().editing).toBeNull())
    expect(screen.queryByRole('combobox', { name: 'Task title' })).toBeNull()
  })
})
