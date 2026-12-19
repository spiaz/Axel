-- Identity, organisation, reference data, periods (I-51) and grants (I-30).
SELECT axel_test.load_fixture();

-- UUID identity.
SELECT axel_test.accepts('identity: organisation without explicit id',
  $$INSERT INTO axel.organisation (code, name) VALUES ('test-org-c', 'Synthetic organisation C')$$);
SELECT axel_test.ok('identity: generated id is a version 4 UUID',
  (SELECT organisation_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
   FROM axel.organisation WHERE code = 'test-org-c'));
SELECT axel_test.refuses('identity: organisation code unique', '23505', 'organisation_code_uk',
  $$INSERT INTO axel.organisation (code, name) VALUES ('test-org-a', 'Duplicate')$$);
SELECT axel_test.refuses('identity: blank organisation code', '23514', 'organisation_code_ck',
  $$INSERT INTO axel.organisation (code, name) VALUES ('  ', 'Blank')$$);
SELECT axel_test.refuses('identity: section belongs to an existing organisation', '23503', NULL,
  $$INSERT INTO axel.section (organisation_id, code, name, timezone) VALUES (gen_random_uuid(), 'x', 'X', 'UTC')$$);
SELECT axel_test.refuses('identity: closed account needs closed_at', '23514', 'account_closed_ck',
  $$INSERT INTO axel.account (kind, status) VALUES ('human', 'closed')$$);
SELECT axel_test.refuses('identity: account kind', '23514', 'account_kind_ck',
  $$INSERT INTO axel.account (kind) VALUES ('robot')$$);
SELECT axel_test.refuses('I-38: accounts are never deleted', '55000', 'I-38',
  $$DELETE FROM axel.account WHERE account_id = axel_test.id('user_2')$$);
SELECT axel_test.accepts('identity: account status may change',
  $$UPDATE axel.account SET status = 'suspended' WHERE account_id = axel_test.id('user_2')$$);

-- External identities (I-56).
SELECT axel_test.accepts('I-56: link an identity',
  $$INSERT INTO axel.external_identity (account_id, provider, subject) VALUES (axel_test.id('user_1'), 'test-idp', 'subject-1')$$);
SELECT axel_test.refuses('I-56: one active identity per account and provider', '23505', 'external_identity_active_uk',
  $$INSERT INTO axel.external_identity (account_id, provider, subject) VALUES (axel_test.id('user_1'), 'test-idp', 'subject-2')$$);
SELECT axel_test.refuses('I-56: a subject maps to one account', '23505', 'external_identity_subject_uk',
  $$INSERT INTO axel.external_identity (account_id, provider, subject) VALUES (axel_test.id('user_2'), 'test-idp', 'subject-1')$$);
SELECT axel_test.refuses('I-56: subject is immutable', '55000', 'I-56',
  $$UPDATE axel.external_identity SET subject = 'subject-9' WHERE subject = 'subject-1'$$);
SELECT axel_test.accepts('I-56: revoke, then link again',
  $$UPDATE axel.external_identity SET revoked_at = now() WHERE subject = 'subject-1'$$,
  $$INSERT INTO axel.external_identity (account_id, provider, subject) VALUES (axel_test.id('user_1'), 'test-idp', 'subject-2')$$);
SELECT axel_test.refuses('I-56: a revoked identity stays revoked', '55000', 'I-56',
  $$UPDATE axel.external_identity SET revoked_at = NULL WHERE subject = 'subject-1'$$);
SELECT axel_test.refuses('I-56: identities are never deleted', '55000', 'I-56',
  $$DELETE FROM axel.external_identity WHERE subject = 'subject-2'$$);

-- Cross-organisation integrity of affiliations (I-24).
SELECT axel_test.refuses('I-24: skater of another organisation', '23514', 'I-24',
  $$INSERT INTO axel.skater_section (skater_id, section_id, valid_from) VALUES (axel_test.id('skater_b'), axel_test.id('sec_a1'), '2031-09-01')$$);
SELECT axel_test.refuses('I-24: coach of another organisation', '23514', 'I-24',
  $$INSERT INTO axel.coach_section (coach_id, section_id, valid_from) VALUES (axel_test.id('coach_b'), axel_test.id('sec_a1'), '2031-09-01')$$);
SELECT axel_test.refuses('I-24: resource of another organisation', '23514', 'I-24',
  $$INSERT INTO axel.resource_section (resource_id, section_id, valid_from) VALUES (axel_test.id('res_b'), axel_test.id('sec_a1'), '2031-09-01')$$);
SELECT axel_test.refuses('reference: resource kind stays open to ice or off_ice only', '23514', 'resource_kind_ck',
  $$INSERT INTO axel.resource (organisation_id, name, kind) VALUES (axel_test.id('org_a'), 'Synthetic room', 'pool')$$);

-- Non-overlapping periods, inclusive dates (I-51, T-14). The same SQLSTATE in
-- exclusion and trigger modes.
SELECT axel_test.eq('I-51: period guard mode recorded',
  (SELECT value FROM axel_migration.setting WHERE key = 'period_guard') IN ('exclusion', 'trigger'), true);
SELECT axel_test.refuses('I-51: overlapping open period', '23P01', NULL,
  $$INSERT INTO axel.skater_section (skater_id, section_id, valid_from) VALUES (axel_test.id('skater_1'), axel_test.id('sec_a1'), '2032-01-01')$$);
SELECT axel_test.accepts('I-51: same skater in another section',
  $$INSERT INTO axel.skater_section (skater_id, section_id, valid_from) VALUES (axel_test.id('skater_1'), axel_test.id('sec_a2'), '2032-01-01')$$);
SELECT axel_test.accepts('I-51: adjacent closed and open periods',
  $$INSERT INTO axel.skater_section (skater_id, section_id, valid_from, valid_to) VALUES (axel_test.id('skater_2'), axel_test.id('sec_a1'), '2031-09-01', '2031-12-31')$$,
  $$INSERT INTO axel.skater_section (skater_id, section_id, valid_from, valid_to) VALUES (axel_test.id('skater_2'), axel_test.id('sec_a1'), '2032-01-01', NULL)$$);
SELECT axel_test.refuses('I-51: inclusive end date overlaps', '23P01', NULL,
  $$INSERT INTO axel.skater_section (skater_id, section_id, valid_from, valid_to) VALUES (axel_test.id('skater_2'), axel_test.id('sec_a1'), '2031-12-31', '2031-12-31')$$);
SELECT axel_test.refuses('I-51: update into an overlap', '23P01', NULL,
  $$UPDATE axel.skater_section SET valid_to = '2032-01-15' WHERE skater_id = axel_test.id('skater_2') AND valid_from = '2031-09-01'$$);
SELECT axel_test.refuses('I-51: end before start', '23514', 'skater_section_period_ck',
  $$INSERT INTO axel.skater_section (skater_id, section_id, valid_from, valid_to) VALUES (axel_test.id('skater_3'), axel_test.id('sec_a1'), '2032-02-01', '2032-01-01')$$);
SELECT axel_test.refuses('I-51: coach periods', '23P01', NULL,
  $$INSERT INTO axel.coach_section (coach_id, section_id, valid_from, valid_to) VALUES (axel_test.id('coach_1'), axel_test.id('sec_a1'), '2030-01-01', '2031-09-01')$$);
SELECT axel_test.refuses('I-51: resource periods', '23P01', NULL,
  $$INSERT INTO axel.resource_section (resource_id, section_id, valid_from) VALUES (axel_test.id('res_1'), axel_test.id('sec_a1'), '2033-01-01')$$);

-- Legacy identifiers (I-02).
SELECT axel_test.accepts('I-02: legacy identifier of a coach',
  $$INSERT INTO axel.legacy_identifier (id_kind, namespace, legacy_value, coach_id, first_batch_id)
    VALUES ('coach', 'synthetic', 'legacy-coach-1', axel_test.id('coach_1'), axel_test.id('batch'))$$);
SELECT axel_test.refuses('I-02: legacy value unique per kind and namespace', '23505', 'legacy_identifier_value_uk',
  $$INSERT INTO axel.legacy_identifier (id_kind, namespace, legacy_value, coach_id, first_batch_id)
    VALUES ('coach', 'synthetic', 'legacy-coach-1', axel_test.id('coach_2'), axel_test.id('batch'))$$);
SELECT axel_test.refuses('I-02: target matches the kind', '23514', 'legacy_identifier_target_ck',
  $$INSERT INTO axel.legacy_identifier (id_kind, namespace, legacy_value, skater_id, first_batch_id)
    VALUES ('coach', 'synthetic', 'legacy-coach-2', axel_test.id('skater_1'), axel_test.id('batch'))$$);
SELECT axel_test.refuses('I-02: exactly one target', '23514', 'legacy_identifier_target_ck',
  $$INSERT INTO axel.legacy_identifier (id_kind, namespace, legacy_value, coach_id, skater_id, first_batch_id)
    VALUES ('coach', 'synthetic', 'legacy-coach-3', axel_test.id('coach_1'), axel_test.id('skater_1'), axel_test.id('batch'))$$);
SELECT axel_test.refuses('I-02: legacy identifiers are immutable', '55000', 'I-02',
  $$UPDATE axel.legacy_identifier SET legacy_value = 'changed' WHERE legacy_value = 'legacy-coach-1'$$);
SELECT axel_test.refuses('I-02: legacy identifiers are never deleted', '55000', 'I-02',
  $$DELETE FROM axel.legacy_identifier WHERE legacy_value = 'legacy-coach-1'$$);

-- Grants (I-30). Synthetic test_ roles exist only in this rolled-back transaction.
SELECT axel_test.refuses('I-30: system accounts hold no grant', '23514', 'I-30',
  $$INSERT INTO axel.access_grant (account_id, role_code, scope_kind, section_id, granted_by_account_id, starts_on)
    VALUES ('00000000-0000-4000-8000-000000000001', 'read_only_staff', 'section', axel_test.id('sec_a1'), axel_test.id('user_1'), '2032-01-01')$$);
SELECT axel_test.refuses('I-30: scope kind names its column', '23514', 'access_grant_scope_ck',
  $$INSERT INTO axel.access_grant (account_id, role_code, scope_kind, organisation_id, granted_by_account_id, starts_on)
    VALUES (axel_test.id('user_2'), 'read_only_staff', 'section', axel_test.id('org_a'), axel_test.id('user_1'), '2032-01-01')$$);
SELECT axel_test.refuses('I-30: no scope means no grant', '23514', 'access_grant_scope_ck',
  $$INSERT INTO axel.access_grant (account_id, role_code, scope_kind, granted_by_account_id, starts_on)
    VALUES (axel_test.id('user_2'), 'read_only_staff', 'section', axel_test.id('user_1'), '2032-01-01')$$);
SELECT axel_test.refuses('I-30: organisation grant needs a reason', '23514', 'access_grant_organisation_reason_ck',
  $$INSERT INTO axel.access_grant (account_id, role_code, scope_kind, organisation_id, granted_by_account_id, starts_on)
    VALUES (axel_test.id('user_2'), 'read_only_staff', 'organisation', axel_test.id('org_a'), axel_test.id('user_1'), '2032-01-01')$$);
SELECT axel_test.refuses('I-30: grant period', '23514', 'access_grant_period_ck',
  $$INSERT INTO axel.access_grant (account_id, role_code, scope_kind, section_id, granted_by_account_id, starts_on, ends_on)
    VALUES (axel_test.id('user_2'), 'read_only_staff', 'section', axel_test.id('sec_a1'), axel_test.id('user_1'), '2032-01-02', '2032-01-01')$$);
SELECT axel_test.accepts('I-30: section grant to a human account',
  $$INSERT INTO axel.access_grant (account_id, role_code, scope_kind, section_id, granted_by_account_id, starts_on, reason)
    VALUES (axel_test.id('user_2'), 'read_only_staff', 'section', axel_test.id('sec_a1'), axel_test.id('user_1'), '2032-01-01', 'synthetic-section')$$);
SELECT axel_test.accepts('I-30: synthetic role with a section-only permission',
  $$INSERT INTO axel.role (role_code, label) VALUES ('test_role', 'Synthetic test role')$$,
  $$INSERT INTO axel.role_permission (role_code, permission_code) VALUES ('test_role', 'planning.read')$$);
SELECT axel_test.refuses('I-30: organisation grant only with organisation-wide permissions', '23514', 'I-30',
  $$INSERT INTO axel.access_grant (account_id, role_code, scope_kind, organisation_id, granted_by_account_id, starts_on, reason)
    VALUES (axel_test.id('user_2'), 'test_role', 'organisation', axel_test.id('org_a'), axel_test.id('user_1'), '2032-01-01', 'synthetic')$$);
SELECT axel_test.accepts('I-30: organisation grant once the permission allows it',
  $$UPDATE axel.permission SET allowed_scopes = '{organisation,section}' WHERE permission_code = 'planning.read'$$,
  $$INSERT INTO axel.access_grant (account_id, role_code, scope_kind, organisation_id, granted_by_account_id, starts_on, reason)
    VALUES (axel_test.id('user_2'), 'test_role', 'organisation', axel_test.id('org_a'), axel_test.id('user_1'), '2032-01-01', 'synthetic')$$);
SELECT axel_test.refuses('I-30: no section-only permission added under an organisation grant', '23514', 'I-30',
  $$INSERT INTO axel.role_permission (role_code, permission_code) VALUES ('test_role', 'planning.edit_draft')$$);
SELECT axel_test.refuses('I-30: an organisation-wide permission keeps its scope while granted', '23514', 'I-30',
  $$UPDATE axel.permission SET allowed_scopes = '{section}' WHERE permission_code = 'planning.read'$$);
SELECT axel_test.refuses('I-30: allowed scopes are known scopes', '23514', 'permission_scopes_ck',
  $$UPDATE axel.permission SET allowed_scopes = '{everything}' WHERE permission_code = 'audit.read'$$);
SELECT axel_test.accepts('I-30: revoke a grant',
  $$UPDATE axel.access_grant SET revoked_at = now(), revoked_by_account_id = axel_test.id('user_1') WHERE reason = 'synthetic-section'$$);
SELECT axel_test.refuses('I-30: a revoked grant stays revoked', '55000', 'I-30',
  $$UPDATE axel.access_grant SET revoked_at = NULL, revoked_by_account_id = NULL WHERE reason = 'synthetic-section'$$);
SELECT axel_test.refuses('I-30: role of a grant is immutable', '55000', 'I-30',
  $$UPDATE axel.access_grant SET role_code = 'administrator' WHERE reason = 'synthetic'$$);
SELECT axel_test.accepts('I-30: an active grant may receive an end date',
  $$UPDATE axel.access_grant SET ends_on = '2032-06-30' WHERE reason = 'synthetic'$$);
SELECT axel_test.refuses('I-30: grants are never deleted', '55000', 'I-30',
  $$DELETE FROM axel.access_grant WHERE reason = 'synthetic'$$);
SELECT axel_test.refuses('I-30: revocation names its author', '23514', 'access_grant_revoked_ck',
  $$UPDATE axel.access_grant SET revoked_at = now() WHERE reason = 'synthetic'$$);
