-- Planning weeks (I-11, I-12, I-68) and revisions: draft state machine (I-05
-- guard), frozen revisions (I-06), reasons (I-07), one draft (I-08), optimistic
-- version (I-31) and the working head.
SELECT axel_test.load_fixture();

SELECT axel_test.refuses('I-12: week starts on a Monday', '23514', 'planning_week_monday_ck',
  format($$INSERT INTO axel.planning_week (section_id, season_id, week_code, date_start, iso_week, week_origin)
    VALUES (%L, %L, 'W90', '2032-04-06', 15, 'planner_draft')$$, axel_test.id('sec_a1'), axel_test.id('season')));
SELECT axel_test.refuses('I-12: ISO week derived from the date', '23514', 'planning_week_iso_ck',
  format($$INSERT INTO axel.planning_week (section_id, season_id, week_code, date_start, iso_week, week_origin)
    VALUES (%L, %L, 'W90', '2032-04-05', 16, 'planner_draft')$$, axel_test.id('sec_a1'), axel_test.id('season')));
SELECT axel_test.refuses('I-11: week code characters', '23514', 'planning_week_code_ck',
  format($$INSERT INTO axel.planning_week (section_id, season_id, week_code, date_start, iso_week, week_origin)
    VALUES (%L, %L, 'W 90', '2032-04-05', 15, 'planner_draft')$$, axel_test.id('sec_a1'), axel_test.id('season')));
SELECT axel_test.refuses('I-11: week code unique without case', '23505', 'planning_week_code_uk',
  format($$INSERT INTO axel.planning_week (section_id, season_id, week_code, date_start, iso_week, week_origin)
    VALUES (%L, %L, 'w10', '2032-04-05', 15, 'planner_draft')$$, axel_test.id('sec_a1'), axel_test.id('season')));
SELECT axel_test.refuses('I-11: one week per section and Monday', '23505', 'planning_week_date_uk',
  format($$INSERT INTO axel.planning_week (section_id, season_id, week_code, date_start, iso_week, week_origin)
    VALUES (%L, %L, 'W91', '2032-03-01', 10, 'planner_draft')$$, axel_test.id('sec_a1'), axel_test.id('season')));
SELECT axel_test.accepts('I-11: the same code in another section',
  format($$INSERT INTO axel.planning_week (section_id, season_id, week_code, date_start, iso_week, week_origin)
    VALUES (%L, %L, 'W10', '2032-03-01', 10, 'planner_draft')$$, axel_test.id('sec_a2'), axel_test.id('season')));
SELECT axel_test.refuses('I-68: source origin names its source week', '23514', 'planning_week_source_ck',
  format($$INSERT INTO axel.planning_week (section_id, season_id, week_code, date_start, iso_week, week_origin)
    VALUES (%L, %L, 'W93', '2032-04-05', 15, 'source')$$, axel_test.id('sec_a1'), axel_test.id('season')));
SELECT axel_test.refuses('I-68: planner draft has no source week', '23514', 'planning_week_source_ck',
  format($$INSERT INTO axel.planning_week (section_id, season_id, source_week_id, week_code, date_start, iso_week, week_origin)
    VALUES (%L, %L, %L, 'W94', '2032-03-08', 11, 'planner_draft')$$, axel_test.id('sec_a1'), axel_test.id('season'), axel_test.id('sw11')));
SELECT axel_test.refuses('I-24: source week of another section', '23514', 'I-24',
  format($$INSERT INTO axel.planning_week (section_id, season_id, source_week_id, week_code, date_start, iso_week, week_origin)
    VALUES (%L, %L, %L, 'W95', '2032-03-08', 11, 'source')$$, axel_test.id('sec_a2'), axel_test.id('season'), axel_test.id('sw11')));
SELECT axel_test.refuses('I-11: planning weeks are immutable', '55000', 'I-11',
  $$UPDATE axel.planning_week SET week_code = 'W80' WHERE planning_week_id = axel_test.id('pw14')$$);
SELECT axel_test.refuses('I-11: planning weeks are never deleted', '55000', 'I-11',
  $$DELETE FROM axel.planning_week WHERE planning_week_id = axel_test.id('pw14')$$);

-- Revisions.
SELECT axel_test.refuses('I-05: a revision is created as a draft', '23514', 'I-05',
  format($$INSERT INTO axel.planning_revision (planning_week_id, created_by_account_id, revision_no, state, state_origin)
    VALUES (%L, %L, 1, 'validated', 'command')$$, axel_test.id('pw14'), axel_test.id('user_1')));
SELECT axel_test.refuses('I-08: one draft per week', '23505', 'planning_revision_one_draft_uk',
  format($$INSERT INTO axel.planning_revision (planning_week_id, created_by_account_id, revision_no, state_origin)
    VALUES (%L, %L, 2, 'command')$$, axel_test.id('pw13'), axel_test.id('user_1')));
SELECT axel_test.refuses('I-05: draft cannot be published directly', '55000', 'I-05',
  $$UPDATE axel.planning_revision SET state = 'published' WHERE planning_revision_id = axel_test.id('rev13')$$);
SELECT axel_test.refuses('I-31: version increases by one', '55000', 'I-31',
  $$UPDATE axel.planning_revision SET version = version + 2 WHERE planning_revision_id = axel_test.id('rev13')$$);
SELECT axel_test.accepts('I-31: a save increments the version',
  $$UPDATE axel.planning_revision SET version = version + 1 WHERE planning_revision_id = axel_test.id('rev13') AND version = 0$$);
WITH stale AS (
  UPDATE axel.planning_revision SET version = version + 1
  WHERE planning_revision_id = axel_test.id('rev13') AND version = 0
  RETURNING 1)
SELECT axel_test.eq('I-31: a stale conditional update changes nothing', count(*)::int, 0) FROM stale;
SELECT axel_test.refuses('I-05: reason is immutable', '55000', 'I-05',
  $$UPDATE axel.planning_revision SET reason = 'changed' WHERE planning_revision_id = axel_test.id('rev13')$$);
SELECT axel_test.accepts('I-05: draft to validated',
  $$UPDATE axel.planning_revision SET state = 'validated', validated_at = now() WHERE planning_revision_id = axel_test.id('rev13')$$);
SELECT axel_test.refuses('I-05: validated back to draft', '55000', 'I-05',
  $$UPDATE axel.planning_revision SET state = 'draft' WHERE planning_revision_id = axel_test.id('rev13')$$);
SELECT axel_test.refuses('I-06: a validated revision is frozen', '55000', 'I-06',
  $$UPDATE axel.planning_revision SET version = version + 1 WHERE planning_revision_id = axel_test.id('rev13')$$);
SELECT axel_test.eq('head: the validated revision', axel.working_head_revision(axel_test.id('pw13')), axel_test.id('rev13'));
SELECT axel_test.refuses('I-07: a revision based on a validated one needs a reason', '23514', 'I-07',
  format($$INSERT INTO axel.planning_revision (planning_week_id, based_on_revision_id, created_by_account_id, revision_no, state_origin)
    VALUES (%L, %L, %L, 2, 'command')$$, axel_test.id('pw13'), axel_test.id('rev13'), axel_test.id('user_1')));
SELECT axel_test.refuses('revision: based on a revision of the same week', '23503', 'planning_revision_based_on_fk',
  format($$INSERT INTO axel.planning_revision (planning_week_id, based_on_revision_id, created_by_account_id, revision_no, state_origin, reason)
    VALUES (%L, %L, %L, 2, 'command', 'synthetic reason')$$, axel_test.id('pw14'), axel_test.id('rev13'), axel_test.id('user_1')));
SELECT axel_test.accepts('I-07: new draft with a reason',
  format($$INSERT INTO axel.planning_revision (planning_revision_id, planning_week_id, based_on_revision_id, created_by_account_id, revision_no, state_origin, reason)
    VALUES ('00000000-0000-4000-8000-0000000013b0', %L, %L, %L, 2, 'command', 'synthetic reason')$$,
    axel_test.id('pw13'), axel_test.id('rev13'), axel_test.id('user_1')));
SELECT axel_test.eq('head: the draft first', axel.working_head_revision(axel_test.id('pw13')), '00000000-0000-4000-8000-0000000013b0'::uuid);
SELECT axel_test.accepts('I-05: draft to discarded',
  $$UPDATE axel.planning_revision SET state = 'discarded' WHERE planning_revision_id = '00000000-0000-4000-8000-0000000013b0'$$);
SELECT axel_test.eq('head: discarded revisions are skipped', axel.working_head_revision(axel_test.id('pw13')), axel_test.id('rev13'));
SELECT axel_test.refuses('I-05: discarded is final', '55000', 'I-05',
  $$UPDATE axel.planning_revision SET state = 'draft' WHERE planning_revision_id = '00000000-0000-4000-8000-0000000013b0'$$);
SELECT axel_test.accepts('I-05: validated to published',
  $$UPDATE axel.planning_revision SET state = 'published' WHERE planning_revision_id = axel_test.id('rev13')$$);
SELECT axel_test.refuses('I-05: published is not discarded', '55000', 'I-05',
  $$UPDATE axel.planning_revision SET state = 'discarded' WHERE planning_revision_id = axel_test.id('rev13')$$);
SELECT axel_test.refuses('I-05: revisions are never deleted', '55000', 'I-05',
  $$DELETE FROM axel.planning_revision WHERE planning_revision_id = axel_test.id('rev11')$$);
SELECT axel_test.refuses('revision numbers unique per week', '23505', 'planning_revision_no_uk',
  format($$INSERT INTO axel.planning_revision (planning_week_id, based_on_revision_id, created_by_account_id, revision_no, state_origin, reason)
    VALUES (%L, %L, %L, 1, 'command', 'synthetic reason')$$, axel_test.id('pw13'), axel_test.id('rev13'), axel_test.id('user_1')));
SELECT axel_test.eq('head: none for a week without revision', axel.working_head_revision(axel_test.id('pw14')), NULL::uuid);
