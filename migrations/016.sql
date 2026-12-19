-- Email ownership verification; independent of identity review.
-- Apply before enabling EMAIL_VERIFICATION_ENABLED in Postgres.
CREATE TABLE IF NOT EXISTS ry_email_verification (
 user_id TEXT PRIMARY KEY REFERENCES ry_users(id),
 email TEXT NOT NULL,
 challenge_id TEXT NOT NULL,
 code_hash TEXT,
 expires_at BIGINT NOT NULL,
 sent_at BIGINT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 window_at BIGINT NOT NULL,
 send_count INTEGER NOT NULL CHECK(send_count BETWEEN 1 AND 5),
 verified_at BIGINT
);
