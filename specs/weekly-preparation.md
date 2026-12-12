# F2 · Weekly preparation and participation

**Goal.** For every skater on a weekly session, staff can explain which
selection or explicit assignment put them there. For every selected slot
missing from the week, staff can explain what happened to it.

## Observations from the planning workflow

Seasonal records are organised by group. They distinguish packages, ice
and off-ice periods, private lesson availability and independent practice.
Package letters have different meanings across groups. Occupancy summaries
are derived from seasonal selections. The weekly grid can combine coaches,
groups, private lessons and maintenance. Multiple tabs can describe the
same week differently. A grid alone cannot establish approval or attendance.

## Proposed domain model

| Concept | Meaning |
| --- | --- |
| Account and skater | The viewer and the subject of a schedule. See [F1](authentication-and-access.md). |
| Seasonal registration | Skater, season, discipline, group, package and validity dates. A skater may have several registrations. |
| Selected slot | A recurring period chosen under a registration. Keep a stable reference when the weekly time changes. |
| Weekly session | One occurrence with its own identity, date, start, end, venue, activity, coaches and groups. |
| Participation | A skater expected at a session, with its origin and any approved exception. Distinct from actual attendance. |
| Resource or closure | A rink, off-ice space, coach or operational block. Resurfacing can reserve ice without participants. |
| Publication | An approved revision containing sessions and their resolved participants. Access links remain live. |

## Proposed flow

1. Open a blank week or a working copy. Start with structured synthetic data.
   If a spreadsheet is used, take a read-only snapshot identified by source,
   tab and revision or fingerprint. Keep source references available to staff.
2. Match occurrences to selected slots. A merged session can cover several
   slots. A split requires an explicit assignment for each affected skater.
   Staff can supply a confirmed weekly roster when no recurring slot applies.
3. For each active session, combine valid slot selections, confirmed direct
   assignments and weekly additions. Apply explicit exclusions. Deduplicate
   by skater and session. Flag contradictory instructions for staff resolution.
4. Review missing choices, ambiguous identities, unmatched periods and
   exceptions. Staff can identify a replacement, cancellation or correction.
   Retain the reason for each exception before [editing](planning-editor.md).

## Proposed acceptance criteria

- Two skaters in the same group and package can receive different schedules.
  A blank field remains unresolved until its meaning is known. Neither a
  name nor an approximate time alone can establish identity.
- A skater selected through two slots merged into one session appears once.
  A split session does not automatically enrol everyone in both halves.
- Separate athlete availability, coach availability, eligibility and
  confirmed assignment. A private lesson (CP) appears only when assigned.
  A shared CP can have multiple participants.
- Re-importing the same snapshot creates no duplicates. A changed source
  produces a reviewable difference and preserves pending staff changes.
- Unresolved required assignments prevent publication. Reconcile participant
  IDs with the expected roster, since equal counts can hide swapped skaters.

Choose one editing source per week during transition. The proposed trial
does not write back to the source sheets. See [Q01–Q05 and Q07](open-questions.md).
