-- Archives, import batches, source index, source immutability (I-04), list
-- states (I-16), explicitly unknown versus absent intervals (RC-02a, I-69) and
-- the three source views.
SELECT axel_test.load_fixture();

-- Views first, on the pristine fixture: later tests of this suite insert source
-- rows into week 10 (a block ending at 1440, a listed activity), which would
-- change the expected counts. Expected values follow the planner's rules
-- (contract.js) applied to the fixture.
-- Views: effective time (I-69), uncertainties (I-21), counts (I-20).
SELECT axel_test.eq('I-69: window of ' || name,
  (SELECT format('%s %s %s', time_source, start_min, end_min) FROM axel.source_activity_window WHERE source_activity_id = axel_test.id(name)),
  expected)
FROM (VALUES ('sa_listed', 'block 600 720'), ('sa_odd', 'activity 630 690'), ('sa_outside', 'activity 590 700'),
             ('sa_unknown_own', 'unknown  '), ('sa_unresolved', 'block 600 720'), ('sa_untimed', 'unknown  '),
             ('sa_alt', 'block 600 660')) AS v(name, expected);
SELECT axel_test.eq('I-21: uncertainty set',
  (SELECT array_agg(format('%s:%s:%s', f.name, u.category, u.kind) ORDER BY f.name, u.ordinal)
   FROM axel.source_uncertainty u
   JOIN axel_test.fixture_id f ON f.id = coalesce(u.source_activity_id, u.source_block_id)),
  ARRAY['blk_alt:source-uncertainty:alternate-column', 'blk_alt:source-uncertainty:scope-review',
        'blk_alt:source-uncertainty:uncertain-source', 'sa_odd:source-uncertainty:unrecognised-type',
        'sa_odd:source-uncertainty:source-status-unspecified', 'sa_outside:business-review:own-time-outside-block',
        'sa_unresolved:source-uncertainty:group-reference-unresolved']);
SELECT axel_test.eq('I-20: week 10 counts',
  (SELECT format('%s %s %s %s %s', blocks, alternative_blocks, activities, alternative_activities, retained_for_occupancy)
   FROM axel.source_week_summary WHERE source_week_id = axel_test.id('sw10')),
  '3 1 7 1 4');
SELECT axel_test.eq('I-20: empty week counts',
  (SELECT format('%s %s %s %s %s', blocks, alternative_blocks, activities, alternative_activities, retained_for_occupancy)
   FROM axel.source_week_summary WHERE source_week_id = axel_test.id('sw11')),
  '0 0 0 0 0');
SELECT axel_test.ok('I-21: scope_review follows JavaScript truthiness',
  axel.js_truthy('"x"') AND NOT axel.js_truthy('""') AND NOT axel.js_truthy('0') AND axel.js_truthy('1')
  AND NOT axel.js_truthy('false') AND NOT axel.js_truthy('null') AND axel.js_truthy('[]') AND axel.js_truthy('{}')
  AND NOT axel.js_truthy(NULL));

-- Archive integrity (I-48, I-59).
SELECT axel_test.refuses('I-59: stored hash is the hash of the content', '23514', 'source_file_hash_ck',
  $$INSERT INTO axel.source_file (sha256, byte_size, content, media_type)
    VALUES (repeat('0', 64), 3, convert_to('abc', 'UTF8'), 'text/plain')$$);
SELECT axel_test.refuses('I-59: stored size is the content size', '23514', 'source_file_size_ck',
  $$INSERT INTO axel.source_file (sha256, byte_size, content, media_type)
    VALUES (encode(sha256(convert_to('abc', 'UTF8')), 'hex'), 4, convert_to('abc', 'UTF8'), 'text/plain')$$);
SELECT axel_test.refuses('I-59: one archive row per content', '23505', 'source_file_sha256_uk',
  $$INSERT INTO axel.source_file (sha256, byte_size, content, media_type)
    SELECT sha256, byte_size, content, 'text/plain' FROM axel.source_file WHERE source_file_id = axel_test.id('file_ext')$$);
SELECT axel_test.refuses('import: logical path stays inside the dataset', '23514', 'import_batch_file_path_ck',
  $$INSERT INTO axel.import_batch_file (import_batch_id, source_file_id, role, logical_path)
    VALUES (axel_test.id('batch'), axel_test.id('file_work'), 'archive', '../outside.json')$$);
SELECT axel_test.refuses('import: logical path is relative', '23514', 'import_batch_file_path_ck',
  $$INSERT INTO axel.import_batch_file (import_batch_id, source_file_id, role, logical_path)
    VALUES (axel_test.id('batch'), axel_test.id('file_work'), 'archive', '/absolute.json')$$);

-- Source immutability (I-04): no update, delete or truncate, whoever asks.
SELECT axel_test.refuses('I-04: update ' || t, '55000', 'I-04', format('UPDATE axel.%I SET %I = %I', t, c, c))
FROM (VALUES ('source_file', 'media_type'), ('import_batch_file', 'role'), ('extraction', 'classification'),
             ('source_week', 'classification'), ('source_block', 'source_cell'), ('source_activity', 'subtype'),
             ('source_participant', 'status'), ('operational_snapshot', 'purpose')) AS v(t, c);
SELECT axel_test.refuses('I-04: delete ' || t, '55000', 'I-04', format('DELETE FROM axel.%I', t))
FROM unnest(ARRAY['source_file', 'import_batch_file', 'extraction', 'source_week', 'source_block', 'source_activity',
                  'source_participant', 'operational_snapshot']) AS t;
SELECT axel_test.refuses('I-04: truncate ' || t, '55000', NULL, format('TRUNCATE axel.%I CASCADE', t))
FROM unnest(ARRAY['source_file', 'import_batch_file', 'extraction', 'source_week', 'source_block', 'source_activity',
                  'source_participant', 'operational_snapshot']) AS t;

-- Import batches (I-59 append-only, I-44 backups).
SELECT axel_test.accepts('I-59: a pending batch records its outcome',
  $$INSERT INTO axel.import_batch (import_batch_id, actor_account_id, mode, purpose, tool_version)
    VALUES ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-000000000001', 'dry_run', 'initial', 'test-0')$$,
  $$UPDATE axel.import_batch SET status = 'succeeded', finished_at = now(), report = '{"synthetic": true}'
    WHERE import_batch_id = '00000000-0000-4000-8000-0000000000b2'$$);
SELECT axel_test.refuses('I-59: a finished batch is frozen', '55000', 'I-59',
  $$UPDATE axel.import_batch SET report = '{}' WHERE import_batch_id = '00000000-0000-4000-8000-0000000000b2'$$);
SELECT axel_test.refuses('I-59: batch mode is immutable', '55000', 'I-59',
  $$INSERT INTO axel.import_batch (import_batch_id, actor_account_id, mode, purpose, tool_version)
    VALUES ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-000000000001', 'dry_run', 'initial', 'test-0')$$,
  $$UPDATE axel.import_batch SET mode = 'applied' WHERE import_batch_id = '00000000-0000-4000-8000-0000000000b3'$$);
SELECT axel_test.refuses('I-59: batches are never deleted', '55000', 'I-59',
  $$DELETE FROM axel.import_batch WHERE import_batch_id = axel_test.id('batch')$$);
SELECT axel_test.refuses('import: finished_at follows the status', '23514', 'import_batch_finished_ck',
  $$INSERT INTO axel.import_batch (actor_account_id, mode, purpose, status, tool_version)
    VALUES ('00000000-0000-4000-8000-000000000001', 'dry_run', 'initial', 'failed', 'test-0')$$);
-- The installation marker is flipped inside the subtransaction only.
SELECT axel_test.refuses('I-44: hosted applied import needs a backup reference', '23514', 'I-44',
  $$UPDATE axel_migration.installation SET environment = 'hosted'$$,
  $$INSERT INTO axel.import_batch (actor_account_id, mode, purpose, tool_version)
    VALUES ('00000000-0000-4000-8000-000000000001', 'applied', 'initial', 'test-0')$$);
SELECT axel_test.accepts('I-44: hosted applied import with a backup reference; dry run without',
  $$UPDATE axel_migration.installation SET environment = 'hosted'$$,
  $$INSERT INTO axel.import_batch (actor_account_id, mode, purpose, tool_version, backup_reference)
    VALUES ('00000000-0000-4000-8000-000000000001', 'applied', 'initial', 'test-0', 'synthetic-backup-ref')$$,
  $$INSERT INTO axel.import_batch (actor_account_id, mode, purpose, tool_version)
    VALUES ('00000000-0000-4000-8000-000000000001', 'dry_run', 'initial', 'test-0')$$,
  $$UPDATE axel_migration.installation SET environment = 'local_test'$$);
SELECT axel_test.eq('I-44: marker restored', axel.environment(), 'local_test');

-- Extractions and source rows.
SELECT axel_test.refuses('I-60: one content per section and extraction version', '23505', 'extraction_version_uk',
  $$INSERT INTO axel.extraction (section_id, season_id, source_file_id, imported_in_batch_id, extraction_version, canonical_sha256, schema_version)
    VALUES (axel_test.id('sec_a1'), axel_test.id('season'), axel_test.id('file_ext'), axel_test.id('batch'), 'synthetic-v1', repeat('a', 64), '1')$$);
SELECT axel_test.refuses('I-24: extraction of a section not opened for the season', '23503', NULL,
  $$INSERT INTO axel.extraction (section_id, season_id, source_file_id, imported_in_batch_id, extraction_version, canonical_sha256, schema_version)
    VALUES (axel_test.id('sec_a1'), gen_random_uuid(), axel_test.id('file_ext'), axel_test.id('batch'), 'synthetic-v9', repeat('a', 64), '1')$$);
SELECT axel_test.refuses('source: week starts on a Monday', '23514', 'source_week_monday_ck',
  $$INSERT INTO axel.source_week (extraction_id, week_code, date_start, timezone, day_index_convention, schema_version, position)
    VALUES (axel_test.id('extraction'), 'W99', '2032-03-02', 'UTC', 'monday_0', '1', 9)$$);
SELECT axel_test.refuses('A3: block key unique within its week', '23505', 'source_block_key_uk',
  $$INSERT INTO axel.source_block (source_week_id, block_key, position, day, resource_id) VALUES (axel_test.id('sw10'), 'b1', 9, 0, axel_test.id('res_1'))$$);
SELECT axel_test.refuses('source: block times both or none', '23514', 'source_block_time_ck',
  $$INSERT INTO axel.source_block (source_week_id, block_key, position, day, start_min, resource_id) VALUES (axel_test.id('sw10'), 'b9', 9, 0, 600, axel_test.id('res_1'))$$);
SELECT axel_test.refuses('source: 1440 is an end only', '23514', 'source_block_time_ck',
  $$INSERT INTO axel.source_block (source_week_id, block_key, position, day, start_min, end_min, resource_id) VALUES (axel_test.id('sw10'), 'b9', 9, 0, 1440, 1441, axel_test.id('res_1'))$$);
SELECT axel_test.accepts('source: block ending at 1440',
  $$INSERT INTO axel.source_block (source_week_id, block_key, position, day, start_min, end_min, resource_id) VALUES (axel_test.id('sw10'), 'b9', 9, 6, 1380, 1440, axel_test.id('res_1'))$$);
SELECT axel_test.refuses('I-24: block resource of another organisation', '23514', 'I-24',
  $$INSERT INTO axel.source_block (source_week_id, block_key, position, day, resource_id) VALUES (axel_test.id('sw10'), 'b8', 8, 0, axel_test.id('res_b'))$$);
SELECT axel_test.refuses('RC-06: source activity extraction is its block''s extraction', '23514', 'RC-06',
  $$INSERT INTO axel.extraction (extraction_id, section_id, season_id, source_file_id, imported_in_batch_id, extraction_version, canonical_sha256, schema_version)
    VALUES ('00000000-0000-4000-8000-0000000000e2', axel_test.id('sec_a1'), axel_test.id('season'), axel_test.id('file_ext'), axel_test.id('batch'), 'synthetic-v2', repeat('b', 64), '1')$$,
  $$INSERT INTO axel.source_activity (source_block_id, extraction_id, position, source_key, activity_type, own_time_state,
      coach_list_state, group_list_state, participant_list_state)
    VALUES (axel_test.id('blk_timed'), '00000000-0000-4000-8000-0000000000e2', 20, 'k-other', 'cp', 'absent', 'none', 'none', 'absent')$$);
SELECT axel_test.refuses('RC-06: source key unique per extraction', '23505', 'source_activity_key_uk',
  $$INSERT INTO axel.source_activity (source_block_id, extraction_id, position, source_key, activity_type, own_time_state,
      coach_list_state, group_list_state, participant_list_state)
    VALUES (axel_test.id('blk_timed'), axel_test.id('extraction'), 20, 'k-listed', 'cp', 'absent', 'none', 'none', 'absent')$$);

-- Own interval state (RC-02a, I-19 f, I-69).
SELECT axel_test.refuses('RC-02a: ' || label, '23514', 'source_activity_own_time', format(
  $$INSERT INTO axel.source_activity (source_block_id, extraction_id, position, source_key, activity_type, own_time_state,
      own_start_min, own_end_min, coach_list_state, group_list_state, participant_list_state)
    VALUES (%L, %L, 30, 'k-own', 'cp', %L, %s, %s, 'none', 'none', 'absent')$$,
  axel_test.id('blk_timed'), axel_test.id('extraction'), state, s, e))
FROM (VALUES ('known needs both times', 'known', 'NULL', 'NULL'), ('unknown has no times', 'unknown', '600', '660'),
             ('absent has no times', 'absent', '600', '660'), ('state is one of three', 'partial', 'NULL', 'NULL'),
             ('known interval is ordered', 'known', '700', '600')) AS v(label, state, s, e);

-- List states of source activities (I-16).
SELECT axel_test.refuses('I-16: ' || label, '23514', constraint_name, format(
  $$INSERT INTO axel.source_activity (source_block_id, extraction_id, position, source_key, activity_type, own_time_state,
      coach_list_state, coach_refs, group_list_state, participant_list_state)
    VALUES (%L, %L, 31, 'k-lists', 'cp', 'absent', %L, %L, 'none', 'absent')$$,
  axel_test.id('blk_timed'), axel_test.id('extraction'), state, refs))
FROM (VALUES ('listed needs identifiers', 'listed', '{}', 'source_activity_coach_refs_ck'),
             ('none lists nothing', 'none', '{c-ref-1}', 'source_activity_coach_refs_ck'),
             ('unknown lists nothing', 'unknown', '{c-ref-1}', 'source_activity_coach_refs_ck'),
             ('identifiers are distinct', 'listed', '{c-ref-1,c-ref-1}', 'source_activity_coach_refs_ck'),
             ('identifiers are not empty', 'listed', '{""}', 'source_activity_coach_refs_ck'),
             ('state is one of four', 'maybe', '{}', 'source_activity_list_states_ck')) AS v(label, state, refs, constraint_name);
SELECT axel_test.refuses('I-16: listed participants need rows', '23514', 'I-16',
  format($$INSERT INTO axel.source_activity (source_block_id, extraction_id, position, source_key, activity_type, own_time_state,
      coach_list_state, group_list_state, participant_list_state)
    VALUES (%L, %L, 32, 'k-p-listed', 'cp', 'absent', 'none', 'none', 'listed')$$, axel_test.id('blk_timed'), axel_test.id('extraction')));
SELECT axel_test.refuses('I-16: participant state ' || state || ' has no rows', '23514', 'I-16',
  format($$INSERT INTO axel.source_activity (source_activity_id, source_block_id, extraction_id, position, source_key, activity_type,
      own_time_state, coach_list_state, group_list_state, participant_list_state)
    VALUES ('00000000-0000-4000-8000-0000000000a1', %L, %L, 33, 'k-p-state', 'cp', 'absent', 'none', 'none', %L)$$,
    axel_test.id('blk_timed'), axel_test.id('extraction'), state),
  $$INSERT INTO axel.source_participant (source_activity_id, position, status) VALUES ('00000000-0000-4000-8000-0000000000a1', 0, 'free')$$)
FROM unnest(ARRAY['absent', 'unknown', 'none']) AS state;
SELECT axel_test.accepts('I-16: listed participants with a row',
  format($$INSERT INTO axel.source_activity (source_activity_id, source_block_id, extraction_id, position, source_key, activity_type,
      own_time_state, coach_list_state, group_list_state, participant_list_state)
    VALUES ('00000000-0000-4000-8000-0000000000a2', %L, %L, 34, 'k-p-ok', 'cp', 'absent', 'none', 'none', 'listed')$$,
    axel_test.id('blk_timed'), axel_test.id('extraction')),
  $$INSERT INTO axel.source_participant (source_activity_id, position, status) VALUES ('00000000-0000-4000-8000-0000000000a2', 0, 'free')$$);
SELECT axel_test.refuses('I-24: source participant of another organisation', '23514', 'I-24',
  format($$INSERT INTO axel.source_participant (source_activity_id, position, skater_id, status) VALUES (%L, 2, %L, 'confirmed')$$,
    axel_test.id('sa_listed'), axel_test.id('skater_b')));
SELECT axel_test.refuses('I-18: one source participant row per skater', '23505', 'source_participant_skater_uk',
  format($$INSERT INTO axel.source_participant (source_activity_id, position, skater_id, status) VALUES (%L, 2, %L, 'confirmed')$$,
    axel_test.id('sa_listed'), axel_test.id('skater_1')));
SELECT axel_test.refuses('operational snapshot: format version', '23514', 'operational_snapshot_format_ck',
  format($$INSERT INTO axel.operational_snapshot (source_file_id, import_batch_id, embedded_extraction_id, format_version,
      embedded_equals_reference_file, row_count, draft_count, template_count, purpose)
    VALUES (%L, %L, %L, 4, true, 0, 0, 0, 'final')$$, axel_test.id('file_ext'), axel_test.id('batch'), axel_test.id('extraction')));
SELECT axel_test.eq('I-20: counts follow the rows added by this suite',
  (SELECT format('%s %s %s %s %s', blocks, alternative_blocks, activities, alternative_activities, retained_for_occupancy)
   FROM axel.source_week_summary WHERE source_week_id = axel_test.id('sw10')),
  '4 1 8 1 5');
