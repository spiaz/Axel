-- Catalog snapshot of what the migrations manage: schemas axel and
-- axel_migration, the axel_* roles and their memberships, extensions, default
-- privileges, migration settings and records. Deterministic (no OID, no time),
-- so two snapshots of the same state are byte-identical. axel_test is excluded.
--
-- Privileges are compared as effective ACLs: a NULL ACL is replaced by the
-- built-in default for its owner (acldefault) and items are sorted. PostgreSQL
-- stores NULL until a first GRANT and an explicit list afterwards, even once
-- every grant is revoked; the two forms grant the same rights (first run:
-- M01 and M10 reverses showed only this). Any residual grant, to any role or
-- PUBLIC, still appears as a difference.
SET search_path = pg_catalog;
SELECT line FROM (
  SELECT 'schema ' || n.nspname || ' owner=' || pg_get_userbyid(n.nspowner) || ' acl=' || (SELECT coalesce(string_agg(x::text, ',' ORDER BY x::text), '') FROM unnest(coalesce(n.nspacl, acldefault('n', n.nspowner))) AS x) AS line
  FROM pg_namespace n WHERE n.nspname IN ('axel', 'axel_migration')
  UNION ALL
  SELECT 'relation ' || n.nspname || '.' || c.relname || ' kind=' || c.relkind::text || ' owner=' || pg_get_userbyid(c.relowner)
         || ' acl=' || CASE WHEN c.relkind IN ('r', 'p', 'v', 'm', 'f') THEN (SELECT coalesce(string_agg(x::text, ',' ORDER BY x::text), '') FROM unnest(coalesce(c.relacl, acldefault('r', c.relowner))) AS x)
                            WHEN c.relkind = 'S' THEN (SELECT coalesce(string_agg(x::text, ',' ORDER BY x::text), '') FROM unnest(coalesce(c.relacl, acldefault('s', c.relowner))) AS x)
                            ELSE coalesce(c.relacl::text, '') END || ' options=' || coalesce(c.reloptions::text, '')
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('axel', 'axel_migration')
  UNION ALL
  SELECT 'column ' || n.nspname || '.' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
         || CASE WHEN a.attnotnull THEN ' not-null' ELSE '' END
         || ' default=' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || ' identity=' || a.attidentity::text
         || ' collation=' || coalesce((SELECT collname FROM pg_collation WHERE oid = a.attcollation), '')
         || ' acl=' || (SELECT coalesce(string_agg(x::text, ',' ORDER BY x::text), '') FROM unnest(a.attacl) AS x)
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE n.nspname IN ('axel', 'axel_migration') AND a.attnum > 0 AND NOT a.attisdropped AND c.relkind IN ('r', 'v', 'p')
  UNION ALL
  SELECT 'constraint ' || n.nspname || '.' || c.relname || ' ' || k.conname || ' deferrable=' || k.condeferrable::text
         || ' ' || pg_get_constraintdef(k.oid)
  FROM pg_constraint k
  JOIN pg_class c ON c.oid = k.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('axel', 'axel_migration')
  UNION ALL
  SELECT 'index ' || pg_get_indexdef(i.indexrelid)
  FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('axel', 'axel_migration')
  UNION ALL
  SELECT 'trigger ' || pg_get_triggerdef(t.oid) || ' enabled=' || t.tgenabled::text
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE NOT t.tgisinternal AND n.nspname IN ('axel', 'axel_migration')
  UNION ALL
  SELECT 'function ' || p.oid::regprocedure::text || ' owner=' || pg_get_userbyid(p.proowner)
         || ' security_definer=' || p.prosecdef::text || ' volatility=' || p.provolatile::text
         || ' config=' || coalesce(p.proconfig::text, '') || ' acl=' || (SELECT coalesce(string_agg(x::text, ',' ORDER BY x::text), '') FROM unnest(coalesce(p.proacl, acldefault('f', p.proowner))) AS x) || ' body=' || md5(p.prosrc)
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('axel', 'axel_migration')
  UNION ALL
  SELECT 'view ' || n.nspname || '.' || c.relname || ' ' || md5(pg_get_viewdef(c.oid))
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind = 'v' AND n.nspname IN ('axel', 'axel_migration')
  UNION ALL
  SELECT 'comment ' || n.nspname || '.' || c.relname || ' ' || md5(d.description)
  FROM pg_description d JOIN pg_class c ON c.oid = d.objoid AND d.classoid = 'pg_class'::regclass AND d.objsubid = 0
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('axel', 'axel_migration')
  UNION ALL
  SELECT 'role ' || r.rolname || ' login=' || r.rolcanlogin::text || ' superuser=' || r.rolsuper::text || ' inherit=' || r.rolinherit::text
         || ' createrole=' || r.rolcreaterole::text || ' createdb=' || r.rolcreatedb::text || ' bypassrls=' || r.rolbypassrls::text
         || ' replication=' || r.rolreplication::text
  FROM pg_roles r WHERE r.rolname LIKE 'axel\_%'
  UNION ALL
  SELECT 'membership ' || g.rolname || ' member ' || u.rolname
  FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid JOIN pg_roles u ON u.oid = m.member
  WHERE g.rolname LIKE 'axel\_%' OR u.rolname LIKE 'axel\_%'
  UNION ALL
  SELECT 'extension ' || e.extname FROM pg_extension e
  UNION ALL
  SELECT 'default-acl ' || pg_get_userbyid(a.defaclrole) || ' ' || a.defaclobjtype::text || ' ' || a.defaclacl::text
  FROM pg_default_acl a
  UNION ALL
  SELECT 'setting ' || s.key || '=' || s.value FROM axel_migration.setting s
  UNION ALL
  SELECT 'migration ' || m.version || ' ' || m.name || ' ' || m.checksum FROM axel_migration.schema_migration m
  UNION ALL
  SELECT 'installation ' || i.environment FROM axel_migration.installation i
) AS snapshot
ORDER BY line COLLATE "C";
