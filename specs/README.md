# Specifications

Use one Markdown file per feature. Capture the user flow, relevant constraints
and acceptance criteria here before implementing it. A feature that crosses
the planner, API and Glisse belongs in one specification.

## Glisse v2 proof of concept

The project tests whether staff can correct and publish a week without
technical help and whether families can rely on the resulting schedule.
Glisse v1 is the current official schedule. Planner replaces Sheets for
authoring. Glisse is read-only in the POC. Families and skaters view the
published schedule in Glisse. Authorised staff manage assignments, edit
and publish in Planner. A seasonal package limits weekly ice and off-ice
lessons separately. Move a lesson with recorded participation and check
whose personal schedule changes.

| Feature | Outcome |
| --- | --- |
| [F1 · Authentication and access](authentication-and-access.md) | Distinguish private family access from browsing within authorised groups. |
| [F2 · Weekly preparation](weekly-preparation.md) | Separate eligible alternatives, known weekly choices and confirmed assignments. |
| [F3 · Editing and conflicts](planning-editor.md) | Staff can correct a draft and resolve invalid overlaps. |
| [F4 · Approval and publication](publication.md) | Release a consistent week with an optional approval gate. |
| [F5 · Personal and family schedules](family-schedule.md) | Show personal plans, eligible options and group views separately. |

**Status.** The [decision register](open-questions.md) distinguishes confirmed
rules from unresolved details. The workflows and acceptance checks describe
the proposed trial. Use synthetic data for recorded weekly choices and
usual days. Family self-service for preferences, weekly changes and
declarations remains open for future review. Use the [workshop guide](workshop.md)
to validate the [synthetic acceptance scenario](acceptance-scenario.md).

## What changes from Glisse v1

| Existing behaviour | Proposed behaviour for the POC |
| --- | --- |
| Staff transcribe a weekly PDF, check the data and replace the target week's events. | Author a draft directly in Planner. Keep the previous revision visible until publication succeeds. |
| An email allowlist grants access to published weeks. The browser derives names and filter choices from the schedule. | Axel applies separate permissions for private calendars and individual group views. |
| Skater matching looks at named private lessons. Selected groups widen the results and the coach filter narrows them. | Show known choices and confirmed assignments. Retain the coach-name filter in the published schedule. Membership alone cannot determine attendance. |
| A single card can combine multiple groups, coaches and private lessons. | Resolve each assignment independently before combining information for display. |
| Free private lessons and independent practice can be displayed. | Keep optional opportunities separate from confirmed commitments. |

Preserve French mobile and desktop reading, day and week navigation and
session details. Before replacing v1, review installation, swipe navigation,
persistent filters, offline reading, facility access and opening hours.
See [F5](family-schedule.md) for the initial online scope.

## Scope and evidence

Use one synthetic week, two releases and a second week as an isolation check.
Compare the manual planning workflow with Planner on the same correction.
Existing material informs venue, group and constraint discovery.
Keep personal records, source documents and private links outside Git.

Self-service private lesson booking is outside the POC. Suggested follow-up
work includes invitations, targeted alerts, calendar subscriptions and PDF
exports. Evaluate ice patch reservations, attendance, absences, billing,
dedicated coach views or interfaces, competitions, camps and other club
services independently.
Keep medical details out of scheduling. If needed, exchange availability only.

The [root README](../README.md) describes the current local stack and
provisional deployment. These specifications describe intended behaviour.
