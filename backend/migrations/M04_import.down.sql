-- Reverse of M04.
SET LOCAL ROLE axel_owner;
ALTER TABLE axel.legacy_identifier DROP CONSTRAINT legacy_identifier_batch_fk;
DROP TABLE axel.operational_snapshot;
DROP TABLE axel.source_participant;
DROP TABLE axel.source_activity;
DROP TABLE axel.source_block;
DROP TABLE axel.source_week;
DROP TABLE axel.extraction;
DROP TABLE axel.import_batch_file;
DROP TABLE axel.import_batch;
DROP TABLE axel.source_file;
DROP FUNCTION axel.check_source_participant_state();
DROP FUNCTION axel.check_source_participant();
DROP FUNCTION axel.check_source_activity();
DROP FUNCTION axel.check_source_block();
DROP FUNCTION axel.check_import_batch();
