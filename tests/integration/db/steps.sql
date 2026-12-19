-- Checks after each forward migration. psql variable `step` (M01 to M11) names
-- the last applied migration. Queries on objects of later migrations go through
-- axel_test.ok_query and are gated by the step, so this file runs at every step.
\set ON_ERROR_STOP 1

SELECT axel_test.eq(:'step' || ' business tables',
  (SELECT array_agg(tablename::text ORDER BY tablename) FROM pg_tables WHERE schemaname = 'axel'),
  (SELECT array_agg(table_name ORDER BY table_name) FROM axel_test.expected_tables() WHERE step <= :'step'));

SELECT axel_test.eq(:'step' || ' recorded migrations',
  (SELECT array_agg(version ORDER BY version) FROM axel_migration.schema_migration),
  (SELECT array_agg(format('M%s', lpad(n::text, 2, '0')) ORDER BY n) FROM generate_series(1, substr(:'step', 2)::int) AS n));

SELECT axel_test.eq(:'step' || ' views', (SELECT count(*)::int FROM pg_views WHERE schemaname = 'axel'),
  CASE WHEN :'step' >= 'M10' THEN 4 ELSE 0 END);

SELECT axel_test.ok(:'step' || ' schema and objects owned by axel_owner',
  (SELECT pg_get_userbyid(nspowner) = 'axel_owner' FROM pg_namespace WHERE nspname = 'axel')
  AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'axel' AND pg_get_userbyid(c.relowner) <> 'axel_owner')
  AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                  WHERE n.nspname = 'axel' AND pg_get_userbyid(p.proowner) <> 'axel_owner'));

SELECT axel_test.ok(:'step' || ' runtime roles are unprivileged group roles',
  (SELECT count(*) = 3 AND bool_and(NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb)
   FROM pg_roles WHERE rolname IN ('axel_owner', 'axel_app', 'axel_import'))
  AND NOT pg_has_role('axel_app', 'axel_owner', 'MEMBER') AND NOT pg_has_role('axel_import', 'axel_owner', 'MEMBER'));

SELECT axel_test.ok(:'step' || ' M01 shared functions',
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'axel'
     AND p.proname IN ('environment', 'forbid_change', 'refuse_repeatable_read', 'is_identifier_set', 'js_truthy',
                       'is_js_trimmed', 'js_length')) = 7);

SELECT axel_test.ok_query(:'step' || ' system account seeded',
  $$SELECT count(*) = 1 FROM axel.account WHERE account_id = '00000000-0000-4000-8000-000000000001' AND kind = 'system'$$)
WHERE :'step' >= 'M02';

SELECT axel_test.ok_query(:'step' || ' period guard recorded and installed',
  $$SELECT CASE (SELECT value FROM axel_migration.setting WHERE key = 'period_guard')
      WHEN 'exclusion' THEN (SELECT count(*) = 3 FROM pg_constraint WHERE conname LIKE '%\_overlap\_ex' AND contype = 'x')
      WHEN 'trigger' THEN (SELECT count(*) = 3 FROM pg_trigger WHERE tgname LIKE '%\_overlap\_tg')
      ELSE false END$$)
WHERE :'step' >= 'M03';

SELECT axel_test.ok_query(:'step' || ' T-12 index uses the ICU root collation',
  $$SELECT pg_get_indexdef('axel.template_name_uk'::regclass) LIKE '%lower(%und-x-icu%'
       AND pg_get_indexdef('axel.template_name_uk'::regclass) LIKE '%WHERE (deleted_at IS NULL)%'$$)
WHERE :'step' >= 'M07';

SELECT axel_test.ok_query(:'step' || ' role and permission codes only (B-2)',
  $$SELECT (SELECT count(*) FROM axel.role) = 6 AND (SELECT count(*) FROM axel.permission) = 13
       AND (SELECT count(*) FROM axel.role_permission) = 0 AND (SELECT count(*) FROM axel.access_grant) = 0
       AND NOT EXISTS (SELECT 1 FROM axel.permission WHERE allowed_scopes <> '{}')$$)
WHERE :'step' >= 'M08';

SELECT axel_test.ok_query(:'step' || ' retention categories without duration (B-3)',
  $$SELECT count(*) = 5 AND bool_and(retention_interval IS NULL AND purge_mode IS NULL) FROM axel.retention_policy$$)
WHERE :'step' >= 'M09';

SELECT axel_test.ok_query(:'step' || ' runtime privileges present',
  $$SELECT has_schema_privilege('axel_app', 'axel', 'USAGE')
       AND has_column_privilege('axel_app', 'axel.source_file', 'sha256', 'SELECT')
       AND NOT has_column_privilege('axel_app', 'axel.source_file', 'content', 'SELECT')
       AND has_column_privilege('axel_import', 'axel.source_file', 'content', 'SELECT')$$)
WHERE :'step' = 'M10';

SELECT axel_test.ok_query(:'step' || ' no runtime privilege before M10',
  $$SELECT NOT has_schema_privilege('axel_app', 'axel', 'USAGE') AND NOT has_schema_privilege('axel_import', 'axel', 'USAGE')$$)
WHERE :'step' < 'M10';
