-- M02 identity, organisation, seasons and sections (6 entities):
-- organisation, season, section, section_season, account, external_identity.
-- Logical model v0.3, sections 2.1 and 2.2.
SET LOCAL ROLE axel_owner;

CREATE TABLE axel.organisation (
  organisation_id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organisation_pk PRIMARY KEY (organisation_id),
  CONSTRAINT organisation_code_uk UNIQUE (code),
  CONSTRAINT organisation_code_ck CHECK (btrim(code) <> ''),
  CONSTRAINT organisation_name_ck CHECK (btrim(name) <> '')
);

CREATE TABLE axel.season (
  season_id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  starts_on date,
  ends_on date,
  CONSTRAINT season_pk PRIMARY KEY (season_id),
  CONSTRAINT season_code_uk UNIQUE (code),
  CONSTRAINT season_code_ck CHECK (btrim(code) <> ''),
  CONSTRAINT season_period_ck CHECK (ends_on > starts_on)
);

CREATE TABLE axel.section (
  section_id uuid NOT NULL DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  timezone text NOT NULL,
  CONSTRAINT section_pk PRIMARY KEY (section_id),
  CONSTRAINT section_organisation_fk FOREIGN KEY (organisation_id) REFERENCES axel.organisation (organisation_id),
  CONSTRAINT section_code_uk UNIQUE (organisation_id, code),
  CONSTRAINT section_code_ck CHECK (btrim(code) <> ''),
  CONSTRAINT section_name_ck CHECK (btrim(name) <> ''),
  CONSTRAINT section_timezone_ck CHECK (btrim(timezone) <> '')
);

CREATE TABLE axel.section_season (
  section_id uuid NOT NULL,
  season_id uuid NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT section_season_pk PRIMARY KEY (section_id, season_id),
  CONSTRAINT section_season_section_fk FOREIGN KEY (section_id) REFERENCES axel.section (section_id),
  CONSTRAINT section_season_season_fk FOREIGN KEY (season_id) REFERENCES axel.season (season_id)
);

CREATE TABLE axel.account (
  account_id uuid NOT NULL DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CONSTRAINT account_pk PRIMARY KEY (account_id),
  CONSTRAINT account_kind_ck CHECK (kind IN ('human', 'system')),
  CONSTRAINT account_status_ck CHECK (status IN ('active', 'suspended', 'closed')),
  CONSTRAINT account_closed_ck CHECK ((status = 'closed') = (closed_at IS NOT NULL))
);

CREATE TABLE axel.external_identity (
  external_identity_id uuid NOT NULL DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  provider text NOT NULL,
  subject text NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT external_identity_pk PRIMARY KEY (external_identity_id),
  CONSTRAINT external_identity_account_fk FOREIGN KEY (account_id) REFERENCES axel.account (account_id),
  CONSTRAINT external_identity_subject_uk UNIQUE (provider, subject),
  CONSTRAINT external_identity_provider_ck CHECK (btrim(provider) <> ''),
  CONSTRAINT external_identity_subject_ck CHECK (btrim(subject) <> ''),
  CONSTRAINT external_identity_revoked_ck CHECK (revoked_at IS NULL OR revoked_at >= linked_at)
);
-- At most one non-revoked identity per account and provider.
CREATE UNIQUE INDEX external_identity_active_uk ON axel.external_identity (account_id, provider) WHERE revoked_at IS NULL;

-- Non-personal seed: the system account that runs imports (I-38).
INSERT INTO axel.account (account_id, kind, status) VALUES ('00000000-0000-4000-8000-000000000001', 'system', 'active');

COMMENT ON TABLE axel.organisation IS 'Model 2.2: organisation';
COMMENT ON TABLE axel.season IS 'Model 2.2: season; the source gives only the code';
COMMENT ON TABLE axel.section IS 'Model 2.2: section of an organisation';
COMMENT ON TABLE axel.section_season IS 'Model 2.2: a section opened for a season; scopes planning weeks and extractions';
COMMENT ON TABLE axel.account IS 'Model 2.1: identity used for authorisation and audit. Seed 00000000-0000-4000-8000-000000000001 is the import system account';
COMMENT ON TABLE axel.external_identity IS 'Model 2.1: verified identity provider subject of an account (I-56)';
