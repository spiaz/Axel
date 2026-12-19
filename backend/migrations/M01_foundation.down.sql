-- Reverse of M01. Requires every later migration to be reverted (schema axel empty
-- apart from the M01 functions). Drops only the roles and extension M01 created.
SET LOCAL ROLE axel_owner;
DROP FUNCTION axel.js_length(text);
DROP FUNCTION axel.is_js_trimmed(text);
DROP FUNCTION axel.js_truthy(jsonb);
DROP FUNCTION axel.is_identifier_set(text[]);
DROP FUNCTION axel.refuse_repeatable_read(text);
DROP FUNCTION axel.forbid_change();
DROP FUNCTION axel.environment();
RESET ROLE;

DROP SCHEMA axel RESTRICT;
REVOKE SELECT ON axel_migration.installation FROM axel_owner;
REVOKE USAGE ON SCHEMA axel_migration FROM axel_owner;

DO $down$
DECLARE
  created text[] := string_to_array(nullif((SELECT value FROM axel_migration.setting WHERE key = 'roles_created'), ''), ',');
  granted text := (SELECT value FROM axel_migration.setting WHERE key = 'owner_membership_granted');
  r text;
BEGIN
  IF (SELECT value FROM axel_migration.setting WHERE key = 'btree_gist_created') = 'true' THEN
    DROP EXTENSION btree_gist;
  END IF;
  IF granted IS NOT NULL AND NOT ('axel_owner' = ANY (coalesce(created, '{}'))) THEN
    EXECUTE format('REVOKE axel_owner FROM %I', granted);
  END IF;
  FOREACH r IN ARRAY coalesce(created, '{}') LOOP
    EXECUTE format('DROP ROLE %I', r);
  END LOOP;
  DELETE FROM axel_migration.setting
  WHERE key IN ('roles_created', 'owner_membership_granted', 'btree_gist_created', 'period_guard_requested');
END
$down$;
