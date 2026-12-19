-- Workspaces (C-WS, I-72, I-73, I-74, RC-08a), commands (I-70), append-only
-- audit (I-37), save-attempt outcomes (I-63, I-64) and their ownership-bound
-- lookup. The database guards stored data; it does not perform Apply or Save.
SELECT axel_test.load_fixture();
SELECT axel_test.add_ids('ws_2', 'ws_save', 'ws_old', 'attempt_1', 'attempt_2', 'attempt_3', 'attempt_4', 'command_1', 'command_2');

-- Workspace life cycle.
SELECT axel_test.refuses('C-WS: a workspace is created open', '23514', 'C-WS',
  format($$INSERT INTO axel.edit_workspace (account_id, section_id, status, expires_at) VALUES (%L, %L, 'expired', now() + interval '1 day')$$,
    axel_test.id('user_2'), axel_test.id('sec_a1')));
SELECT axel_test.refuses('C-WS: one open or expired workspace per account and section', '23505', 'edit_workspace_active_uk',
  format($$INSERT INTO axel.edit_workspace (account_id, section_id, expires_at) VALUES (%L, %L, now() + interval '1 day')$$,
    axel_test.id('user_1'), axel_test.id('sec_a1')));
SELECT axel_test.refuses('C-WS: expiry after creation', '23514', 'edit_workspace_expiry_ck',
  format($$INSERT INTO axel.edit_workspace (account_id, section_id, expires_at) VALUES (%L, %L, now())$$, axel_test.id('user_2'), axel_test.id('sec_a1')));
SELECT axel_test.accepts('C-WS: workspaces of other sections and accounts',
  format($$INSERT INTO axel.edit_workspace (workspace_id, account_id, section_id, expires_at) VALUES (%L, %L, %L, now() + interval '1 day')$$,
    axel_test.id('ws_save'), axel_test.id('user_1'), axel_test.id('sec_a2')),
  format($$INSERT INTO axel.edit_workspace (workspace_id, account_id, section_id, expires_at) VALUES (%L, %L, %L, now() + interval '1 day')$$,
    axel_test.id('ws_2'), axel_test.id('user_2'), axel_test.id('sec_a1')));
SELECT axel_test.refuses('I-73: workspace owner is immutable', '55000', 'I-73',
  format($$UPDATE axel.edit_workspace SET account_id = %L WHERE workspace_id = %L$$, axel_test.id('user_b'), axel_test.id('ws_2')));
SELECT axel_test.refuses('I-73: workspace section is immutable', '55000', 'I-73',
  format($$UPDATE axel.edit_workspace SET section_id = %L WHERE workspace_id = %L$$, axel_test.id('sec_a2'), axel_test.id('ws_2')));
SELECT axel_test.refuses('I-72: workspace_version moves by one', '55000', 'I-72',
  $$UPDATE axel.edit_workspace SET workspace_version = workspace_version + 2 WHERE workspace_id = axel_test.id('ws_2')$$);
SELECT axel_test.accepts('I-72: workspace_version increments',
  $$UPDATE axel.edit_workspace SET workspace_version = workspace_version + 1, last_activity_at = now() WHERE workspace_id = axel_test.id('ws_2')$$);
WITH stale AS (
  UPDATE axel.edit_workspace SET workspace_version = workspace_version + 1
  WHERE workspace_id = axel_test.id('ws_2') AND workspace_version = 0
  RETURNING 1)
SELECT axel_test.eq('I-72: a second tab with a stale version changes nothing', count(*)::int, 0) FROM stale;
SELECT axel_test.refuses('I-64: saved needs its attempt and time', '23514', 'edit_workspace_saved_ck',
  $$UPDATE axel.edit_workspace SET status = 'saved' WHERE workspace_id = axel_test.id('ws_2')$$);
SELECT axel_test.refuses('I-64: a workspace is saved only with the saved outcome of its attempt', '23514', 'I-64',
  $$UPDATE axel.edit_workspace SET status = 'saved', saved_attempt_id = gen_random_uuid(), saved_at = now() WHERE workspace_id = axel_test.id('ws_2')$$);
SELECT axel_test.accepts('I-74: open to expired and back',
  $$UPDATE axel.edit_workspace SET status = 'expired' WHERE workspace_id = axel_test.id('ws_2')$$,
  $$UPDATE axel.edit_workspace SET status = 'open' WHERE workspace_id = axel_test.id('ws_2')$$);

-- Commands (RC-08a, I-70).
SELECT axel_test.accepts('RC-08a: first command',
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload, generated_ids, observed_content)
    VALUES (%L, 1, %L, 'activity.create', '{"day": 1}', '{"activity_id": "00000000-0000-4000-8000-000000000701"}', '{"synthetic": true}')$$,
    axel_test.id('ws_2'), axel_test.id('command_1')));
-- Sequentially, the append-order guard (RC-08a) refuses a reused seq before the
-- primary key is reached. Concurrent commands take the workspace lock one after the
-- other and meet the same guard (concurrency.sh, RC-SQL-02). The key remains the
-- second barrier: the probe below disables the guard inside a rolled-back attempt.
SELECT axel_test.refuses('RC-08a: a used seq is refused', '23514', 'RC-08a: commands are appended in seq order',
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload) VALUES (%L, 1, gen_random_uuid(), 'activity.edit', '{}')$$,
    axel_test.id('ws_2')));
SELECT axel_test.refuses('RC-08a: without the guard, the primary key refuses a used seq (probe, rolled back)', '23505', 'workspace_command_pk',
  $$ALTER TABLE axel.workspace_command DISABLE TRIGGER workspace_command_guard_tg$$,
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload) VALUES (%L, 1, gen_random_uuid(), 'activity.edit', '{}')$$,
    axel_test.id('ws_2')));
SELECT axel_test.ok('RC-08a: the guard is active after the probe',
  (SELECT tgenabled = 'O' FROM pg_trigger WHERE tgrelid = 'axel.workspace_command'::regclass AND tgname = 'workspace_command_guard_tg'));
SELECT axel_test.eq('RC-08a: (workspace_id, seq) stays the primary key',
  (SELECT pg_get_constraintdef(oid) FROM pg_constraint
   WHERE conrelid = 'axel.workspace_command'::regclass AND conname = 'workspace_command_pk'),
  'PRIMARY KEY (workspace_id, seq)');
SELECT axel_test.refuses('RC-08a: command identity is unique', '23505', 'workspace_command_command_uk',
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload) VALUES (%L, 2, %L, 'activity.edit', '{}')$$,
    axel_test.id('ws_2'), axel_test.id('command_1')));
SELECT axel_test.refuses('RC-08a: commands are appended in order', '23514', 'RC-08a',
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload) VALUES (%L, 3, gen_random_uuid(), 'activity.edit', '{}')$$,
    axel_test.id('ws_2')),
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload) VALUES (%L, 2, gen_random_uuid(), 'activity.edit', '{}')$$,
    axel_test.id('ws_2')));
SELECT axel_test.refuses('RC-08a: ' || label, '23514', 'RC-08a',
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload, depends_on) VALUES (%L, 2, gen_random_uuid(), 'activity.edit', '{}', %L)$$,
    axel_test.id('ws_2'), deps))
FROM (VALUES ('depends on earlier commands only', '{2}'), ('depends on existing commands', '{5}'),
             ('dependencies are distinct', '{1,1}')) AS v(label, deps);
SELECT axel_test.refuses('I-70: ' || label, '23514', 'workspace_command_generated_ids_ck',
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload, generated_ids) VALUES (%L, 2, gen_random_uuid(), 'activity.edit', '{}', %L)$$,
    axel_test.id('ws_2'), ids))
FROM (VALUES ('generated identifiers are UUID strings', '{"a": "not-a-uuid"}'), ('no numbers', '{"a": 1}'),
             ('no nulls', '{"a": null}'), ('an object', '["00000000-0000-4000-8000-000000000702"]')) AS v(label, ids);
SELECT axel_test.refuses('I-70: a generated identifier is used once in a workspace', '23514', 'I-70',
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload, generated_ids)
    VALUES (%L, 2, gen_random_uuid(), 'activity.duplicate', '{}', '{"copy": {"activity_id": "00000000-0000-4000-8000-000000000701"}}')$$, axel_test.id('ws_2')));
SELECT axel_test.refuses('I-70: and once in a command', '23514', 'I-70',
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload, generated_ids)
    VALUES (%L, 2, gen_random_uuid(), 'activity.split', '{}',
      '{"parts": ["00000000-0000-4000-8000-000000000703", "00000000-0000-4000-8000-000000000703"]}')$$, axel_test.id('ws_2')));
SELECT axel_test.accepts('RC-08a: a dependent command with nested generated identifiers',
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload, generated_ids, depends_on)
    VALUES (%L, 2, %L, 'activity.split', '{}',
      '{"parts": ["00000000-0000-4000-8000-000000000704", "00000000-0000-4000-8000-000000000705"]}', '{1}')$$,
    axel_test.id('ws_2'), axel_test.id('command_2')));
SELECT axel_test.refuses('I-70: payload, identifiers and observed content never change', '55000', 'I-70',
  $$UPDATE axel.workspace_command SET payload = '{"day": 2}' WHERE command_id = axel_test.id('command_1')$$);
SELECT axel_test.accepts('RC-08a: a rebase updates the preconditions',
  $$UPDATE axel.workspace_command SET preconditions = '{"row_version": 3}' WHERE command_id = axel_test.id('command_1')$$);
SELECT axel_test.refuses('I-74: commands of an open workspace are not purged', '55000', 'I-74',
  $$DELETE FROM axel.workspace_command WHERE command_id = axel_test.id('command_2')$$);
SELECT axel_test.refuses('I-74: an expired workspace takes no new command', '55000', 'I-74',
  $$UPDATE axel.edit_workspace SET status = 'expired' WHERE workspace_id = axel_test.id('ws_2')$$,
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload) VALUES (%L, 3, gen_random_uuid(), 'activity.edit', '{}')$$,
    axel_test.id('ws_2')));
SELECT axel_test.accepts('I-74: commands of an expired workspace may be rebased',
  $$UPDATE axel.edit_workspace SET status = 'expired' WHERE workspace_id = axel_test.id('ws_2')$$,
  $$UPDATE axel.workspace_command SET preconditions = '{"row_version": 4}' WHERE command_id = axel_test.id('command_1')$$,
  $$UPDATE axel.edit_workspace SET status = 'open' WHERE workspace_id = axel_test.id('ws_2')$$);

-- Purge (I-74, B-3). The retention interval is set only inside these
-- rolled-back attempts; the seeded categories stay without duration. The
-- workspace times are relative to the server clock: the purge rule compares
-- expires_at + retention_interval with now() (the fixture's 2032 planning dates
-- are in the future and cannot serve here).
SELECT axel_test.accepts('I-74: setup, a workspace that expired 60 days ago',
  format($$INSERT INTO axel.edit_workspace (workspace_id, account_id, section_id, created_at, last_activity_at, expires_at)
    VALUES (%L, %L, %L, now() - interval '90 days', now() - interval '90 days', now() - interval '60 days')$$,
    axel_test.id('ws_old'), axel_test.id('user_b'), axel_test.id('sec_b1')),
  format($$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload) VALUES (%L, 1, gen_random_uuid(), 'activity.edit', '{}')$$,
    axel_test.id('ws_old')),
  $$UPDATE axel.edit_workspace SET status = 'expired' WHERE workspace_id = axel_test.id('ws_old')$$);
SELECT axel_test.refuses('I-74: no purge while the workspace retention is unset', '55000', 'I-74',
  $$DELETE FROM axel.workspace_command WHERE workspace_id = axel_test.id('ws_old')$$);
SELECT axel_test.refuses('I-74: nor of the workspace itself', '55000', 'I-74',
  $$DELETE FROM axel.edit_workspace WHERE workspace_id = axel_test.id('ws_old')$$);
SELECT axel_test.refuses('B-3: a duration needs a purge mode', '23514', 'retention_policy_mode_ck',
  $$UPDATE axel.retention_policy SET retention_interval = interval '30 days' WHERE data_category = 'workspace'$$);
SELECT axel_test.refuses('I-74: no purge before the chosen duration has elapsed', '55000', 'I-74',
  $$UPDATE axel.retention_policy SET retention_interval = interval '90 days', purge_mode = 'delete' WHERE data_category = 'workspace'$$,
  $$DELETE FROM axel.workspace_command WHERE workspace_id = axel_test.id('ws_old')$$);
SELECT axel_test.refuses('I-74: purge once the chosen duration has elapsed (probe, rolled back)', 'AXT03', NULL,
  $$UPDATE axel.retention_policy SET retention_interval = interval '30 days', purge_mode = 'delete' WHERE data_category = 'workspace'$$,
  $$DELETE FROM axel.workspace_command WHERE workspace_id = axel_test.id('ws_old')$$,
  $$DELETE FROM axel.edit_workspace WHERE workspace_id = axel_test.id('ws_old')$$,
  $$DO $probe$ BEGIN RAISE EXCEPTION 'purged' USING ERRCODE = 'AXT03'; END $probe$ $$);
SELECT axel_test.ok('B-3: retention still unset after the probe',
  (SELECT retention_interval IS NULL AND purge_mode IS NULL FROM axel.retention_policy WHERE data_category = 'workspace'));

-- Audit rows (I-37, I-38) and save outcomes (I-63, I-64).
SELECT axel_test.accepts('I-38: an unauthenticated refusal has no actor',
  $$INSERT INTO axel.command_log (action, target_kind, result, outcome_code) VALUES ('workspace.save', 'workspace', 'refused', 'unauthenticated')$$);
SELECT axel_test.refuses('I-38: other rows name their actor', '23514', 'command_log_actor_ck',
  $$INSERT INTO axel.command_log (action, target_kind, result) VALUES ('export.pdf', 'planning_week', 'exported')$$);
SELECT axel_test.refuses('I-64: a refusal carries its outcome code', '23514', 'command_log_outcome_code_ck',
  $$INSERT INTO axel.command_log (action, target_kind, result) VALUES ('workspace.save', 'workspace', 'refused')$$);
SELECT axel_test.refuses('I-64: a saved outcome names its attempt', '23514', 'command_log_outcome_ck',
  format($$INSERT INTO axel.command_log (actor_account_id, workspace_id, action, target_kind, result) VALUES (%L, %L, 'workspace.save', 'workspace', 'saved')$$,
    axel_test.id('user_1'), axel_test.id('ws_save')));
SELECT axel_test.refuses('I-64: a conflict outcome names its workspace', '23514', 'command_log_outcome_ck',
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, action, target_kind, result, outcome_code) VALUES (%L, %L, 'workspace.save', 'workspace', 'conflict', 'stale-base')$$,
    axel_test.id('user_1'), axel_test.id('attempt_4')));
SELECT axel_test.refuses('I-64: an applied row names its command, attempt and workspace', '23514', 'command_log_applied_ck',
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, action, target_kind, result) VALUES (%L, %L, %L, 'activity.edit', 'activity', 'applied')$$,
    axel_test.id('user_1'), axel_test.id('attempt_1'), axel_test.id('ws_save')));
SELECT axel_test.refuses('I-64: a saved outcome closes its workspace', '23514', 'I-64',
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, action, target_kind, result) VALUES (%L, %L, %L, 'workspace.save', 'workspace', 'saved')$$,
    axel_test.id('user_1'), axel_test.id('attempt_1'), axel_test.id('ws_save')));
SELECT axel_test.refuses('I-73: only the owner records outcomes of a workspace', '23514', 'I-73',
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, action, target_kind, result, outcome_code) VALUES (%L, %L, %L, 'workspace.save', 'workspace', 'conflict', 'stale-base')$$,
    axel_test.id('user_2'), axel_test.id('attempt_3'), axel_test.id('ws_save')));
SELECT axel_test.accepts('I-64: an atomic save: outcome, applied commands, closed workspace',
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, action, target_kind, result, planning_revision_id, base_version)
    VALUES (%L, %L, %L, 'workspace.save', 'workspace', 'saved', %L, 0)$$, axel_test.id('user_1'), axel_test.id('attempt_1'), axel_test.id('ws_save'), axel_test.id('rev10')),
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, command_id, action, target_kind, target_id, result, before, after)
    VALUES (%L, %L, %L, %L, 'activity.edit', 'activity', %L, 'applied', '{"day": 0}', '{"day": 1}')$$,
    axel_test.id('user_1'), axel_test.id('attempt_1'), axel_test.id('ws_save'), axel_test.id('command_1'), axel_test.id('act_move')),
  format($$UPDATE axel.edit_workspace SET status = 'saved', saved_attempt_id = %L, saved_at = now(), workspace_version = workspace_version + 1
    WHERE workspace_id = %L$$, axel_test.id('attempt_1'), axel_test.id('ws_save')));
SELECT axel_test.refuses('I-64: one outcome per attempt', '23505', 'command_log_attempt_outcome_uk',
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, action, target_kind, result) VALUES (%L, %L, %L, 'workspace.save', 'workspace', 'saved')$$,
    axel_test.id('user_1'), axel_test.id('attempt_1'), axel_test.id('ws_save')));
SELECT axel_test.refuses('I-64: a saved attempt has no conflict outcome', '23505', 'command_log_attempt_outcome_uk',
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, action, target_kind, result, outcome_code) VALUES (%L, %L, %L, 'workspace.save', 'workspace', 'conflict', 'stale-base')$$,
    axel_test.id('user_1'), axel_test.id('attempt_1'), axel_test.id('ws_save')));
SELECT axel_test.refuses('I-35: a command is applied once', '23505', 'command_log_command_applied_uk',
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, command_id, action, target_kind, result)
    VALUES (%L, %L, %L, %L, 'activity.edit', 'activity', 'applied')$$, axel_test.id('user_1'), axel_test.id('attempt_1'), axel_test.id('ws_save'), axel_test.id('command_1')));
SELECT axel_test.refuses('I-64: an attempt is bound to one workspace and account', '23514', 'I-64',
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, action, target_kind, result, outcome_code)
    VALUES (%L, %L, %L, 'workspace.save', 'workspace', 'refused', 'forbidden')$$, axel_test.id('user_2'), axel_test.id('attempt_1'), axel_test.id('ws_2')));
SELECT axel_test.refuses('I-34: a saved workspace is closed', '55000', 'I-34',
  $$UPDATE axel.edit_workspace SET last_activity_at = now() WHERE workspace_id = axel_test.id('ws_save')$$);
SELECT axel_test.accepts('I-63: a conflict outcome leaves the workspace open',
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, action, target_kind, result, outcome_code)
    VALUES (%L, %L, %L, 'workspace.save', 'workspace', 'conflict', 'stale-base')$$, axel_test.id('user_1'), axel_test.id('attempt_4'), axel_test.id('ws_1')),
  $$UPDATE axel.edit_workspace SET last_conflict = '{"code": "stale-base"}' WHERE workspace_id = axel_test.id('ws_1')$$);
SELECT axel_test.refuses('I-35: a conflicting attempt applies nothing', '23514', 'I-35',
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, command_id, action, target_kind, result)
    VALUES (%L, %L, %L, %L, 'activity.edit', 'activity', 'applied')$$, axel_test.id('user_1'), axel_test.id('attempt_4'), axel_test.id('ws_1'), axel_test.id('command_2')));
SELECT axel_test.refuses('I-37: audit rows are not updated', '55000', 'I-37',
  $$UPDATE axel.command_log SET reason = 'changed'$$);
SELECT axel_test.refuses('I-37: audit rows are not deleted', '55000', 'I-37',
  $$DELETE FROM axel.command_log$$);
SELECT axel_test.refuses('I-37: the audit table is not truncated', '55000', 'I-37',
  $$TRUNCATE axel.command_log$$);
SELECT axel_test.accepts('I-74: a saved workspace and its commands may be purged',
  format($$INSERT INTO axel.edit_workspace (workspace_id, account_id, section_id, expires_at) VALUES ('00000000-0000-4000-8000-000000000799', %L, %L, now() + interval '1 day')$$,
    axel_test.id('user_b'), axel_test.id('sec_a2')),
  $$INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload) VALUES ('00000000-0000-4000-8000-000000000799', 1, gen_random_uuid(), 'activity.edit', '{}')$$,
  $$UPDATE axel.edit_workspace SET status = 'discarded' WHERE workspace_id = '00000000-0000-4000-8000-000000000799'$$,
  $$DELETE FROM axel.workspace_command WHERE workspace_id = '00000000-0000-4000-8000-000000000799'$$,
  $$DELETE FROM axel.edit_workspace WHERE workspace_id = '00000000-0000-4000-8000-000000000799'$$);

-- Ownership-bound lookup of a recorded outcome (review precaution 5).
SELECT axel_test.eq('I-64: the owner retrieves the saved outcome',
  (SELECT string_agg(result, ',') FROM axel.save_attempt_outcome(axel_test.id('user_1'), axel_test.id('sec_a2'), axel_test.id('attempt_1'))), 'saved');
SELECT axel_test.eq('I-73: another account retrieves nothing',
  (SELECT count(*)::int FROM axel.save_attempt_outcome(axel_test.id('user_2'), axel_test.id('sec_a2'), axel_test.id('attempt_1'))), 0);
SELECT axel_test.eq('I-73: the owner in another section retrieves nothing',
  (SELECT count(*)::int FROM axel.save_attempt_outcome(axel_test.id('user_1'), axel_test.id('sec_a1'), axel_test.id('attempt_1'))), 0);
SELECT axel_test.eq('I-64: the owner retrieves a conflict outcome',
  (SELECT string_agg(result || ':' || outcome_code, ',') FROM axel.save_attempt_outcome(axel_test.id('user_1'), axel_test.id('sec_a1'), axel_test.id('attempt_4'))),
  'conflict:stale-base');
SELECT axel_test.eq('I-73: another account does not see the conflict',
  (SELECT count(*)::int FROM axel.save_attempt_outcome(axel_test.id('user_2'), axel_test.id('sec_a1'), axel_test.id('attempt_4'))), 0);
SELECT axel_test.eq('I-64: an unknown attempt has no outcome',
  (SELECT count(*)::int FROM axel.save_attempt_outcome(axel_test.id('user_1'), axel_test.id('sec_a1'), gen_random_uuid())), 0);
SELECT axel_test.ok('I-64: recorded outcomes always name their attempt and workspace',
  NOT EXISTS (SELECT 1 FROM axel.command_log WHERE result IN ('saved', 'conflict') AND (save_attempt_id IS NULL OR workspace_id IS NULL)));

-- Section of an outcome, and its lookup once the workspace is purged (I-64,
-- I-73, review finding RC-SQL-03).
SELECT axel_test.eq('I-64: an outcome carries the section of its workspace',
  (SELECT array_agg(section_id ORDER BY result) FROM axel.command_log
   WHERE save_attempt_id IN (axel_test.id('attempt_1'), axel_test.id('attempt_4')) AND result IN ('saved', 'conflict')),
  ARRAY[axel_test.id('sec_a1'), axel_test.id('sec_a2')]);
SELECT axel_test.refuses('I-73: an outcome cannot name another section', '23514', 'I-73',
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, section_id, action, target_kind, result, outcome_code)
    VALUES (%L, %L, %L, %L, 'workspace.save', 'workspace', 'conflict', 'stale-base')$$,
    axel_test.id('user_1'), axel_test.id('attempt_2'), axel_test.id('ws_1'), axel_test.id('sec_a2')));
SELECT axel_test.refuses('I-64: only an outcome carries a section', '23514', 'command_log_section_ck',
  format($$INSERT INTO axel.command_log (actor_account_id, section_id, action, target_kind, result) VALUES (%L, %L, 'export.pdf', 'planning_week', 'exported')$$,
    axel_test.id('user_1'), axel_test.id('sec_a1')));
SELECT axel_test.accepts_as('axel_app', 'I-74: the application purges a saved and a discarded workspace',
  format($$UPDATE axel.edit_workspace SET status = 'discarded' WHERE workspace_id = %L$$, axel_test.id('ws_1')),
  format($$DELETE FROM axel.workspace_command WHERE workspace_id IN (%L, %L)$$, axel_test.id('ws_save'), axel_test.id('ws_1')),
  format($$DELETE FROM axel.edit_workspace WHERE workspace_id IN (%L, %L)$$, axel_test.id('ws_save'), axel_test.id('ws_1')));
SELECT axel_test.eq('I-74: nothing of the purged workspaces is left',
  (SELECT count(*)::int FROM axel.edit_workspace WHERE workspace_id IN (axel_test.id('ws_save'), axel_test.id('ws_1')))
  + (SELECT count(*)::int FROM axel.workspace_command WHERE workspace_id IN (axel_test.id('ws_save'), axel_test.id('ws_1'))), 0);
SET LOCAL ROLE axel_app;
SELECT axel_test.eq('I-64: after the purge, ' || label,
  (SELECT string_agg(concat_ws(':', result, outcome_code), ',')
   FROM axel.save_attempt_outcome(axel_test.id(actor), axel_test.id(section), axel_test.id(attempt))),
  expected)
FROM (VALUES
  ('the owner retrieves the saved outcome', 'user_1', 'sec_a2', 'attempt_1', 'saved'),
  ('the owner retrieves the conflict outcome', 'user_1', 'sec_a1', 'attempt_4', 'conflict:stale-base'),
  ('another account does not retrieve the saved outcome', 'user_2', 'sec_a2', 'attempt_1', NULL),
  ('another account does not retrieve the conflict outcome', 'user_2', 'sec_a1', 'attempt_4', NULL),
  ('the owner in another section does not retrieve the saved outcome', 'user_1', 'sec_a1', 'attempt_1', NULL),
  ('the owner in another section does not retrieve the conflict outcome', 'user_1', 'sec_a2', 'attempt_4', NULL),
  ('an unknown attempt has no outcome', 'user_1', 'sec_a2', 'attempt_3', NULL)) AS c(label, actor, section, attempt, expected);
SELECT axel_test.eq('I-64: after the purge, a missing actor or section retrieves nothing',
  (SELECT count(*)::int FROM axel.save_attempt_outcome(NULL, axel_test.id('sec_a2'), axel_test.id('attempt_1')))
  + (SELECT count(*)::int FROM axel.save_attempt_outcome(axel_test.id('user_1'), NULL, axel_test.id('attempt_1'))), 0);
RESET ROLE;
SELECT axel_test.refuses('I-64: after the purge, the attempt is not used again', '23505', 'command_log_attempt_outcome_uk',
  format($$INSERT INTO axel.edit_workspace (workspace_id, account_id, section_id, expires_at)
    VALUES ('00000000-0000-4000-8000-000000000798', %L, %L, now() + interval '1 day')$$, axel_test.id('user_1'), axel_test.id('sec_a2')),
  format($$INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, action, target_kind, result)
    VALUES (%L, %L, '00000000-0000-4000-8000-000000000798', 'workspace.save', 'workspace', 'saved')$$, axel_test.id('user_1'), axel_test.id('attempt_1')));
