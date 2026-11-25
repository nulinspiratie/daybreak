import type { DayView, Task, TreeNode, TreeView } from '@daybreak/core'
import { useMemo } from 'react'
import { type ClearedTasks, type UiState, useUi } from './store'

export function finishedIn(tasks: readonly Task[]): ClearedTasks {
  const finished = new Map<string, Task['closedAt']>()
  for (const task of tasks) {
    if (task.status !== 'open') finished.set(task.id, task.closedAt)
  }
  return finished
}

export function finishedInTree(tree: TreeView | undefined): ClearedTasks {
  const finished = new Map<string, Task['closedAt']>()
  const visit = (node: TreeNode): boolean => {
    let closed = node.status !== 'open'
    for (const child of node.children) {
      if (!visit(child)) closed = false
    }
    if (closed) finished.set(node.id, node.closedAt)
    return closed
  }
  if (tree) for (const node of [...tree.inbox, ...tree.projects]) visit(node)
  return finished
}

function isCleared(task: Task, cleared: ClearedTasks): boolean {
  return task.status !== 'open' && cleared.get(task.id) === task.closedAt
}

export function visibleDayItems(day: DayView | undefined, cleared: UiState['clearedDay']) {
  if (!day) return []
  if (!cleared || cleared.date !== day.date) return day.items
  return day.items.filter(({ task }) => !isCleared(task, cleared.tasks))
}

export function filterFinishedTree(tree: TreeView, cleared: ClearedTasks): TreeView {
  if (cleared.size === 0) return tree
  let hidden = 0
  const filter = (nodes: TreeNode[]): TreeNode[] =>
    nodes.flatMap((node) => {
      const children = filter(node.children)
      // Keep the path to any item that is still visible, including an open subtask.
      if (children.length === 0 && isCleared(node, cleared)) {
        hidden++
        return []
      }
      return children.every((child, i) => child === node.children[i]) &&
        children.length === node.children.length
        ? [node]
        : [{ ...node, children }]
    })
  const inbox = filter(tree.inbox)
  const projects = filter(tree.projects)
  return hidden === 0
    ? tree
    : { ...tree, inbox, projects, hiddenCompletedCount: tree.hiddenCompletedCount + hidden }
}

export function useVisibleTree(tree: TreeView | undefined) {
  const cleared = useUi((s) => (s.showCompleted ? null : s.clearedTree))
  return useMemo(
    () => (tree && cleared ? filterFinishedTree(tree, cleared) : tree),
    [tree, cleared],
  )
}

export function useVisibleDayItems(day: DayView | undefined) {
  const cleared = useUi((s) => s.clearedDay)
  return useMemo(() => visibleDayItems(day, cleared), [day, cleared])
}
