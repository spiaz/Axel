-- Templates: name rule and case-insensitive uniqueness (T-12), soft delete (U4),
-- immutable items (L-TPL). The generated T-12 parity cases (t12_unicode.mjs)
-- are appended to this file by run.sh, inside the same transaction.
SELECT axel_test.load_fixture();

SELECT axel_test.refuses('T-12: ' || label, '23514', 'template_name_ck',
  format($$INSERT INTO axel.template (section_id, source_planning_week_id, name) VALUES (%L, %L, %L)$$,
    axel_test.id('sec_a1'), axel_test.id('pw12'), name))
FROM (VALUES ('empty name', ''), ('leading space', ' Base'), ('trailing space', 'Base '),
             ('no-break space', chr(160) || 'Base'), ('line separator', 'Base' || chr(8232)),
             ('byte order mark', chr(65279) || 'Base'), ('101 characters', repeat('b', 101)),
             ('51 astral characters (102 UTF-16 units)', repeat(chr(66560), 51))) AS v(label, name);
SELECT axel_test.accepts('T-12: ' || label,
  format($$INSERT INTO axel.template (section_id, source_planning_week_id, name) VALUES (%L, %L, %L)$$,
    axel_test.id('sec_a1'), axel_test.id('pw12'), name))
FROM (VALUES ('100 characters', repeat('c', 100)), ('50 astral characters (100 UTF-16 units)', repeat(chr(66560), 50)),
             ('zero-width space is not trimmed by JavaScript', chr(8203) || 'Base'),
             ('next line is not trimmed by JavaScript', chr(133) || 'Base')) AS v(label, name);

SELECT axel_test.accepts('T-12: a template',
  format($$INSERT INTO axel.template (template_id, section_id, source_planning_week_id, created_by_account_id, name)
    VALUES ('00000000-0000-4000-8000-000000000601', %L, %L, %L, 'Weekly base')$$, axel_test.id('sec_a1'), axel_test.id('pw12'), axel_test.id('user_1')));
SELECT axel_test.refuses('T-12: names are unique without case in a section', '23505', 'template_name_uk',
  format($$INSERT INTO axel.template (section_id, source_planning_week_id, name) VALUES (%L, %L, 'WEEKLY base')$$,
    axel_test.id('sec_a1'), axel_test.id('pw10')));
SELECT axel_test.accepts('T-12: the same name in another section',
  format($$INSERT INTO axel.planning_week (planning_week_id, section_id, season_id, week_code, date_start, iso_week, week_origin)
    VALUES ('00000000-0000-4000-8000-000000000602', %L, %L, 'W12', '2032-03-15', 12, 'planner_draft')$$, axel_test.id('sec_a2'), axel_test.id('season')),
  format($$INSERT INTO axel.template (section_id, source_planning_week_id, name)
    VALUES (%L, '00000000-0000-4000-8000-000000000602', 'Weekly base')$$, axel_test.id('sec_a2')));
SELECT axel_test.refuses('I-24: template built from a week of another section', '23514', 'I-24',
  format($$INSERT INTO axel.template (section_id, source_planning_week_id, name) VALUES (%L, %L, 'Elsewhere')$$,
    axel_test.id('sec_a2'), axel_test.id('pw10')));

SELECT axel_test.accepts('L-TPL: items of a template',
  $$INSERT INTO axel.template_item (template_id, position, snapshot, snapshot_format)
    VALUES ('00000000-0000-4000-8000-000000000601', 0, '{"type": "cp", "day": 0}', 'planner-v3')$$);
SELECT axel_test.refuses('L-TPL: an item snapshot is an object', '23514', 'template_item_snapshot_ck',
  $$INSERT INTO axel.template_item (template_id, position, snapshot, snapshot_format)
    VALUES ('00000000-0000-4000-8000-000000000601', 1, '[]', 'planner-v3')$$);
SELECT axel_test.refuses('L-TPL: items are immutable', '55000', 'L-TPL',
  $$UPDATE axel.template_item SET snapshot = '{}' WHERE template_id = '00000000-0000-4000-8000-000000000601'$$);
SELECT axel_test.refuses('L-TPL: items are never deleted', '55000', 'L-TPL',
  $$DELETE FROM axel.template_item WHERE template_id = '00000000-0000-4000-8000-000000000601'$$);

SELECT axel_test.refuses('U4: a template is not renamed', '55000', 'U4',
  $$UPDATE axel.template SET name = 'Renamed' WHERE template_id = '00000000-0000-4000-8000-000000000601'$$);
SELECT axel_test.refuses('U4: templates are never deleted', '55000', 'U4',
  $$DELETE FROM axel.template WHERE template_id = '00000000-0000-4000-8000-000000000601'$$);
SELECT axel_test.accepts('U4: soft delete',
  format($$UPDATE axel.template SET deleted_at = now(), deleted_by_account_id = %L WHERE template_id = '00000000-0000-4000-8000-000000000601'$$,
    axel_test.id('user_1')));
SELECT axel_test.refuses('U4: deleted once', '55000', 'U4',
  $$UPDATE axel.template SET deleted_at = now() + interval '1 minute' WHERE template_id = '00000000-0000-4000-8000-000000000601'$$);
SELECT axel_test.refuses('U4: not restored', '55000', 'U4',
  $$UPDATE axel.template SET deleted_at = NULL, deleted_by_account_id = NULL WHERE template_id = '00000000-0000-4000-8000-000000000601'$$);
SELECT axel_test.refuses('L-TPL: a deleted template takes no item', '55000', 'L-TPL',
  $$INSERT INTO axel.template_item (template_id, position, snapshot, snapshot_format)
    VALUES ('00000000-0000-4000-8000-000000000601', 1, '{}', 'planner-v3')$$);
SELECT axel_test.accepts('T-12: a deleted name is free again',
  format($$INSERT INTO axel.template (section_id, source_planning_week_id, name) VALUES (%L, %L, 'weekly BASE')$$,
    axel_test.id('sec_a1'), axel_test.id('pw12')));
SELECT axel_test.refuses('T-12: deleted_by implies deleted_at', '23514', 'template_deleted_ck',
  format($$INSERT INTO axel.template (section_id, source_planning_week_id, name, deleted_by_account_id) VALUES (%L, %L, 'Other', %L)$$,
    axel_test.id('sec_a1'), axel_test.id('pw12'), axel_test.id('user_1')));

-- The generated parity cases insert into a section without other live
-- templates of the same names; they run in subtransactions and leave nothing.
UPDATE axel.template SET deleted_at = now() WHERE deleted_at IS NULL AND section_id = axel_test.id('sec_a1');
