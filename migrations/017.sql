-- Public requests for beta access. No changes to existing accounts or invitations.
CREATE TABLE IF NOT EXISTS ry_beta_requests (
 id TEXT PRIMARY KEY,
 token_hash TEXT NOT NULL UNIQUE,
 name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
 email TEXT NOT NULL CHECK(length(email) BETWEEN 3 AND 150),
 city TEXT NOT NULL CHECK(length(city) BETWEEN 2 AND 80),
 focus TEXT NOT NULL CHECK(focus IN ('rental','food','offer','buyer')),
 reason TEXT NOT NULL CHECK(length(reason)<=300),
 status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','used')),
 created_at BIGINT NOT NULL,
 expires_at BIGINT NOT NULL,
 reviewer_id TEXT REFERENCES ry_users(id),
 reviewed_at BIGINT,
 used_by TEXT UNIQUE REFERENCES ry_users(id),
 used_at BIGINT,
 CHECK(expires_at>created_at),
 CHECK((status='pending' AND reviewer_id IS NULL AND reviewed_at IS NULL) OR (status<>'pending' AND reviewer_id IS NOT NULL AND reviewed_at IS NOT NULL)),
 CHECK((status='used' AND used_by IS NOT NULL AND used_at IS NOT NULL) OR (status<>'used' AND used_by IS NULL AND used_at IS NULL))
);
CREATE INDEX IF NOT EXISTS ry_beta_requests_queue ON ry_beta_requests(status,expires_at,created_at);
CREATE INDEX IF NOT EXISTS ry_beta_requests_email ON ry_beta_requests(email,created_at);
