# F5 · Personal, family and group schedules

## Confirmed direction

Families can view the schedule at group level and for individual skaters
in their own groups. Weekly lesson choices are flexible within each
skater's [package allowances](weekly-preparation.md). The club's published
schedule remains read-only for families.

## Usual days and weekly changes

A skater or authorised parent can save preferred training days once for
that skater. Each published week, Glisse suggests eligible lessons matching
those days within the separate ice and off-ice allowances. Families can
change one week without editing the recurring preferences. Declaring an
intention to attend is optional during the POC.

### Proposed behaviour

- Label suggestions separately from declared choices and confirmed lessons.
  A suggestion neither reserves a place nor counts as declared attendance.
  If several sessions match ambiguously, show the alternatives for selection.
- A weekly change takes precedence over the usual days for that week only.
  In the active plan, replace the original suggestion instead of adding a
  second lesson. Preview remaining allowances before saving. Changing
  the recurring days requires a separate explicit action.
- Preserve weekly changes across a refresh or republication. A chosen
  session follows a move by ID. If it is cancelled or split, flag the change
  and show eligible alternatives without silently choosing a replacement.
- Families can browse and use suggestions without declaring intentions.
  Keep undeclared plans out of declared participant counts. Actual
  attendance remains separate.

## Proposed views

| View | Contents |
| --- | --- |
| My week | Suggestions, weekly changes and confirmed assignments labelled for each linked profile. Combine the family by default and allow selecting one skater. |
| Available lessons | Eligible alternatives by day, shown separately from commitments. Preview the swap and resulting ice and off-ice balances before confirmation. |
| Groups | Group schedule and an individual skater view within authorised groups. Use a separate, limited response. The permitted individual details and scope across multiple children remain open. |

Open the current week in Europe/Zurich. Offer today, previous and next
week, chronological day sections and details in French on mobile and
desktop. Show time, location, activity, confirmed coach and relevant linked
profiles. A moved lesson follows its skaters automatically. For a split,
show the available alternatives without adding both to the personal plan.

## Proposed acceptance criteria

- One shared lesson with two linked children produces one card with two
  labels. Distinct simultaneous sessions remain separate.
- A profile with no recorded choices remains selectable. Offer its eligible
  sessions and make clear that the personal plan is incomplete. Do not infer
  attendance from membership or automatically fill a quota.
- Only confirmed private lessons enter personal commitments. Keep free CPs
  and independent practice separate if enabled. Details visible to other
  group members, including semi-private participants, require a field policy.
- Resetting filters restores only the authorised view. Check [F1](authentication-and-access.md)
  in the API, including group searches, counts and direct profile requests.
  Omit source text, facility codes, private notes and family relationships
  from the proposed group response.
- Distinguish no access, network failure, unpublished week, a published
  week with no commitments, unknown choices and no filter matches.
  Show cancellations separately from active lessons.

## Freshness and retention targets (Q10)

| Data or event | Confirmed target | Proposed check or open detail |
| --- | --- | --- |
| Published change | Available immediately on publication, visible within five minutes online | Read the new revision immediately via Axel. Check an already open, online foreground Glisse view by five minutes without manual refresh. Recheck on reconnect and foregrounding. |
| Planning data | Retain for three months | Define the starting event, coverage of revisions, drafts, choices, logs and backups, and removal mechanism. |
| Personal data | Retain for three years after the relationship with the club ends | Define the end event per person or role, treatment of renewed relationships, and deletion or anonymisation. |

The three-month planning period and the three-year personal-data period
are separate requirements. Resolve their overlap for identifiable schedule
records before implementing cleanup. Retention never authorises access.
Offline cache lifetime is a separate open decision. Trial online first and
clear stale profile data on logout, account switch or loss of access.

Before replacing v1, review PWA installation, offline expiry, saved filters,
swipe navigation, independent practice and facility information.
See [Q08–Q10](open-questions.md) and the [acceptance scenario](acceptance-scenario.md).
