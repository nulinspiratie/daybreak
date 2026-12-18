import type { ClipboardEvent } from 'react'
import { setTaskLink } from '../keyboard/commands'
import { reportWriteError, useCommandEnv } from '../keyboard/useKeyboard'
import { toast } from '../shell/toastStore'
import { DRAFT_ID } from '../tree/flatten'

export function usePasteTaskLink(id: string) {
  const getEnv = useCommandEnv()
  return (e: ClipboardEvent<HTMLInputElement>) => {
    const link = e.clipboardData.getData('text/plain').trim()
    if (!/^https?:\/\/[^/]/i.test(link) || /[\s<>"\\]/.test(link) || !URL.canParse(link)) return

    const env = getEnv()
    if (env === null) return
    if (id === DRAFT_ID) {
      if (env.ui.draft === null) return
      e.preventDefault()
      env.ui.set({ draft: { ...env.ui.draft, link } })
      toast.show({ message: 'Link will be added when you save the task' })
      return
    }

    e.preventDefault()
    void setTaskLink(env, id, link).catch(reportWriteError)
  }
}
