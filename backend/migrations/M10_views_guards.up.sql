-- M10 views, immutability and append-only guards, privileges. No new entity.
-- Logical model v0.3, sections 2.5 (views), 12 and 15; AXEL_DB_D29D_SCOPE.md, M10.
SET LOCAL ROLE axel_owner;

-- ---------------------------------------------------------------------------
-- Views (security_invoker: callers need privileges on the underlying tables).
-- ---------------------------------------------------------------------------

-- I-69: effective source time of a source activity, exactly as the planner
-- reads it. An explicitly unknown own interval never inherits the block time.
CREATE VIEW axel.source_activity_window WITH (security_invoker = true) AS
SELECT
  a.source_activity_id,
  a.extraction_id,
  a.source_block_id,
  a.own_time_state,
  CASE
    WHEN a.own_time_state = 'known' THEN 'activity'
    WHEN a.own_time_state = 'absent' AND b.start_min IS NOT NULL THEN 'block'
    ELSE 'unknown'
  END AS time_source,
  CASE
    WHEN a.own_time_state = 'known' THEN a.own_start_min
    WHEN a.own_time_state = 'absent' THEN b.start_min
  END AS start_min,
  CASE
    WHEN a.own_time_state = 'known' THEN a.own_end_min
    WHEN a.own_time_state = 'absent' THEN b.end_min
  END AS end_min
FROM axel.source_activity a
JOIN axel.source_block b ON b.source_block_id = a.source_block_id;

-- I-21: source uncertainties derived from stored facts, in the planner's order.
CREATE VIEW axel.source_uncertainty WITH (security_invoker = true) AS
SELECT 'block'::text AS entity_kind, b.source_block_id, NULL::uuid AS source_activity_id,
       u.ordinal, u.category, u.kind
FROM axel.source_block b
CROSS JOIN LATERAL (VALUES
  (1, 'source-uncertainty', 'alternate-column', b.is_alternate),
  (2, 'source-uncertainty', 'scope-review', axel.js_truthy(b.scope_review)),
  (3, 'source-uncertainty', 'uncertain-source', b.uncertain_source)
) AS u(ordinal, category, kind, present)
WHERE u.present
UNION ALL
SELECT 'activity'::text, a.source_block_id, a.source_activity_id,
       u.ordinal, u.category, u.kind
FROM axel.source_activity a
JOIN axel.source_block b ON b.source_block_id = a.source_block_id
CROSS JOIN LATERAL (VALUES
  (1, 'source-uncertainty', 'unrecognised-type',
      a.activity_type NOT IN ('group_or_off_ice', 'cp', 'autonomy', 'resurface', 'unspecified')),
  (2, 'source-uncertainty', 'group-reference-unresolved', a.group_reference_unresolved),
  (3, 'source-uncertainty', 'source-status-unspecified', coalesce(a.source_status = 'unspecified', false)),
  (4, 'business-review', 'own-time-outside-block',
      a.own_time_state = 'known' AND b.start_min IS NOT NULL
      AND (a.own_start_min < b.start_min OR a.own_end_min > b.end_min))
) AS u(ordinal, category, kind, present)
WHERE u.present;

-- I-20: source week counts. Alternatives stay in the totals; retained activities
-- are the timed activities of non-alternate blocks.
CREATE VIEW axel.source_week_summary WITH (security_invoker = true) AS
SELECT
  w.source_week_id,
  w.extraction_id,
  w.week_code,
  w.date_start,
  (SELECT count(*) FROM axel.source_block b WHERE b.source_week_id = w.source_week_id) AS blocks,
  (SELECT count(*) FROM axel.source_block b WHERE b.source_week_id = w.source_week_id AND b.is_alternate) AS alternative_blocks,
  (SELECT count(*) FROM axel.source_activity a JOIN axel.source_block b ON b.source_block_id = a.source_block_id
    WHERE b.source_week_id = w.source_week_id) AS activities,
  (SELECT count(*) FROM axel.source_activity a JOIN axel.source_block b ON b.source_block_id = a.source_block_id
    WHERE b.source_week_id = w.source_week_id AND b.is_alternate) AS alternative_activities,
  (SELECT count(*) FROM axel.source_activity_window x JOIN axel.source_block b ON b.source_block_id = x.source_block_id
    WHERE b.source_week_id = w.source_week_id AND NOT b.is_alternate AND x.start_min IS NOT NULL) AS retained_for_occupancy
FROM axel.source_week w;

-- Week projection: the working head revision of every week (its draft, else its
-- latest non-discarded revision), one row per visible activity version.
-- Operational values only (RC-03): nothing is read back from the source.
-- Replaced versions are hidden; cancelled versions stay, flagged, for the
-- editor's cancelled list (I-10). No display label is included (I-28).
CREATE VIEW axel.week_projection WITH (security_invoker = true) AS
SELECT
  w.planning_week_id,
  w.section_id,
  w.season_id,
  w.week_code,
  w.date_start,
  w.iso_week,
  w.week_origin = 'planner_draft' AS draft_tag,
  r.planning_revision_id,
  r.state AS revision_state,
  r.version AS revision_version,
  a.activity_id,
  a.creation_seq,
  a.creation_kind,
  a.origin_source_activity_id,
  v.activity_version_id,
  v.row_version,
  v.day,
  v.resource_id,
  v.activity_type,
  v.time_mode,
  v.time_source,
  v.start_min,
  v.end_min,
  v.comment,
  v.is_cancelled,
  v.coach_list_state,
  v.group_list_state,
  v.participant_list_state,
  v.participant_origin,
  coalesce((SELECT array_agg(c.coach_id ORDER BY c.position) FROM axel.activity_coach c
            WHERE c.activity_version_id = v.activity_version_id), '{}'::uuid[]) AS coach_ids,
  coalesce((SELECT jsonb_agg(jsonb_build_object('group_id', g.group_id, 'unresolved_group_ref', g.unresolved_group_ref) ORDER BY g.position)
            FROM axel.activity_group g WHERE g.activity_version_id = v.activity_version_id), '[]'::jsonb) AS groups,
  coalesce((SELECT jsonb_agg(jsonb_build_object('skater_id', p.skater_id, 'status', p.status) ORDER BY p.position)
            FROM axel.activity_participant p WHERE p.activity_version_id = v.activity_version_id), '[]'::jsonb) AS participants
FROM axel.planning_week w
JOIN axel.planning_revision r ON r.planning_revision_id = axel.working_head_revision(w.planning_week_id)
JOIN axel.activity_version v ON v.planning_revision_id = r.planning_revision_id
JOIN axel.activity a ON a.activity_id = v.activity_id
WHERE v.replaced_by_activity_id IS NULL;

COMMENT ON VIEW axel.source_activity_window IS 'Model 2.5: effective source time (I-69)';
COMMENT ON VIEW axel.source_uncertainty IS 'Model 2.5: derived source uncertainties (I-21)';
COMMENT ON VIEW axel.source_week_summary IS 'Model 12: source week counts (I-20)';
COMMENT ON VIEW axel.week_projection IS 'Model 12: working-head projection of each week; basis for I-01, not a filtered API response';

-- ---------------------------------------------------------------------------
-- Immutability and append-only guards (apply to every role, owner included;
-- only an owner who disables triggers can bypass them).
-- ---------------------------------------------------------------------------

DO $guards$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT * FROM (VALUES
    -- I-04 imported source data; I-59 archive.
    ('source_file', 'I-04'), ('import_batch_file', 'I-04'), ('extraction', 'I-04'), ('source_week', 'I-04'),
    ('source_block', 'I-04'), ('source_activity', 'I-04'), ('source_participant', 'I-04'), ('operational_snapshot', 'I-04'),
    -- I-02 resolvable identifiers; I-09 activity identity; I-13 copy facts.
    ('legacy_identifier', 'I-02'), ('activity', 'I-09'), ('activity_copy_provenance', 'I-13'),
    -- I-11 week identity; L-TPL template snapshots; I-37 audit.
    ('planning_week', 'I-11'), ('template_item', 'L-TPL'), ('command_log', 'I-37')
  ) AS v(tab, rule) LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON axel.%I FOR EACH ROW EXECUTE FUNCTION axel.forbid_change(%L)',
      t.tab || '_immutable_tg', t.tab, t.rule);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON axel.%I FOR EACH STATEMENT EXECUTE FUNCTION axel.forbid_change(%L)',
      t.tab || '_truncate_tg', t.tab, t.rule);
  END LOOP;
  -- History tables: rows are never deleted.
  FOR t IN SELECT * FROM (VALUES
    ('import_batch', 'I-59'), ('planning_revision', 'I-05'), ('template', 'U4'), ('account', 'I-38'),
    ('external_identity', 'I-56'), ('access_grant', 'I-30')
  ) AS v(tab, rule) LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON axel.%I FOR EACH ROW EXECUTE FUNCTION axel.forbid_change(%L)',
      t.tab || '_no_delete_tg', t.tab, t.rule);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON axel.%I FOR EACH STATEMENT EXECUTE FUNCTION axel.forbid_change(%L)',
      t.tab || '_truncate_tg', t.tab, t.rule);
  END LOOP;
END
$guards$;

-- Import batches are append-only: a pending batch finishes once.
CREATE FUNCTION axel.guard_import_batch_update() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.status <> 'pending'
     OR NEW.import_batch_id <> OLD.import_batch_id OR NEW.actor_account_id <> OLD.actor_account_id
     OR NEW.mode <> OLD.mode OR NEW.purpose <> OLD.purpose OR NEW.tool_version <> OLD.tool_version
     OR NEW.backup_reference IS DISTINCT FROM OLD.backup_reference OR NEW.started_at <> OLD.started_at THEN
    RAISE EXCEPTION 'I-59: an import batch only records its outcome once' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER import_batch_update_tg BEFORE UPDATE ON axel.import_batch
  FOR EACH ROW EXECUTE FUNCTION axel.guard_import_batch_update();

-- Templates are deleted softly, once (U4).
CREATE FUNCTION axel.guard_template_update() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.deleted_at IS NOT NULL OR NEW.deleted_at IS NULL
     OR NEW.template_id <> OLD.template_id OR NEW.section_id <> OLD.section_id
     OR NEW.source_planning_week_id <> OLD.source_planning_week_id
     OR NEW.created_by_account_id IS DISTINCT FROM OLD.created_by_account_id
     OR NEW.name <> OLD.name OR NEW.creation_seq <> OLD.creation_seq OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'U4: a template only changes by being deleted, once' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER template_update_tg BEFORE UPDATE ON axel.template
  FOR EACH ROW EXECUTE FUNCTION axel.guard_template_update();

-- External identities and grants keep their history: only revocation changes them.
CREATE FUNCTION axel.guard_revocation_update() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  old_row jsonb := to_jsonb(OLD) - ARRAY['revoked_at', 'revoked_by_account_id', 'ends_on'];
  new_row jsonb := to_jsonb(NEW) - ARRAY['revoked_at', 'revoked_by_account_id', 'ends_on'];
BEGIN
  IF OLD.revoked_at IS NOT NULL OR old_row <> new_row THEN
    RAISE EXCEPTION '%: only an active row is revoked or given an end date', TG_ARGV[0] USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER external_identity_update_tg BEFORE UPDATE ON axel.external_identity
  FOR EACH ROW EXECUTE FUNCTION axel.guard_revocation_update('I-56');
CREATE TRIGGER access_grant_update_tg BEFORE UPDATE ON axel.access_grant
  FOR EACH ROW EXECUTE FUNCTION axel.guard_revocation_update('I-30');

-- ---------------------------------------------------------------------------
-- Privileges. axel_owner owns everything; runtime roles get the minimum the
-- current functionality needs. Deletion is never granted except where a move,
-- an assignment change or a workspace purge requires it.
-- ---------------------------------------------------------------------------

GRANT USAGE ON SCHEMA axel TO axel_app, axel_import;

-- Read access: everything except archived file content (I-27).
GRANT SELECT ON ALL TABLES IN SCHEMA axel TO axel_app, axel_import;
REVOKE SELECT ON axel.source_file FROM axel_app;
GRANT SELECT (source_file_id, sha256, byte_size, media_type, first_seen_at) ON axel.source_file TO axel_app;

-- Application runtime: planning commands, templates, workspaces, audit rows.
GRANT INSERT ON axel.planning_week, axel.planning_revision, axel.activity, axel.activity_copy_provenance,
  axel.template, axel.template_item, axel.command_log TO axel_app;
GRANT UPDATE ON axel.planning_revision, axel.template TO axel_app;
GRANT INSERT, UPDATE, DELETE ON axel.activity_version, axel.activity_coach, axel.activity_group,
  axel.activity_participant, axel.edit_workspace, axel.workspace_command TO axel_app;

-- Import role: archives, source index, references and the initial operational layer.
GRANT INSERT ON axel.source_file, axel.import_batch, axel.import_batch_file, axel.extraction, axel.source_week,
  axel.source_block, axel.source_activity, axel.source_participant, axel.operational_snapshot, axel.legacy_identifier,
  axel.organisation, axel.season, axel.section, axel.section_season,
  axel.skater, axel.skater_section, axel.coach, axel.coach_section, axel.training_group, axel.resource, axel.resource_section,
  axel.planning_week, axel.planning_revision, axel.activity, axel.activity_copy_provenance, axel.activity_version,
  axel.activity_coach, axel.activity_group, axel.activity_participant, axel.template, axel.template_item,
  axel.command_log TO axel_import;
GRANT UPDATE (status, finished_at, report) ON axel.import_batch TO axel_import;

-- Functions called from triggers and by the backend.
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA axel TO axel_app, axel_import;
