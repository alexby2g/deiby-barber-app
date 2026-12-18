-- Pre-opening interest only: no inventory, delivery, physical custody or collection.
CREATE TABLE IF NOT EXISTS ry_hub_requests (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES ry_users(id),
 listing_id TEXT REFERENCES ry_listings(id),
 mode TEXT NOT NULL CHECK(mode IN ('consignment','rental','donation')),
 category TEXT NOT NULL CHECK(category IN ('tools','home','technology','clothing','events','packaged_food','other')),
 title TEXT NOT NULL, description TEXT NOT NULL, city TEXT NOT NULL,
 qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 1000),
 indicative_price BIGINT CHECK(indicative_price IS NULL OR indicative_price>0),
 sealed_food INTEGER NOT NULL CHECK(sealed_food IN (0,1)),
 status TEXT NOT NULL CHECK(status IN ('pending','viable','not_now','withdrawn')),
 consent_version TEXT NOT NULL, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
 reviewer_id TEXT REFERENCES ry_users(id), reviewed_at BIGINT, reason TEXT
);
CREATE INDEX IF NOT EXISTS ry_hub_requests_user ON ry_hub_requests(user_id,created_at);
CREATE INDEX IF NOT EXISTS ry_hub_requests_status ON ry_hub_requests(status,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS ry_hub_requests_open_listing ON ry_hub_requests(user_id,listing_id,mode) WHERE listing_id IS NOT NULL AND status IN ('pending','viable');
