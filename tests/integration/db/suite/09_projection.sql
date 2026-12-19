-- Week projection (model section 12): the working head of each week,
-- operational values only (RC-03), no display label (I-28), the Draft tag (I-68),
-- replaced versions hidden and cancelled ones kept (I-10).
SELECT axel_test.load_fixture();

SELECT axel_test.eq('projection: week 10 rows in creation order',
  (SELECT array_agg(f.name ORDER BY p.creation_seq) FROM axel.week_projection p JOIN axel_test.fixture_id f ON f.id = p.activity_version_id
   WHERE p.planning_week_id = axel_test.id('pw10')),
  ARRAY['av_listed', 'av_unresolved', 'av_move']);
SELECT axel_test.eq('I-68: source week has no Draft tag',
  (SELECT bool_or(draft_tag) FROM axel.week_projection WHERE planning_week_id = axel_test.id('pw10')), false);
SELECT axel_test.eq('I-68: planner draft week has the Draft tag',
  (SELECT bool_and(draft_tag) FROM axel.week_projection WHERE planning_week_id = axel_test.id('pw12')), true);
SELECT axel_test.eq('projection: ordered coach identifiers',
  (SELECT coach_ids FROM axel.week_projection WHERE activity_version_id = axel_test.id('av_listed')), ARRAY[axel_test.id('coach_1')]);
SELECT axel_test.eq('projection: participants in order, unassigned slot kept',
  (SELECT participants FROM axel.week_projection WHERE activity_version_id = axel_test.id('av_listed')),
  jsonb_build_array(jsonb_build_object('skater_id', axel_test.id('skater_1'), 'status', 'confirmed'),
                    jsonb_build_object('skater_id', NULL, 'status', 'free')));
SELECT axel_test.eq('projection: tolerated group reference',
  (SELECT groups FROM axel.week_projection WHERE activity_version_id = axel_test.id('av_unresolved')),
  jsonb_build_array(jsonb_build_object('group_id', NULL, 'unresolved_group_ref', 'legacy-group-x')));
SELECT axel_test.eq('projection: empty lists are empty, not null',
  (SELECT format('%s %s %s', coach_ids, groups, participants) FROM axel.week_projection WHERE activity_version_id = axel_test.id('av_created')),
  '{} [] []');
SELECT axel_test.eq('projection: unknown time stays unknown',
  (SELECT format('%s|%s|%s', time_source, start_min, end_min) FROM axel.week_projection WHERE activity_version_id = axel_test.id('av_created')),
  'unknown||');
SELECT axel_test.eq('I-28: no label or name column',
  (SELECT count(*)::int FROM information_schema.columns
   WHERE table_schema = 'axel' AND table_name = 'week_projection' AND column_name ~ '(label|name)'), 0);
SELECT axel_test.eq('projection: a week without revision has no row',
  (SELECT count(*)::int FROM axel.week_projection WHERE planning_week_id = axel_test.id('pw14')), 0);

SELECT axel_test.accepts('I-10: cancel one version, merge another',
  $$UPDATE axel.activity_version SET is_cancelled = true, row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_move')$$,
  format($$UPDATE axel.activity_version SET replaced_by_activity_id = %L, row_version = row_version + 1 WHERE activity_version_id = %L$$,
    axel_test.id('act_listed'), axel_test.id('av_created')));
SELECT axel_test.eq('I-10: a cancelled version stays visible, flagged',
  (SELECT is_cancelled FROM axel.week_projection WHERE activity_version_id = axel_test.id('av_move')), true);
SELECT axel_test.eq('I-10: a replaced version is hidden',
  (SELECT count(*)::int FROM axel.week_projection WHERE activity_version_id = axel_test.id('av_created')), 0);

SELECT axel_test.accepts('head: validate week 10, then open an empty draft',
  $$UPDATE axel.planning_revision SET state = 'validated' WHERE planning_revision_id = axel_test.id('rev10')$$,
  format($$INSERT INTO axel.planning_revision (planning_revision_id, planning_week_id, based_on_revision_id, created_by_account_id, revision_no, state_origin, reason)
    VALUES ('00000000-0000-4000-8000-000000000901', %L, %L, %L, 2, 'command', 'synthetic reason')$$,
    axel_test.id('pw10'), axel_test.id('rev10'), axel_test.id('user_1')));
SELECT axel_test.eq('head: the projection follows the draft',
  (SELECT count(*)::int FROM axel.week_projection WHERE planning_week_id = axel_test.id('pw10')), 0);
SELECT axel_test.accepts('head: discard the draft',
  $$UPDATE axel.planning_revision SET state = 'discarded' WHERE planning_revision_id = '00000000-0000-4000-8000-000000000901'$$);
SELECT axel_test.eq('head: back to the validated revision',
  (SELECT count(DISTINCT planning_revision_id)::int || ':' || count(*)::int FROM axel.week_projection WHERE planning_week_id = axel_test.id('pw10')),
  '1:3');
