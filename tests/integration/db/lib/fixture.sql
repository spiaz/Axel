-- Synthetic fixture of the database qualification. Every value is invented:
-- no real name, identifier, label, comment or file. Dates are in 2032
-- (Mondays 2032-03-01, 03-08, 03-15, 03-22, 03-29 = ISO weeks 10 to 14).
--
-- axel_test.load_fixture() inserts the data and fires the deferred checks.
-- Suites call it inside a transaction that they roll back; concurrency.sh
-- commits it.
CREATE FUNCTION axel_test.load_fixture() RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  system_account constant uuid := '00000000-0000-4000-8000-000000000001';
BEGIN
  DELETE FROM axel_test.fixture_id;
  PERFORM axel_test.add_ids(
    'org_a', 'org_b', 'season', 'sec_a1', 'sec_a2', 'sec_b1', 'user_1', 'user_2', 'user_b',
    'skater_1', 'skater_2', 'skater_3', 'skater_b', 'coach_1', 'coach_2', 'coach_b',
    'group_1', 'group_2', 'group_a2', 'group_b', 'res_1', 'res_2', 'res_b',
    'file_ext', 'file_work', 'batch', 'extraction', 'sw10', 'sw11',
    'blk_timed', 'blk_untimed', 'blk_alt',
    'sa_listed', 'sa_odd', 'sa_outside', 'sa_unknown_own', 'sa_unresolved', 'sa_untimed', 'sa_alt',
    'pw10', 'pw11', 'pw12', 'pw13', 'pw14', 'rev10', 'rev11', 'rev12', 'rev13',
    'act_listed', 'act_unresolved', 'act_move', 'act_created', 'av_listed', 'av_unresolved', 'av_move', 'av_created',
    'ws_1');

  -- Organisations, season, sections, accounts.
  INSERT INTO axel.organisation (organisation_id, code, name) VALUES
    (axel_test.id('org_a'), 'test-org-a', 'Synthetic organisation A'),
    (axel_test.id('org_b'), 'test-org-b', 'Synthetic organisation B');
  INSERT INTO axel.season (season_id, code, starts_on, ends_on) VALUES
    (axel_test.id('season'), 'test-season-2032', '2031-09-01', '2032-08-31');
  INSERT INTO axel.section (section_id, organisation_id, code, name, timezone) VALUES
    (axel_test.id('sec_a1'), axel_test.id('org_a'), 'a1', 'Synthetic section A1', 'UTC'),
    (axel_test.id('sec_a2'), axel_test.id('org_a'), 'a2', 'Synthetic section A2', 'UTC'),
    (axel_test.id('sec_b1'), axel_test.id('org_b'), 'b1', 'Synthetic section B1', 'UTC');
  INSERT INTO axel.section_season (section_id, season_id) VALUES
    (axel_test.id('sec_a1'), axel_test.id('season')),
    (axel_test.id('sec_a2'), axel_test.id('season')),
    (axel_test.id('sec_b1'), axel_test.id('season'));
  INSERT INTO axel.account (account_id, kind) VALUES
    (axel_test.id('user_1'), 'human'), (axel_test.id('user_2'), 'human'), (axel_test.id('user_b'), 'human');

  -- Reference data.
  INSERT INTO axel.skater (skater_id, organisation_id, display_label) VALUES
    (axel_test.id('skater_1'), axel_test.id('org_a'), 'Synthetic skater 1'),
    (axel_test.id('skater_2'), axel_test.id('org_a'), 'Synthetic skater 2'),
    (axel_test.id('skater_3'), axel_test.id('org_a'), 'Synthetic skater 3'),
    (axel_test.id('skater_b'), axel_test.id('org_b'), 'Synthetic skater B');
  INSERT INTO axel.skater_section (skater_id, section_id, valid_from, valid_to) VALUES
    (axel_test.id('skater_1'), axel_test.id('sec_a1'), '2031-09-01', NULL);
  INSERT INTO axel.coach (coach_id, organisation_id, display_label) VALUES
    (axel_test.id('coach_1'), axel_test.id('org_a'), 'Synthetic coach 1'),
    (axel_test.id('coach_2'), axel_test.id('org_a'), 'Synthetic coach 2'),
    (axel_test.id('coach_b'), axel_test.id('org_b'), 'Synthetic coach B');
  INSERT INTO axel.coach_section (coach_id, section_id, valid_from, valid_to) VALUES
    (axel_test.id('coach_1'), axel_test.id('sec_a1'), '2031-09-01', NULL);
  INSERT INTO axel.training_group (group_id, section_id, name) VALUES
    (axel_test.id('group_1'), axel_test.id('sec_a1'), 'Synthetic group 1'),
    (axel_test.id('group_2'), axel_test.id('sec_a1'), 'Synthetic group 2'),
    (axel_test.id('group_a2'), axel_test.id('sec_a2'), 'Synthetic group A2'),
    (axel_test.id('group_b'), axel_test.id('sec_b1'), 'Synthetic group B');
  INSERT INTO axel.resource (resource_id, organisation_id, name) VALUES
    (axel_test.id('res_1'), axel_test.id('org_a'), 'Synthetic rink 1'),
    (axel_test.id('res_2'), axel_test.id('org_a'), 'Synthetic rink 2'),
    (axel_test.id('res_b'), axel_test.id('org_b'), 'Synthetic rink B');
  INSERT INTO axel.resource_section (resource_id, section_id, valid_from, valid_to) VALUES
    (axel_test.id('res_1'), axel_test.id('sec_a1'), '2031-09-01', NULL);

  -- Import, archive and source index.
  INSERT INTO axel.source_file (source_file_id, sha256, byte_size, content, media_type)
  SELECT axel_test.id(f.name), encode(sha256(f.content), 'hex'), octet_length(f.content), f.content, 'application/json'
  FROM (VALUES ('file_ext', convert_to('{"synthetic":"extraction"}', 'UTF8')),
               ('file_work', convert_to('{"synthetic":"working"}', 'UTF8'))) AS f(name, content);
  INSERT INTO axel.import_batch (import_batch_id, actor_account_id, mode, purpose, status, tool_version, finished_at) VALUES
    (axel_test.id('batch'), system_account, 'applied', 'initial', 'succeeded', 'test-0', now());
  INSERT INTO axel.import_batch_file (import_batch_id, source_file_id, role, logical_path) VALUES
    (axel_test.id('batch'), axel_test.id('file_ext'), 'planning_extraction', 'synthetic/extraction.json'),
    (axel_test.id('batch'), axel_test.id('file_work'), 'planning_working', 'synthetic/working.json');
  INSERT INTO axel.extraction (extraction_id, section_id, season_id, source_file_id, imported_in_batch_id,
                               extraction_version, canonical_sha256, schema_version) VALUES
    (axel_test.id('extraction'), axel_test.id('sec_a1'), axel_test.id('season'), axel_test.id('file_ext'), axel_test.id('batch'),
     'synthetic-v1', encode(sha256(convert_to('synthetic canonical', 'UTF8')), 'hex'), '1');
  INSERT INTO axel.source_week (source_week_id, extraction_id, week_code, date_start, timezone, day_index_convention, schema_version, position) VALUES
    (axel_test.id('sw10'), axel_test.id('extraction'), 'W10', '2032-03-01', 'UTC', 'monday_0', '1', 0),
    (axel_test.id('sw11'), axel_test.id('extraction'), 'W11', '2032-03-08', 'UTC', 'monday_0', '1', 1);
  INSERT INTO axel.source_block (source_block_id, source_week_id, block_key, position, day, start_min, end_min, resource_id,
                                 is_alternate, uncertain_source, scope_review) VALUES
    (axel_test.id('blk_timed'), axel_test.id('sw10'), 'b1', 0, 0, 600, 720, axel_test.id('res_1'), false, false, NULL),
    (axel_test.id('blk_untimed'), axel_test.id('sw10'), 'b2', 1, 1, NULL, NULL, axel_test.id('res_1'), false, false, NULL),
    (axel_test.id('blk_alt'), axel_test.id('sw10'), 'b3', 2, 2, 600, 660, axel_test.id('res_1'), true, true, '"check"'::jsonb);
  INSERT INTO axel.source_activity (source_activity_id, source_block_id, extraction_id, position, source_key, activity_type,
      source_status, group_reference_unresolved, own_time_state, own_start_min, own_end_min,
      coach_list_state, coach_refs, group_list_state, group_refs, participant_list_state) VALUES
    (axel_test.id('sa_listed'), axel_test.id('blk_timed'), axel_test.id('extraction'), 0, 'k-listed', 'cp',
      NULL, false, 'absent', NULL, NULL, 'listed', '{c-ref-1}', 'listed', '{g-ref-1}', 'listed'),
    (axel_test.id('sa_odd'), axel_test.id('blk_timed'), axel_test.id('extraction'), 1, 'k-odd', 'synthetic-unknown-type',
      'unspecified', false, 'known', 630, 690, 'absent', '{}', 'unknown', '{}', 'none'),
    (axel_test.id('sa_outside'), axel_test.id('blk_timed'), axel_test.id('extraction'), 2, 'k-outside', 'autonomy',
      NULL, false, 'known', 590, 700, 'none', '{}', 'none', '{}', 'absent'),
    (axel_test.id('sa_unknown_own'), axel_test.id('blk_timed'), axel_test.id('extraction'), 3, 'k-unknown-own', 'resurface',
      NULL, false, 'unknown', NULL, NULL, 'none', '{}', 'none', '{}', 'unknown'),
    (axel_test.id('sa_unresolved'), axel_test.id('blk_timed'), axel_test.id('extraction'), 4, 'k-unresolved', 'group_or_off_ice',
      NULL, true, 'absent', NULL, NULL, 'none', '{}', 'listed', '{legacy-group-x}', 'absent'),
    (axel_test.id('sa_untimed'), axel_test.id('blk_untimed'), axel_test.id('extraction'), 0, 'k-untimed', 'cp',
      NULL, false, 'absent', NULL, NULL, 'none', '{}', 'none', '{}', 'absent'),
    (axel_test.id('sa_alt'), axel_test.id('blk_alt'), axel_test.id('extraction'), 0, 'k-alt', 'cp',
      NULL, false, 'absent', NULL, NULL, 'none', '{}', 'none', '{}', 'absent');
  INSERT INTO axel.source_participant (source_activity_id, position, skater_id, status, has_label) VALUES
    (axel_test.id('sa_listed'), 0, axel_test.id('skater_1'), 'confirmed', true),
    (axel_test.id('sa_listed'), 1, NULL, 'free', false);
  INSERT INTO axel.operational_snapshot (source_file_id, import_batch_id, embedded_extraction_id, format_version,
      embedded_equals_reference_file, row_count, draft_count, template_count, purpose) VALUES
    (axel_test.id('file_work'), axel_test.id('batch'), axel_test.id('extraction'), 3, true, 4, 2, 0, 'shadow');

  -- Planning weeks and draft revisions.
  INSERT INTO axel.planning_week (planning_week_id, section_id, season_id, source_week_id, week_code, date_start, iso_week,
                                  week_origin, created_by_account_id) VALUES
    (axel_test.id('pw10'), axel_test.id('sec_a1'), axel_test.id('season'), axel_test.id('sw10'), 'W10', '2032-03-01', 10, 'source', NULL),
    (axel_test.id('pw11'), axel_test.id('sec_a1'), axel_test.id('season'), axel_test.id('sw11'), 'W11', '2032-03-08', 11, 'source', NULL),
    (axel_test.id('pw12'), axel_test.id('sec_a1'), axel_test.id('season'), NULL, 'W12', '2032-03-15', 12, 'planner_draft', axel_test.id('user_1')),
    (axel_test.id('pw13'), axel_test.id('sec_a1'), axel_test.id('season'), NULL, 'W13', '2032-03-22', 13, 'planner_draft', axel_test.id('user_1')),
    (axel_test.id('pw14'), axel_test.id('sec_a1'), axel_test.id('season'), NULL, 'W14', '2032-03-29', 14, 'planner_draft', axel_test.id('user_1'));
  INSERT INTO axel.planning_revision (planning_revision_id, planning_week_id, created_by_account_id, revision_no, state_origin)
  SELECT axel_test.id('rev' || w), axel_test.id('pw' || w), axel_test.id('user_1'), 1, 'migrated_default'
  FROM unnest(ARRAY['10', '11', '12', '13']) AS w;

  -- Activities and their versions.
  INSERT INTO axel.activity (activity_id, section_id, origin_source_activity_id, created_in_revision_id, creation_kind) VALUES
    (axel_test.id('act_listed'), axel_test.id('sec_a1'), axel_test.id('sa_listed'), axel_test.id('rev10'), 'source'),
    (axel_test.id('act_unresolved'), axel_test.id('sec_a1'), axel_test.id('sa_unresolved'), axel_test.id('rev10'), 'source'),
    (axel_test.id('act_move'), axel_test.id('sec_a1'), NULL, axel_test.id('rev10'), 'created'),
    (axel_test.id('act_created'), axel_test.id('sec_a1'), NULL, axel_test.id('rev12'), 'created');
  INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, start_min, end_min,
      coach_list_state, group_list_state, participant_list_state, participant_origin) VALUES
    (axel_test.id('av_listed'), axel_test.id('act_listed'), axel_test.id('rev10'), axel_test.id('pw10'), axel_test.id('res_1'),
      0, 'cp', 'inherited', 'block', 600, 720, 'listed', 'listed', 'listed', 'source'),
    (axel_test.id('av_unresolved'), axel_test.id('act_unresolved'), axel_test.id('rev10'), axel_test.id('pw10'), axel_test.id('res_1'),
      0, 'group_or_off_ice', 'inherited', 'block', 600, 720, 'none', 'listed', 'absent', 'source'),
    (axel_test.id('av_move'), axel_test.id('act_move'), axel_test.id('rev10'), axel_test.id('pw10'), axel_test.id('res_1'),
      3, 'cp', 'individual', 'activity', 480, 540, 'none', 'none', 'none', 'operational'),
    (axel_test.id('av_created'), axel_test.id('act_created'), axel_test.id('rev12'), axel_test.id('pw12'), axel_test.id('res_1'),
      1, 'autonomy', 'inherited', 'unknown', NULL, NULL, 'unknown', 'absent', 'absent', 'none');
  INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES
    (axel_test.id('av_listed'), axel_test.id('coach_1'), 0);
  INSERT INTO axel.activity_group (activity_version_id, position, group_id, unresolved_group_ref) VALUES
    (axel_test.id('av_listed'), 0, axel_test.id('group_1'), NULL),
    (axel_test.id('av_unresolved'), 0, NULL, 'legacy-group-x');
  INSERT INTO axel.activity_participant (activity_version_id, position, skater_id, status) VALUES
    (axel_test.id('av_listed'), 0, axel_test.id('skater_1'), 'confirmed'),
    (axel_test.id('av_listed'), 1, NULL, 'free');

  -- An open workspace.
  INSERT INTO axel.edit_workspace (workspace_id, account_id, section_id, expires_at) VALUES
    (axel_test.id('ws_1'), axel_test.id('user_1'), axel_test.id('sec_a1'), now() + interval '1 day');

  EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
  EXECUTE 'SET CONSTRAINTS ALL DEFERRED';
END
$$;
