# Authentication and access

## Decisions for the POC

- A sign-in account and a skater profile are separate. Access to a private
  family calendar is granted through links between accounts and skater
  profiles. The separate group view is scoped by group membership.
- A parent signs in with their own account and can view the published schedule
  for each child linked to it. The same child's profile can be linked to two
  separate parent accounts, giving each parent access to the published schedule.
- An adult skater can sign in with their own account and view their published
  schedule through a link to their own skater profile.
- Axel checks the account-to-profile link before granting access to a skater's
  private calendar in Glisse. A linked parent or skater has read-only access
  through that link.
- Glisse is read-only for scheduling in the POC. Authorised staff manage
  assignments, edit and publish from Planner. Axel checks the permissions
  for each action.
- Coaches check published sessions with the standard [Glisse coach filter](family-schedule.md).
  Coaches who make changes use Planner with the same staff permissions as
  other editors. The filter operates within the viewer's existing access.

## F1 · Access boundaries

The group view supports browsing groups and individual athletes within the
viewer's own groups. For a parent, the proposed scope follows the selected
linked skater's memberships. A group relationship does not grant access to
another family's private calendar. The fields visible in the individual
group view still need confirmation (Q09).

A family link grants read-only access to the published schedule. Saving
preferences or weekly choices, declaring attendance intentions and
requesting private lesson slots through Glisse are outside the POC.
If family self-service is added later, editing preferences or weekly
choices requires a separate permission scoped to that skater.

## Proposed acceptance criteria

- Resolve active links after sign-in. An unauthenticated request cannot
  read a personal schedule. A profile can exist without a sign-in account.
- Reject requests for another family's private calendar even when the
  skaters share a group. Reject individual group-view lookups outside the
  authorised groups, including direct requests with a changed ID.
- In the private family response for a shared CP, return only linked
  participants' details. Exclude other names, IDs, notes and derived
  filters from that response. Review the separate group projection in
  [F5](family-schedule.md) before using real data.
- Revoke one parent's link. Their next online request loses access to that
  profile, including past weeks and group access derived only from that
  link. Other links and the skater's registration remain intact.
- Reject direct API attempts by a parent or skater acting as a reader to
  modify scheduling data, including the club offer, assignments,
  preferences, weekly choices, declarations and private lesson requests.
  An editor without release permission can save a draft but cannot publish.
  Staff members who are also parents must use their staff permissions
  explicitly in Planner.

See [Q04 and Q08–Q10](open-questions.md) for identity sources, invitations,
minor accounts, visibility and offline access.
