import {
  type KeyboardEvent,
  type RefObject,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react'
import { useTree } from '../api/hooks'
import { useUi } from '../ui/store'
import { atQuery, matchProjects, type ProjectChoice, stripAt } from './projectMatch'

export function useOpenProjects() {
  const showCompleted = useUi((s) => s.showCompleted)
  const { data: tree } = useTree(showCompleted ? 'all' : 'recent')
  return useMemo(
    () =>
      (tree?.projects ?? [])
        .filter((p) => p.status === 'open')
        .map((p) => ({ id: p.id, title: p.title })),
    [tree],
  )
}

/** Shared `@` suggestions for My Day capture and existing titles. */
export function useProjectPicker(
  text: string,
  ref: RefObject<HTMLInputElement | null>,
  projects: readonly ProjectChoice[],
  onPick: (project: ProjectChoice, next: { text: string; caret: number }) => void,
  enabled = true,
) {
  const [caret, setCaret] = useState(text.length)
  const [hi, setHi] = useState(0)
  const [dismissedAt, setDismissedAt] = useState<number | null>(null)
  const [below, setBelow] = useState(false)
  const id = useId()
  const at = enabled ? atQuery(text, caret) : null
  const matches = at && at.start !== dismissedAt ? matchProjects(projects, at.query) : []
  const open = matches.length > 0
  const highlighted = Math.min(hi, matches.length - 1)

  const pick = (choice: ProjectChoice) => {
    if (!at) return
    const next = stripAt(text, at.start, caret)
    onPick(choice, next)
    setCaret(next.caret)
    setHi(0)
    requestAnimationFrame(() => ref.current?.setSelectionRange(next.caret, next.caret))
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || !open) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setHi((highlighted + step + matches.length) % matches.length)
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      pick(matches[highlighted]!)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setDismissedAt(at!.start)
    }
  }

  const syncCaret = (el: HTMLInputElement) => setCaret(el.selectionStart ?? el.value.length)
  const changed = (el: HTMLInputElement) => {
    syncCaret(el)
    setHi(0)
    if (dismissedAt !== null && atQuery(el.value, el.selectionStart ?? 0)?.start !== dismissedAt)
      setDismissedAt(null)
  }

  useLayoutEffect(() => {
    const field = ref.current?.parentElement
    if (!open || !field) return
    const scroller = field.closest('.daybody') ?? document.body
    const room = field.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    setBelow(room < (matches.length + 1) * 30 + 16)
  }, [open, matches.length, ref])

  return {
    open,
    changed,
    syncCaret,
    onKeyDown,
    inputProps: {
      'aria-controls': open ? id : undefined,
      'aria-autocomplete': 'list' as const,
      'aria-activedescendant': open ? `${id}-${matches[highlighted]!.id}` : undefined,
    },
    menu: open && (
      <div
        className={`dayadd__menu${below ? ' dayadd__menu--below' : ''}`}
        role="listbox"
        id={id}
        aria-label="Projects"
      >
        {matches.map((m, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the input handles the list's keyboard controls.
          <div
            key={m.id}
            id={`${id}-${m.id}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === highlighted}
            className={`dayadd__option${i === highlighted ? ' dayadd__option--hi' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(m)}
          >
            {m.title}
          </div>
        ))}
        <div className="dayadd__menu-hint" aria-hidden="true">
          Enter files it in the project's inbox · Esc keeps the @
        </div>
      </div>
    ),
  }
}
