CREATE TABLE IF NOT EXISTS ry_business_profiles (
 user_id TEXT PRIMARY KEY REFERENCES ry_users(id), name TEXT NOT NULL, kind TEXT NOT NULL,
 description TEXT NOT NULL, city TEXT NOT NULL, visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0,1)),
 moderated INTEGER NOT NULL DEFAULT 0 CHECK(moderated IN (0,1)), moderation_reason TEXT, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS ry_listing_schedule (
 listing_id TEXT PRIMARY KEY REFERENCES ry_listings(id), starts_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS ry_schedule_start ON ry_listing_schedule(starts_at);
CREATE INDEX IF NOT EXISTS ry_listing_owner ON ry_listings(owner_id,created_at);
