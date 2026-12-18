# Daybreak: design spec

Taken from the design canvas (https://claude.ai/artifact/VQCavjAkzp3vyn4wKeLoYv). The canvas still says "Work Planner"; the app is now **Daybreak**. Where this file and the canvas disagree, this file wins. In particular the canvas still shows the old review keys (A/S/D/F) and "Drop"; the keys below replace them. The mock-ups' source files are in [`mockups/`](mockups/). Ideas that came up and were left out of V1 are in [`future-ideas.md`](future-ideas.md).

## Feel

Calm, quick, keyboard-first and mouse-friendly. A native-feeling Windows 11 tool, around the quality of Things 3 or Linear. Lists are the product, so row design matters more than anything else. No modal dialogs for routine actions. Finishing or deleting a top-level project is an infrequent exception: a modal identifies the project and affected descendant count, with Cancel focused initially.

## Theme tokens

Font: `'Segoe UI Variable Text', 'Segoe UI Variable', 'Segoe UI', Inter, system-ui, sans-serif`, base size 13 px. Monospace for paths and links: `Consolas, 'Cascadia Mono', monospace`.

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| win | #F3F3F3 | #1C1C1C | Window background |
| pane | #FFFFFF | #272727 | Panels |
| pane2 | #FAFAFA | #232323 | Secondary surfaces |
| line | #E5E5E5 | #383838 | Dividers, indent guides |
| line2 | #C8C8C8 | #555555 | Key caps, stronger borders |
| cb | #8A8A8A | #9A9A9A | Empty checkbox border |
| text | #1B1B1B | #F2F2F2 | Primary text |
| text2 | #5C5C5C | #C4C4C4 | Secondary text, section headers |
| text3 | #6B6B6B | #A8A8A8 | Paths, hints |
| accent | #005FB8 | #5CC2F5 | Today, selection ring, primary buttons |
| onAccent | #FFFFFF | #0A1A24 | Text on accent |
| accentSoft | #E3EEFA | #1B3647 | Today chip, active button |
| doing | #DCEAF9 | #1B3647 | Row fill for Doing |
| overdue | #C42B1C | #FF99A4 | Overdue day label |
| near | #2B2B2B | #EDEDED | Day label tomorrow |
| far | #767676 | #8E8E8E | Day label two weeks+ |
| hover | #F3F3F3 | #303030 | Hover and selected fill |
| worked | #A85400 | #F0A35E | Worked-on mark |
| workedSoft | #FBEEE2 | #3B2B1D | Worked-on chip |
| done | #757575 | #9C9C9C | Done title |
| chip | #EFEFEF | #343434 | Neutral chip |

Review outcome tints (light): today #E3EEFA / #005FB8, another day #EFE8F8 / #6B3FA0, backlog #EDEDED / #4D4D4D, cancelled #FBE9E7 / #B3261E.

All text meets 4.5:1 contrast, including the palest day labels. Keep it that way.

## Main window

- Target 1440 × 900. Must work at 1280 × 720 and snapped to half the screen.
- Custom title bar, 40 px: app icon (a sun rising over a horizon on a dawn-sky rounded square; `apps/web/public/daybreak-small.svg` at this size, `daybreak.svg` from 32 px up), app name, today's date, an "Add to My Day" button, a "Morning review" button, then Windows-style minimise / maximise / close (46 × 40 each).
- Body: **tree on the left (~60%)**, **My Day on the right (~40%)**.
- **Task detail opens in place of My Day**, so the tree never shrinks. Esc returns to My Day.
- An accent outline marks the pane that receives keyboard commands, even when it has no rows. Only that pane highlights its selected row. Switching panes restores the other pane's selection.
- Each pane has its own shortcut footer. Tasks shows Inbox capture, adding the selection to My Day, editing, indenting and picking a day. My Day shows capture for today, reordering, starting, completing and taking a task off today. Both show Ctrl+Space to switch panes. "More shortcuts" expands the secondary actions in that pane. While typing, the active footer shows only the keys for the field.

### Tree

- Header: "Tasks", a "Show completed" toggle with the count of hidden done tasks, "New below", and one fold button: "Collapse all" while any parent is open, then "Expand all" (chevrons turned round) to open every parent again. "New below" adds a sibling of the selected task, a task at the top of the selected header's list, or a task at the top of Inbox if nothing is selected. With the keyboard, Enter edits the selected title and a second Enter opens its new sibling.
- "Clear finished" hides tasks already done or cancelled from the tree for the current app session. Finished parents with open descendants stay visible. "Show completed" reveals cleared tasks, and clearing the tree does not affect My Day.
- Starting the day also clears all existing done and cancelled tree items, including those finished during the review. Skipping the review does the same; a day with no leftovers starts automatically. This cleanup survives refreshes and server restarts. The normal "Show completed" mode stays unchanged: newly finished items remain visible, and the toggle can still reveal older ones. A same-day restart does not clear new completions again.
- Two section headers: **INBOX** (with open count and a small "+" that adds a task at the top of Inbox, like I) and **PROJECTS** (with count and a "+" that adds a project at the top). 11 px, semibold, uppercase, 0.04em letter spacing, text2. They are rows you can select (see "Selectable headers" below).
- An empty Inbox shows a dashed 26 px line in its place: "Inbox is empty · I or click to add a task". Clicking it adds a task. It is also the drop target for an empty Inbox: while a task that can go there is dragged over it (or over the Projects heading from below), it turns accentSoft with an accent border, says "Moves to Inbox", and shows the usual insertion line with its ring at level 1; the rows stay put.
- Double-click on a title edits it. Double-click elsewhere on a parent row folds or unfolds it.
- **Rows are 26 px tall**, about 30 visible at 900 px. 22 px per nesting level, drawn with faint vertical guide lines (1 px `line` colour every 22 px).
- Row anatomy, left to right: day column, drag handle (visible on hover), indent, chevron (if it has children), 16 px square checkbox (4 px radius), title, then on hover the quick actions with their keys (S, T, D), plus small icons if it has notes or a link. Collapsed parents show `done/total`.
- Top-level projects use compact 14 px semibold titles (task text is 13 px), not large headings. They have no checkbox; their names and title editors align with the main INBOX and PROJECTS headings, with the fold chevron just to their left. The day column and hover drag handle remain available. Project INBOX and TASKS labels sit one 22 px level deeper; ordinary task rows keep their existing indentation and checkboxes. Each top-level project after the first has 10 px of space above it, so the projects read as separate blocks. Tree drag cards omit the project's checkbox too, and root-project drop indicators align with the project title.
- A task with a link has an always-visible link button beside its title. Hovering shows the destination. Clicking opens it without selecting the row, editing the title or starting a drag; title clicks keep their usual behavior. This applies to Inbox, project inbox and project rows.

### Selectable headers

*(Added 2026-12-08.)* The headers are rows of the tree, not decoration. The top-level **INBOX** and **PROJECTS** headings, and the **INBOX** and **TASKS** headers inside each expanded top-level project, can be selected with ↑ ↓, Home, End, Alt+↑ ↓ or a click. A selected header gets the same grey fill and 1 px accent ring as a task row.
- **Enter** on a writable header opens a new item at the **top** of that list (a project, for PROJECTS). "New below" does the same. Esc drops the draft and puts the selection back on the header. Enter on a nested project's read-only INBOX header does nothing.
- Every other task command does nothing on a selected header: Space, X, S, W, T, D, B, Del, Shift+Del, Ctrl+O, O, Tab, Shift+Tab, Mod+↑ ↓, Mod+← →, → and F2. (← on a project's INBOX or TASKS header selects the project.)
- **Enter edits a task's title; F2 only renames** a task, and is blocked on a header. While editing a task, Enter still opens a new sibling directly below it, and ↑ ↓ skip the headers to edit the previous or next task.
- Every list-level creation goes to the **top** of its list: Enter on a header, the "+" buttons (INBOX, PROJECTS, a project's INBOX and TASKS), I, P, "New below" with nothing selected, and My Day's `N` and `@project` (they land at the top of Inbox or of the project's inbox; in My Day itself the task still goes to the end of the day).
- Dropping a dragged task on a writable header puts it at the top of that list while the header lights up (accentSoft fill, accent border and text). See "Project inbox" for what each header accepts.

### Project inbox

*(Added 2026-11-29; always shown since 2026-12-08.)* An expanded top-level project always shows two headers right under the project row, at the subtasks' depth: **INBOX** (its flat to-dos), then **TASKS** (the breakdown, as before). Both show even when empty, with their open count (0 when empty) and a small "+" (10.5 px, semibold, uppercase, `text3`, aligned with the rows' chevrons). A new project starts expanded, so its two headers are there from the start.
- Collapsing a top-level project hides both headers and everything under them; an empty collapsed project shows no `0/0` count. INBOX and TASKS cannot be collapsed on their own.
- The "+" on INBOX adds a task at the top of that inbox, like P; the "+" on TASKS adds a task at the top of the project's tasks.
- Inbox rows are ordinary 26 px task rows with the title in `text2`: lighter than the tree below. No children, no chevron.
- **P** (tree pane) opens a new task at the top of the inbox of the selected task's (or header's) top-level project, opening the project if it's collapsed. P does nothing in Inbox or with nothing selected. Shift doesn't change a letter, so Shift+I couldn't be used. *(Builder's call: P for project.)*
- Enter on a project inbox row (then Enter again) adds the next one below it, as everywhere; Tab does nothing (flat). Tab on a saved task always nests it under its previous sibling's TASKS, never into that sibling's inbox.
- Dragging: dropped over a project inbox row, a task lands in that inbox at that slot ("Level 2 · becomes a sibling of '…'"). Dropped on the INBOX header, it goes to the top of the inbox, which is how a task gets into an empty one ("goes to the top of the inbox of '…'"); a task with subtasks can't go in ("Can't drop here · Inbox only takes tasks without subtasks"). Dropped on the TASKS header, a task, with or without subtasks, goes to the top of the project's tasks, even when that list is empty: this is how a task leaves the inbox for TASKS. The top-level INBOX header takes flat tasks to the top of Inbox. For drops anywhere else, the inbox rows are skipped: a project counts as the row right above its first subtask.
- A nested project's carried-over inbox (see spec.md §5) keeps its rows and a read-only INBOX header without the "+": you can select it, but it takes no new tasks or drops from elsewhere. Its own tasks can still be reordered. A nested project has no TASKS header.
- My Day shows a project inbox task's path as the project ("Fridge 3 readout upgrade").
- The project's `done/total` counts its inbox too. The Markdown export lists the inbox first, as its own flat list under "Inbox:"; a nested project's inbox is an "- Inbox:" item at the top of its children.

### Day column

A fixed column (about 40–52 px, right-aligned, tabular numbers, 11 px) left of the tree. It shows the scheduled day:
- **Overdue:** the date (e.g. "6 Nov"), red, semibold.
- **Today:** "Today", accent blue, semibold.
- **Next six days:** weekday name ("Wed").
- **Later:** date ("20 Nov").
- Colour after today fades linearly from `near` (tomorrow) to `far` (14 days out), then stays `far`. Formula: `mix(near, far, min(1, (days - 1) / 13))`.
- Empty for done or cancelled tasks and for unscheduled tasks.

### My Day

- Header: "My Day", the date, "N of M done" and a 4 px progress bar (cancelled items are left out of both numbers).
- "Clear finished" hides today's already done or cancelled rows in this pane for the current app session. It leaves progress and task history unchanged. Tasks finished later stay visible until the next clear.
- **Rows are 44–46 px**: drag handle on hover, 18 px round checkbox, then two lines: the grey path (10.5–12 px, text3) above the title (13.5 px).
- A Doing row gets the `doing` fill and a semibold title. A "Start" (S) action appears on hover for open items.
- Inline add at the bottom: in navigate mode, N goes straight here from either pane, including when details are open. Enter saves the task at the top of Inbox, scheduled today, and selects it in My Day so S can start it or Mod+↑↓ can reorder it. Esc leaves the field without adding a task.
- **`@` files the task in a project** *(added 2026-11-29)*. Typing `@` at the start of the field or after a space opens a list above the field (below it when My Day's scroll area has too little room above, as on an empty day): the open top-level projects matching what follows the `@` (title prefix first, then a word's prefix, then letters in order, so "fr", "readout" and "f3" all find "Fridge 3 readout upgrade"; ties in tree order; at most 6). ↑↓ move, Enter or Tab (or a click) picks, Esc closes the list and keeps the text as typed. Picking removes the `@…` text and shows the project as a grey chip at the start of the field (× or Backspace at the start removes it); the placeholder says "Goes to the inbox of …, scheduled today". Enter then adds the task to the top of that project's inbox, scheduled today. The chip clears after each add. If the server refuses the add, the title and the project come back together, but only into an empty field with no project picked, so a newer capture is never mixed with it. `@` inside a word (an e-mail address) or followed by a space is plain text. `#` stays free for tags. The list says "Enter files it in the project's inbox · Esc keeps the @".
- Returning to the app window focuses the inline add field after checking the current day. It does not interrupt title editing, another text field, task details, a picker, dragging, a pending parent-close confirmation, or the morning review. An unfinished capture keeps its text and caret. Clicking a task or using the keyboard while the status check is pending takes precedence; leaving the window cancels the pending focus. Launching the app does not itself move focus to capture.
- With a project picked, the chip sits on the first line and the task text starts directly below it, using the remaining width of the field. Without a project picked, the field stays on one line.
- Del (or B) takes the selected task off today and shows "Removed '…' from My Day · Undo (Z)". The task stays in the tree. Shift+Del deletes the task itself.
- Dragging a My Day row onto the tree also takes it off today. While it's over the tree, the tree gets a grey frame, the card's title is struck through with "Remove from My Day" in red under it, and the bar under the tree says "Remove from My Day · the task stays in the tree · Esc cancels".
- Double-click on a title edits it. While editing an existing My Day title, `@` opens the same project list as the add field. Enter, Tab or a click picks a project, removes the `@...` text and moves the task to the end of that project's inbox immediately, without leaving edit mode. Its scheduled day, My Day order, notes and status stay unchanged. Esc closes suggestions first; another Esc saves the title and leaves editing. The move can be undone with Z after leaving edit mode. Tasks with subtasks cannot move into an inbox; a refused move shows the server's error and leaves the task in its original location.
- Tasks with a link show the same clickable link button beside the title as in the tree.
- Empty state: "Drag tasks in from the tree, or press T on a selected task".

### Task detail panel

From top: path, "Back to My Day · Esc", a 20 px checkbox with the title, then:
- **Scheduled:** segmented buttons Today / Tomorrow / Pick a day… / No day (D opens the picker).
- **Status:** segmented Open / Doing (S) / Worked on (W) / Done (Space) / Cancelled (X).
- **Link:** monospace path or URL with an "Open" button; placeholder "Paste a file, folder or URL".
  HTTP and HTTPS URLs open in the default browser, and mailto URLs open in the default mail app. On Windows these use the registered URL handler through PowerShell; file and folder paths open through Explorer. Other platforms use their default opener.
- Pasting a single `http://` or `https://` URL into a task title replaces the task's Link without changing the title. This works in the tree, My Day rows and the detail panel. A new task row saves its pasted link with the title. Other text pastes normally.
- **In tree:** the path.
- **Notes · Markdown:** rendered Markdown; placeholder "Add notes — **bold**, - lists and `code` work."
  While editing, the notes field fills the remaining panel height, with a 140 px minimum.
  Subtasks keep their place below it; the panel scrolls when the contents exceed the available height.
  The Markdown preview stays sized to its content.
- **Subtasks · N of M done:** child rows with checkbox and day chip.
- Key hints along the bottom.

Top-level project details omit the title checkbox. The Done status action reads "Finish project", and a closed project's Open action reads "Reopen project". A low-emphasis "Delete project..." button sits below Notes. Finish and delete use the same confirmation dialog as the keyboard, even for an empty project; no status or history changes until confirmation succeeds. The finish count includes open descendant tasks, and the delete count includes all live descendants, including hidden completed/cancelled tasks and the project inbox. The full tree must load before confirmation is enabled; read/write failures are shown, never replaced with an empty count. Cancel and Esc leave the project unchanged. While a request is saving, controls and Esc are disabled to prevent duplicate operations. The My Day checkbox remains available for deliberately scheduled projects and uses this finish dialog too.

Finished projects follow the normal recent-completion rule and Show completed, rather than a separate archive. Reopen restores the descendants finished with the project. Deletion retains the existing Undo toast and history. Ordinary task checkboxes, nested-parent double-press confirmation and My Day's Del-to-unschedule behavior stay unchanged.

### Distant tasks

*(Added 2026-11-29.)* An open task scheduled more than 7 days after today (from day 8 on) is dimmed in place: its title, checkbox and day label at 50% opacity. Pointing at it, selecting it, editing it or linking it from My Day shows it at full strength. Closed, unscheduled and overdue tasks are never dimmed. No setting and no filter.

### Linked selection

*(Added 2026-11-29.)* While My Day has the keyboard, the task selected there is shown in the tree too:
- Its collapsed ancestors open, but only as a view: nothing is saved, and they fold back up when the selection moves to another My Day row. Switching to the tree keeps them open until My Day's selection next moves. Folding one of them (chevron or Mod+←) just closes it again; a refetch doesn't reopen it.
- The tree scrolls the row into view (nearest edge) and marks it with the hover fill and a 3 px accent bar on its left edge. The selected My Day row gets the same accent bar next to its usual ring, so the pair reads as one task. (The blue fill stays reserved for Doing.)
- The tree's own selection doesn't move; Ctrl+Space returns to it as before. *(Builder's call, open question in spec.md §10.)*
- A task not in the tree (a finished one cleared from it) has nothing to link to.

## Row states

Shown on the canvas at 150%; real size is 26 px tall, 22 px per level, 13 px font.

| State | Look |
| --- | --- |
| Open | Resting, no chrome |
| Hover | Drag handle, a ghost worked-on mark, quick actions with keys |
| Selected | Grey fill plus a 1 px accent ring (blue fill is reserved for Doing) |
| Scheduled today | "Today" in the day column, blue, semibold |
| Overdue | Date in the day column, red, semibold |
| Scheduled another day | Weekday within a week, then a date, fading to grey by two weeks |
| Worked on | Half-filled orange circle (left half outline, right half filled). Still open. |
| Doing | Blue checkbox border (2 px), filled square inside, semibold title, blue row fill |
| Cancelled | × in the checkbox, struck through, text3 colour |
| Done | Filled accent checkbox with tick, struck through, dimmed (opacity ~0.85, `done` colour) |
| Collapsed parent | Chevron right, `done/total` count |
| Project inbox | Title in `text2`, under an "INBOX" label at the top of its project |
| Distant (open, more than 7 days ahead) | Title, checkbox and day label at 50% opacity; full strength on hover, selection or link |
| Linked from My Day | Hover fill plus a 3 px accent bar on the left edge |
| Being dragged | Lifted card follows the pointer; children travel with it; a "+N" badge counts them |

### Drag to indent

While dragging, the pointer's horizontal offset picks the depth: every 22 px to the right is one level deeper. A drop indicator line starts at the x position where the task will land, with a label like "Level 3 · becomes a sibling of 'Write loader…'". Esc cancels the drag.

### Drag from tree into My Day

The source row stays in the tree. My Day shows an insertion line; a dashed "Today" chip previews the result. On drop, the tree row gains its Today label in the day column.

A task with subtasks can't go into Inbox (Inbox is flat). Dragged there, the rows stay put and the bar under the tree says "Can't drop here · Inbox only takes tasks without subtasks".

### Drag onto a header

Over the INBOX heading, or a project's INBOX or TASKS header, the header lights up (accentSoft fill, accent border) instead of an insertion line, and a drop puts the task at the top of that list. This reaches the places with no row to aim at: an empty project inbox, or an empty TASKS list. Inboxes take flat tasks only; TASKS takes flat or parent tasks. A project can't be dropped onto its own headers, and its INBOX and TASKS headers are left out of the list while it is dragged.

## Morning review (chosen design: running list)

- Full window, same title bar with "Morning review" and a "Skip for today" link.
- Centre column, 820 px wide. Above it: "Good morning — Tuesday 10 November" (12 px, text3) and the heading "Plan today, top to bottom" (24 px, semibold), with "x of y sorted" on the right (it said "done" until the review got a Done choice).
- Sections: "LEFT OVER FROM MONDAY · x of y sorted", then the end row. The review contains only leftovers, not suggestions from the tree or Inbox. With no leftovers, opening it manually shows the end row immediately.
- **Decided rows:** 36 px, tinted by outcome, a small white circle with a tick in the outcome colour, the title (struck through if cancelled or done), and an outcome chip ("Today", "Wed", "Backlog", "Cancelled", "Not today", "Done"). Done is green (`--rv-done-bg`/`--rv-done-fg`, a builder's call). A click on any row puts the card there.
- **Current item:** a white card, 12 px radius, 2 px accent ring, soft shadow. Path on top with "3 of 7" on the right, the title at 20 px semibold, an optional "Worked on Monday · Continue today?" chip, an optional note, then the action buttons, each with its key cap (T Today / D Another day / B Backlog / Space Done / X Cancel). The first button is primary blue. Cancel text is red. On an item decided already (reached with ↑↓), the outcome chip sits left of "3 of 7" and the chosen button has a 2 px accent ring; pressing another choice replaces it.
- **Upcoming rows:** 38 px, empty round checkbox, title, short project name on the right.
- **End row:** "N tasks for today" with a "Start the day · Space" button; it turns blue once everything is sorted. ↓ past the last item reaches it (a 2 px accent ring); the card goes there by itself once everything is sorted, and Space there starts the day.
- **Key legend** on the right (220 px), key caps wrapping onto two lines: T D B Space X ↑↓ labelled "Today", "Another day", "Backlog", "Done", "Cancel", "Move", then: "After D: 1 = Mon, 2 = Tue, ... 7 = Sun, always after today, or move with the arrows and press Enter. Z undoes the last choice. ↑↓ go back to an item to change its choice. On the last row, Space starts the day." The screen never changes during the review; the list just runs on, and items keep their place once decided.

### Day picker

Opens inside the current card (about 620 × 330) on D in the review, or from D in the tree. A calendar grid starting with the current week, where each day shows how many tasks are already on it, so you can spread the load. Keys: 1 = Monday, 2 = Tuesday, through 7 = Sunday. Each key picks the next occurrence strictly after today; today's weekday picks seven days ahead. The quick list shows tomorrow through seven days ahead in chronological order, with matching weekday key badges in the calendar. On Friday the list's keys are 6, 7, 1, 2, 3, 4, 5. Today remains selectable in the calendar, with arrows or typed input, and through the separate Today action. Arrows move (←→ one day, ↑↓ one week), Enter picks, Esc closes. In the tree's version there's also "No day" to clear. Typed input accepts "fri", "tomorrow" or "20 nov"; 8 and 9 are ordinary text. A quick-pick digit waits 400 ms before committing, or commits immediately on Enter; another character cancels the quick pick so numeric dates still work.

## My Day pop-up

- 380 × 560 window, 10 px radius, opens just above the app's tray or taskbar icon. The icon carries a badge with the number of open items today.
- Header: "My Day", the date, "x of y done" with a small progress bar.
- List rows: 44 px, round checkbox (tick off), path above title, worked-on mark if set. No reordering or nesting here.
- Footer: an "Add to My Day" input (Enter to add; "New items land in Inbox") and an "Open Daybreak" button.

## Quick add

- 620 px wide floating bar over whatever is open, 12 px radius, strong shadow.
- 60 px input row: empty round checkbox, 18 px input "Add to My Day…", Enter key cap.
- Below: a "My Day" toggle chip (Alt+T, on by default) and a "File under" chip (Tab), plus the hint "Shift+Enter adds and keeps the bar open · Esc closes".
- "File under" list: Inbox first, then recently used parents, 44 px rows with title and path. Tab and Shift+Tab move through it, Enter picks.
- After adding, a dark toast: "Added 'Order a spare SMA torque wrench' to My Day · Inbox".

## Keyboard map

The bar: as good as an outliner like Logseq without touching the mouse. One letter means the same thing on every screen.

### The modifier key

**Mod** is Ctrl on Windows and Option (Alt) on macOS. Ctrl+arrows have no browser meaning on Windows, and on macOS Cmd+← is browser Back while Option+arrows are free. V1 targets Windows; the Mac mapping just keeps development on other machines natural. Decide the platform once at startup; the key map refers to Mod everywhere.

### Two modes in the tree and My Day

- **Navigate mode** (default): one row is selected (grey fill, 1 px accent ring). Single letters are commands, so typing a letter never starts editing.
- **Edit mode**: the caret is in a row's title. Letters type. Changes save on Enter, Esc, Tab or leaving the row. The row looks like a text field so the two modes are never confused: `pane` fill, a 2 px accent ring, an accent caret, and an "Editing · Esc" tag (accentSoft pill, accent text, 10.5 px) on the right where the quick actions were. The key-hint bar starts with an accent "EDITING" badge. (Option A of three in [mockups/edit-mode-options.png](mockups/edit-mode-options.png).)
- Enter, F2 or a double-click on the title starts edit mode. On a selected header, Enter adds a new item at the top of its list instead, and F2 does nothing.
- The title input fills the available row width while editing; the spacer before the
  "Editing" tag keeps only its minimum width.

### Navigate mode

| Key | Action |
| --- | --- |
| ↑ ↓ | Previous / next visible row, regardless of hierarchy. The INBOX, PROJECTS and project INBOX and TASKS headers count as rows |
| Alt+↑ / Alt+↓ | Previous / next row at the same level or higher, skipping nested rows: up is the previous sibling, else the parent; down is the next sibling, else the row after the parent's subtree (tree; in My Day the same as ↑↓). Headers count as rows at their own depth. On macOS: Option+Shift+↑↓ |
| ← | Go to parent (tree only; from a project's INBOX or TASKS header, the project) |
| → | Go to first child; on a collapsed parent, expand it first (tree only; a top-level project's first child is its INBOX header). Does nothing on a header |
| Home / End | First / last row |
| Mod+← / Mod+→ | Collapse / expand (tree only; not on headers) |
| Mod+↑ / Mod+↓ | Move up / down, children travel along (see "Moving with Mod+↑↓"). In My Day: reorder the day. Does nothing on a header |
| Tab / Shift+Tab | Indent / outdent (tree only; nothing in Inbox, which is flat, and nothing on a header). Tab nests under the previous sibling's TASKS, never its inbox |
| Ctrl+Space or M | Jump between Tasks and My Day (keeps each pane's last selection; a pane with none, or whose selection is gone, selects its first row). Ctrl+Space works from focused buttons and links too; neither shortcut interrupts text editing |
| Enter | Edit the task's title. On a selected writable header: add a new item at the top of its list |
| F2 | Rename: edit the task's title (does nothing on a header) |
| N | Focus the My Day add field from either pane |
| I | New task at the top of Inbox, from anywhere (also the "+" on the Inbox heading) |
| P | New task at the top of the inbox of the selected task's top-level project (tree only; also the "+" on a project's INBOX header) |
| T | Schedule today (append to the end of My Day) |
| D | Pick a day |
| B | Backlog: clear the scheduled day (in My Day: take it off today) |
| S | Doing (only one at a time; the previous one becomes Worked on) |
| W | Worked on |
| Space | Done / undone. On a task with open subtasks, see "Closing a parent" |
| X | Cancel / reopen. Same double-press rule as Space |
| Del | Delete the task and its subtree (undo toast). In My Day: take it off today (undo toast); the task stays |
| Shift+Del | Delete the task and its subtree, from My Day too |
| Ctrl+O | Open the detail panel; again to edit its notes |
| O | Open the task's link |
| Esc | Close detail panel, cancel drag, clear selection. In the notes: save and return to the tree with the panel still open; a second Esc closes it |
| Z or Ctrl+Z | Undo the last change; press again to keep going back (see "Undo") |
| Ctrl+Shift+Z or Ctrl+Y | Redo what Z undid |

Plain letters (T, D, B, S, W, X, N, I, M, O, Z) and Space work the same in the tree and My Day. P is tree-only. Ctrl+N and Ctrl+1–9 are deliberately not used: browsers keep them for new window and tab switching, and the MVP runs in a browser tab. Ctrl+N can be added as an alias in the Tauri shell.

### Edit mode

| Key | Action |
| --- | --- |
| Enter | Save, create a new sibling below and edit it (type a list without stopping) |
| ↑ / ↓ | Save and edit the previous / next task (headers are skipped) |
| Tab / Shift+Tab | Indent / outdent while typing |
| Backspace on an empty title | Delete that row and edit the row above |
| Mod+↑ / Mod+↓ | Move the task, staying in edit mode |
| Esc | Save and return to navigate mode |
| ← → Ctrl+← Ctrl+→ Home End Del | Normal text editing (so collapse / expand only work in navigate mode) |

### Moving with Mod+↑↓

Logseq-style: the task (with its subtree) moves one slot at a time and keeps its depth.
- Normally it swaps with its previous / next sibling.
- At the edge of its siblings it carries on into the neighbouring branch at the same depth: moving up from a first child makes it the last child of the parent's previous sibling; moving down from a last child makes it the first child of the parent's next sibling. If there's no such branch, it doesn't move.
- Between sections: moving the first top-level project up puts it at the end of Inbox, and moving the last Inbox task down makes it the first top-level project. A task with subtasks can't go into Inbox (Inbox is flat), so it stops there.
- Project inboxes *(2026-11-29, symmetric since 2026-12-08)*: every top-level project has an INBOX and a TASKS bucket, even when one is empty, and a flat task moves through them one slot at a time. Down from the end of a project's inbox makes the task the first task in TASKS; up from the first task in TASKS puts it at the end of the inbox, empty or not. Crossing into a neighbouring project, a flat task enters at that project's edge: moving down from the last task in TASKS lands at the top of the next project's inbox (even an empty one), and moving up from the top of an inbox lands at the end of the previous project's TASKS. Up from the top of the first project's inbox goes to the end of Inbox. A task with subtasks skips inboxes, and so does a nested project's carried-over inbox. A top-level project that has any tasks, its inbox included, doesn't move up into Inbox.
- Depth changes only with Tab / Shift+Tab. Moving far away is a job for cut and paste, later ([future-ideas.md](future-ideas.md)).

### Closing a parent

Space (or X) on a task with open subtasks doesn't act straight away. The first press shows an inline note under the row: "4 open subtasks. Press Space again to close them all." A second press within about 4 seconds closes the task and all its open subtasks; any other key or the timeout dismisses the note. The toast then says "Done 'Milestone 2' and 4 subtasks". Pressing Space again on that task reopens it and exactly the subtasks closed with it. Finishing the last open child never closes the parent automatically. Clicking a parent's checkbox follows the same rule: the first click shows the note, the second closes.

### Undo

Z (or Ctrl+Z) undoes the last change made in the main window, and keeps going back one change per press: scheduling (T, D, B, drops into My Day, reordering My Day, taking a task off today), moves (Mod+↑↓, Tab, Shift+Tab, drags), Done / Cancel / reopen, Doing / Worked on, deletes, new tasks and title edits. Each undo shows a toast saying what it put back ("Undone: Scheduled 'Order coax' for today"); with nothing left it says "Nothing to undo". Ctrl+Shift+Z or Ctrl+Y redoes what was undone ("Redone: …"), one change per press; any new change clears what could be redone. In edit mode Z types and Ctrl+Z, Ctrl+Y are the text field's own.

Not undone: folding, notes and link edits in the detail panel (their fields have their own undo while you type), and changes made elsewhere (the CLI, another window). The morning review has its own Z. The history lasts until the window is reloaded. Two results are approximate, by choice: a task moved back goes after the sibling that was visible above it (a hidden completed sibling can make it land one slot off), and undoing a reopen closes the task again with all its open subtasks, not only those closed with it.

### Delete toast

Dark toast at the bottom of the window, same style as the quick-add toast: "Deleted 'Port fit routines' and 6 subtasks · Undo (Z)". Stays about 8 seconds; Z or clicking Undo restores the subtree exactly where it was. Clicking Undo reverts that delete even if newer changes came after it; Z always undoes the newest change. Taking a task off My Day shows the same toast: "Removed 'Call facilities' from My Day · Undo (Z)".

### Morning review

T Today · D Another day · B Backlog · Space Done · X Cancel · Z Undo · ↑↓ Move the card (decided items too, to change them) · Space on the end row: Start the day (once sorted). In the day picker: 1 = Monday through 7 = Sunday (always after today), arrows, Enter, Esc.

### Global

Quick add from anywhere in Windows is planned for phase 6; its shortcut is unassigned.

## Installed app (PWA)

Added at Serwan's request, outside V1 scope. A thin PWA: a manifest, icons, and a service worker that only shows a "Daybreak isn't running" page when a page load can't reach the server, and reloads into the app once it's back. It caches nothing and works nothing offline: the server is the only source of truth, so there's no stale data and an update is just a reload.

- The app's own title bar stays below the browser's for now; Edge's "window controls overlay" could merge them, but Tauri does that properly in phase 6.
- The installed window's title bar colour follows the theme (`--win`).
- Icons come from the sunrise `apps/web/public/daybreak.svg`: 192 and 512 px PNGs, and a 512 px maskable one (sky to the edges, sun inside the safe zone). `daybreak-small.svg` is the simpler 16–24 px version; `favicon.ico` holds 16–256 px. Phase 6 can feed `daybreak.svg` to `tauri icon`.
- The offline page carries the icon inline, since the server that would serve it is down.
- Opening the app again focuses the open window rather than starting a second one (`launch_handler: focus-existing`).

## Backups

Added at Serwan's request on 2026-11-09 (spec.md §7, "Backups"). Backups work in the background and the window says nothing about them while they succeed.

- When the last attempt failed, the title bar shows **Backup failed** after the date, in the same small `--worked` text as "Reconnecting…". Hovering it shows the reason, for example "The backup folder C:\Users\…\OneDrive - Lab\Daybreak backups doesn't exist, and neither does C:\Users\…\OneDrive - Lab. Check dir in [backup] in the settings file." It disappears after the next successful backup (Daybreak tries again every hour).
- While "Reconnecting…" shows, "Backup failed" is hidden: the server is unreachable, so its backup status is out of date anyway.
- No other UI: where backups go and how long they're kept are set in the settings file (README, "Settings").

## Accessibility

Real `<button>`, `<input>` and `<label>` elements, `aria-label` on icon-only buttons, visible focus rings, text contrast at least 4.5:1, and colours that differ in lightness, not just hue (blue/orange rather than red/green for meaning).
