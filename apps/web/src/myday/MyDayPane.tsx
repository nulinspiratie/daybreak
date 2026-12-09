import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Fragment, useCallback, useEffect, useMemo } from 'react'
import { useDay, useStatus } from '../api/hooks'
import { moveTo, runCommand } from '../keyboard/commands'
import type { Command } from '../keyboard/keymap'
import { reportWriteError, useCommandEnv } from '../keyboard/useKeyboard'
import { CONFIRM_NOTE_ID, ConfirmNote } from '../shell/ConfirmNote'
import { KeyHints } from '../shell/KeyHints'
import { longDate } from '../shell/TitleBar'
import { DragRow, dndId, type Indicator, useDrag, usePaneDrop } from '../tree/Dnd'
import { finishedIn, useVisibleDayItems } from '../ui/finished'
import { useUi } from '../ui/store'
import { AddField } from './AddField'
import { DayRow } from './DayRow'
import type { ProjectChoice } from './projectMatch'
import { useOpenProjects } from './useProjectPicker'

export function MyDayPane() {
  const today = useStatus().data?.today ?? ''
  const { data: day } = useDay(today)
  const active = useUi((s) => s.pane === 'day')
  const daySel = useUi((s) => s.daySel)
  const editingId = useUi((s) => (s.pane === 'day' ? s.editing?.id : undefined))
  const confirmId = useUi((s) => (s.pane === 'day' ? s.confirm?.id : undefined))
  const setUi = useUi((s) => s.set)
  const getEnv = useCommandEnv()
  const projects = useOpenProjects()
  const run = useCallback(
    (cmd: Command) => {
      const env = getEnv()
      if (env) void runCommand(cmd, env).catch(reportWriteError)
    },
    [getEnv],
  )
  const onFileInProject = useCallback(
    (id: string, project: ProjectChoice) => {
      const env = getEnv()
      if (env)
        void moveTo(env, id, { parentId: project.id, section: 'inbox' }).catch(reportWriteError)
    },
    [getEnv],
  )
  const dragOff = useUi((s) => s.editing !== null || s.picker !== null || s.projectAction !== null)
  const drag = useDrag()
  const paneDrop = usePaneDrop('day')

  const items = useVisibleDayItems(day)
  const finished = useMemo(() => finishedIn(items.map(({ task }) => task)), [items])
  const clearFinished = () => {
    const previous = useUi.getState().clearedDay
    setUi({
      clearedDay: {
        date: today,
        tasks: new Map([...(previous?.date === today ? previous.tasks : []), ...finished]),
      },
      ...(daySel !== null && finished.has(daySel) && { daySel: null }),
    })
  }
  const dndIds = useMemo(() => items.map((i) => dndId('day', i.task.id)), [items])
  // The insertion line: on the dragged row itself as the list sorts (within My Day), else on a
  // neighbour of the slot (a task from the tree).
  const at = drag.over === 'day' ? drag.day : null
  const indicator = (id: string): Indicator | undefined => {
    if (!at || !drag.active) return undefined
    if (drag.active.pane === 'day') return drag.active.id === id ? { depth: 'full' } : undefined
    if (at.beforeId === id) return { depth: 'full' }
    if (at.afterId === id) return { depth: 'full', at: 'bottom' }
    return undefined
  }
  // Core's numbers: cancelled items are left out of both.
  const done = day?.doneCount ?? 0
  const total = day?.totalCount ?? 0
  const percent = total === 0 ? 0 : Math.round((done / total) * 100)

  // The edited task left the list (rescheduled elsewhere, deleted): end editing so keys work again.
  useEffect(() => {
    if (day && editingId !== undefined && !day.items.some((i) => i.task.id === editingId))
      setUi({ editing: null })
  }, [day, editingId, setUi])

  const onSelect = useCallback((id: string) => setUi({ daySel: id, pane: 'day' }), [setUi])
  // Controls select the row and run the same command as the key, so a click follows the same rules.
  const onRowCommand = useCallback(
    (id: string, cmd: Command) => {
      setUi({ daySel: id, pane: 'day' })
      run(cmd)
    },
    [setUi, run],
  )
  const onToggleDone = useCallback((id: string) => onRowCommand(id, 'status.done'), [onRowCommand])
  const onDoing = useCallback((id: string) => onRowCommand(id, 'mark.doing'), [onRowCommand])
  const onEditTitle = useCallback((id: string) => onRowCommand(id, 'edit.start'), [onRowCommand])
  // Blur from the title editor; one that comes after editing moved elsewhere is ignored.
  const onLeaveEdit = useCallback(
    (id: string) => {
      if (useUi.getState().editing?.id === id) run('edit.exit')
    },
    [run],
  )

  return (
    <section
      ref={paneDrop}
      className="pane pane--day"
      aria-label="My Day"
      data-active={active}
      tabIndex={-1}
      onFocus={() => setUi({ pane: 'day' })}
    >
      <div className="dayhead">
        <div className="dayhead__title">
          <h2>My Day</h2>
          <span className="dayhead__date">{today ? longDate(today) : ''}</span>
        </div>
        <span className="dayhead__grow" />
        <div className="dayhead__progress">
          <button
            type="button"
            className="btn"
            disabled={finished.size === 0}
            onClick={clearFinished}
          >
            Clear finished
          </button>
          <span className="dayhead__count">
            {done} of {total} done
          </span>
          <div
            className="progress"
            role="progressbar"
            aria-label="Done today"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
          >
            <div className="progress__fill" style={{ width: `${percent}%` }} />
          </div>
        </div>
      </div>

      <div className="daybody">
        <div className="daylist" role="list" aria-label="Today's tasks">
          <SortableContext items={dndIds} strategy={verticalListSortingStrategy}>
            {items.map((item) => (
              <Fragment key={item.task.id}>
                <DragRow
                  pane="day"
                  id={item.task.id}
                  disabled={dragOff}
                  indicator={indicator(item.task.id)}
                  activeClass="dragrow--source"
                >
                  <DayRow
                    item={item}
                    selected={active && daySel === item.task.id}
                    editing={editingId === item.task.id}
                    onSelect={onSelect}
                    onToggleDone={onToggleDone}
                    onDoing={onDoing}
                    onLeaveEdit={onLeaveEdit}
                    projects={projects}
                    onFileInProject={onFileInProject}
                    onEditTitle={onEditTitle}
                    describedBy={confirmId === item.task.id ? CONFIRM_NOTE_ID : undefined}
                  />
                </DragRow>
                {confirmId === item.task.id && <ConfirmNote />}
              </Fragment>
            ))}
          </SortableContext>
        </div>
        <AddField today={today} />
        <div className="dayspace" />
        {day && items.length === 0 && (
          <p className="dayempty">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16">
              <path
                d="M2 8h9M8 4.5 11.5 8 8 11.5M14 3v10"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {day.items.length === 0
              ? 'Drag tasks in from the tree, or press T on a selected task'
              : 'No remaining tasks for today'}
          </p>
        )}
      </div>
      <KeyHints pane="day" />
    </section>
  )
}
