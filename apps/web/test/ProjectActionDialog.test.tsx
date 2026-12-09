// @vitest-environment happy-dom
import type { TreeView } from '@daybreak/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/client'
import { queue } from '../src/api/hooks'
import { ProjectActionDialog } from '../src/shell/ProjectActionDialog'
import { toast } from '../src/shell/toastStore'
import { useUi } from '../src/ui/store'
import { undoHistory } from '../src/undo/history'
import { type FakeApi, node } from './helpers'

const shared = vi.hoisted(() => ({ fake: null as FakeApi | null }))
vi.mock('../src/api/client', async (importOriginal) => {
  const { createFakeApi } = await import('./helpers')
  shared.fake = createFakeApi()
  return { ...(await importOriginal<typeof import('../src/api/client')>()), api: shared.fake.api }
})
const TODAY = '2026-11-09'
const tree: TreeView = {
  today: TODAY,
  inbox: [],
  hiddenCompletedCount: 2,
  projects: [
    node(
      'p',
      [
        node('i', [], { parentId: 'p', section: 'inbox' }),
        node('done', [], { parentId: 'p', status: 'done', closedAt: '2026-11-01T00:00:00Z' }),
        node('cancelled', [], { parentId: 'p', status: 'cancelled' }),
        node('nested', [node('kid', [], { parentId: 'nested' })], {
          parentId: 'p',
          collapsed: true,
        }),
      ],
      { title: 'Example project', collapsed: true, totalCount: 4 },
    ),
  ],
}
const writes = () => shared.fake!.calls.filter(([method]) => method !== 'GET')
function start(action: 'finish' | 'delete' = 'delete') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  useUi.getState().set({ projectAction: { taskId: 'p', action } })
  render(
    <QueryClientProvider client={client}>
      <ProjectActionDialog />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  shared.fake!.calls.length = 0
  shared.fake!.reply = (method, path) => {
    if (method === 'GET' && path === '/api/status') return { today: TODAY, needsReview: false }
    if (method === 'GET' && path.startsWith('/api/day/')) return { date: TODAY, items: [] }
    if (method === 'GET' && path.startsWith('/api/tree')) return tree
    if (method === 'DELETE') return { deletedIds: ['p', 'i', 'done', 'cancelled', 'nested', 'kid'] }
    if (method === 'PATCH') return { changedIds: ['p', 'i', 'nested', 'kid'] }
    return {}
  }
  useUi.getState().set({
    pane: 'tree',
    treeSel: 'p',
    daySel: null,
    detailId: 'p',
    editing: null,
    draft: null,
    confirm: null,
    projectAction: null,
    showCompleted: false,
  })
  toast.dismiss()
  undoHistory.clear()
})
afterEach(async () => {
  await act(async () => queue.idle())
  cleanup()
  useUi.getState().set({ projectAction: null })
})

describe('project confirmation dialog', () => {
  it('counts all descendants, including hidden, cancelled and inbox tasks; Cancel owns initial focus', async () => {
    start()
    await screen.findByText(/5 tasks/)
    expect(screen.getByRole('dialog', { name: /Delete project/ })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
    expect(writes()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(useUi.getState()).toMatchObject({ treeSel: 'p', detailId: 'p', projectAction: null })
    expect(undoHistory.size()).toBe(0)
  })

  it('finishes only after explicit confirmation and includes open inbox/nested descendants', async () => {
    start('finish')
    await screen.findByText(/3 open tasks/)
    expect(writes()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Finish project' }))
    await waitFor(() => expect(useUi.getState().projectAction).toBeNull())
    expect(writes()).toEqual([
      ['PATCH', '/api/tasks/p', { status: 'done', withOpenDescendants: true }],
    ])
    expect(undoHistory.size()).toBe(1)
  })

  it('keeps details and selection when deletion fails, then lets the user retry', async () => {
    const reply = shared.fake!.reply
    let fail = true
    shared.fake!.reply = (method, path, body) => {
      if (method === 'DELETE' && fail) throw new ApiError(500, 'internal', 'Delete failed')
      return reply(method, path, body)
    }
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    start()
    await screen.findByText(/5 tasks/)
    fireEvent.click(screen.getByRole('button', { name: 'Delete project' }))
    await screen.findByRole('alert')
    expect(screen.getByRole('alert').textContent).toContain('Delete failed')
    expect(useUi.getState()).toMatchObject({ treeSel: 'p', detailId: 'p' })
    expect(undoHistory.size()).toBe(0)
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Delete project' }))
    await waitFor(() => expect(useUi.getState().projectAction).toBeNull())
    expect(useUi.getState().detailId).toBeNull()
    expect(undoHistory.size()).toBe(1)
    logged.mockRestore()
  })

  it('blocks submission on summary failure and offers Retry instead of a zero count', async () => {
    const reply = shared.fake!.reply
    let fail = true
    shared.fake!.reply = (method, path, body) => {
      if (path === '/api/tree?completed=all' && fail)
        throw new ApiError(500, 'internal', 'Summary failed')
      return reply(method, path, body)
    }
    start()
    await screen.findByRole('alert')
    expect(
      (screen.getByRole('button', { name: 'Delete project' }) as HTMLButtonElement).disabled,
    ).toBe(true)
    expect(writes()).toEqual([])
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText(/5 tasks/)
    expect(
      (screen.getByRole('button', { name: 'Delete project' }) as HTMLButtonElement).disabled,
    ).toBe(false)
  })

  it('ignores held activation keys and does not submit twice while a write is pending', async () => {
    let resolve!: (value: { deletedIds: string[] }) => void
    const reply = shared.fake!.reply
    shared.fake!.reply = (method, path, body) =>
      method === 'DELETE'
        ? new Promise((done) => {
            resolve = done
          })
        : reply(method, path, body)
    start()
    await screen.findByText(/5 tasks/)
    const button = screen.getByRole('button', { name: 'Delete project' })
    expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false)
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(writes()).toHaveLength(1))
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    expect(useUi.getState().projectAction).not.toBeNull()
    await act(async () => resolve({ deletedIds: ['p'] }))
    await waitFor(() => expect(useUi.getState().projectAction).toBeNull())
  })

  it('Esc cancels and restores focus to the opener without writing', async () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    start()
    await screen.findByText(/5 tasks/)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), { key: 'Escape' })
    expect(useUi.getState().projectAction).toBeNull()
    expect(document.activeElement).toBe(opener)
    expect(writes()).toEqual([])
    opener.remove()
  })
})
