-- Local account credentials and revocable sessions (development only)
CREATE TABLE IF NOT EXISTS auth_accounts (
 profile_id uuid PRIMARY KEY REFERENCES profiles(id),
 email text NOT NULL UNIQUE CHECK(email = lower(email)),
 password_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS auth_sessions (
 token_hash text PRIMARY KEY,
 profile_id uuid NOT NULL REFERENCES profiles(id),
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_sessions_profile_idx ON auth_sessions(profile_id);
INSERT INTO schema_migrations(version) VALUES ('002_auth') ON CONFLICT DO NOTHING;
