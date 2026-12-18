CREATE TABLE IF NOT EXISTS ry_recovery_codes (
 user_id TEXT PRIMARY KEY REFERENCES ry_users(id), token_hash TEXT NOT NULL, created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS ry_push_subscriptions (
 endpoint TEXT PRIMARY KEY, session_token TEXT NOT NULL REFERENCES ry_sessions(token) ON DELETE CASCADE,
 p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS ry_push_session ON ry_push_subscriptions(session_token);
