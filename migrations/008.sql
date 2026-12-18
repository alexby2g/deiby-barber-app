CREATE TABLE IF NOT EXISTS ry_favorites (
 user_id TEXT NOT NULL REFERENCES ry_users(id), listing_id TEXT NOT NULL REFERENCES ry_listings(id), created_at BIGINT NOT NULL, PRIMARY KEY(user_id,listing_id)
);
CREATE TABLE IF NOT EXISTS ry_follows (
 user_id TEXT NOT NULL REFERENCES ry_users(id), business_id TEXT NOT NULL REFERENCES ry_business_profiles(user_id), created_at BIGINT NOT NULL, PRIMARY KEY(user_id,business_id), CHECK(user_id<>business_id)
);
CREATE TABLE IF NOT EXISTS ry_promotions (
 id TEXT PRIMARY KEY, listing_id TEXT NOT NULL REFERENCES ry_listings(id), requested_by TEXT NOT NULL REFERENCES ry_users(id), 
 days INTEGER NOT NULL CHECK(days IN (1,3,7)), status TEXT NOT NULL CHECK(status IN ('pending','active','rejected','cancelled')),
 quoted_fee INTEGER NOT NULL DEFAULT 0 CHECK(quoted_fee>=0), title TEXT NOT NULL,
 requested_at BIGINT NOT NULL, starts_at BIGINT, ends_at BIGINT, updated_at BIGINT NOT NULL, reason TEXT, reviewer_id TEXT REFERENCES ry_users(id)
);
CREATE INDEX IF NOT EXISTS ry_promotions_listing ON ry_promotions(listing_id,status,ends_at);
CREATE INDEX IF NOT EXISTS ry_promotions_status ON ry_promotions(status,requested_at);
CREATE INDEX IF NOT EXISTS ry_promotions_owner ON ry_promotions(requested_by,requested_at);
CREATE TABLE IF NOT EXISTS ry_chat_reads (
 order_id TEXT NOT NULL REFERENCES ry_orders(id), user_id TEXT NOT NULL REFERENCES ry_users(id),
 through_at BIGINT NOT NULL, through_id TEXT NOT NULL, PRIMARY KEY(order_id,user_id)
);
