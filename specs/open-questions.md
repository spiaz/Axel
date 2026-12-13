# Decision register

The IDs below remain stable as questions are resolved. Confirmed rules
reflect the project brief. Proposed defaults are test assumptions. No club
staff responsibilities have been assigned here.

See the [proposed functional review of Q01–Q14](poc-functional-review.md) for
candidate POC baseline adjustments awaiting joint review.

## P0 · Validate personalisation and conflict handling

| ID | Status | What is settled | Remaining decision or evidence |
| --- | --- | --- | --- |
| Q01 | Resolved | Glisse v1 holds the official schedule today. Planner creates future weeks independently. Existing material informs venues, groups and constraints. | No need to choose a spreadsheet tab. Approval policy belongs to Q07. |
| Q02 | Partial | A seasonal package sets separate weekly ice and off-ice limits. Glisse displays published options and recorded choices read-only in the POC. | Decide whether and how to offer saved usual days, weekly changes and declarations after the POC. Confirm change cutoffs and how to count choices, attendance, CPs, independent practice, cancellations and make-ups. |
| Q03 | Partial | A move carries choices forward. Combined groups share a resource. A split offers another time. | What happens before a family chooses after a split, or when a move causes a clash or crosses weeks? Check expected schedules with coaches. |
| Q04 | Open | No stable skater identifier is available to the project yet. | Identify authoritative IDs, registrations, account links and revocations. Cover namesakes, multiple disciplines and a synthetic export. Never match by name alone. |
| Q05 | Resolved for POC | Coaches offer weekly CP slots. Skaters request them and coaches confirm. Free means unassigned. Individual and semi-private lessons have one coach and one or several skaters. | Model confirmed assignments in the POC. Booking automation is deferred. Counting and visibility belong to Q02 and Q09. |
| Q06 | Partial | Planner has a configuration section for resources and their capacities by facility. Capacity varies by coach, experience and rink. CPs can coexist with group training. The usual gap is 15 minutes. Same-group transfers between facilities warrant a warning only. | Confirm multi-group supervision by a coach, blocking overlaps, how to apply contextual capacity rules and transfer estimates. Classify actual examples before enforcing rules. |

See [weekly preparation](weekly-preparation.md), [editor checks](planning-editor.md)
and the [workshop guide](workshop.md).

## P1 · Before a family pilot

| ID | Status | What is settled | Remaining decision or evidence |
| --- | --- | --- | --- |
| Q07 | Partial | Planner replaces Sheets. Keep an optional publication gate. | Decide when it applies, who approves, whether an editor can release and who handles urgent corrections and recovery. See [publication](publication.md). |
| Q08 | Open | [F1](authentication-and-access.md) defines family links and staff permissions. | Who invites, links and revokes? Can minors sign in? Decide account recovery, email code or link and delivery provider. |
| Q09 | Partial | Group schedules and individual skater views within one's own groups are in scope. | Clarify the intended use case for viewing another skater within the same group (carpooling, family coordination, or another need). Confirm permitted fields, membership scope for parents with multiple children, CP names and availability, independent practice, coach and facility details, and offline visibility. |
| Q10 | Partial | Published changes available immediately with a five-minute online display target. Planning retained three months. Personal data retained three years after the club relationship ends. | Agree on retention start events, overlapping records, deletion, backups, offline expiry and last-sync display. See [F5](family-schedule.md). |
| Q11 | Partial | Glisse and Planner are hosted on Cloudflare for the POC. The self-hosted Supabase integration environment has been qualified on PostgreSQL 17.6. Match PostgreSQL and other shared software versions across local development, test/CI and deployment. See the [deployment baseline](deployment-baseline.md). | Capture and apply the version manifest. Decide the API runtime and HTTPS routes, frontend authentication integration, release and migration workflow, maintenance ownership, and isolated restore procedure. |

## P2 · Before expanding scope

| ID | Status | Decision and evidence |
| --- | --- | --- |
| Q12 | Open | Which changes warrant alerts, for whom and through which channels? Review moved, removed and cancelled examples and duplicate suppression. |
| Q13 | Open | Which systems own registrations and other data? Confirm authorised exchanges with Cogito-Sport, Visual Planning and BDNS/J+S, including sample data, update frequency and ownership. |
| Q14 | Open | Which services come next, at what operational cost? Review trial results, support effort, responsibilities and budget. |

[Feature index](README.md) · [Synthetic test](acceptance-scenario.md)
