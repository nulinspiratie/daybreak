// @vitest-environment happy-dom
import type { TreeNode, TreeView } from '@daybreak/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
vi.mock('../src/api/sse', () => ({ connectEvents: () => () => {} }))
const fake = () => shared.fake!

const TODAY = '2026-11-09'
const pi = (id: string, parentId: string, over: Partial<TreeNode> = {}) =>
  node(id, [], { section: 'inbox', parentId, title: id, ...over })

// Projects: Fridge 3 (collapsed) [inbox: Message X, Book cooldown] [Milestone 2 [Install TWPA]],
// Group meeting (no inbox).
let tree: TreeView
beforeEach(() => {
  resetPendingIds()
  tree = {
    today: TODAY,
    inbox: [
      node('i1', [], {
        section: 'inbox',
        title: 'Check for a new course',
        scheduledOn: '2027-02-01',
      }),
    ],
    projects: [
      node(
        'fr',
        [
          pi('lx', 'fr', { title: 'Message X' }),
          pi('lb', 'fr', { title: 'Book cooldown', status: 'done' }),
          node('m2', [node('tw', [], { parentId: 'm2', title: 'Install TWPA' })], {
            parentId: 'fr',
            title: 'Milestone 2',
            collapsed: true,
          }),
        ],
        { title: 'Fridge 3', collapsed: true },
      ),
      node('gm', [], { title: 'Group meeting' }),
    ],
    hiddenCompletedCount: 0,
  }
  fake().calls.length = 0
  fake().reply = async (method, path) => {
    if (method === 'GET' && path === '/api/status')
      return { today: TODAY, needsReview: false, dayStartsAt: '04:00' }
    if (method === 'GET' && path.startsWith('/api/tree')) return tree
    return {}
  }
  useUi.getState().set({
    pane: 'tree',
    treeSel: null,
    daySel: null,
    editing: null,
    draft: null,
    detailId: null,
    revealed: new Set(),
  })
})
afterEach(cleanup)

async function start() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <TreePane />
    </QueryClientProvider>,
  )
  await screen.findByText('Fridge 3')
  return client
}
const rowOf = (title: string) => screen.getByText(title).closest('[role=treeitem]') as HTMLElement
const ui = () => useUi.getState()

describe('project inbox in the tree', () => {
  it('shows an Inbox label with its open count over the project inbox, lighter rows', async () => {
    tree.projects[0] = { ...tree.projects[0]!, collapsed: false }
    await start()
    const head = document.querySelector('[data-id="pinbox:fr"]') as HTMLElement
    expect(head.className).toContain('tree__pinbox')
    expect(within(head).getByText('1')).toBeTruthy()
    expect(rowOf('Message X').className).toContain('row--pinbox')
    expect(rowOf('Milestone 2').className).not.toContain('row--pinbox')
    // A project without an inbox still has its (empty) INBOX and TASKS headers.
    expect(
      within(document.querySelector('[data-id="pinbox:gm"]') as HTMLElement).getByText('0'),
    ).toBeTruthy()
    expect(document.querySelector('[data-id="ptasks:gm"]')).toBeTruthy()
  })

  it("the label's + opens a draft at the top of that project's inbox", async () => {
    tree.projects[0] = { ...tree.projects[0]!, collapsed: false }
    await start()
    const head = document.querySelector('[data-id="pinbox:fr"]') as HTMLElement
    fireEvent.click(within(head).getByRole('button', { name: "Add to this project's inbox (P)" }))
    expect(ui().draft).toEqual({
      section: 'inbox',
      parentId: 'fr',
      beforeId: 'lx',
      returnTo: 'pinbox:fr',
    })
    const rows = screen.getAllByRole('treeitem')
    const at = rows.findIndex((r) => r.getAttribute('aria-label') === 'New task')
    expect(rows[at + 1]!.textContent).toContain('Message X')
  })

  it("a nested project's carried-over inbox has no + (it takes no new tasks)", async () => {
    tree.projects = [
      node(
        'P',
        [node('Q', [pi('q0', 'Q', { title: 'Old loose task' })], { parentId: 'P', title: 'Q' })],
        {
          title: 'Fridge 3',
        },
      ),
    ]
    await start()
    expect(screen.getByText('Old loose task')).toBeTruthy()
    const carried = document.querySelector('[data-id="pinbox:Q"]') as HTMLElement
    expect(carried.className).toContain('tree__pinbox')
    expect(within(carried).queryByRole('button')).toBeNull()
    const own = document.querySelector('[data-id="pinbox:P"]') as HTMLElement
    expect(
      within(own).getByRole('button', { name: "Add to this project's inbox (P)" }),
    ).toBeTruthy()
  })

  it('dims an open task scheduled more than a week ahead', async () => {
    await start()
    expect(rowOf('Check for a new course').className).toContain('row--distant')
    expect(rowOf('Fridge 3').className).not.toContain('row--distant')
  })
})

describe('linked selection', () => {
  it('selecting a My Day row reveals and marks it in the tree, and folds back when it moves on', async () => {
    await start()
    expect(screen.queryByText('Install TWPA')).toBeNull()
    act(() => ui().set({ pane: 'day', daySel: 'tw' }))
    expect(await screen.findByText('Install TWPA')).toBeTruthy()
    expect(rowOf('Install TWPA').className).toContain('row--linked')
    expect(ui().revealed).toEqual(new Set(['fr', 'm2']))
    // Nothing was saved: the folds are a view.
    expect(fake().calls.filter((c) => c[0] !== 'GET')).toEqual([])
    act(() => ui().set({ daySel: 'gm' }))
    expect(screen.queryByText('Install TWPA')).toBeNull()
    expect(rowOf('Group meeting').className).toContain('row--linked')
  })

  it('switching to the tree keeps the revealed rows but drops the mark', async () => {
    await start()
    act(() => ui().set({ pane: 'day', daySel: 'lx' }))
    await screen.findByText('Message X')
    act(() => ui().set({ pane: 'tree' }))
    expect(screen.getByText('Message X')).toBeTruthy()
    expect(rowOf('Message X').className).not.toContain('row--linked')
  })

  it('a revealed row takes clicks and keys like any visible row', async () => {
    await start()
    act(() => ui().set({ pane: 'day', daySel: 'tw' }))
    await screen.findByText('Install TWPA')
    fireEvent.click(within(rowOf('Install TWPA')).getByLabelText('Tick off'))
    await waitFor(() =>
      expect(fake().calls).toContainEqual(['PATCH', '/api/tasks/tw', { status: 'done' }]),
    )
  })

  it('the chevron on a revealed row folds it again without saving', async () => {
    const client = await start()
    act(() => ui().set({ pane: 'day', daySel: 'lx' }))
    await screen.findByText('Message X')
    fireEvent.click(within(rowOf('Fridge 3')).getByRole('button', { name: 'Collapse' }))
    expect(screen.queryByText('Message X')).toBeNull()
    expect(fake().calls.filter((c) => c[0] !== 'GET')).toEqual([])
    // A refetch (after any write) does not open it again.
    // Another task changed, so the refetched tree is a new object.
    tree = { ...tree, projects: [tree.projects[0]!, node('gm', [], { title: 'Group meeting 2' })] }
    const fetches = fake().calls.length
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['tree'] })
    })
    expect(fake().calls.length).toBeGreaterThan(fetches)
    await screen.findByText('Group meeting 2')
    expect(screen.queryByText('Message X')).toBeNull()
  })
})
