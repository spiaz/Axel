-- Catalog after M10, before any fixture: the 41 entities, the deferred ones,
-- views, ownership, technical metadata, identifiers and non-personal seeds.

SELECT axel_test.eq('scope: 41 business tables', (SELECT count(*)::int FROM pg_tables WHERE schemaname = 'axel'), 41);

SELECT axel_test.eq('scope: tables match the D29d list',
  (SELECT array_agg(tablename::text ORDER BY tablename) FROM pg_tables WHERE schemaname = 'axel'),
  (SELECT array_agg(table_name ORDER BY table_name) FROM axel_test.expected_tables()));

SELECT axel_test.ok('scope: none of the 11 deferred entities exists in any schema',
  NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE c.relname IN (SELECT axel_test.deferred_tables())
                AND n.nspname NOT IN ('pg_catalog', 'information_schema')));

SELECT axel_test.eq('scope: technical metadata tables kept apart',
  (SELECT array_agg(tablename::text ORDER BY tablename) FROM pg_tables WHERE schemaname = 'axel_migration'),
  ARRAY['installation', 'schema_migration', 'setting']);

SELECT axel_test.eq('views: the four views', (SELECT array_agg(viewname::text ORDER BY viewname) FROM pg_views WHERE schemaname = 'axel'),
  ARRAY['source_activity_window', 'source_uncertainty', 'source_week_summary', 'week_projection']);

SELECT axel_test.ok('views: security_invoker on every view',
  NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'axel' AND c.relkind = 'v'
                AND NOT coalesce(c.reloptions @> ARRAY['security_invoker=true'], false)));

SELECT axel_test.ok('ownership: every axel object belongs to axel_owner',
  NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'axel' AND pg_get_userbyid(c.relowner) <> 'axel_owner')
  AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                  WHERE n.nspname = 'axel' AND pg_get_userbyid(p.proowner) <> 'axel_owner'));

SELECT axel_test.ok('functions: security definer functions pin their search_path',
  NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'axel' AND p.prosecdef
                AND NOT coalesce(array_to_string(p.proconfig, ',') LIKE '%search_path=%', false)));

SELECT axel_test.eq('functions: security definer set is minimal',
  (SELECT array_agg(p.proname::text ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'axel' AND p.prosecdef),
  ARRAY['environment', 'lock_activity_version', 'lock_revision_state', 'lock_workspace_status']);

-- Identity: single-column UUID primary keys default to gen_random_uuid(), except
-- activity_copy_provenance whose key is the activity it describes.
SELECT axel_test.ok('identity: UUID primary keys default to gen_random_uuid()',
  NOT EXISTS (
    SELECT 1
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.conkey[1]
    LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
    WHERE n.nspname = 'axel' AND k.contype = 'p' AND cardinality(k.conkey) = 1 AND a.atttypid = 'uuid'::regtype
      AND c.relname <> 'activity_copy_provenance'
      AND coalesce(pg_get_expr(d.adbin, d.adrelid), '') <> 'gen_random_uuid()'));

SELECT axel_test.ok('identity: every foreign key is backed by a declared constraint name',
  NOT EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_namespace n ON n.oid = k.connamespace
              WHERE n.nspname = 'axel' AND k.contype = 'f' AND k.conname !~ '_fk$'));

-- Seeds: non-personal only.
SELECT axel_test.eq('seeds: only the system account', (SELECT count(*)::int FROM axel.account), 1);
SELECT axel_test.ok('seeds: system account is a system account',
  EXISTS (SELECT 1 FROM axel.account WHERE account_id = '00000000-0000-4000-8000-000000000001' AND kind = 'system' AND status = 'active'));
SELECT axel_test.ok('seeds: no personal or business data',
  (SELECT count(*) FROM axel.organisation) = 0 AND (SELECT count(*) FROM axel.skater) = 0
  AND (SELECT count(*) FROM axel.coach) = 0 AND (SELECT count(*) FROM axel.external_identity) = 0
  AND (SELECT count(*) FROM axel.source_file) = 0 AND (SELECT count(*) FROM axel.command_log) = 0);
SELECT axel_test.eq('seeds: role codes',
  (SELECT array_agg(role_code ORDER BY role_code) FROM axel.role),
  ARRAY['administrator', 'coach', 'planning_editor', 'publisher', 'read_only_staff', 'validator']);
SELECT axel_test.eq('seeds: 13 permission codes', (SELECT count(*)::int FROM axel.permission), 13);
SELECT axel_test.ok('seeds: no allowed scope, no matrix, no grant (B-2)',
  NOT EXISTS (SELECT 1 FROM axel.permission WHERE allowed_scopes <> '{}')
  AND NOT EXISTS (SELECT 1 FROM axel.role_permission) AND NOT EXISTS (SELECT 1 FROM axel.access_grant));
SELECT axel_test.eq('seeds: retention categories',
  (SELECT array_agg(data_category ORDER BY data_category) FROM axel.retention_policy),
  ARRAY['audit', 'label_snapshot', 'operational_history', 'raw_archive', 'workspace']);
SELECT axel_test.ok('seeds: retention intervals and purge modes unset (B-3)',
  NOT EXISTS (SELECT 1 FROM axel.retention_policy WHERE retention_interval IS NOT NULL OR purge_mode IS NOT NULL));

SELECT axel_test.eq('installation: marked local_test', axel.environment(), 'local_test');
