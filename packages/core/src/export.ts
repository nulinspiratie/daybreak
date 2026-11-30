import type { Ctx } from './ctx'
import { today } from './ctx'
import { dayLabel } from './dates'
import { getTask, liveChildren } from './tasks/rows'
import type { Task } from './types'

const MARKER = { open: '[ ]', done: '[x]', cancelled: '[-]' } as const

/**
 * A task and its live subtree as Markdown: the task is the `# ` heading, children
 * are nested `- [ ]` items (2 spaces per level) with their notes indented under them.
 * A project's inbox comes first, as its own flat list under "Inbox:" (for the root, a line of
 * its own; for a nested project, an "- Inbox:" item over its inbox tasks).
 */
export function exportProject(ctx: Ctx, id: string): string {
  const root = getTask(ctx, id)
  const now = today(ctx)
  const suffix = (t: Task) => (t.scheduledOn ? ` · ${dayLabel(t.scheduledOn, now).text}` : '')
  const lines: string[] = [`# ${root.title} (#${root.id})${suffix(root)}`]
  if (root.notes.trim() !== '') lines.push('', root.notes.trimEnd())
  lines.push('')

  const item = (t: Task, level: number) => {
    const pad = '  '.repeat(level)
    lines.push(`${pad}- ${MARKER[t.status]} ${t.title} (#${t.id})${suffix(t)}`)
    if (t.notes.trim() !== '') {
      for (const line of t.notes.trimEnd().split('\n')) {
        lines.push(line === '' ? '' : `${pad}  ${line}`)
      }
    }
  }
  const walk = (parentId: string, level: number) => {
    for (const t of liveChildren(ctx, parentId, root.section)) {
      item(t, level)
      const inbox = liveChildren(ctx, t.id, 'inbox')
      if (inbox.length > 0) {
        lines.push(`${'  '.repeat(level + 1)}- Inbox:`)
        for (const x of inbox) item(x, level + 2)
      }
      walk(t.id, level + 1)
    }
  }
  const inbox = root.section === 'projects' ? liveChildren(ctx, root.id, 'inbox') : []
  if (inbox.length > 0) {
    lines.push('Inbox:')
    for (const t of inbox) item(t, 0)
    lines.push('')
  }
  walk(root.id, 0)
  return `${lines.join('\n')}\n`
}
