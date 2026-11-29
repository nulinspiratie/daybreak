# CalDAV sync with Tasks.org: plan

Status: proposal, 2026-11-29. Not in V1 scope; nothing here gets built until spec.md
section 2 takes it in. Research notes on Vikunja and Tasks.org are summarised in
"What the reference code shows" at the end.

## Which Daybreak syncs

A **personal** Daybreak, a second instance on the NAS that holds personal tasks, syncs with
Tasks.org on the phone. The work instance on the work laptop never syncs: its hard constraint
(spec.md section 1) stays exactly as it is. CalDAV is off unless a settings file turns it on,
and the work laptop's file never does. *(Serwan's choice, 2026-11-29.)*

This needs a NAS version of Daybreak first (step 0 below). That's useful without CalDAV too.

## Shape of the solution

**Daybreak is the CalDAV server, as Vikunja is.** Tasks.org adds it as a CalDAV account and
does the syncing itself. The other way round (Daybreak as a client of a Radicale or Synology
Calendar server) would mean a third service and a two-way merge engine inside Daybreak. As a
server, Daybreak stays the one source of truth and Tasks.org's sync loop, which already works
with many servers, does the rest.

What Tasks.org's client does (read in `kmp/.../caldav/CaldavSynchronizer.kt`):

1. PROPFIND depth 1 on the calendar home: `resourcetype`, `displayname`,
   `supported-calendar-component-set` (must include VTODO, or the collection is skipped),
   `getctag` or `sync-token`, `calendar-color`, `current-user-privilege-set`.
2. Per collection: if the ctag is unchanged, stop. Otherwise a `calendar-query` REPORT
   (VTODO, ETags only), then `calendar-multiget` for the changed hrefs in chunks of 30.
   Local tasks whose href is missing from the listing are deleted. **It never sends
   `sync-collection`**, so no tombstones are needed for Tasks.org.
3. Then it pushes local changes: DELETE for moved and deleted tasks, then a PUT per dirty
   task, **without If-Match**, reading the new ETag from the PUT response.
4. It keeps the last VTODO it got from the server and lays its own fields over it when it
   pushes, so properties it doesn't know (Daybreak's own `X-` properties, for instance)
   come back unchanged. It merges a remote change into a local edit three-way, using that
   cached copy as the base.

So Daybreak needs to implement: OPTIONS, PROPFIND, REPORT (calendar-query and
calendar-multiget), GET, PUT, DELETE, and later MKCALENDAR and PROPPATCH for new and renamed
lists. That's a small, well-defined surface.

## Getting the phone to the server

- Tasks.org release builds refuse plain HTTP (cleartext is only allowed in debug builds), so
  the server needs HTTPS with a valid certificate.
- NAS apps sit behind cloudflared and Cloudflare Access. Tasks.org can't get past an Access
  login, and it can't send service-token headers.
- **Plan:** the UI keeps its Access-protected hostname. CalDAV gets a second hostname (for
  example `dav.<domain>`) on the same tunnel, with an Access **bypass** policy for that host
  only, and Daybreak's own authentication on it. Serwan sets this up in the Cloudflare
  dashboard. To check in the spike: that Cloudflare passes PROPFIND and REPORT through.
- Fallback if that doesn't work: Tailscale on the phone and `tailscale serve` on the NAS,
  which also gives a valid certificate.

## Authentication

- HTTP Basic auth on `/.well-known/caldav` and `/dav/*` only. The username is fixed (for
  example `daybreak`). The password is a long random app password that Daybreak generates
  and stores hashed. It is separate from the UI token and can be reset without touching the
  UI.
- The `/dav` routes skip `tokenGuard` and `originGuard` (a phone sends neither) and have
  their own guard. Everything else keeps the existing guards, so CalDAV doesn't weaken the
  UI. `hostGuard` learns the public hostnames from the settings.
- Failed logins are rate-limited (Vikunja counts CalDAV and its other Basic-auth routes
  against one failure budget).

Settings (new `[caldav]` section in the TOML file, off by default):

```toml
[caldav]
enabled = false
# Public host the phone uses; also allowed by hostGuard.
host = 'dav.example.com'
```

## URL layout

| Path | What it is |
|---|---|
| `/.well-known/caldav` | Redirects to `/dav/` (Tasks.org tries the URL it's given first, then this) |
| `/dav/` and `/dav/principal/` | Principal: `current-user-principal`, `calendar-home-set` → `/dav/lists/` |
| `/dav/lists/` | Calendar home; depth 1 lists the collections |
| `/dav/lists/inbox/` | Inbox |
| `/dav/lists/<projectId>/` | One collection per open top-level project |
| `/dav/lists/<coll>/<name>.ics` | One task. `<name>` is whatever the client PUT; Daybreak's own tasks use the UID |

## How the tree maps to Tasks.org lists

**Recommended:** Inbox is one list, and each top-level project is its own list. Anything
deeper is a subtask (`RELATED-TO;RELTYPE=PARENT`), which Tasks.org nests to any depth. On a
phone this reads like the lists Serwan already has in Tasks.org (Home, Shopping, Admin), and
existing lists move over one-to-one.

What it costs:
- The top-level project task itself isn't a VTODO; it's the list. Its notes, scheduled day
  and status aren't visible on the phone. Renaming the list renames the project.
- Moving a task to another list in Tasks.org is a delete plus a create with a **new UID**
  (`TaskMover.createCaldavSubtree`). Daybreak must recognise that as a move (below), or the
  task's history is lost.

The alternative is two lists, Inbox and Projects, mirroring Daybreak's two sections. It's
simpler to map, but every project sits in one long nested list on the phone, and moving a
task from Inbox into a project, the most common move, is still a cross-list move. Open
question 1.

## VTODO mapping

Owned properties are those Daybreak writes from its own fields. Every other property is kept
exactly as the client last sent it.

| Daybreak | VTODO | Notes |
|---|---|---|
| id | `UID` | Daybreak's own tasks use their id. Tasks created on the phone keep the client's UID |
| title | `SUMMARY` | |
| notes | `DESCRIPTION` | Markdown as plain text both ways; Tasks.org shows it as text |
| link | `URL` | If it isn't a URL, `X-DAYBREAK-LINK` instead |
| scheduled day | `DUE;VALUE=DATE` | Tasks.org's Today filter goes by due date, so My Day and Today line up. A DUE with a time is read as its local date. While the date is unchanged, the original value (and its time) is kept |
| status done | `STATUS:COMPLETED`, `COMPLETED` (from closed_at), `PERCENT-COMPLETE:100` | |
| status cancelled | `STATUS:CANCELLED` | Tasks.org has a cancelled status too |
| status open | `STATUS:NEEDS-ACTION` | An `IN-PROCESS` from the phone is kept while Daybreak has the task open |
| parent | `RELATED-TO;RELTYPE=PARENT` | Only on the child, as Tasks.org writes it. Top level of a list has none |
| order among siblings | `X-APPLE-SORT-ORDER` | Integer; see "Order" below |
| collapsed | `X-OC-HIDESUBTASKS:1` | Tasks.org's own collapsed flag |
| tags | `CATEGORIES` | Tags are stored but have no UI in V1; Tasks.org's tags fill them for free |
| created_at, updated_at | `CREATED`, `LAST-MODIFIED`, `DTSTAMP` | |
| doing / worked marks | not synced | Day-scoped; they'd change every task's ETag at rollover |
| My Day order | not synced | A task scheduled today from the phone goes to the end of My Day |
| (none) | `PRIORITY`, `RRULE`, `VALARM`, `DTSTART`, `GEO`, `X-MOZ-*` … | Kept as sent, shown nowhere in Daybreak |

**How a VTODO is written:** take the stored copy of what the client last sent (or an empty
VTODO), replace the owned properties with Daybreak's current values, serialise. This is
Tasks.org's own approach, and it's what Vikunja gets wrong: Vikunja regenerates the VTODO
from its model and drops everything it doesn't map, so alarms and priorities set on the phone
would vanish.

**How a PUT is read:** a three-way merge per owned field. The base is the last version
Daybreak served or received for that UID. If the incoming value equals the base, the client
didn't touch it and Daybreak's current value stays. Otherwise the incoming value wins. This
matters because Tasks.org sends no If-Match: an edit made in Daybreak between Tasks.org's
fetch and its push would otherwise be overwritten. Other clients that do send `If-Match` or
`If-None-Match: *` get a 412 on a mismatch.

Every change from a PUT goes through the existing core operations (create, move, schedule,
set status, rename), so events, the daily log, SSE, undo and the one-Doing rule all work as
if the change was made in the UI. Closing a parent from the phone closes only that task: its
children arrive as their own PUTs. *(Builder's call.)*

### Order

Tasks.org keeps manual order in `X-APPLE-SORT-ORDER`, a 64-bit integer. Dragging a task
there sets its value and bumps any sibling whose value would collide by +1, pushing each.
Daybreak keeps the last value it sent or received for each task. On a PUT with a new value,
the task goes before the first sibling with a larger value. When Daybreak moves a task, it
gives that task a value between its new neighbours (with gaps of 1024 to start), so one move
changes one ETag. Renumbering a whole sibling list happens only when there's no room between
two neighbours.

### Subtask before parent

Tasks.org pushes dirty tasks in any order, so a child can arrive before its parent. The child
then goes at the top level of its list, with the parent UID it named stored. When that parent
arrives, the child moves under it. Vikunja creates `DUMMY-UID-…` placeholder tasks in this
case. Placeholders would show up in My Day and the review, so Daybreak doesn't.

### Moves between lists

Tasks.org moves a task (with its subtree) to another list by sending DELETE for the old hrefs
and PUT for new UIDs in the other list. Which list it syncs first, and so whether the deletes
or the puts come first, depends on list order. `CREATED` survives the move, to the second.

Rule: a PUT of an unknown UID first looks for **exactly one** task with the same `CREATED`
second and the same `SUMMARY` in another list. It looks among live tasks, and among tasks
deleted through CalDAV in the last 10 minutes. If it finds one, it re-binds that task to the
new UID, moves it (and so its subtree) into the new list under the given parent, and restores
it if it had been deleted. Restoring uses Daybreak's existing restore, which brings back the
whole deleted subtree. Its children's PUTs then find them the same way. A DELETE of a UID
that has already been re-bound is a 204 that changes nothing. If nothing matches, or more
than one task does, the PUT creates a new task. That's safe, at worst a duplicate.

Both orders work:
- Deletes first: the parent's DELETE soft-deletes the subtree as usual. The new parent PUT
  restores and moves it. The child PUTs re-bind the restored children.
- Puts first: the parent PUT moves the live subtree. The child PUTs re-bind. The old DELETEs
  find nothing.

### Repeating tasks

Daybreak has no repeats (out of V1 scope), but personal lists have them. The `RRULE` is kept,
so the phone keeps repeating the task. Completing it in Daybreak would send
`STATUS:COMPLETED`, which ends the series in Tasks.org, because Tasks.org only rolls a repeat
forward when it's completed on the phone. **Proposed:** Daybreak shows a small ↻ on such
tasks, and Space or X on them shows "Complete repeating tasks in Tasks.org" instead. Open
question 3.

## Change tracking

- New table `caldav_objects (task_id PK, uid UNIQUE, href, list, raw, sort_order,
  pending_parent_uid, rev)`. All CalDAV state lives here, so the `tasks` table doesn't change
  and the feature can be removed by dropping one table.
- `rev` is a counter that goes up on every write that changes what the task's VTODO would
  say (its own row, its parent, its list). ETag = `"<rev>-<render version>"`. The render
  version goes up when the mapping code changes, so clients fetch everything again after an
  upgrade. Vikunja's ETags are id plus update time in seconds, so two writes in one second
  share an ETag. A counter avoids that.
- ctag (and `sync-token`) per list = the highest `rev` in it, plus a list counter that goes
  up when a task leaves the list or is deleted.
- Deletions need no tombstones for Tasks.org: a task missing from the listing is deleted.
  If `sync-collection` is added later for other clients, soft-deleted rows provide them.

## Libraries

Both parsers are hand-written subsets, like `toml.ts`:
- **iCalendar:** line unfolding and folding at 75 octets, CRLF, text escaping, parameters,
  nested `BEGIN`/`END` blocks kept verbatim. Writing only replaces owned property lines, so
  the subset stays small.
- **WebDAV XML:** requests are short and come from a known set (propfind, calendar-query,
  calendar-multiget). A small tokenizer that matches element names by local name (ignoring
  `D:`/`d:`/default-namespace prefixes) is enough. Responses are templates with escaping.
  Vikunja does the same for `sync-token`.

If either gets hairy, `ical.js` (Mozilla, no dependencies) and `fast-xml-parser` are the
fallbacks. Any new dependency must be checked against the work laptop's npm feed (CLAUDE.md,
Gotchas), because the work laptop installs the whole workspace.

Vikunja is AGPL-3.0: read it for behaviour and test cases, but don't copy its code.

## Steps

0. **Daybreak on the NAS (prerequisite, own plan).** A container per the NAS app conventions:
   a `[server] host` setting (it's fixed to 127.0.0.1 in `main.ts` today), data in `/data`,
   settings from `/config/config.toml` via `DAYBREAK_CONFIG`, the public origin allowed by
   `hostGuard` and `originGuard`, and Cloudflare Access in front of the UI. Personal data
   only. The work laptop runs as before.
1. **Spike, read-only, Inbox only.** Discovery, PROPFIND, calendar-query, multiget and GET,
   advertising no write privilege, so Tasks.org treats the list as read-only and pushes
   nothing. Add the account on the phone through the bypass hostname. Proves HTTPS, Cloudflare
   with WebDAV methods, auth and discovery. A `[caldav] log_requests` switch writes request
   and response bodies to the data folder, so the real Tasks.org traffic can be turned into
   test fixtures (fictional tasks only).
2. **Read-only, all lists.** The full mapping out, `caldav_objects`, rev and ctag, subtasks and
   order. Used for a while like that: the phone shows Daybreak.
3. **Writes.** PUT (create and update, with the three-way merge), DELETE, parent changes,
   order, subtask-before-parent. Write privilege advertised.
4. **Lists and moves.** Move detection between lists, MKCALENDAR (new top-level project),
   PROPPATCH (rename, colour), and the list-delete policy (open question 2).
5. **Moving existing Tasks.org lists over.** Create the lists from the phone (step 4), then
   use Tasks.org's "move to list" on each old list's tasks. This is the same move path, run in
   bulk, so try it on a copy first. Written up in the README.

### Tests

- `core`: VTODO parse and write round-trips, including folding, escaping and unknown
  properties surviving; overlay idempotence (writing then reading a VTODO gives the same
  Daybreak fields); the three-way merge per field; order placement; subtask before parent;
  move detection in both orders and the ambiguous case; ETag and ctag changes.
- `server`: replays of the recorded Tasks.org request sequences from the spike against a temp
  database, plus requests shaped like DAVx5's and Thunderbird's. Vikunja's
  `pkg/caldavtests/` (discovery, propfind, report, crud, relations, sync, and the
  `client_compat_test.go` Tasks.org flows) is a good checklist of cases to write ourselves.

## Open questions

1. Lists: one per top-level project plus Inbox (recommended), or Inbox and Projects only?
2. Deleting a list in Tasks.org: refuse it (403, "delete the project in Daybreak"), or delete
   the project in Daybreak (soft, so restorable)? Proposed: refuse at first.
3. Repeating tasks: refuse to complete them in Daybreak (proposed), or roll simple rules
   (daily, weekly, monthly, yearly with an interval) forward in Daybreak?
4. Should a closed top-level project's list disappear from the phone, and when? Proposed:
   with the tree's existing hide rule (about a day after closing).
5. Day boundary: Daybreak's day starts at 04:00 and Tasks.org's at midnight. A task the phone
   marks due "today" at 01:00 lands on Daybreak's next day. Probably fine; check in use.
6. Should Doing map to `STATUS:IN-PROCESS` on the phone? Proposed: no, see the mapping table.

## What the reference code shows

Read on 2026-11-29 from shallow clones of go-vikunja/vikunja and tasks/tasks (main branches).

**Vikunja** (`pkg/caldav/`, `pkg/routes/caldav/`):
- Builds on samedi/caldav-go for PROPFIND, REPORT, GET, PUT and DELETE dispatch and
  If-Match handling. Vikunja intercepts `sync-collection` (caldav-go returns 412 for it,
  which made iOS stop syncing), PROPPATCH (caldav-go returns 501), and OPTIONS on read-only
  projects (so clients don't retry 403 writes forever).
- Routes: `/.well-known/caldav` → principal; `/dav/principals/<user>/`,
  `/dav/projects/`, `/dav/projects/<id>/`, `/dav/projects/<id>/<uid>.ics`. One collection
  per project. Basic auth with the user's password or dedicated CalDAV tokens.
- Writes VTODOs by string concatenation (`caldav.go`, LF line ends, no folding). Reads them
  with golang-ical (`parsing.go`). Unmapped properties are dropped.
- ETag `"<taskId>-<updated unix seconds>"`, ctag the latest update in the project. Sync
  tokens carry project id, timestamp and a purge generation, and are refused (403
  `valid-sync-token`) when older than the trash retention.
- Writes `RELATED-TO;RELTYPE=PARENT` and `CHILD`. Unknown related UIDs become
  `DUMMY-UID-<uid>` placeholder tasks, at most a few per VTODO.
- `pkg/caldavtests/` has client-flow tests for DAVx5, Thunderbird and Tasks.org subtasks:
  child-only RELATED-TO, any arrival order, parent re-sent without RELATED-TO.

**Tasks.org** (`kmp/src/commonMain/kotlin/org/tasks/caldav/`):
- `CaldavClient.kt`: discovery tries the given URL, then `/.well-known/caldav`, for
  `current-user-principal`, then `calendar-home-set`. The calendar PROPFIND asks for the
  properties listed above, plus sharing properties (ownCloud, SabreDAV) and an icon property
  it can ignore if absent.
- `CaldavSynchronizer.kt`: the ctag, calendar-query, multiget and push loop described above.
  Access level comes from `current-user-privilege-set` (no write-content → read-only).
- `iCalendar.kt`: `applyLocal` writes SUMMARY, DESCRIPTION, DUE and DTSTART (DATE when no
  time), STATUS (COMPLETED, IN-PROCESS, CANCELLED), COMPLETED, PERCENT-COMPLETE, RRULE,
  PRIORITY, RELATED-TO parent, X-APPLE-SORT-ORDER, X-OC-HIDESUBTASKS and LAST-MODIFIED onto
  the cached server copy (`VtodoCache`). `iCalendarMerge.kt` does the three-way merge and
  takes CREATED from the server.
- `TaskMover.kt`: a move between CalDAV lists gives the task and its subtree new UIDs.
- `CaldavDao.kt`: new tasks get an order just above or below their siblings (Apple-epoch
  seconds by default); `shiftDown` bumps colliding siblings by one.
- Tasks.org's docs list Vikunja, Radicale, Baïkal, Nextcloud, Synology Calendar and others
  as working servers. It also syncs with Google Tasks and Microsoft To Do, both single-level
  only.
