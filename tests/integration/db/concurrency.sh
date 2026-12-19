#!/usr/bin/env bash
# Concurrency checks on separate connections. Called by run.sh after the
# migrations, with TARGET_CID and RUN_DIR set and axel_test installed; it
# commits a synthetic fixture, which the following full reverse drops.
#
# Pattern: session A opens a transaction, writes, and holds it (pg_sleep);
# session B starts once A is seen holding, writes the competing change and
# must wait for A (observed in pg_stat_activity), then gets the expected
# outcome when A commits. Each session is its own psql process (PGAPPNAME).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/lib/common.sh"
: "${TARGET_CID:?}" "${RUN_DIR:?}"
label_prefix="${CONCURRENCY_LABEL:-concurrency}"
HOLD=3

session() { # app sql outfile
  printf '%s\n' "$2" | docker exec -i -e PGAPPNAME="$1" "$TARGET_CID" \
    psql -X -U axel -d axel -v ON_ERROR_STOP=1 -v VERBOSITY=verbose > "$3" 2>&1
}

wait_for() { # app condition-sql seconds
  local i
  for i in $(seq 1 $(( $3 * 10 ))); do
    [ "$(pgv "SELECT count(*) > 0 FROM pg_stat_activity WHERE application_name = '$1' AND $2")" = "t" ] && return 0
    sleep 0.1
  done
  return 1
}

# scenario name expectation sql_a sql_b [nowait]
# expectation: text that must appear in B's output (for example "ERROR:  23P01",
# "UPDATE 0" or "COMMIT"); A must commit without error.
scenario() {
  local name="$1" expect="$2" sql_a="$3" sql_b="$4" nowait="${5:-}" tag app_a app_b out_a out_b waited=no pid_a pid_b status=PASS detail=""
  tag="$(tr -c 'a-z0-9' '-' <<< "$name" | cut -c1-40)"
  app_a="axel-conc-a-$tag"; app_b="axel-conc-b-$tag"
  out_a="$RUN_DIR/${label_prefix}-$tag-a.out"; out_b="$RUN_DIR/${label_prefix}-$tag-b.out"
  session "$app_a" "BEGIN;
$sql_a;
SELECT pg_sleep($HOLD);
COMMIT;" "$out_a" & pid_a=$!
  if ! wait_for "$app_a" "state = 'active' AND query LIKE 'SELECT pg_sleep%'" 10; then
    wait "$pid_a" || true
    result FAIL "$label_prefix: $name" "session A did not reach its hold: $(tr '\n' ' ' < "$out_a")"
    return
  fi
  session "$app_b" "BEGIN;
$sql_b;
COMMIT;" "$out_b" & pid_b=$!
  if wait_for "$app_b" "wait_event_type = 'Lock'" "$HOLD"; then waited=yes; fi
  wait "$pid_a" || true
  wait "$pid_b" || true
  if grep -q 'ERROR' "$out_a"; then status=FAIL; detail="session A failed: $(grep ERROR "$out_a" | head -1)"; fi
  if ! grep -qF "$expect" "$out_b"; then status=FAIL; detail="$detail expected '$expect' from B: $(grep -E 'ERROR|UPDATE|COMMIT|ROLLBACK' "$out_b" | tr '\n' ' ')"; fi
  if [ "$expect" = "COMMIT" ] && grep -q 'ERROR' "$out_b"; then status=FAIL; detail="$detail B failed: $(grep ERROR "$out_b" | head -1)"; fi
  if [ -z "$nowait" ] && [ "$waited" = no ]; then status=FAIL; detail="$detail B did not wait for A"; fi
  result "$status" "$label_prefix: $name" "${detail:-B waited: $waited; $(grep -m1 -oE 'ERROR:  [0-9A-Z]{5}: [^\"]{0,80}|UPDATE [0-9]+' "$out_b" || echo committed)}"
}

single() { # name expectation sql
  local name="$1" expect="$2" out tag
  tag="$(tr -c 'a-z0-9' '-' <<< "$name" | cut -c1-40)"
  out="$RUN_DIR/${label_prefix}-$tag.out"
  session "axel-conc-$tag" "$3" "$out" || true
  if grep -qF "$expect" "$out" && { [ "$expect" != "COMMIT" ] || ! grep -q ERROR "$out"; }; then
    result PASS "$label_prefix: $name" "$expect"
  else
    result FAIL "$label_prefix: $name" "expected '$expect': $(grep -E 'ERROR|COMMIT' "$out" | tr '\n' ' ')"
  fi
}

check() { # name sql-returning-boolean
  if [ "$(pgv "$2")" = "t" ]; then result PASS "$label_prefix: $1"; else result FAIL "$label_prefix: $1"; fi
}

# Committed synthetic fixture and the extra workspaces of these scenarios.
pg -q > "$RUN_DIR/${label_prefix}-setup.out" 2>&1 <<'SQL'
SELECT axel_test.load_fixture();
SELECT axel_test.add_ids('ws_c2', 'ws_c3', 'ws_c4', 'ws_c5');
INSERT INTO axel.edit_workspace (workspace_id, account_id, section_id, expires_at) VALUES
  (axel_test.id('ws_c2'), axel_test.id('user_1'), axel_test.id('sec_a2'), now() + interval '1 day'),
  (axel_test.id('ws_c3'), axel_test.id('user_2'), axel_test.id('sec_a1'), now() + interval '1 day'),
  (axel_test.id('ws_c4'), axel_test.id('user_2'), axel_test.id('sec_a2'), now() + interval '1 day'),
  (axel_test.id('ws_c5'), axel_test.id('user_b'), axel_test.id('sec_b1'), now() + interval '1 day');
-- av_listed: 2 coaches, 2 groups, 4 participants; av_created: 2 coaches (I-16 scenarios).
INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES (axel_test.id('av_listed'), axel_test.id('coach_2'), 1);
INSERT INTO axel.activity_group (activity_version_id, position, group_id) VALUES (axel_test.id('av_listed'), 1, axel_test.id('group_2'));
INSERT INTO axel.activity_participant (activity_version_id, position, status) VALUES
  (axel_test.id('av_listed'), 2, 'free'), (axel_test.id('av_listed'), 3, 'free');
BEGIN;
UPDATE axel.activity_version SET coach_list_state = 'listed', row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_created');
INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES
  (axel_test.id('av_created'), axel_test.id('coach_1'), 0), (axel_test.id('av_created'), axel_test.id('coach_2'), 1);
COMMIT;
SQL
mode="$(pgv "SELECT value FROM axel_migration.setting WHERE key = 'period_guard'")"
say "concurrency checks, period guard mode: $mode"

# I-51 non-overlapping periods, in the installed mode.
scenario "I-51 overlapping periods ($mode)" "ERROR:  23P01" \
  "INSERT INTO axel.skater_section (skater_id, section_id, valid_from, valid_to) VALUES (axel_test.id('skater_2'), axel_test.id('sec_a1'), '2032-01-01', '2032-06-30')" \
  "INSERT INTO axel.skater_section (skater_id, section_id, valid_from, valid_to) VALUES (axel_test.id('skater_2'), axel_test.id('sec_a1'), '2032-03-01', NULL)"
scenario "I-51 adjacent periods both commit ($mode)" "COMMIT" \
  "INSERT INTO axel.skater_section (skater_id, section_id, valid_from, valid_to) VALUES (axel_test.id('skater_3'), axel_test.id('sec_a2'), '2032-01-01', '2032-01-31')" \
  "INSERT INTO axel.skater_section (skater_id, section_id, valid_from, valid_to) VALUES (axel_test.id('skater_3'), axel_test.id('sec_a2'), '2032-02-01', NULL)" nowait
check "I-51 one period per skater and date" \
  "SELECT count(*) = 1 FROM axel.skater_section WHERE skater_id = axel_test.id('skater_2') AND section_id = axel_test.id('sec_a1')"
if [ "$mode" = "trigger" ]; then
  single "I-51 trigger guard refuses REPEATABLE READ" "ERROR:  0A000" \
    "BEGIN ISOLATION LEVEL REPEATABLE READ;
     INSERT INTO axel.skater_section (skater_id, section_id, valid_from) VALUES (axel_test.id('skater_3'), axel_test.id('sec_a1'), '2032-01-01');
     COMMIT;"
else
  single "I-51 exclusion constraint is exact under REPEATABLE READ" "COMMIT" \
    "BEGIN ISOLATION LEVEL REPEATABLE READ;
     INSERT INTO axel.skater_section (skater_id, section_id, valid_from) VALUES (axel_test.id('skater_3'), axel_test.id('sec_a1'), '2032-01-01');
     COMMIT;"
fi

# X-03: two concurrent moves of the same activity to different weeks.
scenario "I-53 concurrent moves of one activity" "ERROR:  23514" \
  "DELETE FROM axel.activity_version WHERE activity_version_id = axel_test.id('av_move');
   INSERT INTO axel.activity_version (activity_id, planning_revision_id, planning_week_id, resource_id, day, activity_type, time_mode, time_source,
     start_min, end_min, coach_list_state, group_list_state, participant_list_state, participant_origin)
   VALUES (axel_test.id('act_move'), axel_test.id('rev11'), axel_test.id('pw11'), axel_test.id('res_1'), 3, 'cp', 'individual', 'activity',
     480, 540, 'none', 'none', 'none', 'operational');
   SET CONSTRAINTS ALL IMMEDIATE" \
  "DELETE FROM axel.activity_version WHERE activity_id = axel_test.id('act_move') AND planning_revision_id = axel_test.id('rev10');
   INSERT INTO axel.activity_version (activity_id, planning_revision_id, planning_week_id, resource_id, day, activity_type, time_mode, time_source,
     start_min, end_min, coach_list_state, group_list_state, participant_list_state, participant_origin)
   VALUES (axel_test.id('act_move'), axel_test.id('rev12'), axel_test.id('pw12'), axel_test.id('res_1'), 3, 'cp', 'individual', 'activity',
     480, 540, 'none', 'none', 'none', 'operational')"
check "I-53 the activity keeps exactly one place, in week 11" \
  "SELECT count(*) = 1 AND bool_and(v.planning_week_id = axel_test.id('pw11')) FROM axel.activity_version v
   WHERE v.activity_id = axel_test.id('act_move') AND v.planning_revision_id = axel.working_head_revision(v.planning_week_id)"
single "I-53 placement guard refuses REPEATABLE READ" "ERROR:  0A000" \
  "BEGIN ISOLATION LEVEL REPEATABLE READ;
   UPDATE axel.activity_version SET day = 4, row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_listed');
   COMMIT;"
single "I-53 placement guard accepts SERIALIZABLE" "COMMIT" \
  "BEGIN ISOLATION LEVEL SERIALIZABLE;
   UPDATE axel.activity_version SET day = 4, row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_listed');
   COMMIT;"

# RC-SQL-01: two sessions remove different assignments of one list. Each checks its
# list explicitly (SET CONSTRAINTS) while the other change is uncommitted, so
# without a common lock both checks pass, whatever the timing of the commits.
removal() { # table predicate
  echo "DELETE FROM axel.$1 WHERE activity_version_id = axel_test.id('av_listed') AND $2;
   SET CONSTRAINTS ALL IMMEDIATE"
}
scenario "I-16 two removals that leave a participant" "COMMIT" \
  "$(removal activity_participant 'position = 3')" "$(removal activity_participant 'position = 2')"
scenario "I-16 two removals that empty the participants" "ERROR:  23514: I-16" \
  "$(removal activity_participant 'position = 0')" "$(removal activity_participant 'position = 1')"
scenario "I-16 two removals that empty the groups" "ERROR:  23514: I-16" \
  "$(removal activity_group 'position = 0')" "$(removal activity_group 'position = 1')"
scenario "I-16 two removals that empty the coaches" "ERROR:  23514: I-16" \
  "$(removal activity_coach 'position = 0')" "$(removal activity_coach 'position = 1')"
check "I-16 each listed list keeps its last row" \
  "SELECT (SELECT count(*) FROM axel.activity_coach WHERE activity_version_id = axel_test.id('av_listed')) = 1
      AND (SELECT count(*) FROM axel.activity_group WHERE activity_version_id = axel_test.id('av_listed')) = 1
      AND (SELECT count(*) FROM axel.activity_participant WHERE activity_version_id = axel_test.id('av_listed')) = 1"
scenario "I-16 a list emptied while a row is added" "ERROR:  23514: I-16" \
  "UPDATE axel.activity_version SET coach_list_state = 'none', row_version = row_version + 1 WHERE activity_version_id = axel_test.id('av_listed');
   $(removal activity_coach true)" \
  "INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES (axel_test.id('av_listed'), axel_test.id('coach_1'), 5);
   SET CONSTRAINTS ALL IMMEDIATE"
single "I-16 list guard refuses REPEATABLE READ" "ERROR:  0A000" \
  "BEGIN ISOLATION LEVEL REPEATABLE READ;
   INSERT INTO axel.activity_group (activity_version_id, position, group_id) VALUES (axel_test.id('av_listed'), 5, axel_test.id('group_1'));
   COMMIT;"
serializable="SET TRANSACTION ISOLATION LEVEL SERIALIZABLE"
scenario "I-16 two removals under SERIALIZABLE" "ERROR:  40001" \
  "$serializable;
   DELETE FROM axel.activity_coach WHERE activity_version_id = axel_test.id('av_created') AND position = 0;
   SET CONSTRAINTS ALL IMMEDIATE" \
  "$serializable;
   DELETE FROM axel.activity_coach WHERE activity_version_id = axel_test.id('av_created') AND position = 1;
   SET CONSTRAINTS ALL IMMEDIATE"
# RC-SQL-04: the assignment change sees the merge it waited for.
scenario "I-09 a merge while an assignment is added" "ERROR:  55000: I-09" \
  "UPDATE axel.activity_version SET replaced_by_activity_id = axel_test.id('act_listed'), row_version = row_version + 1
   WHERE activity_version_id = axel_test.id('av_created')" \
  "INSERT INTO axel.activity_coach (activity_version_id, coach_id, position) VALUES (axel_test.id('av_created'), axel_test.id('coach_1'), 5)"
check "I-09 the merged version keeps its one coach" \
  "SELECT count(*) = 1 FROM axel.activity_coach WHERE activity_version_id = axel_test.id('av_created')"

# I-64: simultaneous save attempts.
save_sql() { # workspace attempt [predicate]
  echo "INSERT INTO axel.command_log (actor_account_id, save_attempt_id, workspace_id, action, target_kind, result)
     SELECT account_id, '$2', workspace_id, 'workspace.save', 'workspace', 'saved' FROM axel.edit_workspace WHERE workspace_id = axel_test.id('$1');
   UPDATE axel.edit_workspace SET status = 'saved', saved_attempt_id = '$2', saved_at = now(), workspace_version = workspace_version + 1
     WHERE workspace_id = axel_test.id('$1') ${3:-}"
}
scenario "I-64 the same attempt submitted twice at once" "ERROR:  23505" \
  "$(save_sql ws_1 00000000-0000-4000-8000-00000000c001)" "$(save_sql ws_1 00000000-0000-4000-8000-00000000c001)"
check "I-64 one outcome for the attempt, workspace saved with it" \
  "SELECT (SELECT count(*) FROM axel.command_log WHERE save_attempt_id = '00000000-0000-4000-8000-00000000c001' AND result IN ('saved', 'conflict')) = 1
      AND (SELECT saved_attempt_id = '00000000-0000-4000-8000-00000000c001' FROM axel.edit_workspace WHERE workspace_id = axel_test.id('ws_1'))"
scenario "I-34 two attempts on one workspace, second one refused" "ERROR:  55000" \
  "$(save_sql ws_c2 00000000-0000-4000-8000-00000000c002)" "$(save_sql ws_c2 00000000-0000-4000-8000-00000000c003)"
scenario "I-64 two attempts, the loser's outcome cannot commit" "ERROR:  23514" \
  "$(save_sql ws_c3 00000000-0000-4000-8000-00000000c004 "AND status = 'open'")" \
  "$(save_sql ws_c3 00000000-0000-4000-8000-00000000c005 "AND status = 'open'")"
check "I-64 each workspace saved once, by its winning attempt" \
  "SELECT count(*) = 2 FROM axel.command_log WHERE save_attempt_id IN ('00000000-0000-4000-8000-00000000c002', '00000000-0000-4000-8000-00000000c003',
     '00000000-0000-4000-8000-00000000c004', '00000000-0000-4000-8000-00000000c005') AND result = 'saved'"

# Optimistic versions under concurrency (I-72, I-31).
scenario "I-72 two tabs update one workspace version" "UPDATE 0" \
  "UPDATE axel.edit_workspace SET workspace_version = 1 WHERE workspace_id = axel_test.id('ws_c4') AND workspace_version = 0" \
  "UPDATE axel.edit_workspace SET workspace_version = 1 WHERE workspace_id = axel_test.id('ws_c4') AND workspace_version = 0"
scenario "I-31 two saves on one revision version" "UPDATE 0" \
  "UPDATE axel.planning_revision SET version = version + 1 WHERE planning_revision_id = axel_test.id('rev13') AND version = 0" \
  "UPDATE axel.planning_revision SET version = version + 1 WHERE planning_revision_id = axel_test.id('rev13') AND version = 0"

# Uniqueness under concurrency.
scenario "C-WS two workspaces opened at once" "ERROR:  23505" \
  "INSERT INTO axel.edit_workspace (account_id, section_id, expires_at) VALUES (axel_test.id('user_b'), axel_test.id('sec_a1'), now() + interval '1 day')" \
  "INSERT INTO axel.edit_workspace (account_id, section_id, expires_at) VALUES (axel_test.id('user_b'), axel_test.id('sec_a1'), now() + interval '1 day')"
scenario "I-08 two drafts opened at once" "ERROR:  23505" \
  "INSERT INTO axel.planning_revision (planning_week_id, created_by_account_id, revision_no, state_origin) VALUES (axel_test.id('pw14'), axel_test.id('user_1'), 1, 'command')" \
  "INSERT INTO axel.planning_revision (planning_week_id, created_by_account_id, revision_no, state_origin) VALUES (axel_test.id('pw14'), axel_test.id('user_2'), 2, 'command')"
scenario "T-12 one template name created twice at once" "ERROR:  23505" \
  "INSERT INTO axel.template (section_id, source_planning_week_id, name) VALUES (axel_test.id('sec_a1'), axel_test.id('pw12'), 'Concurrent base')" \
  "INSERT INTO axel.template (section_id, source_planning_week_id, name) VALUES (axel_test.id('sec_a1'), axel_test.id('pw12'), 'CONCURRENT BASE')"

# RC-SQL-02: commands of one workspace are appended one after the other. The second
# session sees the first command, so the append guard answers (23514) before the
# primary key would (23505, probed in suite 07).
command_sql() { # seq generated-identifier-suffix [depends_on]
  local depends_on="${3:-}"
  echo "INSERT INTO axel.workspace_command (workspace_id, seq, command_id, action, payload, generated_ids, depends_on)
   VALUES (axel_test.id('ws_c5'), $1, gen_random_uuid(), 'activity.create', '{}',
     '{\"activity_id\": \"00000000-0000-4000-8000-0000000007$2\"}', '{$depends_on}')"
}
scenario "RC-08a two commands with one seq" "ERROR:  23514: RC-08a" "$(command_sql 1 a1)" "$(command_sql 1 a2)"
scenario "I-70 two commands with one generated identifier" "ERROR:  23514: I-70" "$(command_sql 2 b1)" "$(command_sql 3 b1)"
scenario "RC-08a a lower seq appended second" "ERROR:  23514: RC-08a" "$(command_sql 5 c1)" "$(command_sql 4 c2)"
scenario "RC-08a two distinct commands both commit" "COMMIT" "$(command_sql 6 d1)" "$(command_sql 7 d2)"
scenario "RC-08a a command depends on the one it waited for" "COMMIT" "$(command_sql 8 e1)" "$(command_sql 9 e2 8)"
single "RC-08a append refuses REPEATABLE READ" "ERROR:  0A000" \
  "BEGIN ISOLATION LEVEL REPEATABLE READ;
   $(command_sql 10 f1);
   COMMIT;"
scenario "I-70 one generated identifier under SERIALIZABLE" "ERROR:  40001" \
  "$serializable;
   $(command_sql 11 f2)" \
  "$serializable;
   $(command_sql 12 f2)"
check "RC-08a, I-70 stored commands: expected seqs, distinct identifiers" \
  "SELECT array_agg(seq ORDER BY seq) = '{1,2,5,6,7,8,9,11}' AND count(DISTINCT generated_ids) = count(*)
   FROM axel.workspace_command WHERE workspace_id = axel_test.id('ws_c5')"
