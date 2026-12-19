-- M04 import, archives and provenance (9 entities):
-- source_file, import_batch, import_batch_file, extraction, source_week,
-- source_block, source_activity, source_participant, operational_snapshot.
-- Logical model v0.3, section 2.5. Immutability triggers are attached in M10.
SET LOCAL ROLE axel_owner;

CREATE TABLE axel.source_file (
  source_file_id uuid NOT NULL DEFAULT gen_random_uuid(),
  sha256 text NOT NULL,
  byte_size bigint NOT NULL,
  content bytea NOT NULL,
  media_type text NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT source_file_pk PRIMARY KEY (source_file_id),
  CONSTRAINT source_file_sha256_uk UNIQUE (sha256),
  CONSTRAINT source_file_sha256_format_ck CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- I-48, I-59: the stored hash is the hash of the stored bytes.
  CONSTRAINT source_file_hash_ck CHECK (sha256 = encode(sha256(content), 'hex')),
  CONSTRAINT source_file_size_ck CHECK (byte_size = octet_length(content)),
  CONSTRAINT source_file_media_type_ck CHECK (btrim(media_type) <> '')
);

CREATE TABLE axel.import_batch (
  import_batch_id uuid NOT NULL DEFAULT gen_random_uuid(),
  actor_account_id uuid NOT NULL,
  mode text NOT NULL,
  purpose text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  tool_version text NOT NULL,
  backup_reference text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  report jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT import_batch_pk PRIMARY KEY (import_batch_id),
  CONSTRAINT import_batch_actor_fk FOREIGN KEY (actor_account_id) REFERENCES axel.account (account_id),
  CONSTRAINT import_batch_mode_ck CHECK (mode IN ('dry_run', 'applied')),
  CONSTRAINT import_batch_purpose_ck CHECK (purpose IN ('initial', 'shadow_refresh', 'final', 'archive', 'reference_update')),
  CONSTRAINT import_batch_status_ck CHECK (status IN ('pending', 'succeeded', 'failed')),
  CONSTRAINT import_batch_finished_ck CHECK ((status = 'pending') = (finished_at IS NULL)),
  CONSTRAINT import_batch_tool_version_ck CHECK (btrim(tool_version) <> ''),
  CONSTRAINT import_batch_backup_reference_ck CHECK (backup_reference IS NULL OR btrim(backup_reference) <> '')
);

CREATE TABLE axel.import_batch_file (
  import_batch_id uuid NOT NULL,
  source_file_id uuid NOT NULL,
  role text NOT NULL,
  logical_path text NOT NULL,
  CONSTRAINT import_batch_file_pk PRIMARY KEY (import_batch_id, source_file_id),
  CONSTRAINT import_batch_file_batch_fk FOREIGN KEY (import_batch_id) REFERENCES axel.import_batch (import_batch_id),
  CONSTRAINT import_batch_file_file_fk FOREIGN KEY (source_file_id) REFERENCES axel.source_file (source_file_id),
  CONSTRAINT import_batch_file_role_ck CHECK (role IN ('planning_extraction', 'planning_working', 'reference_list', 'availability',
    'registrations', 'validation_report', 'schedule_crosscheck', 'archive')),
  -- Relative to the dataset root.
  CONSTRAINT import_batch_file_path_ck CHECK (btrim(logical_path) <> '' AND logical_path !~ '^/' AND logical_path !~ '(^|/)\.\.(/|$)')
);
CREATE INDEX import_batch_file_file_ix ON axel.import_batch_file (source_file_id);

CREATE TABLE axel.extraction (
  extraction_id uuid NOT NULL DEFAULT gen_random_uuid(),
  section_id uuid NOT NULL,
  season_id uuid NOT NULL,
  source_file_id uuid NOT NULL,
  imported_in_batch_id uuid NOT NULL,
  extraction_version text NOT NULL,
  canonical_sha256 text NOT NULL,
  schema_version text NOT NULL,
  classification text,
  CONSTRAINT extraction_pk PRIMARY KEY (extraction_id),
  CONSTRAINT extraction_section_season_fk FOREIGN KEY (section_id, season_id) REFERENCES axel.section_season (section_id, season_id),
  CONSTRAINT extraction_file_fk FOREIGN KEY (source_file_id) REFERENCES axel.source_file (source_file_id),
  CONSTRAINT extraction_batch_fk FOREIGN KEY (imported_in_batch_id) REFERENCES axel.import_batch (import_batch_id),
  -- I-60: one content per section and extraction version.
  CONSTRAINT extraction_version_uk UNIQUE (section_id, extraction_version),
  CONSTRAINT extraction_version_ck CHECK (btrim(extraction_version) <> ''),
  CONSTRAINT extraction_canonical_ck CHECK (canonical_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT extraction_schema_version_ck CHECK (btrim(schema_version) <> '')
);

CREATE TABLE axel.source_week (
  source_week_id uuid NOT NULL DEFAULT gen_random_uuid(),
  extraction_id uuid NOT NULL,
  week_code text NOT NULL,
  date_start date NOT NULL,
  timezone text NOT NULL,
  day_index_convention text NOT NULL,
  schema_version text NOT NULL,
  classification text,
  position smallint NOT NULL,
  CONSTRAINT source_week_pk PRIMARY KEY (source_week_id),
  CONSTRAINT source_week_extraction_fk FOREIGN KEY (extraction_id) REFERENCES axel.extraction (extraction_id),
  CONSTRAINT source_week_code_uk UNIQUE (extraction_id, week_code),
  CONSTRAINT source_week_code_ck CHECK (btrim(week_code) <> ''),
  CONSTRAINT source_week_monday_ck CHECK (extract(isodow FROM date_start) = 1),
  CONSTRAINT source_week_timezone_ck CHECK (btrim(timezone) <> ''),
  CONSTRAINT source_week_position_ck CHECK (position >= 0)
);

CREATE TABLE axel.source_block (
  source_block_id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_week_id uuid NOT NULL,
  block_key text NOT NULL,
  position smallint NOT NULL,
  day smallint NOT NULL,
  start_min smallint,
  end_min smallint,
  resource_id uuid NOT NULL,
  source_cell text,
  is_alternate boolean NOT NULL DEFAULT false,
  uncertain_source boolean NOT NULL DEFAULT false,
  scope_review jsonb,
  CONSTRAINT source_block_pk PRIMARY KEY (source_block_id),
  CONSTRAINT source_block_week_fk FOREIGN KEY (source_week_id) REFERENCES axel.source_week (source_week_id),
  CONSTRAINT source_block_resource_fk FOREIGN KEY (resource_id) REFERENCES axel.resource (resource_id),
  -- A3: the source block id is unique within its week.
  CONSTRAINT source_block_key_uk UNIQUE (source_week_id, block_key),
  CONSTRAINT source_block_key_ck CHECK (block_key <> ''),
  CONSTRAINT source_block_position_ck CHECK (position >= 0),
  CONSTRAINT source_block_day_ck CHECK (day BETWEEN 0 AND 6),
  -- Both null (unknown) or a valid interval; 1440 is valid as an end only.
  CONSTRAINT source_block_time_ck CHECK ((start_min IS NULL) = (end_min IS NULL)
    AND (start_min IS NULL OR (start_min >= 0 AND end_min <= 1440 AND start_min < end_min)))
);
CREATE INDEX source_block_resource_ix ON axel.source_block (resource_id);

CREATE TABLE axel.source_activity (
  source_activity_id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_block_id uuid NOT NULL,
  extraction_id uuid NOT NULL,
  position smallint NOT NULL,
  source_key text NOT NULL,
  activity_type text NOT NULL,
  subtype text,
  assignment_granularity text,
  source_status text,
  group_reference_unresolved boolean NOT NULL DEFAULT false,
  own_time_state text NOT NULL,
  own_start_min smallint,
  own_end_min smallint,
  coach_list_state text NOT NULL,
  coach_refs text[] NOT NULL DEFAULT '{}',
  group_list_state text NOT NULL,
  group_refs text[] NOT NULL DEFAULT '{}',
  participant_list_state text NOT NULL,
  CONSTRAINT source_activity_pk PRIMARY KEY (source_activity_id),
  CONSTRAINT source_activity_block_fk FOREIGN KEY (source_block_id) REFERENCES axel.source_block (source_block_id),
  CONSTRAINT source_activity_extraction_fk FOREIGN KEY (extraction_id) REFERENCES axel.extraction (extraction_id),
  CONSTRAINT source_activity_position_uk UNIQUE (source_block_id, position),
  -- RC-06: the projected key is unique per extraction, not globally.
  CONSTRAINT source_activity_key_uk UNIQUE (extraction_id, source_key),
  CONSTRAINT source_activity_position_ck CHECK (position >= 0),
  CONSTRAINT source_activity_key_ck CHECK (source_key <> ''),
  CONSTRAINT source_activity_type_ck CHECK (btrim(activity_type) <> ''),
  -- RC-02a, I-19 (f), I-69: absent, explicitly unknown or known own interval.
  CONSTRAINT source_activity_own_time_state_ck CHECK (own_time_state IN ('absent', 'unknown', 'known')),
  CONSTRAINT source_activity_own_time_ck CHECK (
    (own_time_state = 'known') = (own_start_min IS NOT NULL)
    AND (own_time_state = 'known') = (own_end_min IS NOT NULL)
    AND (own_start_min IS NULL OR (own_start_min >= 0 AND own_end_min <= 1440 AND own_start_min < own_end_min))),
  -- I-16: list states; identifiers listed only for `listed`.
  CONSTRAINT source_activity_list_states_ck CHECK (
    coach_list_state IN ('absent', 'unknown', 'none', 'listed')
    AND group_list_state IN ('absent', 'unknown', 'none', 'listed')
    AND participant_list_state IN ('absent', 'unknown', 'none', 'listed')),
  CONSTRAINT source_activity_coach_refs_ck CHECK (axel.is_identifier_set(coach_refs) AND (coach_list_state = 'listed') = (cardinality(coach_refs) > 0)),
  CONSTRAINT source_activity_group_refs_ck CHECK (axel.is_identifier_set(group_refs) AND (group_list_state = 'listed') = (cardinality(group_refs) > 0))
);
CREATE INDEX source_activity_extraction_ix ON axel.source_activity (extraction_id);

CREATE TABLE axel.source_participant (
  source_participant_id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_activity_id uuid NOT NULL,
  position smallint NOT NULL,
  skater_id uuid,
  status text NOT NULL,
  has_label boolean NOT NULL DEFAULT false,
  candidate_count smallint NOT NULL DEFAULT 0,
  CONSTRAINT source_participant_pk PRIMARY KEY (source_participant_id),
  CONSTRAINT source_participant_activity_fk FOREIGN KEY (source_activity_id) REFERENCES axel.source_activity (source_activity_id),
  CONSTRAINT source_participant_skater_fk FOREIGN KEY (skater_id) REFERENCES axel.skater (skater_id),
  CONSTRAINT source_participant_position_uk UNIQUE (source_activity_id, position),
  CONSTRAINT source_participant_position_ck CHECK (position >= 0),
  CONSTRAINT source_participant_status_ck CHECK (btrim(status) <> ''),
  CONSTRAINT source_participant_candidates_ck CHECK (candidate_count >= 0)
);
CREATE UNIQUE INDEX source_participant_skater_uk ON axel.source_participant (source_activity_id, skater_id) WHERE skater_id IS NOT NULL;
CREATE INDEX source_participant_skater_ix ON axel.source_participant (skater_id) WHERE skater_id IS NOT NULL;

CREATE TABLE axel.operational_snapshot (
  operational_snapshot_id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_file_id uuid NOT NULL,
  import_batch_id uuid NOT NULL,
  embedded_extraction_id uuid NOT NULL,
  format_version smallint NOT NULL,
  embedded_equals_reference_file boolean NOT NULL,
  row_count integer NOT NULL,
  draft_count integer NOT NULL,
  template_count integer NOT NULL,
  file_modified_at timestamptz,
  purpose text NOT NULL,
  CONSTRAINT operational_snapshot_pk PRIMARY KEY (operational_snapshot_id),
  CONSTRAINT operational_snapshot_file_uk UNIQUE (source_file_id),
  CONSTRAINT operational_snapshot_file_fk FOREIGN KEY (source_file_id) REFERENCES axel.source_file (source_file_id),
  CONSTRAINT operational_snapshot_batch_fk FOREIGN KEY (import_batch_id) REFERENCES axel.import_batch (import_batch_id),
  CONSTRAINT operational_snapshot_extraction_fk FOREIGN KEY (embedded_extraction_id) REFERENCES axel.extraction (extraction_id),
  CONSTRAINT operational_snapshot_format_ck CHECK (format_version BETWEEN 1 AND 3),
  CONSTRAINT operational_snapshot_counts_ck CHECK (row_count >= 0 AND draft_count >= 0 AND template_count >= 0),
  CONSTRAINT operational_snapshot_purpose_ck CHECK (purpose IN ('shadow', 'final', 'archive'))
);

ALTER TABLE axel.legacy_identifier
  ADD CONSTRAINT legacy_identifier_batch_fk FOREIGN KEY (first_batch_id) REFERENCES axel.import_batch (import_batch_id);

-- I-44: an applied batch on a hosted installation names a verified backup.
CREATE FUNCTION axel.check_import_batch() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.mode = 'applied' AND NEW.backup_reference IS NULL AND axel.environment() = 'hosted' THEN
    RAISE EXCEPTION 'I-44: an applied import on a hosted installation requires backup_reference' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER import_batch_backup_tg BEFORE INSERT OR UPDATE ON axel.import_batch
  FOR EACH ROW EXECUTE FUNCTION axel.check_import_batch();

-- A source block's resource belongs to the organisation of the extraction's section.
CREATE FUNCTION axel.check_source_block() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  section_org uuid;
  resource_org uuid;
BEGIN
  SELECT s.organisation_id INTO section_org
  FROM axel.source_week w
  JOIN axel.extraction e ON e.extraction_id = w.extraction_id
  JOIN axel.section s ON s.section_id = e.section_id
  WHERE w.source_week_id = NEW.source_week_id;
  SELECT organisation_id INTO resource_org FROM axel.resource WHERE resource_id = NEW.resource_id;
  IF section_org IS NOT NULL AND resource_org IS NOT NULL AND section_org <> resource_org THEN
    RAISE EXCEPTION 'I-24: source block resource belongs to another organisation' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER source_block_scope_tg BEFORE INSERT OR UPDATE ON axel.source_block
  FOR EACH ROW EXECUTE FUNCTION axel.check_source_block();

-- The denormalised extraction of a source activity is the extraction of its block.
CREATE FUNCTION axel.check_source_activity() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  block_extraction uuid;
BEGIN
  SELECT w.extraction_id INTO block_extraction
  FROM axel.source_block b JOIN axel.source_week w ON w.source_week_id = b.source_week_id
  WHERE b.source_block_id = NEW.source_block_id;
  IF block_extraction IS NOT NULL AND block_extraction <> NEW.extraction_id THEN
    RAISE EXCEPTION 'RC-06: source activity extraction differs from its block''s extraction' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER source_activity_scope_tg BEFORE INSERT OR UPDATE ON axel.source_activity
  FOR EACH ROW EXECUTE FUNCTION axel.check_source_activity();

-- A source participant's skater belongs to the organisation of the extraction's section.
CREATE FUNCTION axel.check_source_participant() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  section_org uuid;
  skater_org uuid;
BEGIN
  IF NEW.skater_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT s.organisation_id INTO section_org
  FROM axel.source_activity a
  JOIN axel.extraction e ON e.extraction_id = a.extraction_id
  JOIN axel.section s ON s.section_id = e.section_id
  WHERE a.source_activity_id = NEW.source_activity_id;
  SELECT organisation_id INTO skater_org FROM axel.skater WHERE skater_id = NEW.skater_id;
  IF section_org IS NOT NULL AND skater_org IS NOT NULL AND section_org <> skater_org THEN
    RAISE EXCEPTION 'I-24: source participant skater belongs to another organisation' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER source_participant_scope_tg BEFORE INSERT OR UPDATE ON axel.source_participant
  FOR EACH ROW EXECUTE FUNCTION axel.check_source_participant();

-- I-16 for source participants, checked at commit: `listed` has rows, the other
-- states have none.
CREATE FUNCTION axel.check_source_participant_state() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_activity uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.source_activity_id ELSE NEW.source_activity_id END;
  list_state text;
  rows_present boolean;
BEGIN
  SELECT a.participant_list_state INTO list_state FROM axel.source_activity a WHERE a.source_activity_id = v_activity;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  rows_present := EXISTS (SELECT 1 FROM axel.source_participant p WHERE p.source_activity_id = v_activity);
  IF (list_state = 'listed') <> rows_present THEN
    RAISE EXCEPTION 'I-16: source participant list state % does not match its rows', list_state USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER source_activity_participant_state_tg AFTER INSERT OR UPDATE ON axel.source_activity
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION axel.check_source_participant_state();
CREATE CONSTRAINT TRIGGER source_participant_state_tg AFTER INSERT OR UPDATE OR DELETE ON axel.source_participant
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION axel.check_source_participant_state();

COMMENT ON TABLE axel.source_file IS 'Model 2.5: lossless archive of every imported file; content readable by axel_import only (I-27, I-59)';
COMMENT ON TABLE axel.import_batch IS 'Model 2.5: one import run; append-only (status updates only)';
COMMENT ON TABLE axel.import_batch_file IS 'Model 2.5: files read by a batch, with their role';
COMMENT ON TABLE axel.extraction IS 'Model 2.5: identity of a planning source extraction (I-60)';
COMMENT ON TABLE axel.source_week IS 'Model 2.5: week of an extraction';
COMMENT ON TABLE axel.source_block IS 'Model 2.5: block of a source week; times null when unknown';
COMMENT ON TABLE axel.source_activity IS 'Model 2.5: activity of a source block; own_time_state distinguishes absent, explicitly unknown and known own intervals (RC-02a)';
COMMENT ON TABLE axel.source_participant IS 'Model 2.5: participant of a source activity; labels and candidates stay in the raw archive (I-27)';
COMMENT ON TABLE axel.operational_snapshot IS 'Model 2.5: one imported working-file content';
