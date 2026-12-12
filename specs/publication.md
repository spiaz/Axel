# F4 · Publication and optional approval

## Confirmed direction

Glisse v1 holds the official schedule today. Planner will author the weekly
offer independently of Sheets. Keep an optional approval gate available.
The exact workflow, approver roles and urgent-release process are open.
Only published changes reach Glisse. Families should see a published change
as soon as possible and within five minutes online.

## Proposed flow

1. Compare the draft against the last published revision. If a recurring
   template exists, show deviations separately so an unchanged exception
   does not appear as a new change.
2. Preview affected groups, known participants and families. Show old and
   new values and unresolved issues. Where choices are unknown, staff
   cannot infer actual attendance from the offer.
3. In the initial direct path, an authorised publisher releases the reviewed
   draft. With a gate enabled, require approval of that exact draft before
   release. No second approver is assumed for the direct path.
4. Axel verifies permission, draft version, base revision, configured
   [blocking checks](planning-editor.md) and any required approval. Release
   the offer and confirmed staff assignments atomically. Record the week,
   author, timestamp and revision. Refresh affected views without a deploy.

## Proposed acceptance criteria

- An unpublished first draft has no family schedule. For subsequent drafts
  the previous release stays visible until the next release succeeds.
- With the gate enabled, a missing approval prevents release. An edit after
  approval invalidates it. With the gate disabled, an authorised publisher
  can release without an approval step. Check both paths at the API.
- Stale previews require review. A failed release leaves the last revision
  intact. Retrying a successful confirmation produces no duplicate release.
- A move retains its session identity. Reconcile recorded weekly choices
  against the new offer without overwriting newer family choices. Test
  moves, shared resources and splits using [F2](weekly-preparation.md).
- A family changing an eligible day does not edit the club's schedule or
  trigger another club publication. A cancellation remains distinguishable
  from a missing assignment. Corrections affect only the target week.
- A removed participant sees their own removal without learning who took
  their place. Access revocation applies on the next online request. The
  five-minute refresh window never grants continued access after revocation.
- Verify [delivery and retention](family-schedule.md) separately. This trial
  sends no notifications. See [Q07 and Q12](open-questions.md).
