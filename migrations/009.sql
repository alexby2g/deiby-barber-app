CREATE TABLE IF NOT EXISTS ry_commercial_config (
 id INTEGER PRIMARY KEY CHECK(id=1), pilot_enabled INTEGER NOT NULL CHECK(pilot_enabled IN (0,1)),
 ref_day1 INTEGER NOT NULL CHECK(ref_day1>=0), ref_day3 INTEGER NOT NULL CHECK(ref_day3>=0), ref_day7 INTEGER NOT NULL CHECK(ref_day7>=0),
 ref_plus INTEGER NOT NULL CHECK(ref_plus>=0), updated_at BIGINT NOT NULL
);
INSERT INTO ry_commercial_config(id,pilot_enabled,ref_day1,ref_day3,ref_day7,ref_plus,updated_at) VALUES(1,1,0,500,1000,4900,0) ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS ry_memberships (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES ry_users(id), status TEXT NOT NULL CHECK(status IN ('pending','active','rejected','cancelled')),
 business_name TEXT NOT NULL, requested_at BIGINT NOT NULL, starts_at BIGINT, ends_at BIGINT, updated_at BIGINT NOT NULL,
 reviewer_id TEXT REFERENCES ry_users(id), reason TEXT
);
CREATE INDEX IF NOT EXISTS ry_memberships_user ON ry_memberships(user_id,requested_at);
CREATE INDEX IF NOT EXISTS ry_memberships_status ON ry_memberships(status,ends_at);
