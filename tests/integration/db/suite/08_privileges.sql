-- Privileges and the owner/app role split (I-27, I-37, scope M10). Runtime
-- roles act through SET ROLE inside each attempt; 42501 is insufficient_privilege.
SELECT axel_test.load_fixture();

SELECT axel_test.ok('roles: runtime roles are not members of the owner',
  NOT pg_has_role('axel_app', 'axel_owner', 'MEMBER') AND NOT pg_has_role('axel_import', 'axel_owner', 'MEMBER')
  AND NOT pg_has_role('axel_app', 'axel_import', 'MEMBER') AND NOT pg_has_role('axel_import', 'axel_app', 'MEMBER'));
SELECT axel_test.ok('roles: no runtime role owns an object',
  NOT EXISTS (SELECT 1 FROM pg_class WHERE pg_get_userbyid(relowner) IN ('axel_app', 'axel_import'))
  AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE pg_get_userbyid(proowner) IN ('axel_app', 'axel_import')));

-- Table privilege matrix. Privileges are read by OID from the axel tables
-- only: the planner may evaluate a name-based has_table_privilege() on rows of
-- other schemas before filtering them, which fails on names such as
-- "axel.pg_statistic" (first qualification run).
CREATE TEMP VIEW axel_tables AS
  SELECT c.oid, c.relname::text AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'axel' AND c.relkind IN ('r', 'p');
SELECT axel_test.eq('privileges: the matrix covers the 42 tables', (SELECT count(*)::int FROM axel_tables), 42);
SELECT axel_test.ok('privileges: no TRUNCATE, REFERENCES or TRIGGER for runtime roles',
  NOT EXISTS (SELECT 1 FROM axel_tables t CROSS JOIN unnest(ARRAY['axel_app', 'axel_import']) AS r
              WHERE has_table_privilege(r, t.oid, 'TRUNCATE, REFERENCES, TRIGGER')));
-- MAINTAIN exists from PostgreSQL 17 on; naming it on 16 is an error, so the query
-- is built only there. The REINDEX refusals below run on both versions.
SELECT axel_test.ok_query('privileges: no MAINTAIN for runtime roles, directly or through pg_maintain',
  $$SELECT NOT EXISTS (SELECT 1 FROM axel_tables t CROSS JOIN unnest(ARRAY['axel_app', 'axel_import']) AS r
                       WHERE has_table_privilege(r, t.oid, 'MAINTAIN'))
      AND NOT pg_has_role('axel_app', 'pg_maintain', 'MEMBER') AND NOT pg_has_role('axel_import', 'pg_maintain', 'MEMBER')$$)
WHERE current_setting('server_version_num')::int >= 170000;
SELECT axel_test.report('INFO', 'privileges: MAINTAIN is not checked', 'the privilege does not exist before PostgreSQL 17')
WHERE current_setting('server_version_num')::int < 170000;
SELECT axel_test.ok('privileges: runtime roles read every table except person',
  NOT EXISTS (SELECT 1 FROM axel_tables t CROSS JOIN unnest(ARRAY['axel_app', 'axel_import']) AS r
              WHERE has_any_column_privilege(r, t.oid, 'SELECT') IS DISTINCT FROM (t.name <> 'person')));
SELECT axel_test.eq('privileges: tables axel_app may delete from',
  (SELECT array_agg(name ORDER BY name) FROM axel_tables WHERE has_table_privilege('axel_app', oid, 'DELETE')),
  ARRAY['activity_coach', 'activity_group', 'activity_participant', 'activity_version', 'edit_workspace', 'workspace_command']);
SELECT axel_test.eq('privileges: tables axel_app may update',
  (SELECT array_agg(name ORDER BY name) FROM axel_tables WHERE has_any_column_privilege('axel_app', oid, 'UPDATE')),
  ARRAY['activity_coach', 'activity_group', 'activity_participant', 'activity_version', 'edit_workspace', 'planning_revision',
        'template', 'workspace_command']);
SELECT axel_test.eq('privileges: tables axel_app may insert into',
  (SELECT array_agg(name ORDER BY name) FROM axel_tables WHERE has_any_column_privilege('axel_app', oid, 'INSERT')),
  ARRAY['activity', 'activity_coach', 'activity_copy_provenance', 'activity_group', 'activity_participant', 'activity_version',
        'command_log', 'edit_workspace', 'planning_revision', 'planning_week', 'template', 'template_item', 'workspace_command']);
SELECT axel_test.eq('privileges: tables axel_import may update',
  (SELECT array_agg(name ORDER BY name) FROM axel_tables WHERE has_any_column_privilege('axel_import', oid, 'UPDATE')),
  ARRAY['import_batch']);
SELECT axel_test.ok('privileges: axel_import deletes nothing',
  NOT EXISTS (SELECT 1 FROM axel_tables WHERE has_table_privilege('axel_import', oid, 'DELETE')));
SELECT axel_test.ok('privileges: axel_import updates only the outcome columns of a batch',
  has_column_privilege('axel_import', 'axel.import_batch', 'status', 'UPDATE')
  AND has_column_privilege('axel_import', 'axel.import_batch', 'finished_at', 'UPDATE')
  AND has_column_privilege('axel_import', 'axel.import_batch', 'report', 'UPDATE')
  AND NOT has_column_privilege('axel_import', 'axel.import_batch', 'mode', 'UPDATE')
  AND NOT has_column_privilege('axel_import', 'axel.import_batch', 'backup_reference', 'UPDATE'));
SELECT axel_test.ok('privileges: nothing granted to PUBLIC on axel tables and views',
  NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) AS a
              WHERE n.nspname = 'axel' AND a.grantee = 0));

-- Archived content (I-27).
SELECT axel_test.refuses_as('axel_app', 'I-27: the application does not read archived content', '42501', NULL,
  $$SELECT content FROM axel.source_file LIMIT 1$$);
SELECT axel_test.accepts_as('axel_app', 'I-27: the application reads archive metadata',
  $$SELECT source_file_id, sha256, byte_size, media_type, first_seen_at FROM axel.source_file$$);
SELECT axel_test.accepts_as('axel_import', 'I-27: the import role reads archived content',
  $$SELECT content FROM axel.source_file$$);

-- Source and audit tables: no update or delete for runtime roles.
SELECT axel_test.refuses_as(r, format('privileges: %s cannot %s axel.%s', r, op, t), '42501', NULL,
  CASE op WHEN 'update' THEN format('UPDATE axel.%I SET %I = %I', t, c, c) ELSE format('DELETE FROM axel.%I', t) END)
FROM (VALUES ('source_file', 'media_type'), ('extraction', 'classification'), ('source_activity', 'subtype'),
             ('source_participant', 'status'), ('operational_snapshot', 'purpose'), ('legacy_identifier', 'namespace'),
             ('command_log', 'reason'), ('activity', 'creation_kind'), ('planning_week', 'week_code')) AS v(t, c)
CROSS JOIN unnest(ARRAY['axel_app', 'axel_import']) AS r
CROSS JOIN unnest(ARRAY['update', 'delete']) AS op;
SELECT axel_test.refuses_as(r, 'privileges: ' || r || ' cannot truncate the audit table', '42501', NULL, $$TRUNCATE axel.command_log$$)
FROM unnest(ARRAY['axel_app', 'axel_import']) AS r;
SELECT axel_test.refuses_as('axel_app', 'privileges: application writes no reference data', '42501', NULL,
  $$INSERT INTO axel.organisation (code, name) VALUES ('test-org-x', 'Synthetic')$$);
SELECT axel_test.refuses_as('axel_app', 'privileges: application writes no archive', '42501', NULL,
  $$INSERT INTO axel.source_file (sha256, byte_size, content, media_type) VALUES (encode(sha256('\x00'::bytea), 'hex'), 1, '\x00'::bytea, 'x')$$);
SELECT axel_test.refuses_as('axel_app', 'privileges: application does not finish import batches', '42501', NULL,
  $$UPDATE axel.import_batch SET report = '{}'$$);
SELECT axel_test.refuses_as('axel_app', 'privileges: application grants nothing', '42501', NULL,
  format($$INSERT INTO axel.access_grant (account_id, role_code, scope_kind, section_id, granted_by_account_id, starts_on)
    VALUES (%L, 'administrator', 'section', %L, %L, '2032-01-01')$$, axel_test.id('user_1'), axel_test.id('sec_a1'), axel_test.id('user_1')));
SELECT axel_test.refuses_as('axel_app', 'privileges: application sets no retention', '42501', NULL,
  $$UPDATE axel.retention_policy SET last_run_at = now()$$);
SELECT axel_test.refuses_as('axel_import', 'privileges: import role changes no batch identity', '42501', NULL,
  $$UPDATE axel.import_batch SET mode = 'dry_run'$$);
SELECT axel_test.refuses_as('axel_import', 'privileges: import role edits no version', '42501', NULL,
  $$UPDATE axel.activity_version SET comment = 'x'$$);

-- DDL and trigger control stay with the owner.
SELECT axel_test.refuses_as(r, 'privileges: ' || r || ' ' || label, '42501', NULL, statement)
FROM (VALUES ('creates no table', 'CREATE TABLE axel.intruder (id int)'),
             ('alters no table', 'ALTER TABLE axel.activity ADD COLUMN intruder int'),
             ('disables no trigger', 'ALTER TABLE axel.command_log DISABLE TRIGGER USER'),
             ('drops no table', 'DROP TABLE axel.command_log'),
             ('reindexes no table', 'REINDEX TABLE axel.command_log'),
             ('replaces no function', 'CREATE OR REPLACE FUNCTION axel.js_length(p_value text) RETURNS integer LANGUAGE sql AS $f$ SELECT 0 $f$'),
             ('reads no migration metadata', 'SELECT * FROM axel_migration.installation')) AS v(label, statement)
CROSS JOIN unnest(ARRAY['axel_app', 'axel_import']) AS r;

-- What the application does need.
SELECT axel_test.accepts_as('axel_app', 'privileges: application edits a draft version',
  $$UPDATE axel.activity_version SET comment = 'Synthetic note', row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$);
SELECT axel_test.accepts_as('axel_app', 'privileges: application records an audit row',
  format($$INSERT INTO axel.command_log (actor_account_id, action, target_kind, result) VALUES (%L, 'export.pdf', 'planning_week', 'exported')$$,
    axel_test.id('user_1')));
SELECT axel_test.accepts_as('axel_app', 'privileges: application opens a workspace and appends a command',
  format($$INSERT INTO axel.edit_workspace (workspace_id, account_id, section_id, expires_at) VALUES ('00000000-0000-4000-8000-000000000801', %L, %L, now() + interval '1 day')$$,
    axel_test.id('user_2'), axel_test.id('sec_a1')),
  $$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload) VALUES ('00000000-0000-4000-8000-000000000801', 1, gen_random_uuid(), 'activity.edit', '{}')$$);
SELECT axel_test.accepts_as('axel_app', 'privileges: application reads the views',
  $$SELECT count(*) FROM axel.week_projection$$, $$SELECT count(*) FROM axel.source_uncertainty$$,
  $$SELECT count(*) FROM axel.source_week_summary$$, $$SELECT count(*) FROM axel.source_activity_window$$);
SELECT axel_test.accepts_as('axel_app', 'privileges: application looks up its save outcomes',
  format($$SELECT * FROM axel.save_attempt_outcome(%L, %L, gen_random_uuid())$$, axel_test.id('user_1'), axel_test.id('sec_a1')));
SELECT axel_test.accepts_as('axel_app', 'privileges: application reads the environment marker through its function',
  $$SELECT axel.environment()$$);
SELECT axel_test.accepts_as('axel_import', 'privileges: import role finishes a pending batch',
  $$INSERT INTO axel.import_batch (import_batch_id, actor_account_id, mode, purpose, tool_version)
    VALUES ('00000000-0000-4000-8000-000000000802', '00000000-0000-4000-8000-000000000001', 'dry_run', 'initial', 'test-0')$$,
  $$UPDATE axel.import_batch SET status = 'failed', finished_at = now(), report = '{"synthetic": true}'
    WHERE import_batch_id = '00000000-0000-4000-8000-000000000802'$$);
