import { api } from '../api/client'
import { useMutate } from '../api/hooks'
import { reportWriteError } from '../keyboard/useKeyboard'
import { quickAction } from './rowControlClick'

export function TaskLink({ id, link }: { id: string; link: string }) {
  const mutate = useMutate()
  return (
    <button
      type="button"
      className="row__link"
      aria-label="Open link"
      title={link}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) =>
        quickAction(e, () => {
          mutate(() => api.send('POST', `/api/tasks/${id}/open-link`)).catch(reportWriteError)
        })
      }
    >
      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16">
        <path
          d="M6.5 9.5l3-3M7 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M9 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      </svg>
    </button>
  )
}
