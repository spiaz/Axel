# End-to-end acceptance scenario

Proposed manual test for [F1–F5](README.md). All people and assignments are
synthetic. Use one week and a second published week as an isolation check.

## Setup

- P1 can read A and B. P2 can read only A. P3 can read only C. Adult D can
  read their own profile. A, B and C belong to the same group.
- A selected T, B selected M and C selected both. D selected only H.
- Prepare an editor without publish permission and an authorised publisher.

| Session | Revision 1 | Revision 2 |
| --- | --- | --- |
| T | Tuesday 17:45–18:30, A and C | Tuesday 18:00–18:45, same skaters |
| M | Wednesday 14:30–15:15, B and C | Unchanged |
| H | Saturday 10:00–11:00, D | Cancelled |
| P | Availability only | Shared CP on Sunday 09:15–09:45, A and B |

## Exercise

1. Check that the first draft is unpublished. Publish revision 1. Compare the
   API payloads and Glisse cards with the expected results below.
2. Save T's move and H's cancellation in a draft. All family views still
   show revision 1. Add P for A on Tuesday 18:15–18:45. The publisher must
   be blocked by the overlap with T. Verify revision 1 remains intact.
3. Move P to Sunday and include B. Verify a reader cannot save and the
   editor cannot publish. Preview as publisher. Make a further draft edit,
   check that the stale confirmation is rejected, then restore the intended
   values and review again.
4. Publish revision 2. Retry the same confirmation. Verify one new revision,
   the same session ID for T and an unchanged second week. Check both API
   payloads and Glisse views for all four accounts.
5. Revoke P2's link to A. Verify P2 loses access on the next online request
   while P1 retains both profiles. Switch to D on the same device and check
   that no data from the previous account remains.

## Expected active sessions

| Viewer | Revision 1 | Revision 2 | Critical check |
| --- | --- | --- | --- |
| P1 | T for A, M for B | Moved T for A, M for B, P for A and B | Three cards, four participations. |
| P2 | T for A | Moved T for A, P for A | No B identifier or name, even on the shared CP. |
| P3 | T and M for C | Moved T and unchanged M for C | No P and no names of A or B. |
| D | H | None | Cancellation visible, week still published. |

Compare identities, dates, venues and times as well as counts. In a separate
check, swap two skaters while keeping the same headcount. The affected
family schedules must change. A passing synthetic trial still needs the
[club's validation of the assignment rules](workshop.md).
