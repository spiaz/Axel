-- M08 roles, permissions and grants (4 entities): role, permission,
-- role_permission, access_grant. Logical model v0.3, section 2.9.
--
-- Seeds are codes only. The permission matrix (role_permission), the allowed
-- scopes of each permission and every grant are business decision B-2: none is
-- seeded here.
SET LOCAL ROLE axel_owner;

CREATE TABLE axel.role (
  role_code text NOT NULL,
  label text NOT NULL,
  description text,
  CONSTRAINT role_pk PRIMARY KEY (role_code),
  CONSTRAINT role_code_ck CHECK (role_code ~ '^[a-z][a-z0-9_]*$'),
  CONSTRAINT role_label_ck CHECK (btrim(label) <> '')
);

CREATE TABLE axel.permission (
  permission_code text NOT NULL,
  label text NOT NULL,
  description text,
  allowed_scopes text[] NOT NULL DEFAULT '{}',
  CONSTRAINT permission_pk PRIMARY KEY (permission_code),
  CONSTRAINT permission_code_ck CHECK (permission_code ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
  CONSTRAINT permission_label_ck CHECK (btrim(label) <> ''),
  CONSTRAINT permission_scopes_ck CHECK (axel.is_identifier_set(allowed_scopes)
    AND allowed_scopes <@ ARRAY['organisation', 'section', 'planning_week', 'coach']::text[])
);

CREATE TABLE axel.role_permission (
  role_code text NOT NULL,
  permission_code text NOT NULL,
  CONSTRAINT role_permission_pk PRIMARY KEY (role_code, permission_code),
  CONSTRAINT role_permission_role_fk FOREIGN KEY (role_code) REFERENCES axel.role (role_code),
  CONSTRAINT role_permission_permission_fk FOREIGN KEY (permission_code) REFERENCES axel.permission (permission_code)
);
CREATE INDEX role_permission_permission_ix ON axel.role_permission (permission_code);

CREATE TABLE axel.access_grant (
  access_grant_id uuid NOT NULL DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  role_code text NOT NULL,
  scope_kind text NOT NULL,
  organisation_id uuid,
  section_id uuid,
  planning_week_id uuid,
  coach_id uuid,
  granted_by_account_id uuid NOT NULL,
  revoked_by_account_id uuid,
  starts_on date NOT NULL,
  ends_on date,
  reason text,
  revoked_at timestamptz,
  CONSTRAINT access_grant_pk PRIMARY KEY (access_grant_id),
  CONSTRAINT access_grant_account_fk FOREIGN KEY (account_id) REFERENCES axel.account (account_id),
  CONSTRAINT access_grant_role_fk FOREIGN KEY (role_code) REFERENCES axel.role (role_code),
  CONSTRAINT access_grant_organisation_fk FOREIGN KEY (organisation_id) REFERENCES axel.organisation (organisation_id),
  CONSTRAINT access_grant_section_fk FOREIGN KEY (section_id) REFERENCES axel.section (section_id),
  CONSTRAINT access_grant_week_fk FOREIGN KEY (planning_week_id) REFERENCES axel.planning_week (planning_week_id),
  CONSTRAINT access_grant_coach_fk FOREIGN KEY (coach_id) REFERENCES axel.coach (coach_id),
  CONSTRAINT access_grant_granted_by_fk FOREIGN KEY (granted_by_account_id) REFERENCES axel.account (account_id),
  CONSTRAINT access_grant_revoked_by_fk FOREIGN KEY (revoked_by_account_id) REFERENCES axel.account (account_id),
  -- I-30: the scope kind names exactly one scope column; there is no "null means everything".
  CONSTRAINT access_grant_scope_kind_ck CHECK (scope_kind IN ('organisation', 'section', 'planning_week', 'coach')),
  CONSTRAINT access_grant_scope_ck CHECK (
    num_nonnulls(organisation_id, section_id, planning_week_id, coach_id) = 1
    AND (scope_kind = 'organisation') = (organisation_id IS NOT NULL)
    AND (scope_kind = 'section') = (section_id IS NOT NULL)
    AND (scope_kind = 'planning_week') = (planning_week_id IS NOT NULL)
    AND (scope_kind = 'coach') = (coach_id IS NOT NULL)),
  CONSTRAINT access_grant_organisation_reason_ck CHECK (scope_kind <> 'organisation' OR btrim(coalesce(reason, '')) <> ''),
  CONSTRAINT access_grant_period_ck CHECK (ends_on >= starts_on),
  CONSTRAINT access_grant_revoked_ck CHECK ((revoked_at IS NULL) = (revoked_by_account_id IS NULL))
);
CREATE INDEX access_grant_account_ix ON axel.access_grant (account_id);
CREATE INDEX access_grant_role_ix ON axel.access_grant (role_code);

-- I-30: grants go to human accounts; an organisation grant only carries
-- permissions declared organisation-wide. Checked on grants, on new role
-- permissions and on changed allowed scopes.
CREATE FUNCTION axel.check_access_grant() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM axel.account a WHERE a.account_id = NEW.account_id AND a.kind <> 'human') THEN
    RAISE EXCEPTION 'I-30: system accounts hold no grant' USING ERRCODE = '23514';
  END IF;
  IF NEW.scope_kind = 'organisation' AND NEW.revoked_at IS NULL AND EXISTS (
       SELECT 1 FROM axel.role_permission rp JOIN axel.permission p ON p.permission_code = rp.permission_code
       WHERE rp.role_code = NEW.role_code AND NOT ('organisation' = ANY (p.allowed_scopes))) THEN
    RAISE EXCEPTION 'I-30: role % has permissions that are not organisation-wide', NEW.role_code USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER access_grant_scope_tg BEFORE INSERT OR UPDATE ON axel.access_grant
  FOR EACH ROW EXECUTE FUNCTION axel.check_access_grant();

CREATE FUNCTION axel.check_role_permission() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_TABLE_NAME = 'role_permission' THEN
    IF EXISTS (SELECT 1 FROM axel.access_grant g WHERE g.role_code = NEW.role_code AND g.scope_kind = 'organisation' AND g.revoked_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM axel.permission p WHERE p.permission_code = NEW.permission_code AND 'organisation' = ANY (p.allowed_scopes)) THEN
      RAISE EXCEPTION 'I-30: role % holds an organisation grant; permission % is not organisation-wide', NEW.role_code, NEW.permission_code
        USING ERRCODE = '23514';
    END IF;
  ELSIF NOT ('organisation' = ANY (NEW.allowed_scopes)) AND EXISTS (
          SELECT 1 FROM axel.role_permission rp JOIN axel.access_grant g ON g.role_code = rp.role_code
          WHERE rp.permission_code = NEW.permission_code AND g.scope_kind = 'organisation' AND g.revoked_at IS NULL) THEN
    RAISE EXCEPTION 'I-30: permission % is used by an organisation grant', NEW.permission_code USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER role_permission_scope_tg BEFORE INSERT OR UPDATE ON axel.role_permission
  FOR EACH ROW EXECUTE FUNCTION axel.check_role_permission();
CREATE TRIGGER permission_scope_tg BEFORE UPDATE ON axel.permission
  FOR EACH ROW EXECUTE FUNCTION axel.check_role_permission();

-- Proposed codes of model 2.9 (labels only; the matrix is B-2).
INSERT INTO axel.role (role_code, label, description) VALUES
  ('administrator', 'Administrator', 'Proposed role code; permissions are business decision B-2'),
  ('planning_editor', 'Planning editor', 'Proposed role code; permissions are business decision B-2'),
  ('validator', 'Validator', 'Proposed role code; permissions are business decision B-2'),
  ('publisher', 'Publisher', 'Proposed role code; permissions are business decision B-2'),
  ('coach', 'Coach', 'Proposed role code; permissions are business decision B-2'),
  ('read_only_staff', 'Read-only staff', 'Proposed role code; permissions are business decision B-2');

INSERT INTO axel.permission (permission_code, label, description) VALUES
  ('planning.read', 'Read planning', 'Allowed scopes to be set with B-2'),
  ('planning.edit_draft', 'Edit draft planning', 'Allowed scopes to be set with B-2'),
  ('planning.validate', 'Validate planning', 'Allowed scopes to be set with B-2'),
  ('planning.publish', 'Publish planning', 'Allowed scopes to be set with B-2'),
  ('planning.reopen', 'Reopen planning', 'Allowed scopes to be set with B-2'),
  ('publication.withdraw', 'Withdraw a publication', 'Allowed scopes to be set with B-2 and B-14'),
  ('participants.view', 'View participants', 'Allowed scopes to be set with B-2 and B-8'),
  ('export.pdf', 'Export PDF', 'Allowed scopes to be set with B-2'),
  ('export.participant_labels', 'Print participant labels', 'Allowed scopes to be set with B-2 and B-8'),
  ('import.run', 'Run an import', 'Allowed scopes to be set with B-2'),
  ('grant.manage', 'Manage grants', 'Allowed scopes to be set with B-2'),
  ('audit.read', 'Read the audit log', 'Allowed scopes to be set with B-2'),
  ('reference.manage', 'Manage reference data', 'Allowed scopes to be set with B-2');

COMMENT ON TABLE axel.role IS 'Model 2.9: role code; proposed codes seeded, matrix pending (B-2)';
COMMENT ON TABLE axel.permission IS 'Model 2.9: permission code; allowed_scopes empty until B-2';
COMMENT ON TABLE axel.role_permission IS 'Model 2.9: permission matrix; empty until B-2';
COMMENT ON TABLE axel.access_grant IS 'Model 2.9: scoped grant of a role to a human account (I-30)';
