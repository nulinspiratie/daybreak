import { useUi } from '../ui/store'

type Hint = readonly [key: string, label: string]

const NAVIGATE: readonly Hint[] = [
  ['Enter', 'Edit'],
  ['N', 'New'],
  ['I', 'Inbox'],
  ['Tab', 'Indent'],
  ['Ctrl+↑↓', 'Move'],
  ['Ctrl+←→', 'Fold'],
  ['Ctrl+Space', 'Switch pane'],
  ['T', 'Today'],
  ['D', 'Day'],
  ['B', 'Backlog'],
  ['S', 'Doing'],
  ['W', 'Worked on'],
  ['Space', 'Done'],
  ['X', 'Cancel'],
  ['Del', 'Delete'],
  ['Ctrl+O', 'Details'],
  ['Z', 'Undo'],
]

/** In My Day, Del takes the task off today; Shift+Del deletes it. */
const NAVIGATE_DAY: readonly Hint[] = NAVIGATE.map(
  ([key, label]): Hint => (key === 'Del' ? ['Del', 'Off My Day'] : [key, label]),
)

const EDIT: readonly Hint[] = [
  ['Enter', 'New below'],
  ['Tab', 'Indent'],
  ['Esc', 'Done'],
]

/** My Day has no drafts or indenting: Enter saves like Esc. */
const EDIT_DAY: readonly Hint[] = [
  ['Enter', 'Save'],
  ['Esc', 'Done'],
]

/** The bar under the tree. Shows edit-mode hints while a title is being edited. */
export function KeyHints() {
  const editing = useUi((s) => s.editing !== null)
  const inDay = useUi((s) => s.pane === 'day')
  const hints = editing ? (inDay ? EDIT_DAY : EDIT) : inDay ? NAVIGATE_DAY : NAVIGATE
  return (
    <div className="keyhints" role="group" aria-label="Keyboard hints">
      {editing && <span className="keyhints__mode">Editing</span>}
      {hints.map(([key, label]) => (
        <span className="keyhints__item" key={key}>
          <kbd className="keyhints__key">{key}</kbd>
          {label}
        </span>
      ))}
    </div>
  )
}
