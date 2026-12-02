import { useState } from 'react'
import { IS_MAC } from '../keyboard/platform'
import { type UiState, useUi } from '../ui/store'

type Hint = readonly [key: string, label: string]

const MOD = IS_MAC ? 'Option' : 'Ctrl'
const TREE: readonly Hint[] = [
  ['I', 'New in Inbox'],
  ['T', 'Add to My Day'],
  ['Enter', 'Edit'],
  ['Tab', 'Indent'],
  ['D', 'Pick day'],
]
const DAY: readonly Hint[] = [
  ['N', 'New for today'],
  [`${MOD}+↑↓`, 'Reorder'],
  ['S', 'Start'],
  ['Space', 'Done'],
  ['Del', 'Off today'],
]
const MORE_TREE: readonly Hint[] = [
  ['P', 'New in project inbox'],
  [`${MOD}+↑↓`, 'Move'],
  [`${MOD}+←→`, 'Fold'],
  ['B', 'Backlog'],
  ['S', 'Start'],
  ['Space', 'Done'],
  ['Del', 'Delete'],
]
const MORE_DAY: readonly Hint[] = [
  ['Enter', 'Edit'],
  ['D', 'Pick day'],
  ['Shift+Del', 'Delete task'],
]
const MORE_SHARED: readonly Hint[] = [
  ['W', 'Worked on'],
  ['X', 'Cancel'],
  ['Ctrl+O', 'Details'],
  ['O', 'Open link'],
  ['Z', 'Undo'],
]
const SWITCH: Hint = ['Ctrl+Space', 'Switch pane']

const EDIT: readonly Hint[] = [
  ['Enter', 'New below'],
  ['Tab', 'Indent'],
  ['Esc', 'Done'],
]

/** My Day has no drafts or indenting: Enter saves like Esc. */
const EDIT_DAY: readonly Hint[] = [
  ['Enter', 'Save'],
  ['@', 'File in a project'],
  ['Esc', 'Done'],
]

const ADD: readonly Hint[] = [
  ['Enter', 'Add to My Day'],
  ['@', 'File in a project'],
  ['Esc', 'Back'],
]

export function KeyHints({ pane }: { pane: UiState['pane'] }) {
  const [more, setMore] = useState(false)
  const editing = useUi((s) => s.pane === pane && s.editing !== null)
  const adding = useUi((s) => pane === 'day' && s.dayAdding)
  const day = pane === 'day'
  let hints = day ? DAY : TREE
  if (adding) hints = ADD
  else if (editing) hints = day ? EDIT_DAY : EDIT
  else {
    hints = [...hints, SWITCH]
    if (more) hints = [...hints, ...(day ? MORE_DAY : MORE_TREE), ...MORE_SHARED]
  }
  return (
    <div className="keyhints" role="group" aria-label={`${day ? 'My Day' : 'Tasks'} shortcuts`}>
      {editing && <span className="keyhints__mode">Editing</span>}
      {hints.map(([key, label]) => (
        <span className="keyhints__item" key={key}>
          <kbd className="keyhints__key">{key}</kbd>
          {label}
        </span>
      ))}
      {!editing && !adding && (
        <button
          type="button"
          className="tb-link"
          aria-expanded={more}
          onClick={(e) => {
            if (e.detail > 0) e.currentTarget.blur()
            setMore(!more)
          }}
        >
          {more ? 'Fewer shortcuts' : 'More shortcuts'}
        </button>
      )}
    </div>
  )
}
