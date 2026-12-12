# F3 · Planning editor and conflicts

**Goal.** Authorised staff can make a last-minute correction, understand a
conflict and publish a valid week without a developer or database access.

## Proposed flow

Select the Monday–Sunday week in Europe/Zurich, then a day and resource.
Create, move, edit or cancel a session. Assign groups, coaches, individual
skaters or shared private lessons. Keep each activity's own times, even
when displayed on a 15-minute grid. Retain the session ID when moving it.

A draft can contain unresolved issues. Planner lists the sessions, fields
and overlapping time interval involved, with a way to jump to each problem.
Staff can correct it without losing unrelated work and review the result
before [publication](publication.md).

## Proposed rules for the synthetic trial

| Situation | Outcome |
| --- | --- |
| End at or before start, date outside the selected week, unresolved required participant | Block publication and identify the field. |
| Same skater or coach assigned to incompatible overlapping sessions | Block. Check whether a single session serves multiple groups. |
| Training overlaps resurfacing on the same ice | Block. Other rinks remain available. |
| Parallel groups or CPs on shared ice | Allow confirmed sharing. Check known capacity and flag unknown constraints for review. |
| One session ends exactly when another starts | Allow adjacent intervals. Review transfer times between venues separately. |
| Package discrepancy or a highlighted occupancy threshold | Warn and explain. A colour alone does not establish a hard limit. |

## Proposed acceptance criteria

- A 16:30–17:30 off-ice activity retains its actual times even on a row
  labelled 16:00–16:45. Two sessions starting at 10:00 can end separately.
- Two compatible sessions may share a rink and time. The system can still
  detect an incompatible skater or coach assignment across different venues.
- Cancelling a session removes its active resource conflict. The original
  occurrence remains identifiable in the publication comparison.
- Axel reruns blocking checks at publication, including for direct API calls.

See [Q03, Q05–Q07](open-questions.md) for the club's actual conflict rules.
