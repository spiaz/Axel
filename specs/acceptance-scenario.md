# End-to-end acceptance scenario

Proposed manual checks for [F1–F5](README.md). All assignments are synthetic.
Run the POC publication scenario with preconfigured choices. Glisse is
read-only for scheduling.

## Setup

- P1 can read A and B. P2 can read only A. P3 can read only C. Adult D
  can read their own profile. A, B and C share a group. D belongs to
  another group. All four profiles have distinct synthetic IDs.
- A, B and C each have two ice and two off-ice lessons per week. The group
  offers three ice sessions T, M and F. A chose T, B chose M and C chose
  T and M. F is an eligible Friday alternative. D chose only H.
- Use separate editor and publisher permissions. Seed a second published
  week to detect unintended changes. For this fixture only, count group lessons
  against allowances and track CPs separately pending Q02. Trial a block
  on incompatible confirmed commitments for the same skater.

| Session | Revision 1 | Revision 2 |
| --- | --- | --- |
| T | Tuesday 17:45–18:30, A and C | Tuesday 18:00–18:45, same skaters |
| M | Wednesday 14:30–15:15, B and C | Unchanged |
| F | Friday 16:00–16:45, no selections | Still available, no selections |
| H | Saturday 10:00–11:00, D | Cancelled |
| P | Free CP offered by a coach | Coach-confirmed semi-private CP on Sunday 09:15–09:45 for A and B |

## Publish and inspect

1. Create the week in Planner without a spreadsheet. Check that the first
   draft is unpublished. Publish revision 1 using the direct path. Compare
   the API payloads and Glisse cards with the expected results below.
2. Save T's move and H's cancellation in a draft. Family views still show
   revision 1. Record a coach-confirmed CP for A on Tuesday 18:15–18:45.
   The trial conflict rule blocks release. Revision 1 remains intact.
3. Move P to Sunday and record the coach's confirmation for A and B. A
   reader cannot save and an editor without release permission cannot publish.
   From a linked family account, check that Glisse supports browsing only
   and Axel rejects direct requests from that account to change preferences,
   choices, declarations, assignments or private lesson bookings.
   Test the optional gate. Reject release without approval and invalidate
   approval after an edit. Restore the intended draft and approve it again.
4. Publish revision 2. Retry the same confirmation. Verify one new revision,
   the same session ID for T and an unchanged second week. Read the new
   revision immediately through Axel. Inspect an already open online Glisse
   view within five minutes without manual refresh.
5. Compare private responses with the table. Separately check that P2 can
   browse A's group and the allowed individual view for B, never B's private
   calendar or D's group details. Use synthetic fields only pending Q09.
6. Revoke P2's link to A. Verify P2 loses both derived views on the next
   online request while P1 retains both profiles. Switch to D on the same
   device and check that no previous account data remains.

## Expected active sessions in the private family view

| Viewer | Revision 1 | Revision 2 | Critical check |
| --- | --- | --- | --- |
| P1 | T for A, M for B | Moved T for A, M for B, P for A and B | Three cards, four participations. |
| P2 | T for A | Moved T for A, P for A | No B identifier or name in this response, even on the shared CP. |
| P3 | T and M for C | Moved T and unchanged M for C | No P and no names of A or B in this response. |
| D | H | None | Cancellation visible, week still published. |

## Follow-up scenario for family self-service

Outside the POC, start with C's two-ice package and no recorded choices.
Offer Tuesday, Wednesday and Friday ice sessions in two consecutive weeks.

1. Save Tuesday and Wednesday as C's usual days. Both weeks suggest those
   two days. Without a declaration, C is absent from declared counts.
2. In the first week only, replace Wednesday with Friday. Check that the
   plan contains Tuesday and Friday, with no third ice lesson. The off-ice
   allowance remains unchanged. The change requires no declaration.
3. Reload and republish an unrelated correction. Friday still replaces
   Wednesday in week one. Week two still suggests Tuesday and Wednesday.
4. Declare the first week's two choices. Verify that C appears once per
   declared session, never for Wednesday or for either week-two suggestion.
5. Reset the first week to Tuesday and Wednesday. Adding Friday as a
   third ice choice fails. Replacing Wednesday with Friday succeeds.
   Tuesday remains selected and the off-ice allowance stays at two.
6. Have two linked parents change the same skater's choices concurrently.
   Verify there are no duplicates or excess choices, a failed swap
   preserves the original and no staff publication is triggered.

## Independent POC cases starting from revision 1

| Exercise | Expected result |
| --- | --- |
| Provide no recorded choices for A | Show eligible options without inferring attendance. The week can still be published. |
| Combine two groups on the same rink | Preserve each roster. No automatic cross-enrolment or blanket conflict for sharing ice. |
| Split T into two times | Offer the alternative. Avoid assigning both times. Review the unresolved default under Q03. |
| Schedule a group transfer with a 15-minute gap and a 20-minute travel estimate | Warn and permit release if all other checks pass. |

Compare participant identities as well as counts. Use the [workshop](workshop.md)
to validate unresolved rules before applying them to real families.
