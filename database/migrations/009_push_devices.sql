CREATE TABLE IF NOT EXISTS push_devices (
 token text PRIMARY KEY CHECK(char_length(token) BETWEEN 20 AND 4096),
 profile_id uuid NOT NULL REFERENCES profiles(id),
 session_hash text NOT NULL,
 enabled boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_devices_profile_idx ON push_devices(profile_id) WHERE enabled;
INSERT INTO schema_migrations(version) VALUES ('009_push_devices') ON CONFLICT DO NOTHING;
