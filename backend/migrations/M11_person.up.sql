-- An explicit link between verified identities. Existing profiles and imports
-- remain valid without a link. Never infer one from a display label.
SET LOCAL ROLE axel_owner;

ALTER TABLE axel.coach ADD CONSTRAINT coach_org_id_uk UNIQUE (organisation_id, coach_id);
ALTER TABLE axel.skater ADD CONSTRAINT skater_org_id_uk UNIQUE (organisation_id, skater_id);
ALTER TABLE axel.account ADD CONSTRAINT account_id_kind_uk UNIQUE (account_id, kind);

CREATE TABLE axel.person (
  person_id uuid NOT NULL DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL CONSTRAINT person_organisation_fk REFERENCES axel.organisation (organisation_id),
  coach_id uuid UNIQUE,
  skater_id uuid UNIQUE,
  account_id uuid,
  account_kind text GENERATED ALWAYS AS ('human'::text) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT person_pk PRIMARY KEY (person_id),
  CONSTRAINT person_profile_ck CHECK (num_nonnulls(coach_id, skater_id, account_id) > 0),
  CONSTRAINT person_account_uk UNIQUE (account_id, organisation_id),
  CONSTRAINT person_account_fk FOREIGN KEY (account_id, account_kind)
    REFERENCES axel.account (account_id, kind),
  CONSTRAINT person_coach_fk FOREIGN KEY (organisation_id, coach_id)
    REFERENCES axel.coach (organisation_id, coach_id),
  CONSTRAINT person_skater_fk FOREIGN KEY (organisation_id, skater_id)
    REFERENCES axel.skater (organisation_id, skater_id)
);
CREATE INDEX person_org_ix ON axel.person (organisation_id);
COMMENT ON TABLE axel.person IS 'M11: organisation-scoped person linking verified profiles, independent of login provider.';
-- Identity resolution stays owner-only until application authorization exists.
ALTER TABLE axel.person ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON axel.person FROM PUBLIC, axel_app, axel_import;
