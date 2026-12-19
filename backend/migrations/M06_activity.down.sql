-- Reverse of M06.
SET LOCAL ROLE axel_owner;
ALTER TABLE axel.legacy_identifier DROP CONSTRAINT legacy_identifier_activity_fk;
DROP TABLE axel.activity_participant;
DROP TABLE axel.activity_group;
DROP TABLE axel.activity_coach;
DROP TABLE axel.activity_version;
DROP TABLE axel.activity_copy_provenance;
DROP TABLE axel.activity;
DROP FUNCTION axel.guard_version_child();
DROP FUNCTION axel.check_version_lists();
DROP FUNCTION axel.lock_activity_version(uuid);
DROP FUNCTION axel.check_single_placement();
DROP FUNCTION axel.guard_activity_version();
DROP FUNCTION axel.check_copy_provenance();
DROP FUNCTION axel.check_activity_provenance_present();
DROP FUNCTION axel.check_activity();
