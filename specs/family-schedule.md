# F5 · Personal and family schedules

**Goal.** A parent or adult skater can open Glisse and see when and where
to train without reconstructing a schedule using filters.

## Proposed flow

Open the current week in Europe/Zurich. Show all linked profiles by
default and allow the viewer to select a single profile. Offer today,
previous and next week, chronological day sections and activity details
in French on mobile and desktop. Show time, location, activity, confirmed
coach and relevant linked profiles. Include assigned private lessons.

## Proposed acceptance criteria

- Render one card with two profile labels for a session shared by two
  linked children. Keep distinct simultaneous sessions separate.
- A skater with no private lessons still sees their selected group
  sessions. A linked profile with no activities remains selectable.
- Group or coach filters only narrow authorised data. Resetting them
  restores the personal schedule. A broader club view would require a
  separate access policy and response.
- Distinguish no access, network failure, unpublished week, published week
  with no commitments and no filter matches. Show cancellations as changes
  outside the active count.
- A published correction appears on the next successful online read.
  For the trial, recheck on foregrounding and refresh within 60 seconds
  while online and visible. Confirm this target with staff and families.
- Clear previous profile data on account changes or loss of access.
  Run the trial online. Do not return private source text, facility codes,
  unrelated skater details or internal notes in the standard payload.

## Before replacing v1

Review PWA installation, offline expiry and revocation handling, swipe
navigation, saved filter preferences and the visibility of optional CPs,
independent practice, facility access and opening hours. Eligibility for
independent practice alone does not establish a scheduled commitment.

See [Q08–Q10](open-questions.md) and the [family test cases](acceptance-scenario.md).
