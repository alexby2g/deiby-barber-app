CREATE TABLE IF NOT EXISTS client_identity (client_id uuid PRIMARY KEY REFERENCES clients(id), code text NOT NULL UNIQUE DEFAULT upper(replace(gen_random_uuid()::text,'-','')) CHECK(code ~ '^[A-F0-9]{32}$'));

CREATE TABLE IF NOT EXISTS referral_config (singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), active boolean NOT NULL DEFAULT false, benefit text NOT NULL DEFAULT '' CHECK(char_length(benefit)<=240), validity_days integer NOT NULL DEFAULT 30 CHECK(validity_days BETWEEN 1 AND 90), CHECK(NOT active OR char_length(benefit)>=2));

INSERT INTO referral_config(singleton) VALUES(true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS client_referrals (invitee_id uuid PRIMARY KEY REFERENCES clients(id), inviter_id uuid NOT NULL REFERENCES clients(id), benefit text NOT NULL CHECK(char_length(benefit) BETWEEN 2 AND 240), validity_days integer NOT NULL CHECK(validity_days BETWEEN 1 AND 90), created_at timestamptz NOT NULL DEFAULT now(), qualified_at timestamptz, appointment_id uuid UNIQUE REFERENCES appointments(id), CHECK(invitee_id<>inviter_id), CHECK((qualified_at IS NULL)=(appointment_id IS NULL)));

CREATE INDEX IF NOT EXISTS client_referrals_inviter_idx ON client_referrals(inviter_id);

CREATE TABLE IF NOT EXISTS client_coupons (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES clients(id), code text NOT NULL UNIQUE DEFAULT upper(replace(gen_random_uuid()::text,'-','')) CHECK(code ~ '^[A-F0-9]{32}$'), benefit text NOT NULL CHECK(char_length(benefit) BETWEEN 2 AND 240), source text NOT NULL CHECK(source IN ('manual','referral')), referral_id uuid REFERENCES client_referrals(invitee_id), created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL CHECK(expires_at>created_at), used_at timestamptz, used_by uuid REFERENCES profiles(id), CHECK((used_at IS NULL)=(used_by IS NULL)), UNIQUE(referral_id,client_id), CHECK((source='referral')=(referral_id IS NOT NULL)));

CREATE INDEX IF NOT EXISTS client_coupons_client_idx ON client_coupons(client_id,expires_at);

INSERT INTO schema_migrations(version) VALUES ('011_client_experience') ON CONFLICT DO NOTHING;
