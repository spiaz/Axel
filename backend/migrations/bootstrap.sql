-- Axel migration metadata (technical, not a business entity of the logical model).
--
-- Run by migrate.sh before the first migration, with the psql variable
-- `environment` set to local_test, local_dev or hosted. The installation row is
-- written once and never changed: it marks the target and guards destructive
-- operations (migrate.sh refuses `down` unless the environment is local, and any
-- change when the marker names another cluster). A cluster whose identifier
-- cannot be read is refused here: its marker could never be verified.
CREATE SCHEMA IF NOT EXISTS axel_migration;

CREATE TABLE IF NOT EXISTS axel_migration.installation (
  singleton boolean NOT NULL DEFAULT true,
  environment text NOT NULL,
  system_identifier text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT installation_pk PRIMARY KEY (singleton),
  CONSTRAINT installation_singleton_ck CHECK (singleton),
  CONSTRAINT installation_environment_ck CHECK (environment IN ('local_test', 'local_dev', 'hosted'))
);

CREATE TABLE IF NOT EXISTS axel_migration.schema_migration (
  version text NOT NULL,
  name text NOT NULL,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  applied_by text NOT NULL DEFAULT session_user,
  CONSTRAINT schema_migration_pk PRIMARY KEY (version),
  CONSTRAINT schema_migration_version_ck CHECK (version ~ '^M[0-9]{2}$'),
  CONSTRAINT schema_migration_checksum_ck CHECK (checksum ~ '^[0-9a-f]{64}$')
);

-- Choices made by a migration that its reverse migration must know
-- (roles it created, extension it created, period guard mode).
CREATE TABLE IF NOT EXISTS axel_migration.setting (
  key text NOT NULL,
  value text NOT NULL,
  set_by text NOT NULL DEFAULT session_user,
  set_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT setting_pk PRIMARY KEY (key)
);

SELECT set_config('axel.bootstrap_environment', :'environment', false);

DO $bootstrap$
DECLARE
  wanted text := current_setting('axel.bootstrap_environment');
  current_env text;
  identifier text;
BEGIN
  SELECT environment INTO current_env FROM axel_migration.installation;
  IF FOUND THEN
    IF current_env <> wanted THEN
      RAISE EXCEPTION 'target is marked % and cannot be used as %', current_env, wanted;
    END IF;
    RETURN;
  END IF;
  SELECT c.system_identifier::text INTO STRICT identifier FROM pg_control_system() AS c;
  INSERT INTO axel_migration.installation (environment, system_identifier) VALUES (wanted, identifier);
END
$bootstrap$;
