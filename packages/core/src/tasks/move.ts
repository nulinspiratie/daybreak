import type { Ctx } from '../ctx'
import { nowIso } from '../ctx'
import { transaction } from '../db/adapter'
import { DaybreakError } from '../errors'
import { recordEvent } from '../events'
import type { MoveTarget, Task } from '../types'
import { positionFor } from './positions'
import { getTask, liveChildren, liveDescendants } from './rows'
import { isRecentlyHidden } from './tree'

/**
 * Move a task (with its subtree) to `to`. The one place that checks cycles and
 * the flat Inbox. Moving to where it already is changes nothing and records nothing.
 */
export function moveTask(ctx: Ctx, id: string, to: MoveTarget): Task {
  return transaction(ctx.db, () => {
    const task = getTask(ctx, id)
    const descendants = liveDescendants(ctx, id)

    if (to.section === 'inbox' && descendants.length > 0)
      throw new DaybreakError('invalid', 'A task with subtasks cannot go into Inbox')
    if (to.parentId !== null) {
      const parent = getTask(ctx, to.parentId)
      if (parent.section !== 'projects')
        throw new DaybreakError('invalid', `#${parent.id} is not a project task`)
      if (parent.id === id || descendants.some((d) => d.id === parent.id)) {
        throw new DaybreakError('invalid', 'A task cannot move under itself or its own descendant')
      }
      // Only top-level projects get an inbox. One that came along when its project was nested
      // still takes reordering within it.
      const staying = task.section === 'inbox' && task.parentId === parent.id
      if (to.section === 'inbox' && parent.parentId !== null && !staying)
        throw new DaybreakError('invalid', 'Only top-level projects have an inbox')
    }

    const all = liveChildren(ctx, to.parentId, to.section)
    const siblings = all.filter((s) => s.id !== id)
    const position = positionFor(siblings, { afterId: to.afterId, beforeId: to.beforeId })

    // Where it lands among the other siblings, to detect a no-op.
    const index =
      to.afterId !== undefined
        ? siblings.findIndex((s) => s.id === to.afterId) + 1
        : to.beforeId !== undefined
          ? siblings.findIndex((s) => s.id === to.beforeId)
          : siblings.length
    if (
      task.parentId === to.parentId &&
      task.section === to.section &&
      all.findIndex((s) => s.id === id) === index
    ) {
      return task
    }

    const now = nowIso(ctx)
    ctx.db.run(
      'UPDATE tasks SET parent_id = ?, section = ?, position = ?, updated_at = ? WHERE id = ?',
      to.parentId,
      to.section,
      position,
      now,
      id,
    )
    if (task.section !== to.section) {
      for (const d of descendants.filter((x) => x.section === task.section)) {
        ctx.db.run(
          'UPDATE tasks SET section = ?, updated_at = ? WHERE id = ?',
          to.section,
          now,
          d.id,
        )
      }
    }
    recordEvent(ctx, 'moved', id, {
      from: { parentId: task.parentId, section: task.section, position: task.position },
      to: { parentId: to.parentId, section: to.section, position },
    })
    return getTask(ctx, id)
  })
}

/** Siblings as the tree shows them under the 'recent' rule; `keepId` is always kept. */
function visibleSiblings(
  ctx: Ctx,
  parentId: string | null,
  section: Task['section'],
  keepId?: string,
): Task[] {
  const nowMs = new Date(nowIso(ctx)).getTime()
  return liveChildren(ctx, parentId, section).filter((s) => {
    if (s.id === keepId || s.status === 'open') return true
    const openBelow = liveDescendants(ctx, s.id).some((d) => d.status === 'open')
    return !isRecentlyHidden(s, openBelow, nowMs)
  })
}

function expand(ctx: Ctx, id: string): void {
  ctx.db.run(
    'UPDATE tasks SET collapsed = 0, updated_at = ? WHERE id = ? AND collapsed <> 0',
    nowIso(ctx),
    id,
  )
}

/** True when the task has no live subtasks, so it can go into an inbox. */
function isFlat(ctx: Ctx, task: Task): boolean {
  return liveDescendants(ctx, task.id).length === 0
}

/**
 * Move into `parent` and expand it: as its last row (the end of its subtasks, or of its inbox
 * when it has no visible subtasks), or, when `first`, as its first row (the top of its inbox when
 * it has a visible one, else the top of its subtasks). The inbox is only used for a flat task.
 */
function moveInto(ctx: Ctx, task: Task, parent: Task, first = false): Task {
  const target: MoveTarget = { parentId: parent.id, section: parent.section }
  const inbox = visibleSiblings(ctx, parent.id, 'inbox').filter((s) => s.id !== task.id)
  const subtasks = visibleSiblings(ctx, parent.id, 'projects').filter((s) => s.id !== task.id)
  const useInbox =
    parent.section === 'projects' &&
    parent.parentId === null &&
    inbox.length > 0 &&
    (first || subtasks.length === 0) &&
    isFlat(ctx, task)
  if (useInbox) {
    target.section = 'inbox'
    if (first) target.beforeId = inbox[0]!.id
    else target.afterId = inbox.at(-1)!.id
  } else if (first) {
    const head = liveChildren(ctx, parent.id, parent.section)[0]
    if (head) target.beforeId = head.id
  }
  const moved = moveTask(ctx, task.id, target)
  expand(ctx, parent.id)
  return moved
}

export function indent(ctx: Ctx, id: string): Task {
  return transaction(ctx.db, () => {
    const task = getTask(ctx, id)
    if (task.section === 'inbox') return task
    const sibs = visibleSiblings(ctx, task.parentId, task.section, id)
    const i = sibs.findIndex((s) => s.id === id)
    if (i <= 0) return task
    return moveInto(ctx, task, sibs[i - 1]!)
  })
}

export function outdent(ctx: Ctx, id: string): Task {
  return transaction(ctx.db, () => {
    const task = getTask(ctx, id)
    if (task.parentId === null) return task
    const parent = getTask(ctx, task.parentId)
    return moveTask(ctx, id, {
      parentId: parent.parentId,
      section: parent.section,
      afterId: parent.id,
    })
  })
}

export function moveUp(ctx: Ctx, id: string): Task {
  return transaction(ctx.db, () => {
    const task = getTask(ctx, id)
    const sibs = visibleSiblings(ctx, task.parentId, task.section, id)
    const i = sibs.findIndex((s) => s.id === id)
    if (i > 0) {
      return moveTask(ctx, id, {
        parentId: task.parentId,
        section: task.section,
        beforeId: sibs[i - 1]!.id,
      })
    }
    if (task.parentId !== null) {
      const parent = getTask(ctx, task.parentId)
      // The first subtask, just below its project's inbox: to the end of that inbox.
      if (task.section === 'projects' && parent.parentId === null && isFlat(ctx, task)) {
        const inbox = visibleSiblings(ctx, parent.id, 'inbox')
        if (inbox.length > 0)
          return moveTask(ctx, id, {
            parentId: parent.id,
            section: 'inbox',
            afterId: inbox.at(-1)!.id,
          })
      }
      const ps = visibleSiblings(ctx, parent.parentId, parent.section, parent.id)
      const pi = ps.findIndex((s) => s.id === parent.id)
      if (pi > 0) return moveInto(ctx, task, ps[pi - 1]!)
      // The top of the first project's inbox: up past the project, to the end of Inbox.
      if (task.section === 'inbox' && parent.parentId === null)
        return moveTask(ctx, id, { parentId: null, section: 'inbox' })
      return task
    }
    if (task.section === 'projects' && isFlat(ctx, task)) {
      return moveTask(ctx, id, { parentId: null, section: 'inbox' })
    }
    return task
  })
}

export function moveDown(ctx: Ctx, id: string): Task {
  return transaction(ctx.db, () => {
    const task = getTask(ctx, id)
    const sibs = visibleSiblings(ctx, task.parentId, task.section, id)
    const i = sibs.findIndex((s) => s.id === id)
    if (i < sibs.length - 1) {
      return moveTask(ctx, id, {
        parentId: task.parentId,
        section: task.section,
        afterId: sibs[i + 1]!.id,
      })
    }
    if (task.parentId !== null) {
      const parent = getTask(ctx, task.parentId)
      // The end of a project's inbox: to the top of the project's subtasks.
      if (task.section === 'inbox') {
        const head = liveChildren(ctx, parent.id, 'projects')[0]
        return moveTask(ctx, id, {
          parentId: parent.id,
          section: 'projects',
          ...(head && { beforeId: head.id }),
        })
      }
      const ps = visibleSiblings(ctx, parent.parentId, parent.section, parent.id)
      const pi = ps.findIndex((s) => s.id === parent.id)
      return pi < ps.length - 1 ? moveInto(ctx, task, ps[pi + 1]!, true) : task
    }
    if (task.section === 'inbox') {
      const first = liveChildren(ctx, null, 'projects')[0]
      return moveTask(ctx, id, { parentId: null, section: 'projects', beforeId: first?.id })
    }
    return task
  })
}
