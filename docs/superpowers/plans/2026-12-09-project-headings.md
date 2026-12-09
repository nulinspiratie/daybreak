# Project headings implementation plan

> **For agentic workers:** Execute this plan task by task using the executing-plans skill. Use subagent-driven-development only if the user requests delegation. Steps use checkbox syntax for tracking.

**Goal:** Make top-level projects easy to scan by removing their tree and detail checkboxes, aligning their names with the main headings, and making finishing and deleting them deliberate actions.

**Architecture:** Keep projects as tasks in storage. Add a project-action confirmation dialog above the existing command, mutation queue, and undo paths. Change only top-level project presentation; nested tasks, scheduling, and the existing completion visibility rules stay intact.

**Tech stack:** React 19, TypeScript, Zustand, TanStack Query, existing CSS tokens, Vitest, Bun, Biome. Use the native HTML dialog element without adding dependencies.

**Spec:** The approved proposal in this session, plus [design.md](../../design.md), [spec.md](../../spec.md), and [keyboard.md](../../keyboard.md). The project-specific requirements below supersede their generic checkbox and immediate-delete behavior for top-level projects only. Update those documents during implementation.

## Global constraints

- Windows 11 desktop only for V1.
- Work task data must not enter this repository or leave the secure work environment. All validation uses fictional data and a scratch data folder outside the repository.
- All logic in TypeScript. No database migration, new status, archive screen, or API endpoint.
- Projects remain tasks with `section === 'projects' && parentId === null`. Depth alone must not determine project identity.
- Rows remain 26 px tall, with 22 px per nesting level and the existing 10 px spacing between top-level projects.
- Use existing light/dark tokens and keep text contrast at least 4.5:1.
- Preserve scheduling, Doing, Worked on, cancellation, notes, links, keyboard navigation, and drag/reorder semantics.
- All writes use the existing queue. Errors use `reportWriteError`, with an error visible in the dialog when it stays open.
- Stage only this task's files. Commit coherent, validated steps; never bypass hooks or push without permission.
- Use code-free implementation steps. Derive implementation from the contracts and tests below.

## Product contract

### Layout

- A top-level project's title or title editor starts at exactly the same horizontal coordinate as the main INBOX and PROJECTS heading text.
- Its expand/collapse chevron sits just left of the title. The drag handle remains available on hover without overlapping the day label, chevron, or title.
- Remove the checkbox element and its reserved space, including from new-project drafts. Do not substitute an icon.
- Project names and title editors use 14 px semibold text, compared with 13 px task text. Keep them compact, not H1-sized.
- Keep semibold project names, selection rings, linked-selection marks, notes/link icons, and collapsed progress counts.
- Keep project INBOX and TASKS labels one level deeper. Do not move ordinary task rows or their checkboxes.
- The detail title row has no checkbox for a top-level project. The Status area's Done action is labelled "Finish project"; a finished project has an explicit "Reopen project" action.
- Keep the My Day row checkbox: projects deliberately scheduled there remain actionable day items. It must invoke the same project finish confirmation.
- Tree drag previews of a top-level project have no checkbox. Drop indicators reflect the actual projected placement while horizontal drag deltas still change logical depth every 22 px.

### Lifecycle

- "Finish project", Space on an open project, and its My Day checkbox all open a confirmation dialog before any write, even when the project is empty or has no open descendants.
- The dialog identifies the project and reports the number of open descendant tasks that will also finish, including project-inbox tasks.
- Confirmation uses the existing `status: 'done'` operation, with `withOpenDescendants: true` when required. Already done/cancelled descendants retain their statuses.
- Finishing preserves history and follows existing tree visibility: recent completion remains visible, later hiding follows the 24-hour rule, and Show completed reveals the project. Do not call this a separate archive.
- Reopen uses the existing operation and restores precisely the descendants closed together with the project.
- Del in the tree, Shift+Del in either pane, and a detail-panel "Delete project..." button always ask before deleting a top-level project.
- Backspace on an emptied saved project's title editor also asks before deletion. Cancelling an unsaved project draft remains immediate and creates no dialog.
- Deletion confirmation identifies the project and reports every live descendant that will be deleted, including cancelled, old completed, hidden, collapsed, and project-inbox tasks.
- Delete remains soft deletion of the entire subtree, with the existing toast and Z/Ctrl+Z undo.
- Del in My Day still only removes the selected item from today, including when it is a project.
- Ordinary task deletion and nested-parent completion retain their current behavior. X retains the existing cancellation and parent double-press behavior.
- Space on a finished project reopens it as today; it must not open a finish dialog.

### Confirmation and failure behavior

- Use one native modal dialog for finish and delete. Give it an accessible title and description, and focus Cancel initially.
- Opening the dialog does not move selection, close details, modify cache data, write an event, or create an undo entry.
- Read the existing all-completed tree for the summary. Never infer descendant counts from visible flattened rows or `totalCount`, which excludes cancelled tasks.
- Disable the action until the complete tree has loaded successfully. A failed summary request shows an error with Retry and Cancel; it must never show a guessed zero count.
- Counts describe the loaded snapshot. Do not claim conditional/concurrency-safe deletion: the existing API deletes the live subtree when it processes the request.
- Cancel and Esc dismiss without writes and restore focus to the opener if it still exists, otherwise to the originating pane.
- Enter on initial Cancel cancels; repeated Space/Del must never confirm. Tab stays inside the dialog.
- While open, global task commands, capture-on-window-focus, and drag activation stand aside.
- During submission disable both actions, prevent duplicate submissions, and do not close the dialog via Esc.
- Close after success. On failure, keep the dialog open, report the error, restore enabled controls, and leave selection/details intact.
- A server `needs_confirmation` failure is surfaced; never silently retry a finish with broader consequences.

## File structure

All paths below are relative to the repository root.

| Path | Responsibility |
| --- | --- |
| `apps\web\src\tree\flatten.ts` | Shared top-level-project predicate alongside existing task/header predicates. |
| `apps\web\src\tree\TreeRow.tsx` | Project-only leading controls and checkbox omission, including drafts. |
| `apps\web\src\tree\Dnd.tsx` | Project drag-card appearance and projected placement indicator metadata. |
| `apps\web\src\theme\global.css` | Project leading-control geometry, projected drop alignment, dialog styling. |
| `apps\web\src\keyboard\commands.ts` | Project action requests and confirmed operations over existing status/delete/undo helpers. |
| `apps\web\src\ui\store.ts` | Pending project action and ID replacement/removal handling. |
| `apps\web\src\shell\ProjectActionDialog.tsx` (new) | Modal summary loading, safe focus, submission, cancellation, and errors. |
| `apps\web\src\App.tsx` | Mount the project-action dialog outside the draggable pane content. |
| `apps\web\src\keyboard\useKeyboard.ts` | Global-key guard while the project dialog owns focus. |
| `apps\web\src\detail\DetailPanel.tsx` | Project-specific finish/reopen/delete controls and hints. |
| `apps\web\src\myday\AddField.tsx` | Do not focus capture while a project action is pending. |
| `apps\web\src\tree\TreePane.tsx`, `apps\web\src\myday\MyDayPane.tsx` | Disable row drag activation while a project action is pending. |
| `apps\web\test\TreeRow.test.tsx`, `apps\web\test\commands.test.ts`, `apps\web\test\DetailPanel.test.tsx`, `apps\web\test\useKeyboard.test.ts`, `apps\web\test\liveUpdates.test.tsx`, `apps\web\test\writeFailures.test.tsx` | Extend relevant existing behavior and regression tests. |
| `apps\web\test\ProjectActionDialog.test.tsx` (new) | Dialog-specific accessibility, counts, loading, focus, and failure tests. |
| `docs\design.md`, `docs\spec.md`, `docs\keyboard.md` | Document the shipped project layout and lifecycle exceptions. |

Do not split the existing command module or introduce a generic modal framework. No changes are planned in core/server: their subtree, completion, deletion, and restore operations already provide the required semantics.

## Task 1: Render top-level projects as headings

**Intent:** Fix scanning and alignment without changing task structure or interaction.

**Files:** `apps\web\src\tree\flatten.ts`, `apps\web\src\tree\TreeRow.tsx`, `apps\web\src\tree\Dnd.tsx`, `apps\web\src\theme\global.css`, `apps\web\test\TreeRow.test.tsx`, `docs\design.md`.

**Interface/contract:**

- Add `isTopLevelProject(task: Pick<Task, 'section' | 'parentId'>): boolean` in the existing flatten module. Import `Task` as a type.
- Keep `TreeRowProps`, fold/navigation callbacks, `FlatRow.depth`, drag projections, and persisted task data unchanged.
- Use a project-specific leading-control layout/class. Keep the existing day width; compact the handle/chevron group so the title starts at the section-heading coordinate.
- Mark depth-zero Projects drop placements distinctly if needed for CSS; preserve every existing nested/inbox placement and the 22 px depth calculation.
- Drag-card checkbox omission follows source task identity, not an arbitrary depth-zero projection of a nested task.

**Behavior:**

- Given an open, closed, empty, collapsed, or draft top-level project, when rendered in the tree, then it has a chevron and semibold title without a checkbox or checkbox placeholder.
- Given an Inbox, project-inbox, or nested task, when rendered, then its checkbox and layout are unchanged.
- Given a project is selected, edited, linked, or has a link, when interacted with, then existing selection, editing, collapse, scheduling, and link behavior still works.
- Given a project is dragged or another task is projected to Projects root, when a drop is previewed, then the preview/indicator matches the appropriate project layout without altering logical depth.

**Verification command / failing tests:**

`bun run test --project web apps\web\test\TreeRow.test.tsx apps\web\test\TreePaneLinks.test.tsx apps\web\test\projectDrop.test.ts`

New failing cases must cover project checkbox omission, project draft omission, and retained nested/task checkboxes. Component tests cannot prove pixel geometry; the browser check below is mandatory.

- [ ] Add the focused failing cases to the existing row tests; retain ordinary task fixtures as actual non-projects.
- [ ] Run the targeted command and confirm the failures demonstrate the missing behavior.
- [ ] Implement the project predicate and project-only row, draft, and drag-card layout.
- [ ] Run the targeted tests and typecheck.
- [ ] In a scratch-data browser run, measure project title/editor and both main heading rectangles. Require horizontal difference <= 1 CSS pixel. Check hover controls do not overlap scheduled labels. Confirm project bucket labels remain one 22 px level deeper.
- [ ] Check collapsed/empty projects and drag indicators at root and nested positions in light/dark themes and a snapped-width window.
- [ ] Update the Tree layout documentation and commit only this coherent, validated step.

## Task 2: Add the shared project confirmation path

**Intent:** Prevent project finish/delete writes until an explicit confirmation and preserve existing undo behavior.

**Dependency:** Task 1's shared project predicate.

**Files:** `apps\web\src\keyboard\commands.ts`, `apps\web\src\ui\store.ts`, `apps\web\src\shell\ProjectActionDialog.tsx`, `apps\web\src\App.tsx`, `apps\web\src\keyboard\useKeyboard.ts`, `apps\web\src\myday\AddField.tsx`, `apps\web\src\tree\TreePane.tsx`, `apps\web\src\myday\MyDayPane.tsx`, `apps\web\src\theme\global.css`, relevant existing command/keyboard/focus/failure tests, `apps\web\test\ProjectActionDialog.test.tsx`, `docs\spec.md`, `docs\keyboard.md`.

**Interface/contract:**

- Extend `UiState` with `projectAction: { taskId: string; action: 'finish' | 'delete' } | null`, initially null. Include it in `replaceId`/`dropId` handling.
- Export `requestProjectAction(env: CommandEnv, task: Task, action: 'finish' | 'delete'): void`. It installs the pending action and clears the old parent-close note without writing.
- Export `confirmProjectAction(env: CommandEnv, task: Task, action: 'finish' | 'delete'): Promise<void>`. Call only for the loaded project matching the still-pending ID and action; reject a mismatch visibly rather than acting on another selection.
- Finish delegates to the existing recorded status operation with explicit confirmation. Do not fabricate a four-second `UiState.confirm` to bypass it; pass the authorized intent internally.
- Delete delegates to existing delete/restore/toast behavior. Move selection and close detail only after a successful delete, using the then-current pane/selection so unrelated selection is not overwritten.
- Ordinary task paths continue using existing status/delete functions. Guard project requests using task identity, including detail/My Day targets without a visible tree row.
- Route saved-project `edit.deleteEmpty` through the same request path. Keep unsaved-draft discard behavior unchanged.
- `ProjectActionDialog(): React.ReactElement | null` reads pending action and `useTree('all')`, finds the project recursively, and counts its live descendants recursively. Open count is all descendants with `status === 'open'`; deletion count includes all statuses.
- Use latest `useCommandEnv()` for submission, not the tree selection that happened to open the dialog. Use local loading/submitting/error state, not a new global workflow state machine.
- If the project is absent or no longer top-level, show that it is unavailable and disable the action; Cancel remains available.
- Mount the host alongside the picker. Use native dialog focus management and explicit Cancel focus. The global-key and capture/drag guards inspect `projectAction`.

**Behavior:**

- Given an open project, when Space or its My Day checkbox is used, then the dialog opens with no PATCH or undo entry.
- Given a project selected in the tree or shown in details, when Del/Shift+Del requests actual deletion, then selection/details remain unchanged until confirmed success.
- Given a project in My Day, when Del is pressed, then only its scheduled day is cleared and no project dialog opens.
- Given hidden completed/cancelled and project-inbox descendants, when the summary loads, then deletion counts all of them and finish counts only open descendants.
- Given Cancel, Esc, or a held key, when the dialog is open, then no task mutation occurs.
- Given confirmed success, when finish/delete completes, then existing history, toast, restoration, and undo selection rules are retained.
- Given a failed read or write, when the failure occurs, then there is a visible error, no success toast/undo entry, and no premature selection/detail loss.
- Given an ordinary nested parent or task, when closed/deleted, then its current double-press or immediate-delete behavior is unchanged.

**Verification command / failing tests:**

`bun run test --project web apps\web\test\commands.test.ts apps\web\test\useKeyboard.test.ts apps\web\test\ProjectActionDialog.test.tsx apps\web\test\liveUpdates.test.tsx apps\web\test\writeFailures.test.tsx`

Adjust existing tests whose fixtures intentionally represent top-level projects to confirm the new dialog. Do not rewrite all fixtures into nested tasks to hide the changed requirement. Keep focused regression cases for ordinary parents/tasks.

- [ ] Add failing command cases for empty/project-with-descendants finish, tree delete, My Day Shift+Del, detail target identity, empty saved-title deletion, unsaved-draft discard, and unchanged My Day Del.
- [ ] Add failing dialog cases for correct full-tree counts, initial Cancel focus, Esc/Cancel, summary failure, failed submission, and single submission on repeated activation.
- [ ] Add key/focus guard cases proving the dialog blocks task commands and focus-on-return capture.
- [ ] Run the targeted command and verify the new cases fail for the missing confirmation path.
- [ ] Implement state, shared request/confirmed operations, host, error handling, and ownership guards.
- [ ] Run the targeted tests and typecheck. Verify finish/reopen and delete/restore through the existing undo path, including project-inbox descendants.
- [ ] In the browser, verify native focus containment, Cancel-first Enter, Esc, held Space/Del, disabled drag/capture, loading failure, and write failure behavior.
- [ ] Document project finish/delete keyboard exceptions and unchanged visibility/storage semantics; commit the validated step.

## Task 3: Expose deliberate project actions in details

**Intent:** Make project lifecycle actions discoverable after removing the checkbox.

**Dependency:** Task 2.

**Files:** `apps\web\src\detail\DetailPanel.tsx`, `apps\web\test\DetailPanel.test.tsx`, `apps\web\src\theme\global.css` if needed, `docs\design.md`, `docs\keyboard.md`.

**Interface/contract:**

- Detect project identity using `isTopLevelProject(found.task)`, including the My Day fallback.
- Omit only the project's title checkbox. Ordinary detail and subtask checkboxes remain unchanged.
- Relabel the project Done control "Finish project" and route it through `setDetailStatus`'s shared confirmation path. On an already done project, retain its selected status display.
- Provide "Reopen project" for a closed project using the existing Open operation.
- Add a low-emphasis "Delete project..." button using `requestProjectAction`; no direct API write from the panel.
- Project keyboard hints say Space/Finish project when open and Space/Reopen project when done. Preserve the other task shortcuts.
- Keep schedule/status marks, cancellation, links, notes, and subtasks in their existing places.

**Behavior:**

- Given project details, when displayed, then there is no title checkbox and finish/delete are discoverable without keyboard knowledge.
- Given Finish project or Delete project is clicked, when requested, then the same dialog identifies the shown project, even if the tree selection is a header.
- Given a finished project, when Reopen project is clicked, then its existing recorded reopen behavior is used.
- Given ordinary task details, when displayed or manipulated, then current title/subtask checkboxes and controls remain unchanged.

**Verification command / failing tests:**

`bun run test --project web apps\web\test\DetailPanel.test.tsx apps\web\test\ProjectActionDialog.test.tsx apps\web\test\commands.test.ts`

- [ ] Add failing cases for project-only checkbox omission, action labels, header selection targeting, and unchanged ordinary-task controls.
- [ ] Run the targeted command and verify the new failures.
- [ ] Implement the project-specific controls and hints using the shared paths.
- [ ] Run the targeted tests and typecheck.
- [ ] Update detail-panel and shortcut documentation and commit the validated step.

## Final verification and handoff

- [x] Run `bun run check`. Fix only failures introduced by or tightly coupled to these changes.
- [x] Run `bun run smoke` to verify the production bundle and scratch server.
- [x] Run one fictional-data end-to-end check using a seeded project with nested and project-inbox tasks: finish from details; reopen; cancel deletion; confirm deletion; undo. Command tests cover Space, and automated subtree tests verify full placement/status restoration.
- [x] Verify Show completed reveals an older finished project without adding archive state.
- [x] Recheck title/editor alignment with measured <= 1 CSS pixel difference, project header indentation, non-overlapping hover controls, and drag placement at root/nested depths.
- [x] Confirm updated product docs state the shipped behavior and the final implementation is committed, with no work data staged.
- [ ] Report the checks, commits, and required activation steps. For a production/start.cmd run, rebuild and restart; for Vite development, hot reload suffices. Tell the user to try alignment, finish/cancel, delete/cancel, and Undo. Do not claim implementation during the planning handoff.

### Execution results

Tasks 1 through 3 are implemented and committed. Their checklists above retain the original TDD procedure.

- `bun run check`: lint and typecheck passed; 1,128 Vitest tests passed, one skipped; Bun SQLite smoke passed.
- `bun run smoke`: production build and scratch-server checks passed. Vite reports the existing bundle-size warning.
- Browser measurements: project titles and editors start at x = 93 px, matching the main headings (0 px difference). Font size is 14 px and rows remain 26 px tall. Project bucket headings remain 22 px deeper. Light/dark and 800 px-wide layouts were checked.
- Browser drag checks: project preview omits the checkbox; root drop indicator starts at x = 93 px. A one-level nested projection uses the existing task start at x = 165 px and reports Level 2. Escape cancels without moving the project.
- Browser lifecycle checks: finish closed 14 open descendants; reopening restored open tasks while an already-done task stayed done. Deletion counted 18 descendants; Cancel retained the project; confirmed deletion removed it; Z restored it and its project-inbox tasks at the original position.
- Browser visibility check: an old finished project was initially hidden and appeared with Show completed.
- Browser modal checks covered Cancel-first focus, Enter cancellation, Escape, and Tab containment. Automated tests cover failed summary/write requests, Retry, duplicate submissions, held keys, and global command/capture guards.
- Direct review covered the shared status/delete paths, pending-action state, project-only layout, and detail controls. No additional blocking findings.
