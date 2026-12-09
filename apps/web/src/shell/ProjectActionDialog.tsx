import { useLayoutEffect, useRef, useState } from 'react'
import { useTree } from '../api/hooks'
import { confirmProjectAction } from '../keyboard/commands'
import { reportWriteError, useCommandEnv, writeErrorMessage } from '../keyboard/useKeyboard'
import { isTopLevelProject } from '../tree/flatten'
import { type UiState, useUi } from '../ui/store'

type Action = NonNullable<UiState['projectAction']>

function Dialog({ pending }: { pending: Action }) {
  const tree = useTree('all')
  const getEnv = useCommandEnv()
  const ref = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const busy = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const project = tree.data?.projects.find((task) => task.id === pending.taskId)
  const available = project !== undefined && isTopLevelProject(project)
  const ready = tree.isSuccess && available
  const deleting = pending.action === 'delete'
  const label = deleting ? 'Delete project' : 'Finish project'
  let count = 0
  const descendants = [...(project?.children ?? [])]
  while (descendants.length > 0) {
    const task = descendants.pop()!
    if (deleting || task.status === 'open') count++
    descendants.push(...task.children)
  }

  useLayoutEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement
    const pane = document.querySelector<HTMLElement>('.pane[data-active="true"]')
    dialog.showModal()
    cancelRef.current!.focus()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected)
        opener.focus({ preventScroll: true })
      else pane?.focus({ preventScroll: true })
    }
  }, [])

  const cancel = () => {
    if (!busy.current && useUi.getState().projectAction === pending)
      useUi.getState().set({ projectAction: null })
  }
  const submit = async () => {
    if (busy.current || !ready || !project) return
    const env = getEnv()
    if (!env) {
      setError("Couldn't check today's status. Try again when Daybreak is connected.")
      return
    }
    busy.current = true
    setSubmitting(true)
    setError(null)
    try {
      await confirmProjectAction(env, project, pending.action)
    } catch (e) {
      reportWriteError(e)
      setError(writeErrorMessage(e))
    } finally {
      busy.current = false
      setSubmitting(false)
    }
  }

  return (
    <dialog
      ref={ref}
      className="project-dialog"
      aria-labelledby="project-action-title"
      aria-describedby="project-action-description"
      aria-busy={submitting}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          cancel()
        }
        if (e.repeat && (e.key === 'Enter' || e.key === ' ' || e.key === 'Delete'))
          e.preventDefault()
      }}
    >
      <h2 id="project-action-title">{label}?</h2>
      <p id="project-action-description">
        {project && <strong>{project.title}</strong>}
        {ready
          ? deleting
            ? ` and ${count} task${count === 1 ? '' : 's'} will be deleted. You can undo this afterwards.`
            : ` will be finished, along with ${count} open task${count === 1 ? '' : 's'}. History is kept; Show completed brings it back.`
          : tree.isError
            ? ' Could not load the project contents.'
            : tree.isPending
              ? ' Loading project contents...'
              : ' This project is no longer available.'}
      </p>
      {(error || tree.isError) && (
        <p className="project-dialog__error" role="alert">
          {error ?? writeErrorMessage(tree.error)}
        </p>
      )}
      <div className="project-dialog__actions">
        {tree.isError && (
          <button type="button" className="btn" onClick={() => void tree.refetch()}>
            Retry
          </button>
        )}
        <button
          ref={cancelRef}
          type="button"
          className="btn"
          disabled={submitting}
          onClick={cancel}
        >
          Cancel
        </button>
        <button
          type="button"
          className={`btn ${deleting ? 'project-dialog__delete' : 'btn--primary'}`}
          disabled={!ready || submitting}
          onClick={() => void submit()}
        >
          {label}
        </button>
      </div>
    </dialog>
  )
}

export function ProjectActionDialog() {
  const pending = useUi((s) => s.projectAction)
  return pending ? <Dialog key={`${pending.taskId}:${pending.action}`} pending={pending} /> : null
}
