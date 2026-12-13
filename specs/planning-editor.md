# F3 · Planning editor and conflicts

## Confirmed direction

Planner replaces Sheets for authoring. Glisse v1 is the official reference
for the current published schedule. Use existing schedules to understand
rooms, rinks, groups and constraints. The new workflow must work without
a spreadsheet import, a tab selection or a spreadsheet write-back.

Capacity depends on the coach, skater experience and rink. A private lesson
can run during group training. Keep simultaneous supervision of several
groups by one coach representable pending confirmation. The club has yet
to decide which overlaps prevent publication.

## Resource configuration

Planner provides a configuration section for authorised staff to define
resources by facility and set their capacities. A resource is a bookable
space such as an individual ice rink or a gym room. Staff select a
configured resource when scheduling a session.

The editor uses the configured resource capacity when checking concurrent
sessions. Coach and skater experience can affect the applicable capacity.
The rules for combining those factors and deciding which capacity issues
block publication remain open under [Q06](open-questions.md). Flag an
unknown capacity for review.

## Proposed flow

Select a Monday–Sunday week in Europe/Zurich and create a draft. Choose a
day, facility and resource. For example, distinguish Vaudoise aréna,
Montchoisi and Pontaise from the individual rinks and rooms at those sites.
Assign groups, coaches and private lessons. Create, move, combine, split or
cancel sessions using the [participation rules](weekly-preparation.md).

Keep each activity's own times, even on a 15-minute grid. Save unresolved
issues in the draft. Display the affected sessions, time window and reason
for each issue. Let staff jump to the relevant fields, fix them and review
the result without losing unrelated work.

## Validation in the synthetic trial

| Situation | Handling |
| --- | --- |
| End at or before start, date outside the week, missing required assignment | Proposed structural error. Block release until fixed. An explicitly free CP needs no participant. |
| Same skater in two incompatible confirmed lessons or a session during resurfacing on its rink | Proposed blocking examples for tests only. An overlap between two unchosen alternatives is not a personal conflict. |
| One coach serving several groups | Allow modelling shared supervision. Flag for review until the rule is confirmed. |
| Several groups or CPs sharing the ice | Permit parallel use. Assess capacity in context. Flag missing capacity information. Never impose blanket rink exclusivity. |
| Short gap between lessons | The usual gap is 15 minutes. Use it as a planning reference, not a universal minimum. |
| Same group changes facilities | Check available travel time against the applicable transfer estimate. Warn without blocking. If no estimate is known, flag it for review. |

## Proposed acceptance criteria

- Configure a rink and a gym room with different synthetic capacities.
  Verify that each is selectable at its facility and the overlap check
  uses the configured capacity of the selected resource.
- An off-ice activity from 16:30 to 17:30 retains its actual times even
  on a row labelled 16:00–16:45. Two activities may start together and
  finish at different times.
- A group class and a CP sharing a rink do not cause an automatic block.
  Changing coach, level or rink can change the applicable capacity.
- Given a synthetic transfer estimate of 20 minutes, a 15-minute gap between
  facilities for the same group raises a warning and still permits release.
- Cancelling a session removes its active resource conflict. Axel repeats
  configured blocking checks on [publication](publication.md), including
  direct API calls. See [Q06](open-questions.md) for outstanding policy.
