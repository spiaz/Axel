-- Reverse of M05.
SET LOCAL ROLE axel_owner;
DROP FUNCTION axel.lock_revision_state(uuid);
DROP FUNCTION axel.working_head_revision(uuid);
DROP TABLE axel.planning_revision;
DROP TABLE axel.planning_week;
DROP FUNCTION axel.guard_planning_revision();
DROP FUNCTION axel.check_planning_week();
