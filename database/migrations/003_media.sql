-- Media library: private bucket, no anonymous access.
CREATE TABLE IF NOT EXISTS media_assets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 object_key text UNIQUE NOT NULL,
 title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 120),
 mime_type text NOT NULL CHECK(mime_type IN ('image/jpeg','image/png','image/webp','video/mp4')),
 byte_size integer NOT NULL CHECK(byte_size BETWEEN 1 AND 8388608),
 active boolean NOT NULL DEFAULT true,
 created_by uuid NOT NULL REFERENCES profiles(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_assets_active_created_idx ON media_assets(active,created_at DESC);
INSERT INTO schema_migrations(version) VALUES ('003_media') ON CONFLICT DO NOTHING;
