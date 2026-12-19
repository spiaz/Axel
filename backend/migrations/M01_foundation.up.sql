-- M01 foundation: roles, schema, period-guard choice and shared functions.
-- Creates no business entity. Specification: AXEL_DB_D29D_SCOPE.md, section 3.
--
-- Roles (NOLOGIN group roles; login roles are granted membership by operations):
--   axel_owner   owns every object of schema axel; used by migrations only
--   axel_app     application runtime role (privileges granted in M10)
--   axel_import  import role; the only role that reads archived file content (M10)

DO $roles$
DECLARE
  created text[] := '{}';
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['axel_owner', 'axel_app', 'axel_import'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS', r);
      created := created || r;
    END IF;
  END LOOP;
  -- Existing roles must not weaken the separation between owner and runtime roles.
  IF EXISTS (SELECT 1 FROM pg_roles
             WHERE rolname IN ('axel_app', 'axel_import') AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)) THEN
    RAISE EXCEPTION 'axel_app and axel_import must not be superuser, bypass RLS, create roles or create databases';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid JOIN pg_roles u ON u.oid = m.member
             WHERE g.rolname = 'axel_owner' AND u.rolname IN ('axel_app', 'axel_import')) THEN
    RAISE EXCEPTION 'axel_app and axel_import must not be members of axel_owner';
  END IF;
  INSERT INTO axel_migration.setting (key, value) VALUES ('roles_created', array_to_string(created, ','));
  IF NOT pg_has_role(current_user, 'axel_owner', 'SET') THEN
    EXECUTE format('GRANT axel_owner TO %I', current_user);
    INSERT INTO axel_migration.setting (key, value) VALUES ('owner_membership_granted', current_user);
  END IF;
END
$roles$;

-- Period guard (I-51, T-14): exclusion constraints with btree_gist when available,
-- otherwise the trigger fallback of M03. `SET axel.period_guard = 'trigger'` (for
-- example through PGOPTIONS) forces the fallback; 'exclusion' requires btree_gist.
DO $guard$
DECLARE
  requested text := coalesce(nullif(current_setting('axel.period_guard', true), ''), 'auto');
  created boolean := false;
BEGIN
  IF requested NOT IN ('auto', 'exclusion', 'trigger') THEN
    RAISE EXCEPTION 'axel.period_guard must be auto, exclusion or trigger, not %', requested;
  END IF;
  IF requested <> 'trigger'
     AND NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist')
     AND EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'btree_gist') THEN
    CREATE EXTENSION btree_gist;
    created := true;
  END IF;
  IF requested = 'exclusion' AND NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN
    RAISE EXCEPTION 'axel.period_guard = exclusion, but btree_gist is not available';
  END IF;
  INSERT INTO axel_migration.setting (key, value) VALUES ('btree_gist_created', created::text);
  INSERT INTO axel_migration.setting (key, value) VALUES ('period_guard_requested', requested);
END
$guard$;

CREATE SCHEMA axel AUTHORIZATION axel_owner;
COMMENT ON SCHEMA axel IS 'Axel planning data: the 41 initial entities of logical model v0.3';
GRANT USAGE ON SCHEMA axel_migration TO axel_owner;
GRANT SELECT ON axel_migration.installation TO axel_owner;

SET LOCAL ROLE axel_owner;

-- Environment of the installation; a missing marker counts as hosted (strictest).
CREATE FUNCTION axel.environment() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((SELECT environment FROM axel_migration.installation), 'hosted')
$$;

-- Generic refusal for immutable or append-only tables (attached in M10).
-- TG_ARGV[0] names the invariant.
CREATE FUNCTION axel.forbid_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION '%: % on axel.% is not allowed', TG_ARGV[0], TG_OP, TG_TABLE_NAME
    USING ERRCODE = '55000';
END
$$;

-- Guards that serialise with advisory locks are exact under READ COMMITTED
-- and SERIALIZABLE. Under REPEATABLE READ the snapshot predates the lock, so
-- these writes are refused instead of being checked against stale data.
CREATE FUNCTION axel.refuse_repeatable_read(p_rule text) RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF current_setting('transaction_isolation') = 'repeatable read' THEN
    RAISE EXCEPTION '%: this write requires READ COMMITTED or SERIALIZABLE isolation', p_rule
      USING ERRCODE = '0A000';
  END IF;
END
$$;

-- An ordered list of distinct, non-empty identifiers (source lists, I-49).
CREATE FUNCTION axel.is_identifier_set(p_values text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$
  SELECT p_values IS NOT NULL
     AND array_position(p_values, NULL) IS NULL
     AND NOT ('' = ANY (p_values))
     AND cardinality(p_values) = (SELECT count(DISTINCT v) FROM unnest(p_values) AS v)
$$;

-- JavaScript truthiness of a raw JSON value, as the planner reads `scope_review`.
CREATE FUNCTION axel.js_truthy(p_value jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_value IS NULL OR jsonb_typeof(p_value) = 'null' THEN false
    WHEN jsonb_typeof(p_value) = 'boolean' THEN p_value = 'true'::jsonb
    WHEN jsonb_typeof(p_value) = 'number' THEN (p_value #>> '{}')::numeric <> 0
    WHEN jsonb_typeof(p_value) = 'string' THEN (p_value #>> '{}') <> ''
    ELSE true
  END
$$;

-- True when the text has no leading or trailing whitespace in the sense of
-- JavaScript String.prototype.trim (WhiteSpace and LineTerminator code points).
CREATE FUNCTION axel.is_js_trimmed(p_value text) RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$
  SELECT p_value !~ '^[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]'
     AND p_value !~ '[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]$'
$$;

-- Length in UTF-16 code units, as JavaScript String.prototype.length counts it
-- (a code point above U+FFFF counts twice).
CREATE FUNCTION axel.js_length(p_value text) RETURNS integer
LANGUAGE sql IMMUTABLE
AS $$
  SELECT char_length(p_value) + char_length(regexp_replace(p_value, '[^\U00010000-\U0010FFFF]', '', 'g'))
$$;
