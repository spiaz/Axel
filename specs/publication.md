# F4 · Approval and publication

**Goal.** Glisse serves the latest approved schedule. Saving a draft has no
effect on family views. Approval is an explicit staff action.

## Proposed flow

1. Planner shows differences from the recurring schedule and, separately,
   from the last approved week revision. A previously published move still
   differs from the recurring plan but produces no new change if untouched.
2. Review old and new values, added and removed participants, unresolved
   issues and a preview of each affected family's view.
3. The publisher confirms the reviewed draft. Axel checks publish permission,
   draft version, current base revision and [blocking rules](planning-editor.md).
4. Release the sessions and resolved participants as one revision. Record
   author, timestamp and week. Glisse can read it without a frontend deploy.

## Proposed acceptance criteria

- A first draft yields an unpublished week. Later drafts leave the last
  approved revision visible until a new publication succeeds.
- If another edit or release supersedes the preview, require a fresh review.
  A failed release leaves the existing revision and its participants intact.
  Retrying the same successful confirmation produces no duplicate revision.
- A move keeps its session identity. A cancellation is distinguishable from
  a missing source row. Corrections affect only the target week.
- For each change, consider both removed and added participants. A departing
  skater sees their own removal without learning who took their place.
  The trial sends no notifications.
- A registration change after release requires review before altering the
  published roster. [Access revocation](authentication-and-access.md) takes
  effect on the next online request independently of that release.

See [Q01, Q07 and Q12](open-questions.md) for approval and later alerts.
