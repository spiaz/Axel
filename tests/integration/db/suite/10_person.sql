SELECT axel_test.load_fixture();
SELECT axel_test.ok('person: no inferred links', NOT EXISTS (SELECT FROM axel.person));
SELECT axel_test.accepts('person: one human with both profiles',
  $$INSERT INTO axel.person (organisation_id, coach_id, skater_id, account_id)
    VALUES (axel_test.id('org_a'), axel_test.id('coach_1'), axel_test.id('skater_1'), axel_test.id('user_1'))$$);
SELECT axel_test.accepts('person: skater without login',
  $$INSERT INTO axel.person (organisation_id, skater_id) VALUES (axel_test.id('org_a'), axel_test.id('skater_2'))$$);
SELECT axel_test.refuses('person: reject blank links', '23514', 'person_profile_ck',
  $$INSERT INTO axel.person (organisation_id) VALUES (axel_test.id('org_a'))$$);
SELECT axel_test.refuses('person: system identity', '23503', 'person_account_fk',
  $$INSERT INTO axel.person (organisation_id, account_id) SELECT axel_test.id('org_a'), account_id FROM axel.account WHERE kind = 'system'$$);
SELECT axel_test.refuses('person: foreign coach', '23503', 'person_coach_fk',
  $$INSERT INTO axel.person (organisation_id, coach_id) VALUES (axel_test.id('org_a'), axel_test.id('coach_b'))$$);
SELECT axel_test.refuses('person: foreign skater', '23503', 'person_skater_fk',
  $$INSERT INTO axel.person (organisation_id, skater_id) VALUES (axel_test.id('org_a'), axel_test.id('skater_b'))$$);
SELECT axel_test.refuses('person: duplicate profile', '23505', NULL,
  $$INSERT INTO axel.person (organisation_id, coach_id) VALUES (axel_test.id('org_a'), axel_test.id('coach_1'))$$);
SELECT axel_test.refuses('person: duplicate account', '23505', 'person_account_uk',
  $$INSERT INTO axel.person (organisation_id, account_id) VALUES (axel_test.id('org_a'), axel_test.id('user_1'))$$);
SELECT axel_test.ok('person: RLS enabled', (SELECT relrowsecurity FROM pg_class WHERE oid = 'axel.person'::regclass));
