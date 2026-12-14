CREATE TABLE IF NOT EXISTS push_deliveries (
 notice_key text NOT NULL, device_hash text NOT NULL, profile_id uuid NOT NULL REFERENCES profiles(id),
 status text NOT NULL CHECK(status IN ('sending','sent','retry','failed')),
 attempts integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(notice_key,device_hash,profile_id)
);

CREATE INDEX IF NOT EXISTS push_deliveries_status_idx ON push_deliveries(status,updated_at);

ALTER TABLE push_devices ADD COLUMN IF NOT EXISTS local_plan jsonb NOT NULL DEFAULT '[]'::jsonb;

INSERT INTO schema_migrations(version) VALUES ('010_push_scheduler') ON CONFLICT DO NOTHING;
