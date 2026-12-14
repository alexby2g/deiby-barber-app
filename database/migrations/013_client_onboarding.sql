CREATE TABLE IF NOT EXISTS client_invites (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[a-f0-9]{64}$'), created_by uuid NOT NULL REFERENCES profiles(id), created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, used_at timestamptz, used_by uuid REFERENCES profiles(id), revoked_at timestamptz, CHECK((used_at IS NULL)=(used_by IS NULL)));

ALTER TABLE business_settings ADD COLUMN IF NOT EXISTS client_home jsonb NOT NULL DEFAULT '{"headline":"","message":"","shortcuts":["book","agenda","club","experience","pay","connect"]}'::jsonb;

INSERT INTO schema_migrations(version) VALUES ('013_client_onboarding') ON CONFLICT DO NOTHING;
