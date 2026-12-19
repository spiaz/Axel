-- Reverse of M03.
SET LOCAL ROLE axel_owner;
DROP TABLE axel.legacy_identifier;
DROP TABLE axel.resource_section;
DROP TABLE axel.resource;
DROP TABLE axel.training_group;
DROP TABLE axel.coach_section;
DROP TABLE axel.coach;
DROP TABLE axel.skater_section;
DROP TABLE axel.skater;
DROP FUNCTION axel.guard_period_overlap();
DROP FUNCTION axel.check_affiliation_organisation();
RESET ROLE;
DELETE FROM axel_migration.setting WHERE key = 'period_guard';
