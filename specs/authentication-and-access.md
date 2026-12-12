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
