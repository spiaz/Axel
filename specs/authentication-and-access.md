# Authentication and access

## Decisions for the POC

- A sign-in account and a skater profile are separate. Schedule access is
  granted through links between accounts and skater profiles.
- A parent signs in with their own account and can view the published schedule
  for each child linked to it. The same child's profile can be linked to two
  separate parent accounts, giving each parent access to the published schedule.
- An adult skater can sign in with their own account and view their published
  schedule through a link to their own skater profile.
- Axel checks the account-to-profile link before granting access to a skater's
  published schedule in Glisse. A linked parent or skater has read-only access
  through that link.
- Only authorised staff can edit and publish the schedule from Planner. Axel
  checks staff permissions for both actions.

## F1 · Proposed flow and acceptance criteria

After sign-in, Axel resolves the current account's active links. Glisse
offers those profiles and requests their [published week](family-schedule.md).
A skater profile can exist without a sign-in account. A staff member who is
also a parent uses staff permissions explicitly in Planner.

- An unauthenticated request cannot read a personal schedule. An account
  without links sees no skaters. Supplying another skater's ID reveals
  neither that profile's existence nor its schedule.
- Revoke one parent's link. Their next online request loses access, including
  to past weeks. Other links and the skater's registration remain intact.
- In a shared private lesson, return only the linked participants' details.
  Exclude other names, identifiers, notes and derived filter choices from
  the payload even when the interface would hide them.
- A read-only account cannot edit or publish via direct API calls. An editor
  without publish permission can save a draft but cannot release it.

See [Q04 and Q08–Q10](open-questions.md) for identity sources, invitations,
minor accounts, visibility and offline access.
