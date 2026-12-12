# Specifications

Use one Markdown file per feature. Capture the user flow, relevant constraints
and acceptance criteria here before implementing it. A feature that crosses
the planner, API and Glisse belongs in one specification.

## Glisse v2 proof of concept

The club wants to test whether staff can correct and publish a week without
technical help and whether families can rely on the resulting schedule.
The decisive case is two skaters in the same group with different selected
slots. Move one slot and check exactly whose schedule changes.

| Feature | Outcome |
| --- | --- |
| [F1 · Authentication and access](authentication-and-access.md) | Accounts can read only the skater schedules they are authorised to see. |
| [F2 · Weekly preparation](weekly-preparation.md) | Staff can explain why a skater is expected at a session. |
| [F3 · Editing and conflicts](planning-editor.md) | Staff can correct a draft and resolve invalid overlaps. |
| [F4 · Approval and publication](publication.md) | One explicit approval releases a consistent week and its participants. |
| [F5 · Personal and family schedules](family-schedule.md) | Each family sees its published group sessions and assigned private lessons. |

**Status.** The two POC goals and the access decisions in F1 are established.
The workflows, acceptance criteria and examples are proposals for validation.
The [decision register](open-questions.md) identifies unresolved club rules.
Use the [workshop guide](workshop.md) to agree on expected outcomes, then
run the [synthetic acceptance scenario](acceptance-scenario.md) against them.

## What changes from Glisse v1

| Existing behaviour | Proposed behaviour for the POC |
| --- | --- |
| Staff transcribe a weekly PDF, check the data and replace the target week's events. | Stage structured input as a draft. Keep the previous approved revision available until publication succeeds. |
| An email allowlist grants access to published weeks. The browser derives names and filter choices from the schedule. | Axel returns only authorised profiles and activities. A filter can narrow the response. |
| Skater matching looks at named private lessons. Selected groups widen the results and the coach filter narrows them. | Compute actual participation from chosen slots, assignments and weekly exceptions. Support skaters with no private lessons. |
| A single card can combine multiple groups, coaches and private lessons. | Resolve each assignment independently before combining information for display. |
| Free private lessons and independent practice can be displayed. | Keep optional opportunities separate from confirmed commitments. |

Preserve French mobile and desktop reading, day and week navigation and
session details. Before replacing v1, review installation, swipe navigation,
persistent filters, offline reading, facility access and opening hours.
See [F5](family-schedule.md) for the initial online scope.

## Scope and evidence

Use one synthetic week, two releases and a second week as an isolation check.
Compare the manual planning workflow with Planner on the same correction.
The operational spreadsheets and discussion paper informed the questions
below. Keep personal records, source documents and private links outside Git.

Self-service private lesson booking is outside the POC. Suggested follow-up
work includes invitations, targeted alerts, calendar subscriptions and PDF
exports. Evaluate ice patch reservations, attendance, absences, billing,
coach views, competitions, camps and other club services independently.
Keep medical details out of scheduling. If needed, exchange availability only.

The [root README](../README.md) describes the current local stack and
provisional deployment. These specifications describe intended behaviour.
