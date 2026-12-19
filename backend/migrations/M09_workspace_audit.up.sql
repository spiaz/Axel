-- M09 workspaces, audit and retention (4 entities): edit_workspace,
-- workspace_command, command_log, retention_policy.
-- Logical model v0.3, sections 2.10, 2.11 and 10 (RC-08, RC-08a).
--
-- The database stores and guards workspace data; it does not perform Apply or
-- Save. What the backend command layer must still do is listed in
-- backend/docs/invariant-coverage.md.
SET LOCAL ROLE axel_owner;

CREATE TABLE axel.retention_policy (
  data_category text NOT NULL,
  retention_interval interval,
  purge_mode text,
  last_run_at timestamptz,
  CONSTRAINT retention_policy_pk PRIMARY KEY (data_category),
  CONSTRAINT retention_policy_category_ck CHECK (data_category ~ '^[a-z][a-z0-9_]*$'),
  CONSTRAINT retention_policy_interval_ck CHECK (retention_interval > interval '0'),
  CONSTRAINT retention_policy_purge_mode_ck CHECK (purge_mode IN ('delete', 'anonymise')),
  -- A purge mode is chosen together with a duration (B-3); null interval: no purge (I-39).
  CONSTRAINT retention_policy_mode_ck CHECK (retention_interval IS NULL OR purge_mode IS NOT NULL)
);

CREATE TABLE axel.edit_workspace (
  workspace_id uuid NOT NULL DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  section_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  expiry_warned_at timestamptz,
  workspace_version integer NOT NULL DEFAULT 0,
  saved_at timestamptz,
  saved_attempt_id uuid,
  last_conflict jsonb,
  CONSTRAINT edit_workspace_pk PRIMARY KEY (workspace_id),
  CONSTRAINT edit_workspace_account_fk FOREIGN KEY (account_id) REFERENCES axel.account (account_id),
  CONSTRAINT edit_workspace_section_fk FOREIGN KEY (section_id) REFERENCES axel.section (section_id),
  CONSTRAINT edit_workspace_status_ck CHECK (status IN ('open', 'saved', 'discarded', 'expired')),
  CONSTRAINT edit_workspace_version_ck CHECK (workspace_version >= 0),
  CONSTRAINT edit_workspace_saved_ck CHECK ((status = 'saved') = (saved_attempt_id IS NOT NULL)
    AND (status = 'saved') = (saved_at IS NOT NULL)),
  CONSTRAINT edit_workspace_expiry_ck CHECK (expires_at > created_at),
  CONSTRAINT edit_workspace_conflict_ck CHECK (last_conflict IS NULL OR jsonb_typeof(last_conflict) = 'object')
);
-- C-WS: one open or expired workspace per account and section.
CREATE UNIQUE INDEX edit_workspace_active_uk ON axel.edit_workspace (account_id, section_id) WHERE status IN ('open', 'expired');
CREATE INDEX edit_workspace_account_ix ON axel.edit_workspace (account_id);

CREATE TABLE axel.workspace_command (
  workspace_id uuid NOT NULL,
  seq integer NOT NULL,
  command_id uuid NOT NULL,
  action text NOT NULL,
  payload jsonb NOT NULL,
  generated_ids jsonb NOT NULL DEFAULT '{}'::jsonb,
  observed_content jsonb,
  depends_on integer[] NOT NULL DEFAULT '{}',
  preconditions jsonb NOT NULL DEFAULT '{}'::jsonb,
  applied_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workspace_command_pk PRIMARY KEY (workspace_id, seq),
  CONSTRAINT workspace_command_workspace_fk FOREIGN KEY (workspace_id) REFERENCES axel.edit_workspace (workspace_id),
  CONSTRAINT workspace_command_command_uk UNIQUE (command_id),
  CONSTRAINT workspace_command_seq_ck CHECK (seq >= 1),
  CONSTRAINT workspace_command_action_ck CHECK (btrim(action) <> ''),
  CONSTRAINT workspace_command_payload_ck CHECK (jsonb_typeof(payload) = 'object'),
  CONSTRAINT workspace_command_preconditions_ck CHECK (jsonb_typeof(preconditions) = 'object'),
  -- I-70: generated identifiers are UUID strings in an object (any nesting).
  CONSTRAINT workspace_command_generated_ids_ck CHECK (
    jsonb_typeof(generated_ids) = 'object'
    AND NOT jsonb_path_exists(generated_ids, 'strict $.** ? (@.type() == "number" || @.type() == "boolean" || @.type() == "null")')
    AND NOT jsonb_path_exists(generated_ids,
      'strict $.** ? (@.type() == "string" && !(@ like_regex "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"))')),
  CONSTRAINT workspace_command_depends_ck CHECK (array_position(depends_on, NULL) IS NULL)
);

CREATE TABLE axel.command_log (
  command_log_id uuid NOT NULL DEFAULT gen_random_uuid(),
  actor_account_id uuid,
  planning_revision_id uuid,
  command_id uuid,
  save_attempt_id uuid,
  workspace_id uuid,
  section_id uuid,
  action text NOT NULL,
  target_kind text NOT NULL,
  target_id uuid,
  base_version integer,
  result text NOT NULL,
  outcome_code text,
  before jsonb,
  after jsonb,
  reason text,
  at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT command_log_pk PRIMARY KEY (command_log_id),
  CONSTRAINT command_log_actor_fk FOREIGN KEY (actor_account_id) REFERENCES axel.account (account_id),
  CONSTRAINT command_log_revision_fk FOREIGN KEY (planning_revision_id) REFERENCES axel.planning_revision (planning_revision_id),
  CONSTRAINT command_log_section_fk FOREIGN KEY (section_id) REFERENCES axel.section (section_id),
  CONSTRAINT command_log_result_ck CHECK (result IN ('applied', 'saved', 'refused', 'conflict', 'exported', 'imported')),
  CONSTRAINT command_log_action_ck CHECK (btrim(action) <> ''),
  CONSTRAINT command_log_target_kind_ck CHECK (btrim(target_kind) <> ''),
  -- I-38: every row except an unauthenticated refusal names its actor.
  CONSTRAINT command_log_actor_ck CHECK (result = 'refused' OR actor_account_id IS NOT NULL),
  -- I-64: save outcomes and applied rows carry their attempt, workspace and actor.
  CONSTRAINT command_log_outcome_ck CHECK (result NOT IN ('saved', 'conflict')
    OR (save_attempt_id IS NOT NULL AND workspace_id IS NOT NULL)),
  CONSTRAINT command_log_applied_ck CHECK (result <> 'applied'
    OR (command_id IS NOT NULL AND save_attempt_id IS NOT NULL AND workspace_id IS NOT NULL)),
  -- I-64, I-73: an outcome, and only an outcome, carries the section of its
  -- workspace (set by command_log_section_tg), so that a retry is still answered
  -- within its section once the workspace is purged.
  CONSTRAINT command_log_section_ck CHECK ((result IN ('saved', 'conflict')) = (section_id IS NOT NULL)),
  CONSTRAINT command_log_outcome_code_ck CHECK (result NOT IN ('refused', 'conflict') OR btrim(coalesce(outcome_code, '')) <> '')
);
-- I-64: at most one outcome per save attempt; a command is applied at most once.
CREATE UNIQUE INDEX command_log_attempt_outcome_uk ON axel.command_log (save_attempt_id) WHERE result IN ('saved', 'conflict');
CREATE UNIQUE INDEX command_log_command_applied_uk ON axel.command_log (command_id) WHERE result = 'applied';
CREATE INDEX command_log_attempt_ix ON axel.command_log (save_attempt_id) WHERE save_attempt_id IS NOT NULL;
CREATE INDEX command_log_revision_ix ON axel.command_log (planning_revision_id) WHERE planning_revision_id IS NOT NULL;

-- Reads a workspace's status and locks the workspace for its commands: two
-- commands of one workspace are appended one after the other, each seeing the
-- other's row. A share lock would let both pass the checks below. NO KEY UPDATE
-- does not block foreign-key checks.
CREATE FUNCTION axel.lock_workspace_status(p_workspace uuid) RETURNS text
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT w.status FROM axel.edit_workspace w WHERE w.workspace_id = p_workspace FOR NO KEY UPDATE
$$;

-- I-74: commands of an expired workspace are purged only through the
-- `workspace` retention category, which purges nothing while its interval is null.
CREATE FUNCTION axel.workspace_purge_allowed(p_workspace uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((
    SELECT w.status IN ('saved', 'discarded')
        OR (w.status = 'expired' AND p.retention_interval IS NOT NULL AND w.expires_at + p.retention_interval <= now())
    FROM axel.edit_workspace w
    LEFT JOIN axel.retention_policy p ON p.data_category = 'workspace'
    WHERE w.workspace_id = p_workspace), false)
$$;

-- I-72, I-73, I-74: ownership is immutable; status follows the workspace life
-- cycle; the version moves by at most one per update.
CREATE FUNCTION axel.guard_edit_workspace() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'open' THEN
      RAISE EXCEPTION 'C-WS: a workspace is created open' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF NOT axel.workspace_purge_allowed(OLD.workspace_id) THEN
      RAISE EXCEPTION 'I-74: workspace % cannot be purged in state %', OLD.workspace_id, OLD.status USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.workspace_id <> OLD.workspace_id OR NEW.account_id <> OLD.account_id
     OR NEW.section_id <> OLD.section_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'I-73: workspace identity and ownership are immutable' USING ERRCODE = '55000';
  END IF;
  IF OLD.status IN ('saved', 'discarded') THEN
    RAISE EXCEPTION 'I-34: a % workspace is closed', OLD.status USING ERRCODE = '55000';
  END IF;
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN
       (('open', 'saved'), ('open', 'discarded'), ('open', 'expired'),
        ('expired', 'open'), ('expired', 'saved'), ('expired', 'discarded')) THEN
    RAISE EXCEPTION 'I-74: workspace transition % to % is not allowed', OLD.status, NEW.status USING ERRCODE = '55000';
  END IF;
  IF NEW.workspace_version NOT IN (OLD.workspace_version, OLD.workspace_version + 1) THEN
    RAISE EXCEPTION 'I-72: workspace_version increases by at most one per update' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER edit_workspace_guard_tg BEFORE INSERT OR UPDATE OR DELETE ON axel.edit_workspace
  FOR EACH ROW EXECUTE FUNCTION axel.guard_edit_workspace();

-- I-64 at commit: a workspace marked saved names a `saved` outcome of the same
-- attempt, workspace and owner.
CREATE FUNCTION axel.check_workspace_saved() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status = 'saved' AND NOT EXISTS (
       SELECT 1 FROM axel.command_log c
       WHERE c.save_attempt_id = NEW.saved_attempt_id AND c.result = 'saved'
         AND c.workspace_id = NEW.workspace_id AND c.actor_account_id = NEW.account_id) THEN
    RAISE EXCEPTION 'I-64: workspace % is saved without the saved outcome of its attempt', NEW.workspace_id USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER edit_workspace_saved_tg AFTER UPDATE ON axel.edit_workspace
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION axel.check_workspace_saved();

-- RC-08a: commands are appended to an open workspace only; payload, generated
-- identifiers and observed content never change (a rebase updates the
-- preconditions only); commands are purged only with a closed workspace.
CREATE FUNCTION axel.guard_workspace_command() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  workspace_status text;
  last_seq integer;
  new_ids text[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT axel.workspace_purge_allowed(OLD.workspace_id) THEN
      RAISE EXCEPTION 'I-74: commands of an open or retained workspace are not purged' USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;

  workspace_status := axel.lock_workspace_status(NEW.workspace_id);
  IF TG_OP = 'UPDATE' THEN
    IF NEW.workspace_id <> OLD.workspace_id OR NEW.seq <> OLD.seq OR NEW.command_id <> OLD.command_id
       OR NEW.action <> OLD.action OR NEW.payload <> OLD.payload OR NEW.generated_ids <> OLD.generated_ids
       OR NEW.observed_content IS DISTINCT FROM OLD.observed_content OR NEW.depends_on <> OLD.depends_on
       OR NEW.applied_at <> OLD.applied_at THEN
      RAISE EXCEPTION 'I-70: a stored command changes only its preconditions (rebase)' USING ERRCODE = '55000';
    END IF;
    IF workspace_status NOT IN ('open', 'expired') THEN
      RAISE EXCEPTION 'I-34: commands of a % workspace cannot be rebased', workspace_status USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;

  -- A REPEATABLE READ snapshot would miss a command committed while this one
  -- waited for the lock.
  PERFORM axel.refuse_repeatable_read('RC-08a');
  IF workspace_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'I-74: commands are applied to an open workspace only (status %)', workspace_status USING ERRCODE = '55000';
  END IF;
  SELECT max(c.seq) INTO last_seq FROM axel.workspace_command c WHERE c.workspace_id = NEW.workspace_id;
  IF NEW.seq <= coalesce(last_seq, 0) THEN
    RAISE EXCEPTION 'RC-08a: commands are appended in seq order' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(NEW.depends_on) AS d(seq)
             WHERE d.seq >= NEW.seq
                OR NOT EXISTS (SELECT 1 FROM axel.workspace_command c WHERE c.workspace_id = NEW.workspace_id AND c.seq = d.seq))
     OR cardinality(NEW.depends_on) <> (SELECT count(DISTINCT d) FROM unnest(NEW.depends_on) AS d) THEN
    RAISE EXCEPTION 'RC-08a: depends_on names distinct earlier commands of the same workspace' USING ERRCODE = '23514';
  END IF;
  SELECT array_agg(x #>> '{}') INTO new_ids
  FROM jsonb_path_query(NEW.generated_ids, 'strict $.** ? (@.type() == "string")') AS x;
  IF cardinality(new_ids) <> (SELECT count(DISTINCT i) FROM unnest(new_ids) AS i)
     OR EXISTS (SELECT 1 FROM axel.workspace_command c
                CROSS JOIN LATERAL jsonb_path_query(c.generated_ids, 'strict $.** ? (@.type() == "string")') AS y
                WHERE c.workspace_id = NEW.workspace_id AND (y #>> '{}') = ANY (new_ids)) THEN
    RAISE EXCEPTION 'I-70: a generated identifier is used once in a workspace' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER workspace_command_guard_tg BEFORE INSERT OR UPDATE OR DELETE ON axel.workspace_command
  FOR EACH ROW EXECUTE FUNCTION axel.guard_workspace_command();

-- I-64: an outcome takes its section from its workspace, whose owner and section
-- never change (I-73). A caller cannot record another section.
CREATE FUNCTION axel.set_outcome_section() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  workspace_section uuid;
BEGIN
  SELECT w.section_id INTO workspace_section FROM axel.edit_workspace w WHERE w.workspace_id = NEW.workspace_id;
  IF NEW.section_id <> workspace_section THEN
    RAISE EXCEPTION 'I-73: the outcome names another section than its workspace' USING ERRCODE = '23514';
  END IF;
  NEW.section_id := workspace_section;
  RETURN NEW;
END
$$;
CREATE TRIGGER command_log_section_tg BEFORE INSERT ON axel.command_log
  FOR EACH ROW WHEN (NEW.result IN ('saved', 'conflict')) EXECUTE FUNCTION axel.set_outcome_section();

-- I-64 at commit: the rows of one save attempt are bound to one workspace and
-- its owner; applied rows exist only with a `saved` outcome; a conflict applies
-- nothing; a saved outcome closes the workspace with the same attempt.
CREATE FUNCTION axel.check_command_log_attempt() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.save_attempt_id IS NULL THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM axel.command_log c
             WHERE c.save_attempt_id = NEW.save_attempt_id
               AND (c.workspace_id IS DISTINCT FROM NEW.workspace_id OR c.actor_account_id IS DISTINCT FROM NEW.actor_account_id)) THEN
    RAISE EXCEPTION 'I-64: save attempt % is bound to another workspace or account', NEW.save_attempt_id USING ERRCODE = '23514';
  END IF;
  IF NEW.result IN ('applied', 'saved', 'conflict') AND NOT EXISTS (
       SELECT 1 FROM axel.edit_workspace w WHERE w.workspace_id = NEW.workspace_id AND w.account_id = NEW.actor_account_id) THEN
    RAISE EXCEPTION 'I-73: the actor does not own workspace %', NEW.workspace_id USING ERRCODE = '23514';
  END IF;
  IF NEW.result = 'applied' AND NOT EXISTS (
       SELECT 1 FROM axel.command_log c WHERE c.save_attempt_id = NEW.save_attempt_id AND c.result = 'saved') THEN
    RAISE EXCEPTION 'I-35: an applied command is recorded with the saved outcome of its attempt' USING ERRCODE = '23514';
  END IF;
  IF NEW.result IN ('applied', 'conflict') AND EXISTS (
       SELECT 1 FROM axel.command_log c WHERE c.save_attempt_id = NEW.save_attempt_id AND c.result = 'conflict')
     AND EXISTS (
       SELECT 1 FROM axel.command_log c WHERE c.save_attempt_id = NEW.save_attempt_id AND c.result = 'applied') THEN
    RAISE EXCEPTION 'I-63: a conflicting save attempt applies nothing' USING ERRCODE = '23514';
  END IF;
  IF NEW.result = 'saved' AND NOT EXISTS (
       SELECT 1 FROM axel.edit_workspace w
       WHERE w.workspace_id = NEW.workspace_id AND w.status = 'saved' AND w.saved_attempt_id = NEW.save_attempt_id) THEN
    RAISE EXCEPTION 'I-64: a saved outcome closes its workspace with the same attempt' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER command_log_attempt_tg AFTER INSERT ON axel.command_log
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION axel.check_command_log_attempt();

-- Ownership-bound lookup of a recorded save outcome (I-64, I-73). The backend
-- passes the authenticated account and the section; another account's attempt
-- identifier returns nothing. It reads the audit row only: the recorded actor
-- owned the workspace (command_log_attempt_tg), and the answer must outlive the
-- workspace, which may be purged as soon as it is saved or discarded.
CREATE FUNCTION axel.save_attempt_outcome(p_actor uuid, p_section uuid, p_save_attempt uuid)
RETURNS TABLE (command_log_id uuid, workspace_id uuid, result text, outcome_code text, at timestamptz)
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT c.command_log_id, c.workspace_id, c.result, c.outcome_code, c.at
  FROM axel.command_log c
  WHERE c.save_attempt_id = p_save_attempt
    AND c.result IN ('saved', 'conflict')
    AND c.actor_account_id = p_actor
    AND c.section_id = p_section
$$;

-- Non-personal seed: retention categories without duration (B-3, I-39).
INSERT INTO axel.retention_policy (data_category) VALUES
  ('raw_archive'), ('workspace'), ('audit'), ('label_snapshot'), ('operational_history');

COMMENT ON TABLE axel.edit_workspace IS 'Model 2.10: persistent workspace of one account in one section (C-WS); workspace_version for tabs (I-72)';
COMMENT ON TABLE axel.workspace_command IS 'Model 2.10: applied, unsaved command with identifiers and observed content fixed at Apply (RC-08a)';
COMMENT ON TABLE axel.command_log IS 'Model 2.11: append-only audit; one outcome row per save attempt (I-37, I-64)';
COMMENT ON TABLE axel.retention_policy IS 'Model 2.11: retention per data category; null interval means no automatic purge (B-3)';
