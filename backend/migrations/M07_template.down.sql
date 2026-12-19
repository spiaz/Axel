-- Reverse of M07.
SET LOCAL ROLE axel_owner;
ALTER TABLE axel.legacy_identifier DROP CONSTRAINT legacy_identifier_template_fk;
ALTER TABLE axel.activity_copy_provenance DROP CONSTRAINT activity_copy_provenance_template_fk;
DROP TABLE axel.template_item;
DROP TABLE axel.template;
DROP FUNCTION axel.check_template_item();
DROP FUNCTION axel.check_template();
