CREATE TABLE IF NOT EXISTS ry_listing_locations (
 listing_id TEXT PRIMARY KEY REFERENCES ry_listings(id),
 lat_e2 INTEGER NOT NULL CHECK(lat_e2 BETWEEN -9000 AND 9000),
 lon_e2 INTEGER NOT NULL CHECK(lon_e2 BETWEEN -18000 AND 18000)
);
CREATE TABLE IF NOT EXISTS ry_reviews (
 order_id TEXT NOT NULL REFERENCES ry_orders(id), reviewer_id TEXT NOT NULL REFERENCES ry_users(id),
 reviewee_id TEXT NOT NULL REFERENCES ry_users(id), stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),
 comment TEXT NOT NULL CHECK(length(comment)<=300), created_at BIGINT NOT NULL,
 PRIMARY KEY(order_id,reviewer_id), CHECK(reviewer_id<>reviewee_id)
);
CREATE INDEX IF NOT EXISTS ry_reviews_reviewee ON ry_reviews(reviewee_id);
CREATE TABLE IF NOT EXISTS ry_admin_claim (
 id INTEGER PRIMARY KEY CHECK(id=1), token_hash TEXT NOT NULL, expires BIGINT NOT NULL,
 claimed_by TEXT REFERENCES ry_users(id), claimed_at BIGINT
);
CREATE TABLE IF NOT EXISTS ry_moderation (
 listing_id TEXT PRIMARY KEY REFERENCES ry_listings(id), hidden INTEGER NOT NULL CHECK(hidden IN (0,1)),
 reason TEXT NOT NULL, admin_id TEXT NOT NULL REFERENCES ry_users(id), updated_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS ry_reports (
 id TEXT PRIMARY KEY, listing_id TEXT NOT NULL REFERENCES ry_listings(id), reporter_id TEXT NOT NULL REFERENCES ry_users(id),
 reason TEXT NOT NULL, detail TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','resolved','dismissed')),
 created_at BIGINT NOT NULL, resolved_at BIGINT, resolved_by TEXT REFERENCES ry_users(id),
 UNIQUE(listing_id,reporter_id)
);
CREATE INDEX IF NOT EXISTS ry_reports_status ON ry_reports(status,created_at);
CREATE TABLE IF NOT EXISTS ry_admin_audit (
 id TEXT PRIMARY KEY, admin_id TEXT NOT NULL REFERENCES ry_users(id), target_id TEXT NOT NULL,
 action TEXT NOT NULL, reason TEXT NOT NULL, created_at BIGINT NOT NULL
);
