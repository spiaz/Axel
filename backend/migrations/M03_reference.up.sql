-- M03 shared reference identities (8 entities):
-- skater, skater_section, coach, coach_section, training_group, resource,
-- resource_section, legacy_identifier. Logical model v0.3, sections 2.3 and 2.5.
--
-- Affiliation periods: valid_from and valid_to are dates, both inclusive;
-- valid_to null means open-ended. Adjacent periods (next valid_from = valid_to + 1)
-- do not overlap (I-51).
SET LOCAL ROLE axel_owner;

CREATE TABLE axel.skater (
  skater_id uuid NOT NULL DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  display_label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz,
  CONSTRAINT skater_pk PRIMARY KEY (skater_id),
  CONSTRAINT skater_organisation_fk FOREIGN KEY (organisation_id) REFERENCES axel.organisation (organisation_id),
  CONSTRAINT skater_label_ck CHECK (btrim(display_label) <> '')
);

CREATE TABLE axel.skater_section (
  skater_id uuid NOT NULL,
  section_id uuid NOT NULL,
  valid_from date NOT NULL,
  valid_to date,
  eligibility text,
  CONSTRAINT skater_section_pk PRIMARY KEY (skater_id, section_id, valid_from),
  CONSTRAINT skater_section_skater_fk FOREIGN KEY (skater_id) REFERENCES axel.skater (skater_id),
  CONSTRAINT skater_section_section_fk FOREIGN KEY (section_id) REFERENCES axel.section (section_id),
  CONSTRAINT skater_section_period_ck CHECK (valid_to >= valid_from)
);
CREATE INDEX skater_section_section_ix ON axel.skater_section (section_id);

CREATE TABLE axel.coach (
  coach_id uuid NOT NULL DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  display_label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz,
  CONSTRAINT coach_pk PRIMARY KEY (coach_id),
  CONSTRAINT coach_organisation_fk FOREIGN KEY (organisation_id) REFERENCES axel.organisation (organisation_id),
  CONSTRAINT coach_label_ck CHECK (btrim(display_label) <> '')
);

CREATE TABLE axel.coach_section (
  coach_id uuid NOT NULL,
  section_id uuid NOT NULL,
  valid_from date NOT NULL,
  valid_to date,
  CONSTRAINT coach_section_pk PRIMARY KEY (coach_id, section_id, valid_from),
  CONSTRAINT coach_section_coach_fk FOREIGN KEY (coach_id) REFERENCES axel.coach (coach_id),
  CONSTRAINT coach_section_section_fk FOREIGN KEY (section_id) REFERENCES axel.section (section_id),
  CONSTRAINT coach_section_period_ck CHECK (valid_to >= valid_from)
);
CREATE INDEX coach_section_section_ix ON axel.coach_section (section_id);

-- Logical name "group" (reserved word); SQL name decided by D-NAME.
CREATE TABLE axel.training_group (
  group_id uuid NOT NULL DEFAULT gen_random_uuid(),
  section_id uuid NOT NULL,
  name text NOT NULL,
  division text,
  package_definition jsonb,
  slot_definition jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz,
  CONSTRAINT training_group_pk PRIMARY KEY (group_id),
  CONSTRAINT training_group_section_fk FOREIGN KEY (section_id) REFERENCES axel.section (section_id),
  CONSTRAINT training_group_name_ck CHECK (btrim(name) <> '')
);
CREATE INDEX training_group_section_ix ON axel.training_group (section_id);

CREATE TABLE axel.resource (
  resource_id uuid NOT NULL DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  name text NOT NULL,
  kind text,
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz,
  CONSTRAINT resource_pk PRIMARY KEY (resource_id),
  CONSTRAINT resource_organisation_fk FOREIGN KEY (organisation_id) REFERENCES axel.organisation (organisation_id),
  CONSTRAINT resource_name_ck CHECK (btrim(name) <> ''),
  CONSTRAINT resource_kind_ck CHECK (kind IN ('ice', 'off_ice'))
);

CREATE TABLE axel.resource_section (
  resource_id uuid NOT NULL,
  section_id uuid NOT NULL,
  valid_from date NOT NULL,
  valid_to date,
  CONSTRAINT resource_section_pk PRIMARY KEY (resource_id, section_id, valid_from),
  CONSTRAINT resource_section_resource_fk FOREIGN KEY (resource_id) REFERENCES axel.resource (resource_id),
  CONSTRAINT resource_section_section_fk FOREIGN KEY (section_id) REFERENCES axel.section (section_id),
  CONSTRAINT resource_section_period_ck CHECK (valid_to >= valid_from)
);
CREATE INDEX resource_section_section_ix ON axel.resource_section (section_id);

-- Foreign keys to import_batch (M04), activity (M06) and template (M07) are
-- added by those migrations.
CREATE TABLE axel.legacy_identifier (
  legacy_identifier_id uuid NOT NULL DEFAULT gen_random_uuid(),
  id_kind text NOT NULL,
  namespace text NOT NULL,
  legacy_value text NOT NULL,
  resource_id uuid,
  coach_id uuid,
  group_id uuid,
  skater_id uuid,
  activity_id uuid,
  template_id uuid,
  first_batch_id uuid NOT NULL,
  CONSTRAINT legacy_identifier_pk PRIMARY KEY (legacy_identifier_id),
  CONSTRAINT legacy_identifier_value_uk UNIQUE (id_kind, namespace, legacy_value),
  CONSTRAINT legacy_identifier_kind_ck CHECK (id_kind IN ('resource', 'coach', 'group', 'skater', 'working_row', 'template')),
  CONSTRAINT legacy_identifier_namespace_ck CHECK (btrim(namespace) <> ''),
  CONSTRAINT legacy_identifier_value_ck CHECK (legacy_value <> ''),
  CONSTRAINT legacy_identifier_target_ck CHECK (
    num_nonnulls(resource_id, coach_id, group_id, skater_id, activity_id, template_id) = 1
    AND CASE id_kind
      WHEN 'resource' THEN resource_id IS NOT NULL
      WHEN 'coach' THEN coach_id IS NOT NULL
      WHEN 'group' THEN group_id IS NOT NULL
      WHEN 'skater' THEN skater_id IS NOT NULL
      WHEN 'working_row' THEN activity_id IS NOT NULL
      WHEN 'template' THEN template_id IS NOT NULL
    END),
  CONSTRAINT legacy_identifier_resource_fk FOREIGN KEY (resource_id) REFERENCES axel.resource (resource_id),
  CONSTRAINT legacy_identifier_coach_fk FOREIGN KEY (coach_id) REFERENCES axel.coach (coach_id),
  CONSTRAINT legacy_identifier_group_fk FOREIGN KEY (group_id) REFERENCES axel.training_group (group_id),
  CONSTRAINT legacy_identifier_skater_fk FOREIGN KEY (skater_id) REFERENCES axel.skater (skater_id)
);

-- An affiliation links an entity and a section of the same organisation
-- (cross-organisation integrity). TG_ARGV: entity table, its key column.
CREATE FUNCTION axel.check_affiliation_organisation() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  entity_org uuid;
  section_org uuid;
BEGIN
  EXECUTE format('SELECT organisation_id FROM axel.%I WHERE %I = $1', TG_ARGV[0], TG_ARGV[1])
    INTO entity_org USING (to_jsonb(NEW) ->> TG_ARGV[1])::uuid;
  SELECT organisation_id INTO section_org FROM axel.section WHERE section_id = NEW.section_id;
  IF entity_org IS NOT NULL AND section_org IS NOT NULL AND entity_org <> section_org THEN
    RAISE EXCEPTION 'I-24: % and section belong to different organisations', TG_ARGV[0] USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER skater_section_organisation_tg BEFORE INSERT OR UPDATE ON axel.skater_section
  FOR EACH ROW EXECUTE FUNCTION axel.check_affiliation_organisation('skater', 'skater_id');
CREATE TRIGGER coach_section_organisation_tg BEFORE INSERT OR UPDATE ON axel.coach_section
  FOR EACH ROW EXECUTE FUNCTION axel.check_affiliation_organisation('coach', 'coach_id');
CREATE TRIGGER resource_section_organisation_tg BEFORE INSERT OR UPDATE ON axel.resource_section
  FOR EACH ROW EXECUTE FUNCTION axel.check_affiliation_organisation('resource', 'resource_id');

-- Trigger fallback for I-51 when btree_gist is not used. One advisory lock per
-- (table, entity, section) serialises concurrent writers; the check then sees
-- every committed period. TG_ARGV: entity key column, section key column.
CREATE FUNCTION axel.guard_period_overlap() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  entity_id uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
  section uuid := (to_jsonb(NEW) ->> TG_ARGV[1])::uuid;
  clash boolean;
BEGIN
  PERFORM axel.refuse_repeatable_read('I-51');
  PERFORM pg_advisory_xact_lock(hashtextextended(format('axel.%s:%s:%s', TG_TABLE_NAME, entity_id, section), 0));
  EXECUTE format(
    'SELECT EXISTS (SELECT 1 FROM axel.%I WHERE %I = $1 AND %I = $2 AND valid_from <> $3
       AND daterange(valid_from, valid_to, ''[]'') && daterange($3, $4, ''[]''))',
    TG_TABLE_NAME, TG_ARGV[0], TG_ARGV[1])
    INTO clash USING entity_id, section, NEW.valid_from, NEW.valid_to;
  IF clash THEN
    RAISE EXCEPTION 'I-51: overlapping period in axel.%', TG_TABLE_NAME USING ERRCODE = '23P01';
  END IF;
  RETURN NULL;
END
$$;

DO $periods$
DECLARE
  mode text := CASE
    WHEN current_setting('axel.period_guard', true) = 'trigger' THEN 'trigger'
    WHEN EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN 'exclusion'
    ELSE 'trigger' END;
  t record;
BEGIN
  FOR t IN SELECT * FROM (VALUES ('skater_section', 'skater_id'), ('coach_section', 'coach_id'), ('resource_section', 'resource_id')) AS v(tab, entity) LOOP
    IF mode = 'exclusion' THEN
      EXECUTE format('ALTER TABLE axel.%I ADD CONSTRAINT %I EXCLUDE USING gist (%I WITH =, section_id WITH =, daterange(valid_from, valid_to, %L) WITH &&)',
        t.tab, t.tab || '_overlap_ex', t.entity, '[]');
    ELSE
      EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE ON axel.%I FOR EACH ROW EXECUTE FUNCTION axel.guard_period_overlap(%L, %L)',
        t.tab || '_overlap_tg', t.tab, t.entity, 'section_id');
    END IF;
  END LOOP;
  PERFORM set_config('axel.m03_period_guard', mode, true);
END
$periods$;

RESET ROLE;
INSERT INTO axel_migration.setting (key, value) VALUES ('period_guard', current_setting('axel.m03_period_guard'));
SET LOCAL ROLE axel_owner;

COMMENT ON TABLE axel.skater IS 'Model 2.3: skater identity, owned by the organisation; display_label is potentially identifying';
COMMENT ON TABLE axel.skater_section IS 'Model 2.3: skater affiliation to a section; inclusive dates; no overlap (I-51)';
COMMENT ON TABLE axel.coach IS 'Model 2.3: coach identity, owned by the organisation';
COMMENT ON TABLE axel.coach_section IS 'Model 2.3: coach affiliation to a section; inclusive dates; no overlap (I-51)';
COMMENT ON TABLE axel.training_group IS 'Model 2.3: group owned by a section (logical name group, D-NAME); R9 attributes stay null';
COMMENT ON TABLE axel.resource IS 'Model 2.3: rink, hall or room owned by the organisation; kind stays null (R9)';
COMMENT ON TABLE axel.resource_section IS 'Model 2.3: sections that may plan on a resource; inclusive dates; no overlap (I-51)';
COMMENT ON TABLE axel.legacy_identifier IS 'Model 2.5: imported JSON identifier kept resolvable (I-02)';
