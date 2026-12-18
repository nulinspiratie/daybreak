import type { Section, Task } from '@daybreak/core'
import { create } from 'zustand'
import { parseHeaderId, swapTreeId } from '../tree/flatten'

export interface Draft {
  section: Section
  parentId: string | null
  afterId?: string
  beforeId?: string
  link?: string
  /** The tree selection (a header) to restore when the draft ends. */
  returnTo?: string
}

export type ClearedTasks = ReadonlyMap<string, Task['closedAt']>

export interface UiState {
  pane: 'tree' | 'day'
  treeSel: string | null
  daySel: string | null
  /** The row whose title is being edited: `initial` is the title last saved, `text` what the input holds. */
  editing: { id: string | 'draft'; initial: string; text: string } | null
  draft: Draft | null
  confirm: { id: string; status: 'done' | 'cancelled'; openCount: number; until: number } | null
  projectAction: { taskId: string; action: 'finish' | 'delete' } | null
  detailId: string | null
  /** Bumped by Ctrl+O on an open detail panel: the notes go into edit mode. */
  notesNonce: number
  showCompleted: boolean
  /**
   * Collapsed ancestors of the task selected in My Day, shown open in the tree (linked selection)
   * without saving the fold. Replaced when My Day's selection moves, so they fold back up.
   */
  revealed: ReadonlySet<string>
  clearedTree: ClearedTasks
  clearedDay: { date: string; tasks: ClearedTasks } | null
  reviewOpen: boolean
  /** The day picker (D), floated over the panes by PickerHost. `allowNoDay` is true from the tree only. */
  picker: { taskId: string; allowNoDay: boolean } | null
  /** True once the picker's card is on screen and handles the keys. Until then keys do nothing, except Esc closes it. */
  pickerShown: boolean
  /** True while a row is being dragged; the global keys stand aside. */
  dragging: boolean
  /** True from a live-feed error until it opens again; the title bar says "Reconnecting…". */
  reconnecting: boolean
  dayAdding: boolean
  focusDayAdd: () => void
  /** Points every reference to `from` (selection, editing, draft, detail) at `to`: a new task got its real id. */
  replaceId: (from: string, to: string) => void
  /**
   * Forgets a task the server refused to create: editing it ends, the selection moves to where it
   * would have gone, and a draft placed after or under it takes that place instead.
   */
  dropId: (
    id: string,
    fallback: { parentId: string | null; afterId?: string; beforeId?: string },
  ) => void
  set: (patch: Partial<Omit<UiState, Action>>) => void
}

type Action = 'set' | 'focusDayAdd' | 'replaceId' | 'dropId'

/** The store's actions; `UiState` already carries them, this names them for CommandEnv. */
export type UiActions = Pick<UiState, Action>

function withId(s: UiState, from: string, to: string): Partial<UiState> {
  const swap = <T extends string | null | undefined>(id: T): T | string => (id === from ? to : id)
  return {
    treeSel: s.treeSel && swapTreeId(s.treeSel, from, to),
    daySel: swap(s.daySel),
    detailId: swap(s.detailId),
    editing: s.editing && { ...s.editing, id: swap(s.editing.id) },
    draft: s.draft && {
      ...s.draft,
      parentId: swap(s.draft.parentId),
      ...(s.draft.afterId !== undefined && { afterId: swap(s.draft.afterId) }),
      ...(s.draft.beforeId !== undefined && { beforeId: swap(s.draft.beforeId) }),
      ...(s.draft.returnTo !== undefined && { returnTo: swapTreeId(s.draft.returnTo, from, to) }),
    },
    confirm: s.confirm && { ...s.confirm, id: swap(s.confirm.id) },
    projectAction: s.projectAction && { ...s.projectAction, taskId: swap(s.projectAction.taskId) },
  }
}

function withoutId(s: UiState, id: string, fb: Parameters<UiState['dropId']>[1]): Partial<UiState> {
  const anchor = fb.afterId ?? fb.parentId ?? null
  let draft = s.draft
  // The same fallback the queued create of this draft will use (placementFor).
  if (draft?.parentId === id) draft = { ...draft, parentId: fb.parentId }
  if (draft?.afterId === id) {
    const { afterId: _after, beforeId: _before, ...rest } = draft
    draft = {
      ...rest,
      ...(fb.afterId !== undefined && { afterId: fb.afterId }),
      ...(fb.beforeId !== undefined && { beforeId: fb.beforeId }),
    }
  }
  if (draft?.beforeId === id) {
    const { beforeId: _before, ...rest } = draft
    draft = rest
  }
  // A header of the refused project is gone with it.
  if (draft?.returnTo !== undefined && parseHeaderId(draft.returnTo)?.parentId === id) {
    const { returnTo: _return, ...rest } = draft
    draft = rest
  }
  const selHeader = parseHeaderId(s.treeSel)
  return {
    treeSel: s.treeSel === id || selHeader?.parentId === id ? anchor : s.treeSel,
    daySel: s.daySel === id ? null : s.daySel,
    detailId: s.detailId === id ? null : s.detailId,
    editing: s.editing?.id === id ? null : s.editing,
    draft,
    confirm: s.confirm?.id === id ? null : s.confirm,
    projectAction: s.projectAction?.taskId === id ? null : s.projectAction,
  }
}

export const useUi = create<UiState>((set) => ({
  pane: 'tree',
  treeSel: null,
  daySel: null,
  editing: null,
  draft: null,
  confirm: null,
  projectAction: null,
  detailId: null,
  notesNonce: 0,
  showCompleted: false,
  revealed: new Set(),
  clearedTree: new Map(),
  clearedDay: null,
  reviewOpen: false,
  picker: null,
  pickerShown: false,
  dragging: false,
  reconnecting: false,
  dayAdding: false,
  focusDayAdd: () => set({ dayAdding: true, detailId: null, pane: 'day' }),
  replaceId: (from, to) => set((s) => withId(s, from, to)),
  dropId: (id, fallback) => set((s) => withoutId(s, id, fallback)),
  set: (patch) => set(patch),
}))
