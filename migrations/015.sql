-- Individual invitations and voluntary digital pilot participation, separate from marketplace operations.
CREATE TABLE IF NOT EXISTS ry_pilot_invites (
 id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, label TEXT NOT NULL CHECK(length(label) BETWEEN 3 AND 80),
 focus TEXT NOT NULL CHECK(focus IN ('rental','food','offer','buyer')),
 created_by TEXT NOT NULL REFERENCES ry_users(id), created_at BIGINT NOT NULL, expires_at BIGINT NOT NULL,
 used_by TEXT UNIQUE REFERENCES ry_users(id), used_at BIGINT, revoked_at BIGINT,
 CHECK((used_by IS NULL AND used_at IS NULL) OR (used_by IS NOT NULL AND used_at IS NOT NULL)),
 CHECK(used_by IS NULL OR revoked_at IS NULL),
 CHECK(expires_at>created_at)
);
CREATE INDEX IF NOT EXISTS ry_pilot_invites_recent ON ry_pilot_invites(created_at);
CREATE TABLE IF NOT EXISTS ry_pilot_participants (
 user_id TEXT PRIMARY KEY REFERENCES ry_users(id),
 focus TEXT NOT NULL CHECK(focus IN ('rental','food','offer','buyer')),
 status TEXT NOT NULL CHECK(status IN ('active','withdrawn')),
 joined_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
 support_status TEXT NOT NULL CHECK(support_status IN ('new','supporting','oriented')),
 support_note TEXT, support_revision INTEGER NOT NULL DEFAULT 0 CHECK(support_revision>=0)
);
CREATE INDEX IF NOT EXISTS ry_pilot_participants_status ON ry_pilot_participants(status,joined_at);
