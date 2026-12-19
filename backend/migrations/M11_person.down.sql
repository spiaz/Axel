SET LOCAL ROLE axel_owner;
DROP TABLE axel.person;
ALTER TABLE axel.account DROP CONSTRAINT account_id_kind_uk;
ALTER TABLE axel.skater DROP CONSTRAINT skater_org_id_uk;
ALTER TABLE axel.coach DROP CONSTRAINT coach_org_id_uk;
