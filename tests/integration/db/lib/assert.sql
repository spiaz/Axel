-- Test helpers of the database qualification (schema axel_test).
--
-- Installed by run.sh before the migrations and dropped at the end. It holds no
-- grant to the axel_* roles (USAGE and EXECUTE go to PUBLIC), so reverting M01
-- can always drop those roles.
--
-- Every assertion prints one line: NOTICE  axel-test|PASS|label|detail (or FAIL,
-- or INFO for a documented, non-failing observation). run.sh counts the lines.
DROP SCHEMA IF EXISTS axel_test CASCADE;
CREATE SCHEMA axel_test;
GRANT USAGE ON SCHEMA axel_test TO PUBLIC;

-- Synthetic fixture identifiers by name.
CREATE TABLE axel_test.fixture_id (
  name text PRIMARY KEY,
  id uuid NOT NULL
);

CREATE FUNCTION axel_test.id(p_name text) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v uuid;
BEGIN
  SELECT f.id INTO v FROM axel_test.fixture_id f WHERE f.name = p_name;
  IF v IS NULL THEN
    RAISE EXCEPTION 'axel-test: unknown fixture name %', p_name USING ERRCODE = 'AXT02';
  END IF;
  RETURN v;
END
$$;

CREATE FUNCTION axel_test.add_ids(VARIADIC p_names text[]) RETURNS void
LANGUAGE sql
AS $$
  INSERT INTO axel_test.fixture_id (name, id) SELECT n, gen_random_uuid() FROM unnest(p_names) AS n
$$;

CREATE FUNCTION axel_test.report(p_status text, p_label text, p_detail text DEFAULT '') RETURNS boolean
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE NOTICE 'axel-test|%|%|%', p_status, p_label, regexp_replace(coalesce(p_detail, ''), '[\r\n|]+', ' ', 'g');
  RETURN p_status <> 'FAIL';
END
$$;

CREATE FUNCTION axel_test.ok(p_label text, p_condition boolean, p_detail text DEFAULT '') RETURNS boolean
LANGUAGE sql
AS $$
  SELECT axel_test.report(CASE WHEN coalesce(p_condition, false) THEN 'PASS' ELSE 'FAIL' END, p_label, p_detail)
$$;

CREATE FUNCTION axel_test.eq(p_label text, p_actual anyelement, p_expected anyelement) RETURNS boolean
LANGUAGE sql
AS $$
  SELECT axel_test.report(CASE WHEN p_actual IS NOT DISTINCT FROM p_expected THEN 'PASS' ELSE 'FAIL' END, p_label,
    CASE WHEN p_actual IS NOT DISTINCT FROM p_expected THEN '' ELSE format('actual %s, expected %s', p_actual, p_expected) END)
$$;

-- Runs a query returning one boolean; used where the queried objects may not exist yet.
CREATE FUNCTION axel_test.ok_query(p_label text, p_query text) RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
  result boolean;
BEGIN
  EXECUTE p_query INTO result;
  RETURN axel_test.ok(p_label, result);
EXCEPTION WHEN OTHERS THEN
  RETURN axel_test.report('FAIL', p_label, SQLSTATE || ' ' || SQLERRM);
END
$$;

-- Runs statements in a subtransaction, optionally as a role, then fires every
-- deferred constraint trigger (SET CONSTRAINTS ALL IMMEDIATE) so that checks
-- made at commit are observed here. An accepted change is kept when acceptance
-- is expected and rolled back when a refusal is expected.
CREATE FUNCTION axel_test.attempt(p_role text, p_label text, p_expect_ok boolean, p_states text, p_pattern text, p_sql text[])
RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
  statement text;
  state text := '00000';
  message text := '';
BEGIN
  BEGIN
    IF p_role IS NOT NULL THEN
      EXECUTE format('SET LOCAL ROLE %I', p_role);
    END IF;
    FOREACH statement IN ARRAY p_sql LOOP
      EXECUTE statement;
    END LOOP;
    EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
    IF p_role IS NOT NULL THEN
      EXECUTE 'RESET ROLE';
    END IF;
    IF NOT p_expect_ok THEN
      RAISE EXCEPTION 'accepted' USING ERRCODE = 'AXT01';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS state = RETURNED_SQLSTATE, message = MESSAGE_TEXT;
  END;
  EXECUTE 'SET CONSTRAINTS ALL DEFERRED';
  IF p_role IS NOT NULL THEN
    EXECUTE 'RESET ROLE';
  END IF;

  IF p_expect_ok THEN
    RETURN axel_test.report(CASE WHEN state = '00000' THEN 'PASS' ELSE 'FAIL' END, p_label,
      CASE WHEN state = '00000' THEN '' ELSE 'refused: ' || state || ' ' || message END);
  END IF;
  IF state = 'AXT01' THEN
    RETURN axel_test.report('FAIL', p_label, 'accepted, expected ' || p_states);
  END IF;
  IF state = ANY (string_to_array(p_states, '|')) AND (p_pattern IS NULL OR position(p_pattern IN message) > 0) THEN
    RETURN axel_test.report('PASS', p_label, state);
  END IF;
  RETURN axel_test.report('FAIL', p_label, format('got %s %s, expected %s %s', state, message, p_states, coalesce(p_pattern, '')));
END
$$;

CREATE FUNCTION axel_test.accepts(p_label text, VARIADIC p_sql text[]) RETURNS boolean
LANGUAGE sql AS $$ SELECT axel_test.attempt(NULL, p_label, true, NULL, NULL, p_sql) $$;

CREATE FUNCTION axel_test.accepts_as(p_role text, p_label text, VARIADIC p_sql text[]) RETURNS boolean
LANGUAGE sql AS $$ SELECT axel_test.attempt(p_role, p_label, true, NULL, NULL, p_sql) $$;

-- p_states: one SQLSTATE or several separated by |; p_pattern: text the message must contain, or NULL.
CREATE FUNCTION axel_test.refuses(p_label text, p_states text, p_pattern text, VARIADIC p_sql text[]) RETURNS boolean
LANGUAGE sql AS $$ SELECT axel_test.attempt(NULL, p_label, false, p_states, p_pattern, p_sql) $$;

CREATE FUNCTION axel_test.refuses_as(p_role text, p_label text, p_states text, p_pattern text, VARIADIC p_sql text[]) RETURNS boolean
LANGUAGE sql AS $$ SELECT axel_test.attempt(p_role, p_label, false, p_states, p_pattern, p_sql) $$;

-- The 41 initial business entities of logical model v0.3, by migration.
CREATE FUNCTION axel_test.expected_tables() RETURNS TABLE (step text, table_name text)
LANGUAGE sql IMMUTABLE
AS $$
  VALUES
    ('M02', 'organisation'), ('M02', 'season'), ('M02', 'section'), ('M02', 'section_season'), ('M02', 'account'),
    ('M02', 'external_identity'),
    ('M03', 'skater'), ('M03', 'skater_section'), ('M03', 'coach'), ('M03', 'coach_section'), ('M03', 'training_group'),
    ('M03', 'resource'), ('M03', 'resource_section'), ('M03', 'legacy_identifier'),
    ('M04', 'source_file'), ('M04', 'import_batch'), ('M04', 'import_batch_file'), ('M04', 'extraction'), ('M04', 'source_week'),
    ('M04', 'source_block'), ('M04', 'source_activity'), ('M04', 'source_participant'), ('M04', 'operational_snapshot'),
    ('M05', 'planning_week'), ('M05', 'planning_revision'),
    ('M06', 'activity'), ('M06', 'activity_copy_provenance'), ('M06', 'activity_version'), ('M06', 'activity_coach'),
    ('M06', 'activity_group'), ('M06', 'activity_participant'),
    ('M07', 'template'), ('M07', 'template_item'),
    ('M08', 'role'), ('M08', 'permission'), ('M08', 'role_permission'), ('M08', 'access_grant'),
    ('M09', 'retention_policy'), ('M09', 'edit_workspace'), ('M09', 'workspace_command'), ('M09', 'command_log')
$$;

-- The 11 entities deferred by AXEL_DB_D29D_SCOPE.md ([V], [L], [F]).
CREATE FUNCTION axel_test.deferred_tables() RETURNS SETOF text
LANGUAGE sql IMMUTABLE
AS $$
  VALUES ('planning_transition'), ('publication'), ('revision_reference_label'), ('person'), ('group_membership'),
    ('extraction_activity_map'), ('family'), ('family_link'), ('booking_slot'), ('booking_request'), ('booking_decision')
$$;

-- T-12 parity: does PostgreSQL fold two names to the same key exactly when the
-- planner's toLowerCase() does, both in lower() and in the unique index?
-- Version-sensitive cases (characters whose case mapping changed in a recent
-- Unicode version) report INFO instead of FAIL when they differ.
CREATE FUNCTION axel_test.t12_pair(p_label text, p_a text, p_b text, p_js_same boolean, p_version_sensitive boolean)
RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
  pg_same boolean := (lower(p_a COLLATE "und-x-icu") COLLATE "C") = (lower(p_b COLLATE "und-x-icu") COLLATE "C");
  index_same boolean;
BEGIN
  BEGIN
    INSERT INTO axel.template (section_id, source_planning_week_id, name) VALUES (axel_test.id('sec_a1'), axel_test.id('pw12'), p_a);
    INSERT INTO axel.template (section_id, source_planning_week_id, name) VALUES (axel_test.id('sec_a1'), axel_test.id('pw12'), p_b);
    RAISE EXCEPTION 'both accepted' USING ERRCODE = 'AXT01';
  EXCEPTION
    WHEN unique_violation THEN index_same := true;
    WHEN SQLSTATE 'AXT01' THEN index_same := false;
  END;
  IF pg_same = p_js_same AND index_same = p_js_same THEN
    RETURN axel_test.report('PASS', 'T-12 fold ' || p_label);
  END IF;
  RETURN axel_test.report(CASE WHEN p_version_sensitive THEN 'INFO' ELSE 'FAIL' END, 'T-12 fold ' || p_label,
    format('js_same %s, lower_same %s, index_same %s', p_js_same, pg_same, index_same));
END
$$;

-- T-12 name rule parity: trimmed in the JavaScript sense, 1 to 100 UTF-16 units.
CREATE FUNCTION axel_test.t12_name(p_label text, p_name text, p_js_valid boolean, p_js_length integer) RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
  pg_length integer := axel.js_length(p_name);
  pg_valid boolean := axel.js_length(p_name) BETWEEN 1 AND 100 AND axel.is_js_trimmed(p_name);
BEGIN
  RETURN axel_test.ok('T-12 name ' || p_label, pg_length = p_js_length AND pg_valid = p_js_valid,
    format('js valid %s length %s; pg valid %s length %s', p_js_valid, p_js_length, pg_valid, pg_length));
END
$$;
