-- Activities: identity and origin (I-03, I-09), copy provenance (I-13),
-- versions (I-19, R2, P-PART), the four list states (I-16), assignments
-- (I-17, I-18, I-24, I-65), single placement and cross-week move (I-53, I-09),
-- optimistic row version (I-31), merges and frozen revisions (I-06).
SELECT axel_test.load_fixture();

-- Identity and origin.
SELECT axel_test.refuses('I-03: a source activity names its origin', '23514', 'activity_origin_ck',
  format($$INSERT INTO axel.activity (section_id, creation_kind) VALUES (%L, 'source')$$, axel_test.id('sec_a1')));
SELECT axel_test.refuses('I-03: a created activity has no origin', '23514', 'activity_origin_ck',
  format($$INSERT INTO axel.activity (section_id, origin_source_activity_id, creation_kind) VALUES (%L, %L, 'created')$$,
    axel_test.id('sec_a1'), axel_test.id('sa_odd')));
SELECT axel_test.refuses('I-03: a split part names its parent', '23514', 'activity_split_ck',
  format($$INSERT INTO axel.activity (section_id, creation_kind) VALUES (%L, 'split_part')$$, axel_test.id('sec_a1')));
SELECT axel_test.refuses('I-03: one primary activity per source activity', '23505', 'activity_origin_primary_uk',
  format($$INSERT INTO axel.activity (section_id, origin_source_activity_id, creation_kind) VALUES (%L, %L, 'source')$$,
    axel_test.id('sec_a1'), axel_test.id('sa_listed')));
SELECT axel_test.refuses('I-03: a split part keeps its parent''s origin', '23514', 'I-03',
  format($$INSERT INTO axel.activity (section_id, origin_source_activity_id, split_from_activity_id, creation_kind) VALUES (%L, %L, %L, 'split_part')$$,
    axel_test.id('sec_a1'), axel_test.id('sa_odd'), axel_test.id('act_listed')));
SELECT axel_test.accepts('I-03: split part sharing the origin of its parent',
  format($$INSERT INTO axel.activity (section_id, origin_source_activity_id, split_from_activity_id, creation_kind) VALUES (%L, %L, %L, 'split_part')$$,
    axel_test.id('sec_a1'), axel_test.id('sa_listed'), axel_test.id('act_listed')));
SELECT axel_test.refuses('I-24: origin of another section', '23514', 'I-24',
  format($$INSERT INTO axel.activity (section_id, origin_source_activity_id, creation_kind) VALUES (%L, %L, 'source')$$,
    axel_test.id('sec_a2'), axel_test.id('sa_odd')));
SELECT axel_test.refuses('I-24: creating revision of another section', '23514', 'I-24',
  format($$INSERT INTO axel.activity (section_id, created_in_revision_id, creation_kind) VALUES (%L, %L, 'created')$$,
    axel_test.id('sec_a2'), axel_test.id('rev10')));
SELECT axel_test.refuses('I-09: activity identity is immutable', '55000', 'I-09',
  $$UPDATE axel.activity SET creation_kind = 'duplicated' WHERE activity_id = axel_test.id('act_move')$$);
SELECT axel_test.refuses('I-09: activities are never deleted', '55000', 'I-09',
  $$DELETE FROM axel.activity WHERE activity_id = axel_test.id('act_move')$$);

-- Copy provenance (I-13).
SELECT axel_test.refuses('I-13: a week copy carries its provenance', '23514', 'I-13',
  format($$INSERT INTO axel.activity (section_id, creation_kind) VALUES (%L, 'week_copy')$$, axel_test.id('sec_a1')));
SELECT axel_test.accepts('I-13: week copy with provenance',
  format($$INSERT INTO axel.activity (activity_id, section_id, created_in_revision_id, creation_kind)
    VALUES ('00000000-0000-4000-8000-000000000501', %L, %L, 'week_copy')$$, axel_test.id('sec_a1'), axel_test.id('rev11')),
  format($$INSERT INTO axel.activity_copy_provenance (activity_id, copied_from_activity_id, copied_from_week_id, source_activity_id,
      time_source, start_min, end_min, source_key)
    VALUES ('00000000-0000-4000-8000-000000000501', %L, %L, %L, 'block', 600, 720, 'k-unresolved')$$,
    axel_test.id('act_unresolved'), axel_test.id('pw10'), axel_test.id('sa_unresolved')));
SELECT axel_test.refuses('I-13: a created activity has no provenance', '23514', 'I-13',
  format($$INSERT INTO axel.activity_copy_provenance (activity_id, copied_from_activity_id, copied_from_week_id, time_source)
    VALUES (%L, %L, %L, 'unknown')$$, axel_test.id('act_move'), axel_test.id('act_listed'), axel_test.id('pw10')));
SELECT axel_test.refuses('I-13: a template copy names its template', '23514', 'I-13',
  format($$INSERT INTO axel.activity (activity_id, section_id, creation_kind) VALUES ('00000000-0000-4000-8000-000000000502', %L, 'template_copy')$$,
    axel_test.id('sec_a1')),
  format($$INSERT INTO axel.activity_copy_provenance (activity_id, copied_from_activity_id, copied_from_week_id, time_source)
    VALUES ('00000000-0000-4000-8000-000000000502', %L, %L, 'unknown')$$, axel_test.id('act_listed'), axel_test.id('pw10')));
SELECT axel_test.refuses('I-13: a week copy names no template', '23514', 'I-13',
  format($$INSERT INTO axel.activity (activity_id, section_id, creation_kind) VALUES ('00000000-0000-4000-8000-000000000503', %L, 'week_copy')$$,
    axel_test.id('sec_a1')),
  format($$INSERT INTO axel.activity_copy_provenance (activity_id, copied_from_activity_id, copied_from_week_id, time_source,
      template_legacy_id, template_name)
    VALUES ('00000000-0000-4000-8000-000000000503', %L, %L, 'unknown', gen_random_uuid(), 'Synthetic template')$$,
    axel_test.id('act_listed'), axel_test.id('pw10')));
SELECT axel_test.accepts('I-13: template copy of a template known by its legacy identity',
  format($$INSERT INTO axel.activity (activity_id, section_id, creation_kind) VALUES ('00000000-0000-4000-8000-000000000504', %L, 'template_copy')$$,
    axel_test.id('sec_a1')),
  format($$INSERT INTO axel.activity_copy_provenance (activity_id, copied_from_activity_id, copied_from_week_id, time_source,
      template_legacy_id, template_name)
    VALUES ('00000000-0000-4000-8000-000000000504', %L, %L, 'unknown', gen_random_uuid(), 'Synthetic template')$$,
    axel_test.id('act_listed'), axel_test.id('pw10')));
SELECT axel_test.refuses('I-13: copied time is unknown or an interval', '23514', 'activity_copy_provenance_time_ck',
  format($$INSERT INTO axel.activity (activity_id, section_id, creation_kind) VALUES ('00000000-0000-4000-8000-000000000505', %L, 'week_copy')$$,
    axel_test.id('sec_a1')),
  format($$INSERT INTO axel.activity_copy_provenance (activity_id, copied_from_activity_id, copied_from_week_id, time_source, start_min, end_min)
    VALUES ('00000000-0000-4000-8000-000000000505', %L, %L, 'unknown', 600, 660)$$, axel_test.id('act_listed'), axel_test.id('pw10')));
SELECT axel_test.refuses('I-13: provenance is immutable', '55000', 'I-13',
  $$UPDATE axel.activity_copy_provenance SET source_key = 'changed' WHERE activity_id = '00000000-0000-4000-8000-000000000501'$$);
SELECT axel_test.refuses('I-13: provenance is never deleted', '55000', 'I-13',
  $$DELETE FROM axel.activity_copy_provenance WHERE activity_id = '00000000-0000-4000-8000-000000000501'$$);

-- Version content (I-19, R2).
SELECT axel_test.refuses('I-19: unknown time has no interval', '23514', 'activity_version_time_ck',
  $$UPDATE axel.activity_version SET start_min = 600, end_min = 660, row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_created')$$);
SELECT axel_test.refuses('I-19: individual time is the activity''s own', '23514', 'activity_version_individual_ck',
  $$UPDATE axel.activity_version SET time_source = 'block', row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$);
SELECT axel_test.refuses('I-19: interval within the day', '23514', 'activity_version_time_ck',
  $$UPDATE axel.activity_version SET end_min = 1441, row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$);
SELECT axel_test.refuses('R2: comment of 2001 characters', '23514', 'activity_version_comment_ck',
  $$UPDATE axel.activity_version SET comment = repeat('x', 2001), row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$);
SELECT axel_test.accepts('R2: comment of 1000 astral characters (2000 UTF-16 units)',
  $$UPDATE axel.activity_version SET comment = repeat(chr(66560), 1000), row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$);
SELECT axel_test.refuses('R2: one more UTF-16 unit is refused', '23514', 'activity_version_comment_ck',
  $$UPDATE axel.activity_version SET comment = repeat(chr(66560), 1000) || 'x', row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$);
SELECT axel_test.accepts('R2: comment emptied',
  $$UPDATE axel.activity_version SET comment = '', row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$);

-- Participant origin and list state (P-PART).
SELECT axel_test.refuses(format('P-PART: %s participants cannot be %s', origin, state), '23514', 'activity_version_participant_origin_ck',
  format($$UPDATE axel.activity_version SET participant_origin = %L, participant_list_state = %L, row_version = row_version + 1
    WHERE activity_version_id = %L$$, origin, state, axel_test.id('av_move')))
FROM (VALUES ('operational', 'absent'), ('operational', 'unknown'), ('copied', 'none'), ('copied', 'unknown'),
             ('none', 'none'), ('none', 'unknown')) AS v(origin, state);
SELECT axel_test.accepts('P-PART: source participants may be unknown',
  $$UPDATE axel.activity_version SET participant_origin = 'source', participant_list_state = 'unknown', row_version = row_version + 1
    WHERE activity_version_id = axel_test.id('av_created')$$);
SELECT axel_test.accepts('P-PART: copied participants may be absent',
  $$UPDATE axel.activity_version SET participant_origin = 'copied', participant_list_state = 'absent', row_version = row_version + 1
    WHERE activity_version_id = axel_test.id('av_created')$$);

-- The four list states (I-16), checked at commit.
SELECT axel_test.refuses('I-16: listed coaches need rows', '23514', 'I-16',
  $$UPDATE axel.activity_version SET coach_list_state = 'listed', row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$);
SELECT axel_test.refuses('I-16: coach state ' || state || ' has no rows', '23514', 'I-16',
  format($$UPDATE axel.activity_version SET coach_list_state = %L, row_version = row_version + 1 WHERE activity_version_id = %L$$, state, axel_test.id('av_move')),
  format($$INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES (%L, %L, 0)$$, axel_test.id('av_move'), axel_test.id('coach_1')))
FROM unnest(ARRAY['none', 'unknown', 'absent']) AS state;
SELECT axel_test.accepts('I-16: listed coaches with a row',
  $$UPDATE axel.activity_version SET coach_list_state = 'listed', row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$,
  format($$INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES (%L, %L, 0)$$, axel_test.id('av_move'), axel_test.id('coach_1')));
SELECT axel_test.refuses('I-16: the last coach of a listed state cannot go', '23514', 'I-16',
  $$DELETE FROM axel.activity_coach WHERE activity_version_id = axel_test.id('av_move')$$);
SELECT axel_test.refuses('I-16: listed groups need rows', '23514', 'I-16',
  $$UPDATE axel.activity_version SET group_list_state = 'listed', row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$);
SELECT axel_test.refuses('I-16: listed participants need rows', '23514', 'I-16',
  $$UPDATE axel.activity_version SET participant_list_state = 'listed', row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$);
SELECT axel_test.accepts('I-16: listed participants with a row',
  $$UPDATE axel.activity_version SET participant_list_state = 'listed', row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$,
  format($$INSERT INTO axel.activity_participant (activity_version_id, position, skater_id, status) VALUES (%L, 0, %L, 'confirmed')$$,
    axel_test.id('av_move'), axel_test.id('skater_2')));
SELECT axel_test.refuses('I-16: list state is one of four', '23514', 'activity_version_list_states_ck',
  $$UPDATE axel.activity_version SET group_list_state = 'partial', row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$);

-- Assignment rows.
SELECT axel_test.refuses('assignments: a coach once per version', '23505', 'activity_coach_pk',
  format($$INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES (%L, %L, 1)$$, axel_test.id('av_move'), axel_test.id('coach_1')));
SELECT axel_test.refuses('assignments: one coach per position', '23505', 'activity_coach_position_uk',
  format($$INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES (%L, %L, 0)$$, axel_test.id('av_move'), axel_test.id('coach_2')));
SELECT axel_test.refuses('I-18: a skater once per version', '23505', 'activity_participant_skater_uk',
  format($$INSERT INTO axel.activity_participant (activity_version_id, position, skater_id, status) VALUES (%L, 1, %L, 'confirmed')$$,
    axel_test.id('av_move'), axel_test.id('skater_2')));
SELECT axel_test.refuses('I-17: participant status is not blank', '23514', 'activity_participant_status_ck',
  format($$INSERT INTO axel.activity_participant (activity_version_id, position, status) VALUES (%L, 1, ' ')$$, axel_test.id('av_move')));
SELECT axel_test.accepts('I-17: open status vocabulary and unassigned slot',
  format($$INSERT INTO axel.activity_participant (activity_version_id, position, status) VALUES (%L, 1, 'synthetic-status')$$, axel_test.id('av_move')));
-- The guard refuses first (I-65); the check constraint would refuse otherwise.
SELECT axel_test.refuses('I-65: a group row is a group or a reference', '23514', NULL,
  format($$INSERT INTO axel.activity_group (activity_version_id, position) VALUES (%L, 5)$$, axel_test.id('av_listed')));
SELECT axel_test.refuses('I-24: coach of another organisation', '23514', 'I-24',
  format($$INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES (%L, %L, 5)$$, axel_test.id('av_listed'), axel_test.id('coach_b')));
SELECT axel_test.refuses('I-24: group of another section', '23514', 'I-24',
  format($$INSERT INTO axel.activity_group (activity_version_id, position, group_id) VALUES (%L, 5, %L)$$, axel_test.id('av_listed'), axel_test.id('group_a2')));
SELECT axel_test.refuses('I-24: skater of another organisation', '23514', 'I-24',
  format($$INSERT INTO axel.activity_participant (activity_version_id, position, skater_id, status) VALUES (%L, 5, %L, 'confirmed')$$,
    axel_test.id('av_listed'), axel_test.id('skater_b')));
SELECT axel_test.refuses('I-24: resource of another organisation', '23514', 'I-24',
  format($$UPDATE axel.activity_version SET resource_id = %L, row_version = row_version + 1 WHERE activity_version_id = %L$$,
    axel_test.id('res_b'), axel_test.id('av_listed')));
SELECT axel_test.refuses('I-65: no unresolved reference without a reference source activity', '23514', 'I-65',
  format($$INSERT INTO axel.activity_group (activity_version_id, position, unresolved_group_ref) VALUES (%L, 0, 'legacy-group-x')$$,
    axel_test.id('av_created')));
SELECT axel_test.refuses('I-65: only references the source activity lists', '23514', 'I-65',
  format($$INSERT INTO axel.activity_group (activity_version_id, position, unresolved_group_ref) VALUES (%L, 1, 'other-ref')$$,
    axel_test.id('av_unresolved')));
SELECT axel_test.accepts('I-65: a week copy keeps the reference of its source activity',
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, start_min, end_min, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000511', '00000000-0000-4000-8000-000000000501', %L, %L, %L,
      0, 'group_or_off_ice', 'inherited', 'block', 600, 720, 'none', 'listed', 'absent', 'copied')$$,
    axel_test.id('rev11'), axel_test.id('pw11'), axel_test.id('res_1')),
  $$INSERT INTO axel.activity_group (activity_version_id, position, unresolved_group_ref)
    VALUES ('00000000-0000-4000-8000-000000000511', 0, 'legacy-group-x')$$);
SELECT axel_test.refuses('I-54: a version''s week is its revision''s week', '23503', 'activity_version_revision_fk',
  format($$INSERT INTO axel.activity_version (activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000504', %L, %L, %L, 0, 'cp', 'inherited', 'unknown', 'none', 'none', 'absent', 'none')$$,
    axel_test.id('rev11'), axel_test.id('pw12'), axel_test.id('res_1')));

-- Single placement and cross-week move (I-53, I-09).
SELECT axel_test.refuses('I-53: an activity is placed in one week', '23514', 'I-53',
  format($$INSERT INTO axel.activity_version (activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, start_min, end_min, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES (%L, %L, %L, %L, 3, 'cp', 'individual', 'activity', 480, 540, 'none', 'none', 'none', 'operational')$$,
    axel_test.id('act_move'), axel_test.id('rev11'), axel_test.id('pw11'), axel_test.id('res_1')));
SELECT axel_test.accepts('I-53: cross-week move deletes and inserts in one transaction',
  $$DELETE FROM axel.activity_version WHERE activity_version_id = axel_test.id('av_move')$$,
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, start_min, end_min, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000512', %L, %L, %L, %L, 3, 'cp', 'individual', 'activity', 480, 540, 'listed', 'none', 'none', 'operational')$$,
    axel_test.id('act_move'), axel_test.id('rev11'), axel_test.id('pw11'), axel_test.id('res_1')),
  format($$INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES ('00000000-0000-4000-8000-000000000512', %L, 0)$$,
    axel_test.id('coach_1')));
SELECT axel_test.eq('I-53: the moved activity has one place, in week 11',
  (SELECT string_agg(w.week_code, ',') FROM axel.activity_version v JOIN axel.planning_week w ON w.planning_week_id = v.planning_week_id
   WHERE v.activity_id = axel_test.id('act_move') AND v.planning_revision_id = axel.working_head_revision(v.planning_week_id)),
  'W11');
SELECT axel_test.eq('I-53: the old version and its assignments are gone',
  (SELECT count(*)::int FROM axel.activity_coach WHERE activity_version_id = axel_test.id('av_move'))
  + (SELECT count(*)::int FROM axel.activity_participant WHERE activity_version_id = axel_test.id('av_move')), 0);
SELECT axel_test.refuses('I-09: a version is deleted only by a move', '23514', 'I-09',
  $$DELETE FROM axel.activity_version WHERE activity_version_id = axel_test.id('av_created')$$);
SELECT axel_test.refuses('I-53: a version does not change week or revision', '55000', 'I-53',
  format($$UPDATE axel.activity_version SET planning_revision_id = %L, planning_week_id = %L, row_version = row_version + 1
    WHERE activity_version_id = %L$$, axel_test.id('rev11'), axel_test.id('pw11'), axel_test.id('av_listed')));

-- Optimistic row version (I-31).
SELECT axel_test.refuses('I-31: an update increments row_version', '55000', 'I-31',
  $$UPDATE axel.activity_version SET day = 4 WHERE activity_version_id = axel_test.id('av_listed')$$);
SELECT axel_test.refuses('I-31: by one', '55000', 'I-31',
  $$UPDATE axel.activity_version SET day = 4, row_version = row_version + 2 WHERE activity_version_id = axel_test.id('av_listed')$$);
WITH stale AS (
  UPDATE axel.activity_version SET day = 4, row_version = row_version + 1
  WHERE activity_version_id = axel_test.id('av_listed') AND row_version = 7
  RETURNING 1)
SELECT axel_test.eq('I-31: a stale conditional update changes nothing', count(*)::int, 0) FROM stale;

-- Merges (I-09, I-10).
SELECT axel_test.refuses('I-09: a replaced version is not cancelled', '23514', 'activity_version_replaced_ck',
  format($$UPDATE axel.activity_version SET is_cancelled = true, replaced_by_activity_id = %L, row_version = row_version + 1
    WHERE activity_version_id = %L$$, axel_test.id('act_listed'), axel_test.id('av_created')));
SELECT axel_test.refuses('I-09: a version does not replace its own activity', '23514', 'activity_version_replaced_ck',
  format($$UPDATE axel.activity_version SET replaced_by_activity_id = %L, row_version = row_version + 1
    WHERE activity_version_id = %L$$, axel_test.id('act_created'), axel_test.id('av_created')));
SELECT axel_test.accepts('I-09: merge into another activity',
  format($$UPDATE axel.activity_version SET replaced_by_activity_id = %L, row_version = row_version + 1
    WHERE activity_version_id = %L$$, axel_test.id('act_listed'), axel_test.id('av_created')));
SELECT axel_test.refuses('I-09: a replaced version is frozen', '55000', 'I-09',
  $$UPDATE axel.activity_version SET day = 2, row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_created')$$);

-- Frozen revisions (I-06).
SELECT axel_test.accepts('I-06: setup, an activity in week 13',
  format($$INSERT INTO axel.activity (activity_id, section_id, created_in_revision_id, creation_kind)
    VALUES ('00000000-0000-4000-8000-000000000521', %L, %L, 'created')$$, axel_test.id('sec_a1'), axel_test.id('rev13')),
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000522', '00000000-0000-4000-8000-000000000521', %L, %L, %L, 0, 'cp', 'inherited', 'unknown',
      'none', 'none', 'absent', 'none')$$, axel_test.id('rev13'), axel_test.id('pw13'), axel_test.id('res_1')),
  $$UPDATE axel.planning_revision SET state = 'validated' WHERE planning_revision_id = axel_test.id('rev13')$$);
SELECT axel_test.refuses('I-06: versions of a validated revision do not change', '55000', 'I-06',
  $$UPDATE axel.activity_version SET day = 1, row_version = row_version + 1 WHERE activity_version_id = '00000000-0000-4000-8000-000000000522'$$);
SELECT axel_test.refuses('I-06: nor are they deleted', '55000', 'I-06',
  $$DELETE FROM axel.activity_version WHERE activity_version_id = '00000000-0000-4000-8000-000000000522'$$);
SELECT axel_test.refuses('I-06: nor added', '55000', 'I-06',
  format($$INSERT INTO axel.activity_version (activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000504', %L, %L, %L, 0, 'cp', 'inherited', 'unknown', 'none', 'none', 'absent', 'none')$$,
    axel_test.id('rev13'), axel_test.id('pw13'), axel_test.id('res_1')));
SELECT axel_test.refuses('I-06: nor their assignments', '55000', 'I-06',
  format($$INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES ('00000000-0000-4000-8000-000000000522', %L, 0)$$,
    axel_test.id('coach_1')));

-- Lifecycle of a draft version (I-09, review finding RC-SQL-04), in week 14.
-- 611 is retained, 612 is merged into it, 613 is a split part of 611.
SELECT axel_test.accepts('I-09: setup, two activities with assignments in week 14',
  format($$INSERT INTO axel.planning_revision (planning_revision_id, planning_week_id, created_by_account_id, revision_no, state_origin)
    VALUES ('00000000-0000-4000-8000-000000000601', %L, %L, 1, 'command')$$, axel_test.id('pw14'), axel_test.id('user_1')),
  format($$INSERT INTO axel.activity (activity_id, section_id, creation_kind) VALUES
    ('00000000-0000-4000-8000-000000000611', %1$L, 'created'), ('00000000-0000-4000-8000-000000000612', %1$L, 'created')$$, axel_test.id('sec_a1')),
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000621', '00000000-0000-4000-8000-000000000611', %L, %L, %L, 0, 'cp', 'inherited', 'unknown', 'none', 'none', 'none', 'operational')$$,
    '00000000-0000-4000-8000-000000000601', axel_test.id('pw14'), axel_test.id('res_1')),
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000622', '00000000-0000-4000-8000-000000000612', %L, %L, %L, 0, 'cp', 'inherited', 'unknown', 'listed', 'listed', 'listed', 'operational')$$,
    '00000000-0000-4000-8000-000000000601', axel_test.id('pw14'), axel_test.id('res_1')),
  format($$INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES ('00000000-0000-4000-8000-000000000622', %L, 0)$$, axel_test.id('coach_1')),
  format($$INSERT INTO axel.activity_group (activity_version_id, position, group_id) VALUES ('00000000-0000-4000-8000-000000000622', 0, %L)$$, axel_test.id('group_1')),
  format($$INSERT INTO axel.activity_participant (activity_version_id, position, skater_id, status) VALUES ('00000000-0000-4000-8000-000000000622', 0, %L, 'listed')$$,
    axel_test.id('skater_1')));
SELECT axel_test.refuses('I-09: delete and insert again in the same draft is not a move', '23514', 'in the same draft',
  $$DELETE FROM axel.activity_version WHERE activity_version_id = '00000000-0000-4000-8000-000000000621'$$,
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000623', '00000000-0000-4000-8000-000000000611', %L, %L, %L, 2, 'cp', 'inherited', 'unknown', 'none', 'none', 'none', 'operational')$$,
    '00000000-0000-4000-8000-000000000601', axel_test.id('pw14'), axel_test.id('res_1')));
SELECT axel_test.refuses('I-09: nor is a move that ends in the draft it started from', '23514', 'in the same draft',
  $$DELETE FROM axel.activity_version WHERE activity_version_id = '00000000-0000-4000-8000-000000000621'$$,
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000624', '00000000-0000-4000-8000-000000000611', %L, %L, %L, 0, 'cp', 'inherited', 'unknown', 'none', 'none', 'none', 'operational')$$,
    axel_test.id('rev11'), axel_test.id('pw11'), axel_test.id('res_1')),
  $$DELETE FROM axel.activity_version WHERE activity_version_id = '00000000-0000-4000-8000-000000000624'$$,
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000623', '00000000-0000-4000-8000-000000000611', %L, %L, %L, 2, 'cp', 'inherited', 'unknown', 'none', 'none', 'none', 'operational')$$,
    '00000000-0000-4000-8000-000000000601', axel_test.id('pw14'), axel_test.id('res_1')));
SELECT axel_test.accepts('I-09: its net effect is an update of the version',
  $$UPDATE axel.activity_version SET day = 2, row_version = row_version + 1 WHERE activity_version_id = '00000000-0000-4000-8000-000000000621'$$);
-- Firing the deferred checks in between stands for the commit of the first move.
SELECT axel_test.accepts('I-53: a move to another week, then back in a later save',
  $$DELETE FROM axel.activity_version WHERE activity_version_id = '00000000-0000-4000-8000-000000000621'$$,
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000624', '00000000-0000-4000-8000-000000000611', %L, %L, %L, 0, 'cp', 'inherited', 'unknown', 'none', 'none', 'none', 'operational')$$,
    axel_test.id('rev11'), axel_test.id('pw11'), axel_test.id('res_1')),
  $$SET CONSTRAINTS ALL IMMEDIATE$$, $$SET CONSTRAINTS ALL DEFERRED$$,
  $$DELETE FROM axel.activity_version WHERE activity_version_id = '00000000-0000-4000-8000-000000000624'$$,
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000621', '00000000-0000-4000-8000-000000000611', %L, %L, %L, 0, 'cp', 'inherited', 'unknown', 'none', 'none', 'none', 'operational')$$,
    '00000000-0000-4000-8000-000000000601', axel_test.id('pw14'), axel_test.id('res_1')));
SELECT axel_test.accepts('I-03: split, the part is a new activity of the same draft',
  $$UPDATE axel.activity_version SET comment = 'Synthetic first part', row_version = row_version + 1 WHERE activity_version_id = '00000000-0000-4000-8000-000000000621'$$,
  format($$INSERT INTO axel.activity (activity_id, section_id, split_from_activity_id, creation_kind)
    VALUES ('00000000-0000-4000-8000-000000000613', %L, '00000000-0000-4000-8000-000000000611', 'split_part')$$, axel_test.id('sec_a1')),
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000625', '00000000-0000-4000-8000-000000000613', %L, %L, %L, 0, 'cp', 'inherited', 'unknown', 'none', 'none', 'none', 'operational')$$,
    '00000000-0000-4000-8000-000000000601', axel_test.id('pw14'), axel_test.id('res_1')));
SELECT axel_test.accepts('I-09: merge of an activity with assignments',
  $$UPDATE axel.activity_version SET replaced_by_activity_id = '00000000-0000-4000-8000-000000000611', row_version = row_version + 1
    WHERE activity_version_id = '00000000-0000-4000-8000-000000000622'$$);
SELECT axel_test.refuses('I-09: a replaced version is not deleted', '55000', 'I-09: a replaced version is frozen',
  $$DELETE FROM axel.activity_version WHERE activity_version_id = '00000000-0000-4000-8000-000000000622'$$);
SELECT axel_test.refuses('I-09: nor deleted and created again without its replacement', '55000', 'I-09: a replaced version is frozen',
  $$DELETE FROM axel.activity_version WHERE activity_version_id = '00000000-0000-4000-8000-000000000622'$$,
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000626', '00000000-0000-4000-8000-000000000612', %L, %L, %L, 0, 'cp', 'inherited', 'unknown', 'none', 'none', 'none', 'operational')$$,
    '00000000-0000-4000-8000-000000000601', axel_test.id('pw14'), axel_test.id('res_1')));
SELECT axel_test.refuses('I-09: nor moved to another week', '55000', 'I-09: a replaced version is frozen',
  $$DELETE FROM axel.activity_version WHERE activity_version_id = '00000000-0000-4000-8000-000000000622'$$,
  format($$INSERT INTO axel.activity_version (activity_version_id, activity_id, planning_revision_id, planning_week_id, resource_id,
      day, activity_type, time_mode, time_source, coach_list_state, group_list_state, participant_list_state, participant_origin)
    VALUES ('00000000-0000-4000-8000-000000000626', '00000000-0000-4000-8000-000000000612', %L, %L, %L, 0, 'cp', 'inherited', 'unknown', 'none', 'none', 'none', 'operational')$$,
    axel_test.id('rev11'), axel_test.id('pw11'), axel_test.id('res_1')));
SELECT axel_test.refuses('I-09: a replaced version keeps its assignments: ' || label, '55000', 'I-09: assignments of a replaced version',
  statement)
FROM (VALUES
  ('coach added', format($$INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES ('00000000-0000-4000-8000-000000000622', %L, 1)$$, axel_test.id('coach_2'))),
  ('coach changed', $$UPDATE axel.activity_coach SET position = 1 WHERE activity_version_id = '00000000-0000-4000-8000-000000000622'$$),
  ('coach removed', $$DELETE FROM axel.activity_coach WHERE activity_version_id = '00000000-0000-4000-8000-000000000622'$$),
  ('group added', format($$INSERT INTO axel.activity_group (activity_version_id, position, group_id) VALUES ('00000000-0000-4000-8000-000000000622', 1, %L)$$, axel_test.id('group_2'))),
  ('group changed', $$UPDATE axel.activity_group SET position = 1 WHERE activity_version_id = '00000000-0000-4000-8000-000000000622'$$),
  ('group removed', $$DELETE FROM axel.activity_group WHERE activity_version_id = '00000000-0000-4000-8000-000000000622'$$),
  ('participant added', $$INSERT INTO axel.activity_participant (activity_version_id, position, status) VALUES ('00000000-0000-4000-8000-000000000622', 1, 'free')$$),
  ('participant changed', $$UPDATE axel.activity_participant SET status = 'free' WHERE activity_version_id = '00000000-0000-4000-8000-000000000622'$$),
  ('participant removed', $$DELETE FROM axel.activity_participant WHERE activity_version_id = '00000000-0000-4000-8000-000000000622'$$)) AS c(label, statement);

-- A new revision copies every version, replaced ones included (D-COPY): rows and
-- assignments first, then the replacement.
SELECT axel_test.accepts('D-COPY: a new revision copies a replaced version and its assignments',
  $$UPDATE axel.planning_revision SET state = 'validated' WHERE planning_revision_id = '00000000-0000-4000-8000-000000000601'$$,
  format($$INSERT INTO axel.planning_revision (planning_revision_id, planning_week_id, based_on_revision_id, created_by_account_id, revision_no, state_origin, reason)
    VALUES ('00000000-0000-4000-8000-000000000602', %L, '00000000-0000-4000-8000-000000000601', %L, 2, 'command', 'synthetic reason')$$,
    axel_test.id('pw14'), axel_test.id('user_1')),
  $$INSERT INTO axel.activity_version (activity_id, planning_revision_id, planning_week_id, resource_id, day, activity_type, time_mode, time_source,
      start_min, end_min, comment, is_cancelled, coach_list_state, group_list_state, participant_list_state, participant_origin)
    SELECT activity_id, '00000000-0000-4000-8000-000000000602', planning_week_id, resource_id, day, activity_type, time_mode, time_source,
      start_min, end_min, comment, is_cancelled, coach_list_state, group_list_state, participant_list_state, participant_origin
    FROM axel.activity_version WHERE planning_revision_id = '00000000-0000-4000-8000-000000000601'$$,
  $$INSERT INTO axel.activity_coach (activity_version_id, coach_id, position)
    SELECT n.activity_version_id, x.coach_id, x.position
    FROM axel.activity_coach x JOIN axel.activity_version o ON o.activity_version_id = x.activity_version_id
    JOIN axel.activity_version n ON n.activity_id = o.activity_id AND n.planning_revision_id = '00000000-0000-4000-8000-000000000602'
    WHERE o.planning_revision_id = '00000000-0000-4000-8000-000000000601'$$,
  $$INSERT INTO axel.activity_group (activity_version_id, position, group_id, unresolved_group_ref)
    SELECT n.activity_version_id, x.position, x.group_id, x.unresolved_group_ref
    FROM axel.activity_group x JOIN axel.activity_version o ON o.activity_version_id = x.activity_version_id
    JOIN axel.activity_version n ON n.activity_id = o.activity_id AND n.planning_revision_id = '00000000-0000-4000-8000-000000000602'
    WHERE o.planning_revision_id = '00000000-0000-4000-8000-000000000601'$$,
  $$INSERT INTO axel.activity_participant (activity_version_id, position, skater_id, status)
    SELECT n.activity_version_id, x.position, x.skater_id, x.status
    FROM axel.activity_participant x JOIN axel.activity_version o ON o.activity_version_id = x.activity_version_id
    JOIN axel.activity_version n ON n.activity_id = o.activity_id AND n.planning_revision_id = '00000000-0000-4000-8000-000000000602'
    WHERE o.planning_revision_id = '00000000-0000-4000-8000-000000000601'$$,
  $$UPDATE axel.activity_version n SET replaced_by_activity_id = o.replaced_by_activity_id, row_version = n.row_version + 1
    FROM axel.activity_version o
    WHERE o.planning_revision_id = '00000000-0000-4000-8000-000000000601' AND o.replaced_by_activity_id IS NOT NULL
      AND n.planning_revision_id = '00000000-0000-4000-8000-000000000602' AND n.activity_id = o.activity_id$$);
SELECT axel_test.eq('D-COPY: versions, replaced versions and assignments of the copy',
  (SELECT format('%s %s %s %s %s', count(*), count(v.replaced_by_activity_id),
     (SELECT count(*) FROM axel.activity_coach c JOIN axel.activity_version x USING (activity_version_id) WHERE x.planning_revision_id = '00000000-0000-4000-8000-000000000602'),
     (SELECT count(*) FROM axel.activity_group g JOIN axel.activity_version x USING (activity_version_id) WHERE x.planning_revision_id = '00000000-0000-4000-8000-000000000602'),
     (SELECT count(*) FROM axel.activity_participant p JOIN axel.activity_version x USING (activity_version_id) WHERE x.planning_revision_id = '00000000-0000-4000-8000-000000000602'))
   FROM axel.activity_version v WHERE v.planning_revision_id = '00000000-0000-4000-8000-000000000602'),
  '3 1 1 1 1');
SELECT axel_test.refuses('I-09: the copied replaced version is frozen too', '55000', 'I-09: assignments of a replaced version',
  $$DELETE FROM axel.activity_coach c USING axel.activity_version v
    WHERE v.activity_version_id = c.activity_version_id AND v.planning_revision_id = '00000000-0000-4000-8000-000000000602' AND v.replaced_by_activity_id IS NOT NULL$$);
