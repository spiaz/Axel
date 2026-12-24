# Experimental Planner demonstrator

Independent prototype alongside the original Planner mock. Browse daily
and weekly schedules, filter resources, coaches and groups, inspect shared
activities and optionally edit a working copy. French and English are
available. The default data is entirely synthetic. Nothing is published
to skaters. This preview has no user accounts, collaboration, official
validation, notification or production deployment integration.

## Architecture and scope

The Node.js server and JSON persistence are temporary components for
early feedback on a privately hosted demonstrator. The target remains
Planner and Glisse frontends following the Cloudflare direction, a shared
Axel backend and Supabase with PostgreSQL. See the existing
[deployment baseline](../../../../specs/deployment-baseline.md),
[planning editor](../../../../specs/planning-editor.md) and
[weekly preparation](../../../../specs/weekly-preparation.md) specifications.

As the prototype evolves, keep the interface, scheduling rules and storage
separate. Map working records and their persistent IDs to the future
PostgreSQL model. Replace file operations incrementally with shared backend
services and rerun the qualified scheduling scenarios at each step.

## Local synthetic quick start

Linux with Node.js 24.24.0 is the tested configuration. The package
declares a Node 24 range starting at that version. Earlier versions
have not been assessed for compatibility. macOS and WSL with a Linux
filesystem are prospective environments without independent qualification.
Native Windows is currently unsupported because the server checks POSIX
file permissions. In WSL keep the files in the Linux home directory.

Use a modern browser and an interactive POSIX shell. Run the commands
from the repository root. On the same machine you need no Nginx, SSH,
package installation, external data or database. The automated tests
also require Git and a Git checkout.

### 1. Browse the sample weeks

```sh
node apps/planner/mocks/planner-dataset/server.mjs
```

Open `http://127.0.0.1:18765/` and enter the temporary code printed in that
terminal. Do not paste the code or the terminal output into shared logs or
chats. The code lasts until the process stops (Ctrl+C). An optional numeric
argument selects another port. No environment file is needed.

If the source fails validation, the server prints the error codes and paths
(never the values) and exits without serving anything.

### 2. Create a synthetic reference once

Stop the preview with Ctrl+C. Use a fresh directory outside the checkout.
The following command sequence creates the directory and writes the
bundled fixture as a mode 600 file. It refuses to overwrite an existing file.

```sh
mkdir -m 700 "$HOME/axel-planner-demo" &&
node --input-type=module -e "
import { fixture } from './apps/planner/mocks/planner-dataset/synthetic.mjs'
import { writeFileSync } from 'node:fs'
writeFileSync(process.argv[1], JSON.stringify(fixture), { mode: 0o600, flag: 'wx' })
" "$HOME/axel-planner-demo/fixture.json"
```

### 3. Edit and reopen the sample schedule

```sh
node apps/planner/mocks/planner-dataset/server.mjs --edit "$HOME/axel-planner-demo/fixture.json"
```

Open `http://127.0.0.1:18766/` and enter the new terminal code.
In resource view, edit one activity, apply the change and click Save.
Stop with Ctrl+C, repeat only step 3 and use the new code. Check that
the change is still visible. The original fixture stays unchanged.
The working schedule and its backup live beside it. To start over,
use another empty directory in steps 2 and 3.

## External JSON

Run `node apps/planner/mocks/planner-dataset/server.mjs --file /absolute/path/to/input.json`
in a terminal. Keep the regular JSON file outside Git and web roots with
mode 600. Use the same envelope as the fixture: an extractionVersion,
reference lists and an ordered schedules array with a common schema version.
The first schedule opens by default. The server validates the file in memory
and never serves the file itself. Invalid input stops startup.

External files show “Données privées” or “Private data” and use 127.0.0.1:18766.
Restart to switch sources.

## Working schedule

Run `node apps/planner/mocks/planner-dataset/server.mjs --edit /absolute/path/to/reference.json`
in an interactive terminal. Use the same access method on port 18766
as for `--file`. Keep the directory private, outside Git and web roots.
Use one process, one editor and one tab. Each directory holds one schedule.

On first launch the server creates `planner-working.json` (mode 600) beside
the reference. It contains format version 1, a complete source snapshot
and activities with stable UUIDs, optional original projection keys,
editable fields, explicit timing and cancellation flags. Later launches
open this file independently, even if the reference changes. Invalid
working files stop startup. Keep the reference and working files separate.

Use the resource or coach view to create an activity or select a single
member of a tile. Edit its date, time or resource to move it. The original
window stays in technical details. A duplicate starts with individual
times on confirmation, a new UUID and unconfirmed participant references.
Historical statuses and alternative flags stay with the original.
Cancelled activities can be reviewed and restored from the weekly list.
Group view is read-only. Working totals include active alternatives.
The source summary stays fixed. No availability or capacity checks run.

Apply changes in server memory. Save writes all weeks, first replacing
`planner-working.json.bak` with the previous version, then atomically
replacing the working file. Both use mode 600. External changes to the
file prevent saving. On failure keep the process running and retry after
correcting the problem. Reloading the page discards form drafts but keeps
applied changes in memory. Stopping the process loses unsaved changes.

### Draft weeks and named templates

In an editable resource or coach view choose **New week**. Enter a unique
seasonal code (letters A–Z, digits, underscores and hyphens) and a Monday.
The suggested date is seven days after the latest Monday in the schedule.
Check the Monday–Sunday range and calculated ISO week number. The seasonal
code is independent of ISO numbering. Duplicate codes (ignoring case) and
duplicate start dates are refused.

Start blank, copy an existing week or select a named template. Confirm with
**Create week** to open the new week on Monday. Existing filters still
apply. Use the week selector once the schedule has more than two weeks.
Drafts have working counts and no imported source totals. Imported weeks
retain their source summaries and receive no approval status. Creating a
draft never validates or publishes it.

Choose **Save as template** to capture the entire current working week,
including applied changes outside the visible filters. Give the snapshot
a unique name. The **Templates** list supports deletion after confirmation.
Changing the source week or deleting a template leaves existing copies
intact. Templates cannot be edited, archived or marked as default.

Copies keep the relative day, time and timing provenance, resource, type,
coach and group assignments and planning comment. Each new activity has
a fresh UUID and a reference to its source activity and week, plus the
template ID and name when applicable. Cancelled, merged-away and alternative
activities are omitted. No individual participants, absences, edit history
or validation state are carried over.

Private lessons are excluded by default. To reuse their slots, opt in
when capturing a template and again when creating a week from it. Direct
week copies require a single opt-in. This provisional option copies slots
and assignments without confirming any participant.

Week creation, template creation and deletion stay in memory until **Save**.
Save before stopping the server. After restart, select the draft from the
week list to continue editing.

### Current limits

- After a merge, only the retained comment is visible. Other comments
  remain in the replaced records. Review them before merging.
- Atomic replacement prevents partial writes. The server does not sync
  the directory after rename, so a power failure can lose the latest save.
- Each save replaces the single backup. Keep independent periodic backups
  for any hosted schedule.
- Edit mode needs the full coach and group catalogues for the form.
  Only grant access to users authorised to see both lists and edit the
  schedule. Read-only mode sends only the entries used in each week.

## Remote development over SSH

When the browser and the development server run on different machines,
keep the server on loopback. Forward the same port on both ends, bound to loopback only, for example
`-L 127.0.0.1:18765:127.0.0.1:18765`. Use port 18766 for external files.
Use `ExitOnForwardFailure=yes`. Do not
enable `GatewayPorts`. Use the numeric loopback URL, because the `Host` check
requires it.

## Unattended HTTPS demonstration

Restrict the remote demo to named users authorised to view and edit
the schedule. The shared application code grants the same access to
every holder. Enforce individual access externally. Qualify that protection,
network isolation and application authentication during deployment.
Plain HTTP exposes credentials and schedules in transit. The server relies
on runtime defaults for HTTP timeouts and sets no connection cap. Configure
and verify request timeouts and connection limits at the reverse proxy.

Use a dedicated non-root service account. Prepare a regular file outside
the checkout and all web roots, owned by that account with mode 600.
Provision a fresh random 32-byte secret encoded as 64 lowercase hex digits.
Never pass the value on the command line, in a URL or in logs. Share it
privately with the authorised tester. Restart to rotate it. File-based
startup prints no credential, including when a terminal is attached.

Example with synthetic data and a proxy on the same host:

```sh
PLANNER_SECRET_FILE=/run/credentials/preview/code \
PLANNER_ORIGIN=https://preview.example.org \
PLANNER_BIND=127.0.0.1 PLANNER_PORT=19010 \
node apps/planner/mocks/planner-dataset/server.mjs
```

| Variable | Behaviour |
| --- | --- |
| PLANNER_SECRET_FILE | Absolute credential file path. Required without a terminal or with an external origin. |
| PLANNER_ORIGIN | One canonical HTTPS origin, with no trailing slash, credentials, path or query. Enables the HTTPS checks. |
| PLANNER_DEMO | Accepted for compatibility (0 or 1). No banner is displayed any more. |
| PLANNER_BIND | Defaults to loopback. An explicit private IPv4 interface requires HTTPS configuration and a fixed proxy peer. Wildcards and public addresses are refused. |
| PLANNER_PROXY_IP | Required only for a private interface. Exact private IPv4 address of the proxy as seen on the socket. |
| PLANNER_PORT | Optional port from 1 to 65535. Omit the positional port when using this variable. |
| PLANNER_REVIEW_WEEK | Optional week code for the second-sheet reconciliation warning, for example SYN-B. |
| PLANNER_SIGN_OUT_PATH | Optional same-origin path that the sign-out button navigates to after clearing the session, for example `/outpost.goauthentik.io/sign_out`. Unset locally: the button returns to the code form. Must start with one `/` and contain only letters, digits, `.`, `_`, `~`, `-` and `/`. |

Terminate TLS at a dedicated proxy hostname. Restrict access to authorised
users at the proxy. Preserve the external Host including any nonstandard
port, browser Origin, Sec-Fetch-Site and application Authorization header.
Strip untrusted forwarding and identity headers. The application ignores
them. HTTPS mode requires a matching Origin on writes. Disable caching
and avoid logging request bodies, credentials or schedule data.

Keep the backend port unpublished and unreachable from the Internet.
Prefer loopback. If the proxy runs in a separate network namespace, use
an isolated private network and permit only the proxy at the network
boundary. Verify the observed peer is unique to the proxy. A shared NAT
address is insufficient. Check direct connections from outside are blocked
before giving access. Host and Origin checks alone cannot isolate a port.

Start with the synthetic data described above. Use an independent directory
per deployment. Keep working files, backups
and credentials outside Git. Obtain explicit authorisation before using
any real or pseudonymised records. Test authentication, save, restart,
backup recovery through the actual proxy.

## Access model

- By default the server listens on `127.0.0.1` only and refuses any `Host` other than
  `127.0.0.1:<port>`, any foreign `Origin` and any cross-site fetch metadata.
  The one exception is a top-level `GET /` navigation with `Sec-Fetch-Mode: navigate`
  and `Sec-Fetch-Dest: document`, which may arrive cross-site or same-site (for
  example, when returning from the identity provider). Host, Origin, proxy peer
  and API authentication still apply, and every other path or method stays refused.
- Read-only modes accept only `GET`. Editing adds authenticated JSON
  `POST /api/edit` and `POST /api/save` with server-selected paths.
  The index marks edit mode. Editable weeks contain individual working
  activities and the complete coach and group ID/name lists for the form.
  Static routes are a closed list read at startup. A
  symbolic link or a non-regular file among the served assets prevents startup.
- Data routes require the per-process code in an `Authorization: Bearer`
  header. The code is never placed in a URL.
- After the server accepts the code, the page keeps it in `sessionStorage` for
  that browser tab only, so a reload reuses it. A `401` removes it and returns
  to the form. Network or server errors keep it. Without `sessionStorage` the
  code stays in memory until the page closes. It is never stored in
  `localStorage`, a cookie or the URL.
- The header sign-out button clears the code from memory and `sessionStorage`.
  If there are unsaved changes, it asks first. Cancelling keeps the session.
  Confirming does not save them: they stay in server memory until the server
  stops. The button never sends changes. With `PLANNER_SIGN_OUT_PATH` set, the
  page then navigates to that path. The application does not depend on the
  identity provider. Changes to the identity provider's own sign-out flows
  are outside this application.
- `GET /api/resources` returns only the ordered resource IDs and names,
  including unused resources. It uses the same authentication as the weeks.
- `GET /api/weeks` returns the week index only: season, timezone, and for each
  week its code, Monday start date and ISO week number. Editing also exposes
  draft status and template IDs and names. No template contents or activities.
- `GET /api/weeks/<code>` returns one week. Week codes are matched exactly
  against the current schedule, including newly created drafts. Anything else (unknown code, query
  string, escaped text, path traversal, prototype names) returns 404.
  The read-only payload holds that week's blocks and only the coaches, groups and
  resources it uses. Administrative reference fields (divisions, packages,
  slots) and skater labels are never sent.
- Responses carry `Cache-Control: no-store` and a restrictive CSP.
- The server writes no request logs.

Limits: other processes running as the same user can reach the public page on
loopback. They cannot read the data without the code. A compromised user account is outside this protection.

## Package manifest

`package.json` in this directory only declares `"type": "module"` and the
Node version. It has no dependencies and requires no installation.

## Data contract

`contract.js` defines the normalised contract used by the server:

- Source keys and types follow the documented schedule and reference layout.
  Times are `HH:MM` strings; `24:00` is accepted only as an end.
- Lists keep four explicit states: `absent` (key missing), `unknown` (null),
  `none` (empty list) and `listed` (values). They are never collapsed.
- A block window and an activity's own window are separate. An activity
  without its own times inherits the block window and is marked `block`.
  An explicit null is marked `unknown` and is never replaced by the block.
- Findings are kept in four classes. Structural errors reject the load.
  Source uncertainties and business-review items stay on the entity and are
  displayed. Explicit unknowns are valid.
- Error messages contain codes and JSON-like paths only.
- Read-only payloads are minimal: no source cells, no raw source keys, no scope notes
  and no reference entries that the week does not use.
- Reference shapes follow the qualified schema: coaches and skaters use
  `id` and `label`; groups and resources use `id` and `name`. Skater
  identifiers in participants must resolve to the skater reference.
  Free slots and ambiguous participants can omit the identifier.
  Candidate lists and source labels stay out of the weekly response.
- Time zone must be `Europe/Zurich`. `date_start` must be a Monday. Day
  index 0 is Monday and 6 is Sunday.
- The seasonal week code is independent of the ISO week number; both
  are displayed.

The synthetic source supplies a public extraction token (`extractionVersion`)
independently of each schedule's `schema_version`. Projection IDs are
`[extractionVersion, season, week, block id, original activity position]`.
The token is needed only in the weekly payload, never in the index. It
must not contain paths or identifying details. Sorting and filtering happen
after projection. These IDs are temporary, with no cross-extraction lineage.

The server model retains the schedule's schema version, section, classification,
day convention and block source cells for qualification. These fields stay
off the wire. The synthetic fixtures exercise `Monday=0 to Sunday=6` and
`0=Monday, 6=Sunday`. Missing or other declarations reject the load. Verify
the input spelling and extraction token mapping before integrating any
other source.

Within an activity, repeated coach, group or non-null participant IDs reject
the entire load with an indexed error, even for a flagged unresolved group
or a different participant status. No list is silently deduplicated. Distinct
IDs are retained. Multiple null skater IDs remain separate because they do
not establish identity.

## Layout and counts

French is the default. Switch to English in the header. Language, selections
and display preferences are held in memory until reload. Names come from
the references and are never translated. Unknown source codes stay literal.

Use the resource, coach or group switcher with either period. A week column
heading opens its day. Daily detail and compact weekly layout are the defaults.
Each period remembers its own density. Daily zoom uses 2, 3, 4 or 6 pixels
per minute for the axis, grid and tiles, with half-hour marks.

The full resource catalogue determines the order and colour mapping for
the session. Adjust preferredOrder and palette in consultation.js to change
the leading IDs and colours. Empty lanes are visible by default. Hiding
them has no effect on assignments or availability.

Filters use OR within a dimension and AND across dimensions. A missing,
unknown or empty list can be found under the unassigned option. Details
retain the distinct states. Filter choices follow the loaded week, with
active selections from other weeks kept removable. Reset clears all filters.
Count matching projections before expanding them into lanes. A multi-assigned
activity can appear on several rows with the same ID. Selecting one row
does not imply a pairing between a coach and a group.

Aggregate only matching visible windows on the same resource within each
lane. Separate alternative blocks remain distinct. Details retain each
member and its source assignments. A question mark flags uncertainty even
on short tiles. The seasonal week warning concerns source reconciliation.

A B marks inherited windows. Compare week B Monday (short block window)
with Wednesday (ten-minute activity starting five minutes after the hour).
Both tiles keep their exact width. Hover or open a tile for the full times.
Day totals include alternatives and untimed activities. Weekly counts show:

- source blocks, and how many are flagged alternative;
- source activities, and how many sit in alternative blocks;
- retained for possible occupancy indicators: non-alternative activities
  with a known time. For a shared block the time is the block window, which
  is not an individual duration.

Alternative blocks stay visible, with a dashed outline, and remain in the
source totals. No capacity or conflict verdict is computed. Parallel rows are
visual placement only. Layout uses half-open intervals per day and resource.

## Verification

```sh
node --test apps/planner/mocks/planner-dataset/tests/*.test.mjs
```

The tests cover validation categories and error codes, time conversion,
reference shapes, per-week payload isolation and minimisation, the four
counts, projection and layout, rendered text (through a DOM double that rejects
HTML insertion), the page's request sequencing and failure behaviour, the
loader, the HTTP boundary, and symbolic-link refusal.

The repository boundary is content-based, not directory-based. Committable
text must carry no private markers. JSON must declare itself synthetic, except
the local manifest. Other data formats are rejected. Directory names such as
`reference/` or `schedules/` are allowed for code and synthetic fixtures. The
ignore rules cover private outputs, exports and binary artifacts. Review every candidate before staging.

Keep private inputs, exports and test artifacts outside the repository.

## Weekly review

Open Weekly review to inspect all active, non-alternative activities in the
week regardless of board filters. Overlapping minutes count once per coach
and day. Estimated time is the extra coverage from block windows beyond
individual times. Unknown durations are counted separately. This is a
planning estimate, not a timesheet. Coach overlaps and identified private
lesson skater overlaps are advisory. Shared ice alone raises no warning.
Review links open read-only details. No memberships or capacity are inferred.

## Daily editing

In resource and coach timelines, drag the body of a timed tile to move
it. Drag either edge on the same lane to resize. The preview shows the
target, local times and minutes. Escape, pointer cancellation or dropping
outside the grid leaves the schedule unchanged. Travel snaps to five-minute
increments relative to the previous times. Use the form for precise times.
Moving between coach rows replaces only the source coach. Dropping on
the unassigned row removes that coach. Other assignments remain intact.

For a shared tile, open details and select one numbered member before
dragging. Visual grouping never changes the underlying activities.
Use the individual daily detail actions for business operations.

- Merge explicitly selected active activities of the same type, day,
  week and resource. Choose the retained activity and final times.
  Its UUID, comment and source flags remain. Known participants are
  deduplicated by ID, with the retained entry taking precedence. Anonymous
  slots remain separate. Other records stay on disk with a replacedBy link.
- Split into two independently timed parts. Choose assignments for each
  and allocate every participant entry to exactly one part. The first keeps
  the UUID. The second gets a new UUID and a splitFrom link. Both keep
  the original source reference, when present. No continuity is required.

## Printable weekly sheet

The **PDF** menu (choose the current view) in the week header opens the browser print dialog
with a weekly sheet. It follows the view (resources, coaches or groups) and the filters
on screen, and always covers the whole week. Choose A4 landscape and "Save as PDF".

- Page head: the Axel mark top left, the season top right. A compact sheet then has a title naming the
  context (training schedule, coach schedules or resource schedules), and a reference line
  `SE17 | Du 21 au 27 décembre 2026` (recorded seasonal code, then the Monday and the Sunday). Each table
  is titled with its group, coach or resource. Filters in force and unsaved changes are stated under the reference.
- No demonstration mention, status (draft or imported), slot counter, time zone or print timestamp. The
  edition date (`Édité le dd.mm.yyyy`) closes the sheet; the page number is in the bottom right margin (`9/12`).
- Colours: titles night blue (#14284b), table headers light grey, 0.75 pt borders (#3d4652); the resource tones keep their hues, with a slightly more saturated background (black text above 15:1).
- The legend sits 8 pt below the table. Its line-order sentence follows the view: none for groups (tiles name only coaches), "groups — other coaches" for coaches, "groups — coaches" for resources. A filter that only selects the page's own entity is not printed under the reference.
- In a group's or coach's table or page, the title is not repeated in the tiles; "Assignment not recorded" is not repeated on a "Without group" or "Without coach" lane.
- Cancelled activities are not printed. Alternatives are marked "not confirmed".
  Times use the 24-hour format.
- Private lessons (CP) print their participants as display labels, `CP · Emma D.`, with
  the same `?` and `Libre` rules as the screen (V-61 / D26a). Each private lesson keeps its
  own box, its own coach line and its own participants: private lessons are never merged,
  so no participant is associated with another coach. Several participants are all printed,
  and long lists wrap inside the cell without truncation or automatic reduction of the font.
  The sheet requests no new data and uses only the labels already in the authorised projection.
- Identifiers and planning comments are never printed. Full family names never reach the sheet.
- One table per resource, coach or group. Its title and day headers repeat on every
  page. Rows may break across pages, entries do not, so pages are not left mostly empty.
- Activities with the same time, label and resource merge into one box that lists each
  activity's groups and coaches. Different times never merge, and each assignment line
  keeps its groups together with its coaches.
- Group lessons carry no label. Missing assignments are stated; not-applicable
  dimensions are omitted.
- Page margins are 10 mm on the top, left and right, and 14 mm at the bottom, which
  holds the native page number on the right (`n/N`). In Chrome, choose "Marges par défaut"
  (default margins) in the print dialog, or the @page margins are replaced by the dialog's setting.
- Entry text (times, labels, assignments) is 7.25 pt, with bold times. Titles, headers
  and legends keep 9 pt or more. Pagination and repeated header rows come from the
  browser's print engine, so output varies slightly between browsers. The sheet is a
  list per day and lane, not a pixel timeline.

## Participant labels in private lessons

Private lesson (CP) headings name their participants: `CP · Emma D.`, `CP · Emma D., ?`,
`CP · Libre` for an explicit free slot, or `CP · ?` when no participant is recorded.
A single word or an existing `Prénom N.` label is kept as it is.

- The read-only week payload carries `skaters` for the skaters used in that week only, as
  `{ id, name }`. `name` is the display form `Prénom N.`, computed on the server, so
  the family name is never transmitted. Identifiers are the keys; labels are never used
  as identifiers, and homonyms stay distinct by identifier.
- Edit payloads carry the whole eligible roster as display names, so that a private
  lesson can be given participants that no activity of the week uses yet. Only the
  display form reaches the browser, and only in edit sessions.
- In the activity form of a private lesson (CP), a dynamic search over the eligible roster
  lets the planner select one or more skaters. The search starts at the first letter and
  ignores case and accents (Unicode normalisation, no dependency). Results rank a match on
  the start of the given name first, then the start of any word, then an inner match;
  each rank is sorted alphabetically. Names keep their accents and case. Selections are
  kept across searches, each one can be removed, and Enter adds the first result. Homonyms
  show their identifier. Only identifiers are submitted. Removing every skater means no identified participant. The
  selection replaces unidentified entries of that activity. Duplicates keep their copied
  references as unconfirmed, and the form does not change them.
- The server checks every identifier against the reference, refuses duplicates, and
  accepts participants only for CP activities. A participant still selected keeps its
  status. The planning comment is stored separately and is never changed by the selection.
- Detailed aggregated tiles list up to two "coach : participant" lines for their private
  lessons, so each participant stays with its own coach. Compact and short tiles do not
  show them; the tooltip lists every activity. A detailed aggregated tile grows to the rows
  it shows, and only its track grows; other tracks keep their height. Single private
  lesson tiles omit the group line when no group is recorded, since it does not apply.
  The picker spans the panel width, keeps its search field in view and scrolls only the
  result list. Result counts agree in number (none, one, several).
- Status is shown in detail panels. An uncertain participant (ambiguous or unconfirmed)
  keeps a trailing `?`.
- When no participant is associated, a CP heading shows the planning comment in
  guillemets, `CP · « text »`, as typed. A comment is never parsed as an identity and is
  never matched against the reference. With an associated participant, the participant
  is shown and the comment stays in the detail panel and the tooltip.
- Planning comments are not printed in the PDF sheet.
- Changing a label in the reference changes only the display name; assignments and
  identifiers are untouched.
- Assisted, human-validated matching of existing comments with the skater reference is
  deferred. No data is migrated or rewritten.

## Working file compatibility

The server reads versions 1, 2 and 3. Version 1 stores the initial snapshot
and editable activities. A merge or split requires at least version 2
with optional participantItems, splitFrom and replacedBy fields. Saving
with drafts or templates uses version 3, adding drafts, templates and
optional copiedFrom references. Existing activity UUIDs are retained.
Opening a file never upgrades it. Explicit save backs up the previous
file before atomic replacement. Unsupported versions are refused. Use a
version 3 capable editor to reopen a version 3 file.

## PDF export: all coaches of the week (V-71, first shortcut)

The "Print or save as PDF" button opens a menu with two actions:

- **Current view and filters**: unchanged. It prints the screen as before.
- **All coaches of the week**: one A4 landscape document with one section per active coach.

Rules of the coach document:

- The selected week is the exclusive scope. The selected day, view, filters and zoom are not applied and are not changed.
- An active coach has at least one non-cancelled activity in the week. Membership is decided by stable identifiers; names only order and label the sections.
- Sections are sorted alphabetically by name. Two coaches with the same name are labelled with their identifiers.
- An activity shared by several coaches appears once in each of their sections. Activities without an assigned coach are not printed, and no assignment is invented.
- Each coach starts on a new page. The coach's name is the page title (22 pt, bold) with the context, the seasonal code and the dates beneath; this head is the first row of the table header, so a continuation page repeats it. The alternatives and uncertainties follow the existing sheet.
- Private-lesson participants appear as display labels only (see "Printable weekly sheet"). No identifier and no planning comment is printed.
- One print dialog opens for the whole document. Nothing is generated as individual files or as an archive.
- With no active coach, the action prints nothing and shows "No active coach this week."

The menu works with mouse, keyboard (Arrow keys, Escape) and touch. It closes after a choice, on an outside click or with Escape.

Verification: automated tests on synthetic data only (`tests/coach-batch.test.mjs`, `tests/coach-batch-view.test.mjs`). Private-lesson participant labels: `tests/cp-participants-print.test.mjs`. Page breaks and the number of pages on paper are not measured here; they need a local print check in a browser.

## Visual feedback: colours, tooltips and messages (D27a)

- **One colour source.** Every resource tone is defined once, as a CSS variable block at the top of
  `styles.css` (`--tone-<name>-bg`, `-text`, `-accent`). Tiles, tooltips, the roster and the print
  sheet all read it. The palette values are the previous ones.
- **Dance and HG (V-70, validated 2026-12-17).** Resources whose name matches "danse" or "dance" are
  purple; those matching "HG" or "hors-glace" are grey. Other resources keep their position colour.
  Matching is by name, the only reference field that tells them apart. Qualification must check the
  real list: a non-HG resource at the position of the grey shares that grey.
- **PDF.** Each slot takes its resource tone (pastel background, coloured left border, dark text),
  with `print-color-adjust: exact` so colours print. The alternating bands remain only as a fallback
  for a slot without a tone. Text, alternative borders, uncertainty marks and the whole content are unchanged.
- **Participant selector.** Selected participants sit on pale green with dark green text, a visible
  border and a remove control. Results carry "Selected" when already chosen. Two titles give the count
  of selected participants and the search results. Touch targets stay at 44 px.
- **Structured tooltip.** One shared bubble (`tooltip.js`) replaces the native title of tiles. It opens on
  mouse hover after 350 ms and on keyboard focus; touch and pen never open it. It shows the resource,
  time and its source, type, activity count, alternatives, groups, coaches, participants, each private
  lesson's coach and participants on their own line, planning comments as before, and uncertainties.
  It closes on leave, Escape, a press (move or resize), scroll, resize and any re-render. It never
  intercepts pointer events and is kept inside the window. It is hidden in print.
- **Messages.** `notice.js` gives every status one shape: kind (info, success, warning, error), an icon
  and a text. Errors use an alert role, others a status role. The "No active coach this week." message of
  the PDF menu is a visible warning and stays until the next action.

Verification: automated tests in `tests/visual-feedback.test.mjs` and adapted tests in the existing files.
Layout, colour rendering, tooltip placement, keyboard and touch behaviour and PDF colours on paper are
not measured here; they need a browser check on desktop and mobile.


### Reading shared slots

The ≈ prefix means an inherited block window. Mixed slots show the source
for each member in details. Previous and next follow the visible board in
lane order. A shared session can appear under more than one coach. Private
lesson assignments use one row per lesson and never infer names from comments.
The weekly view keeps the days pinned when scrolling inside a long board.

## Optional PDF qualification

`qualification/pdf-recipe.mjs` prints the group, coach and general-planning PDFs from the real page with
Chromium headless, then checks the native text layer with Poppler (`pdftotext -tsv` word coordinates, no OCR). Expectations are
computed from the raw synthetic source `qualification/pdf-source.mjs`, not from the print model. Tiles are rebuilt from word coordinates (lane, day column, wrapped lines) and compared one by one. It checks
tiles and assignments per lane, no group mixed into another group's page, every coach kept, individual,
semi-private, unknown and free private lessons without inferred assignment, accents, and the absence of
identifiers, source cell references and family names. Chromium and Poppler are qualification tools only,
never a runtime or deployment requirement. Run `make planner-pdf-qualify`, or
`node qualification/pdf-recipe.mjs --selfcheck` without a browser to check the oracle against `print.js`.
PDFs are written to a private temporary directory and removed (`AXEL_QUAL_KEEP=1` keeps them).

## PDF options: orientation and pagination

Two independent selectors sit above the actions of the PDF menu. They are kept while the page stays open and
apply to both actions.

- **Orientation**: Landscape (default) or Portrait, A4 in both. Portrait activates `print-portrait.css` instead of `print-landscape.css`: two static sheets, each with the one unnamed `@page` (no injected `<style>`, refused by the CSP; no named page, which Firefox mishandles). `print.js` switches their `media` before printing;
  the margins and the footer are those of the stylesheet. Landscape is the stylesheet default page, so the default output is unchanged.
- **Pagination**: Compact (default) or Individualised. The individualised label follows the view: "One group per page",
  "One coach per page" or "One resource per page".
  - *Current view and filters*, individualised: one sheet per group, coach or resource of the view, each on a new page, with
    the same projection, filters and rules as the compact sheet (a group's page is titled with the group, so its tiles neither repeat it nor name another group; every coach of a shared
    session stays listed). A filter that matches nothing falls back to the compact sheet.
  - *All coaches of the week* is already one page per coach, whole week, ignoring view and filters, and stays a separate
    action. With Individualised it only gains the fit below.
- **Fit**: an individualised page aims at a single A4 page. An estimate from the text (pessimistic, see `fitTier` in
  `print.js`) tightens the spacing (`ps-tight`) for a loaded entity; type sizes never change (tile text stays 7.25 pt). If it still
  does not fit, the table continues on the next page: the page head (name, context, seasonal code and dates) and the day
  headers repeat, no entry is split, and the footer numbers the pages.

Verification: `tests/print-options.test.mjs` and the last test of `tests/app.test.mjs` (synthetic data). The native Chromium
variants (page size, page count, blank pages, margins, one lane per page) are in `qualification/pdf-recipe.mjs`.
