import type { Ctx } from './ctx'
import { nowIso, today } from './ctx'
import type { ISODate } from './dates'
import { transaction } from './db/adapter'
import { DaybreakError } from './errors'
import { recordEvent } from './events'
import { lastWorkedBefore } from './tasks/marks'
import { getTask, pathOf } from './tasks/rows'
import { dayView, schedule, scheduleToday } from './tasks/schedule'
import { setStatus } from './tasks/status'
import { liveKids } from './tasks/tree'
import type { ReviewChoice, ReviewItem, ReviewView, Status, Task } from './types'

const CHOICES: ReviewChoice[] = ['today', 'day', 'backlog', 'cancel', 'done']

type Group = ReviewItem['group']

const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0)

/** A review decision event that has not been undone. */
export interface Decision {
  eventId: number
  taskId: string
  reviewDate: ISODate
  choice: ReviewChoice
  group: Group
  previous: {
    scheduledOn: ISODate | null
    dayPosition: string | null
    status: Status
    closedAt: string | null
  }
  to?: ISODate
  closedIds?: string[]
}

/** Decisions whose data at `jsonPath` equals `value`, oldest first, skipping undone ones. */
function liveDecisions(
  ctx: Ctx,
  jsonPath: '$.reviewDate' | '$.previous.scheduledOn',
  value: ISODate,
): Decision[] {
  const rows = ctx.db.all<{ id: number; task_id: string; kind: string; data: string }>(
    `SELECT e.id, e.task_id, e.kind, e.data FROM events e
     WHERE e.kind IN ('review_today', 'review_day', 'review_backlog', 'review_cancel', 'review_done')
       AND json_extract(e.data, '${jsonPath}') = ?
       AND NOT EXISTS (SELECT 1 FROM events u
                       WHERE u.kind = 'review_undo' AND json_extract(u.data, '$.undoneEventId') = e.id)
     ORDER BY e.id`,
    value,
  )
  return rows.map((r) => {
    const data = JSON.parse(r.data)
    return {
      eventId: r.id,
      taskId: r.task_id,
      reviewDate: data.reviewDate,
      choice: r.kind.slice('review_'.length) as ReviewChoice,
      group: data.group,
      previous: data.previous,
      to: data.to,
      closedIds: data.closedIds,
    }
  })
}

/** Decisions made in the review of `date`. */
function decisionsOn(ctx: Ctx, date: ISODate): Decision[] {
  return liveDecisions(ctx, '$.reviewDate', date)
}

/** Decisions, in any review, about tasks that were scheduled on `date` when decided. */
export function decisionsLeaving(ctx: Ctx, date: ISODate): Decision[] {
  return liveDecisions(ctx, '$.previous.scheduledOn', date)
}

/** Open live tasks scheduled before `date`, oldest day first. */
function overdue(ctx: Ctx, date: ISODate, byId: Map<string, Task>): Task[] {
  const rows = ctx.db.all<{ id: string }>(
    `SELECT id FROM tasks WHERE scheduled_on < ? AND status = 'open' AND deleted_at IS NULL
     ORDER BY scheduled_on, day_position, id`,
    date,
  )
  return rows.map((r) => byId.get(r.id)!)
}

export function lastReviewDate(ctx: Ctx): string | null {
  return (
    ctx.db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'last_review_date'")?.value ??
    null
  )
}

function setLastReviewDate(ctx: Ctx, date: ISODate): void {
  ctx.db.run(
    `INSERT INTO meta (key, value) VALUES ('last_review_date', ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    date,
  )
  if (date === today(ctx)) {
    ctx.db.run(
      `INSERT INTO meta (key, value) VALUES ('tree_finished_cleared_at', ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      nowIso(ctx),
    )
  }
}

/**
 * The morning review for `date`: leftovers (open tasks scheduled before it), rebuilt from
 * the decision events. Items keep their original day and My Day order once decided.
 */
export function reviewView(ctx: Ctx, date: ISODate): ReviewView {
  const kids = liveKids(ctx)
  const byId = new Map<string, Task>()
  for (const list of kids.values()) for (const t of list) byId.set(t.id, t)
  const decisions = decisionsOn(ctx, date).filter((d) => byId.has(d.taskId))
  const decided = new Set(decisions.map((d) => d.taskId))

  const item = (task: Task, group: Group, d?: Decision): ReviewItem => ({
    task,
    path: pathOf(ctx, task.id),
    group,
    decision: d
      ? { choice: d.choice, ...(d.to !== undefined ? { date: d.to } : {}), seq: d.eventId }
      : null,
    workedOn: lastWorkedBefore(ctx, task.id, date),
    scheduledOn: task.scheduledOn,
    leftoverFrom: group === 'leftover' ? (d ? d.previous.scheduledOn : task.scheduledOn) : null,
  })
  const decidedIn = (group: Group) =>
    decisions.filter((d) => d.group === group).map((d) => item(byId.get(d.taskId)!, group, d))

  const before = new Map(decisions.map((d) => [d.taskId, d.previous]))
  const leftoverKey = (i: ReviewItem) => {
    const p = before.get(i.task.id) ?? i.task
    return [p.scheduledOn ?? '', p.dayPosition ?? '', i.task.id] as const
  }
  const leftovers = [
    ...decidedIn('leftover'),
    ...overdue(ctx, date, byId)
      .filter((t) => !decided.has(t.id))
      .map((t) => item(t, 'leftover')),
  ].sort((a, b) => {
    const [x, y] = [leftoverKey(a), leftoverKey(b)]
    return cmp(x[0], y[0]) || cmp(x[1], y[1]) || cmp(x[2], y[2])
  })

  const skipped =
    ctx.db.get(
      "SELECT 1 FROM events WHERE kind = 'review_skip' AND json_extract(data, '$.reviewDate') = ?",
      date,
    ) !== undefined
  return {
    date,
    leftovers,
    suggestions: [],
    sortedCount: leftovers.filter((i) => i.decision !== null).length,
    totalCount: leftovers.length,
    todayCount: dayView(ctx, date).totalCount,
    finished: lastReviewDate(ctx) === date && !skipped,
    skipped,
  }
}

/**
 * Apply a review choice to an item of the review and record it for undo. An item that is
 * already decided has its earlier decision undone first (recorded as a review_undo, so the
 * logs see a plain undo and a new decision); the same choice again changes nothing.
 */
export function decide(
  ctx: Ctx,
  date: ISODate,
  taskId: string,
  choice: ReviewChoice,
  targetDate?: ISODate,
): ReviewView {
  if (!CHOICES.includes(choice))
    throw new DaybreakError('invalid', `Unknown review choice: ${choice}`)
  if (choice === 'day' && targetDate === undefined) {
    throw new DaybreakError('invalid', 'Another day needs a target date')
  }
  return transaction(ctx.db, () => {
    const view = reviewView(ctx, date)
    const current = [...view.leftovers, ...view.suggestions].find((i) => i.task.id === taskId)
    if (!current) {
      throw new DaybreakError('invalid', `Task #${taskId} is not in this review`, {
        id: taskId,
      })
    }
    const was = current.decision
    if (was) {
      if (was.choice === choice && (choice !== 'day' || was.date === targetDate)) return view
      revert(ctx, decisionsOn(ctx, date).find((d) => d.eventId === was.seq)!)
    }
    const { group } = current
    const task = was ? getTask(ctx, taskId) : current.task
    const data: Record<string, unknown> = {
      reviewDate: date,
      group,
      previous: {
        scheduledOn: task.scheduledOn,
        dayPosition: task.dayPosition,
        status: task.status,
        closedAt: task.closedAt,
      },
    }
    if (choice === 'today') data.to = scheduleToday(ctx, taskId).scheduledOn
    if (choice === 'day') data.to = schedule(ctx, taskId, targetDate!).scheduledOn
    if (choice === 'backlog' && group === 'leftover') schedule(ctx, taskId, null)
    if (choice === 'cancel' || choice === 'done') {
      const status = choice === 'cancel' ? 'cancelled' : 'done'
      data.closedIds = setStatus(ctx, taskId, status, { withOpenDescendants: true }).changedIds
    }
    recordEvent(ctx, `review_${choice}`, taskId, data)
    return reviewView(ctx, date)
  })
}

/**
 * Revert the latest decision of the review of `date` that is not undone yet.
 * Reads only events, so it works after a restart. Nothing to undo is a no-op.
 */
export function undoDecision(ctx: Ctx, date: ISODate): ReviewView {
  return transaction(ctx.db, () => {
    // A decision on a task deleted since is not shown, so Z passes over it.
    const live = (d: Decision) =>
      ctx.db.get('SELECT 1 FROM tasks WHERE id = ? AND deleted_at IS NULL', d.taskId) !== undefined
    const last = decisionsOn(ctx, date)
      .filter((d) => d.group === 'leftover' && live(d))
      .at(-1)
    if (last) revert(ctx, last)
    return reviewView(ctx, date)
  })
}

/** Put the task back as it was before decision `d`, and record the undo. */
function revert(ctx: Ctx, d: Decision): void {
  const p = d.previous
  const now = nowIso(ctx)
  // "Not today" on a suggestion changed no task data, so undo writes no row (Ruling R12).
  const changedTask = !(d.choice === 'backlog' && d.group === 'suggestion')
  if (changedTask) {
    ctx.db.run(
      `UPDATE tasks SET scheduled_on = ?, day_position = ?, status = ?, closed_at = ?, updated_at = ?
       WHERE id = ?`,
      p.scheduledOn,
      p.dayPosition,
      p.status,
      p.closedAt,
      now,
      d.taskId,
    )
  }
  // A cancel or done closed the open subtree with it; reopen exactly those (Ruling R4).
  for (const id of d.closedIds ?? []) {
    if (id === d.taskId) continue
    ctx.db.run(
      "UPDATE tasks SET status = 'open', closed_at = NULL, updated_at = ? WHERE id = ? AND status != 'open'",
      now,
      id,
    )
  }
  recordEvent(ctx, 'review_undo', d.taskId, { undoneEventId: d.eventId })
}

export function skipReview(ctx: Ctx, date: ISODate): void {
  transaction(ctx.db, () => {
    recordEvent(ctx, 'review_skip', null, { reviewDate: date })
    setLastReviewDate(ctx, date)
  })
}

export function finishReview(ctx: Ctx, date: ISODate): void {
  setLastReviewDate(ctx, date)
}

/** True when today's review was neither finished nor skipped and has something in it. */
export function needsReview(ctx: Ctx): boolean {
  const date = today(ctx)
  if (lastReviewDate(ctx) === date) return false
  return reviewView(ctx, date).totalCount > 0
}
