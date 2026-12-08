import type { Task } from '@daybreak/core'
import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api/client'
import { useMutate, useStatus, useTree } from '../api/hooks'
import { toast } from '../shell/toastStore'
import { useUi } from '../ui/store'
import { recorded } from '../undo/history'
import { atQuery, matchProjects, type ProjectChoice, stripAt } from './projectMatch'

/**
 * N opens this field from either pane. After saving, the new row receives the next command.
 * Typing `@` lists the top-level projects; picking one files the task in that project's inbox.
 */
export function AddField({ today }: { today: string }) {
  const [text, setText] = useState('')
  const [caret, setCaret] = useState(0)
  /** The project picked with `@`: the task goes to its inbox instead of Inbox. */
  const [project, setProject] = useState<ProjectChoice | null>(null)
  /** The list's highlighted row, and the `@` whose list Esc closed. */
  const [hi, setHi] = useState(0)
  const [dismissedAt, setDismissedAt] = useState<number | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  /** What the field holds now, for a failed add deciding whether it may put its capture back. */
  const current = useRef({ text, project })
  current.current = { text, project }
  /** True when the list doesn't fit above the field inside My Day's scroll area: it opens below. */
  const [below, setBelow] = useState(false)
  const showCompleted = useUi((s) => s.showCompleted)
  const { data: tree } = useTree(showCompleted ? 'all' : 'recent')
  const projects = useMemo(
    () =>
      (tree?.projects ?? [])
        .filter((p) => p.status === 'open')
        .map((p) => ({ id: p.id, title: p.title })),
    [tree],
  )
  const at = atQuery(text, caret)
  const matches = at && at.start !== dismissedAt ? matchProjects(projects, at.query) : []
  const listOpen = matches.length > 0
  const highlighted = Math.min(hi, matches.length - 1)
  const adding = useUi((s) => s.dayAdding)
  const revision = useRef(0)
  const setUi = useUi((s) => s.set)
  const mutate = useMutate()
  const { refetch: refreshStatus } = useStatus()

  useEffect(() => {
    if (adding) ref.current?.focus()
  }, [adding])

  useEffect(() => {
    let revision = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const cancel = () => {
      revision++
      clearTimeout(timer)
    }
    const available = () => {
      const ui = useUi.getState()
      const active = document.activeElement
      return (
        !ui.reviewOpen &&
        ui.detailId === null &&
        ui.editing === null &&
        ui.draft === null &&
        ui.picker === null &&
        !ui.dragging &&
        ui.confirm === null &&
        !(
          active instanceof HTMLElement &&
          (active.isContentEditable || active.matches('input, textarea, select'))
        )
      )
    }
    const wake = (event: Event) => {
      if (event.target !== event.currentTarget || !available()) return
      cancel()
      const request = revision
      // Let the click that activated the window take precedence over automatic capture.
      timer = setTimeout(() => {
        void refreshStatus().then(({ data, error }) => {
          if (error) {
            console.error(error)
            toast.show({ message: "Couldn't check today's status" })
            return
          }
          if (request !== revision || !data || data.needsReview || !available()) return
          ref.current?.focus()
        })
      }, 0)
    }
    const sleep = (event: Event) => {
      if (event.target === event.currentTarget) cancel()
    }
    window.addEventListener('focus', wake)
    window.addEventListener('blur', sleep)
    window.addEventListener('pointerdown', cancel, true)
    window.addEventListener('click', cancel, true)
    window.addEventListener('keydown', cancel, true)
    window.addEventListener('focusin', cancel)
    return () => {
      cancel()
      window.removeEventListener('focus', wake)
      window.removeEventListener('blur', sleep)
      window.removeEventListener('pointerdown', cancel, true)
      window.removeEventListener('click', cancel, true)
      window.removeEventListener('keydown', cancel, true)
      window.removeEventListener('focusin', cancel)
    }
  }, [refreshStatus])

  const add = () => {
    const title = text.trim()
    if (title === '' || today === '') return
    const submitted = ++revision.current
    const into = project
    // New tasks go to the top of the list they land in.
    const beforeId = into
      ? tree?.projects.find((p) => p.id === into.id)?.children.find((c) => c.section === 'inbox')
          ?.id
      : tree?.inbox[0]?.id
    setText('')
    setProject(null)
    // Undo deletes the new task, redo brings it back.
    let id: string | undefined
    const path = (action = '') => `/api/tasks/${id}${action}`
    recorded(
      mutate,
      {
        label: `Added '${title}' to My Day${into ? ` · ${into.title}` : ''}`,
        revert: () => api.send('DELETE', path()),
        reapply: () => api.send('POST', path('/restore')),
      },
      async () => {
        const task = await api.send<Task>('POST', '/api/tasks', {
          title,
          section: 'inbox',
          ...(into && { parentId: into.id }),
          ...(beforeId !== undefined && { beforeId }),
          scheduledOn: today,
        })
        id = task.id
        return task
      },
    ).then(
      (task) => {
        const field = ref.current
        // A delayed save must not interrupt another title or take focus back from another pane.
        if (!field || document.activeElement !== field || revision.current !== submitted) return
        setUi({ daySel: task.id })
        field.closest('section')?.focus({ preventScroll: true })
      },
      (e: unknown) => {
        console.error(e)
        toast.show({ message: `Couldn't save '${title}'` })
        // Put the capture back (title and project together) only into an empty, unfiled field,
        // so a newer capture is never mixed with it.
        const now = current.current
        if (now.text === '' && now.project === null) {
          setText(title)
          setProject(into)
        }
      },
    )
  }

  /** Picks a project from the `@` list: the `@…` text goes, the project shows as a chip. */
  const pick = (choice: ProjectChoice) => {
    if (!at) return
    const next = stripAt(text, at.start, caret)
    revision.current++
    setProject(choice)
    setText(next.text)
    setCaret(next.caret)
    setHi(0)
    requestAnimationFrame(() => ref.current?.setSelectionRange(next.caret, next.caret))
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (listOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const step = e.key === 'ArrowDown' ? 1 : -1
        setHi((highlighted + step + matches.length) % matches.length)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        pick(matches[highlighted]!)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setDismissedAt(at!.start)
        return
      }
    }
    const input = e.currentTarget
    if (
      e.key === 'Backspace' &&
      project &&
      input.selectionStart === 0 &&
      input.selectionEnd === 0
    ) {
      e.preventDefault()
      setProject(null)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      add()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.currentTarget.blur()
    }
  }

  // Above the field by default (it sits at the bottom of My Day); below when the scroll area has
  // too little room above it, as on an empty day.
  useLayoutEffect(() => {
    const field = ref.current?.closest('.dayadd')
    if (!listOpen || !field) return
    const scroller = field.closest('.daybody') ?? document.body
    const room = field.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    setBelow(room < (matches.length + 1) * 30 + 16)
  }, [listOpen, matches.length])

  const syncCaret = (el: HTMLInputElement) => setCaret(el.selectionStart ?? el.value.length)

  return (
    <label className="dayadd">
      {listOpen && (
        <div
          className={`dayadd__menu${below ? ' dayadd__menu--below' : ''}`}
          role="listbox"
          id="dayadd-projects"
          aria-label="Projects"
        >
          {matches.map((m, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the field keeps focus and handles ↑↓ and Enter for the list.
            <div
              key={m.id}
              id={`dayadd-project-${m.id}`}
              role="option"
              tabIndex={-1}
              aria-selected={i === highlighted}
              className={`dayadd__option${i === highlighted ? ' dayadd__option--hi' : ''}`}
              // Keeps focus in the field, so the pick lands there.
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
      )}
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16">
        <path
          d="M8 2.5v11M2.5 8h11"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      {project && (
        <span className="dayadd__chip">
          {project.title}
          <button
            type="button"
            className="dayadd__chip-x"
            aria-label={`Don't file in ${project.title}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setProject(null)}
          >
            ×
          </button>
        </span>
      )}
      <input
        ref={ref}
        type="text"
        className="dayadd__input"
        aria-label="Add to My Day"
        role="combobox"
        aria-expanded={listOpen}
        aria-controls={listOpen ? 'dayadd-projects' : undefined}
        aria-autocomplete="list"
        aria-activedescendant={listOpen ? `dayadd-project-${matches[highlighted]!.id}` : undefined}
        placeholder={
          project
            ? `Goes to the inbox of ${project.title}, scheduled today`
            : 'Add to My Day — goes to Inbox, scheduled today · @ files it in a project'
        }
        autoComplete="off"
        value={text}
        onChange={(e) => {
          revision.current++
          setText(e.target.value)
          syncCaret(e.target)
          setHi(0)
          if (
            dismissedAt !== null &&
            atQuery(e.target.value, e.target.selectionStart ?? 0)?.start !== dismissedAt
          )
            setDismissedAt(null)
        }}
        onSelect={(e) => syncCaret(e.currentTarget)}
        onKeyDown={onKeyDown}
        onFocus={() => setUi({ pane: 'day', dayAdding: true })}
        onBlur={() => {
          revision.current++
          setUi({ dayAdding: false })
        }}
      />
      <span className="dayadd__key" aria-hidden="true">
        N
      </span>
    </label>
  )
}
