CREATE TABLE IF NOT EXISTS ry_users (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, city TEXT NOT NULL, created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS ry_sessions (
 token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES ry_users(id), expires BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS ry_listings (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES ry_users(id), kind TEXT NOT NULL CHECK(kind IN ('rental','food','offer')),
 title TEXT NOT NULL, description TEXT NOT NULL, city TEXT NOT NULL, category TEXT NOT NULL, price INTEGER NOT NULL CHECK(price > 0),
 original INTEGER CHECK(original IS NULL OR original >= price), stock INTEGER NOT NULL CHECK(stock >= 0),
 deposit INTEGER NOT NULL DEFAULT 0 CHECK(deposit >= 0), pickup TEXT NOT NULL, expires BIGINT, image TEXT,
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS ry_orders (
 id TEXT PRIMARY KEY, listing_id TEXT NOT NULL REFERENCES ry_listings(id), buyer_id TEXT NOT NULL REFERENCES ry_users(id),
 status TEXT NOT NULL CHECK(status IN ('pending','accepted','declined','cancelled','picked_up','return_requested','completed')),
 qty INTEGER NOT NULL CHECK(qty > 0), start_date TEXT, end_date TEXT, total BIGINT NOT NULL CHECK(total > 0),
 unit_price INTEGER NOT NULL, deposit INTEGER NOT NULL, code TEXT NOT NULL, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS ry_listing_search ON ry_listings(active, kind, city);
CREATE INDEX IF NOT EXISTS ry_order_listing ON ry_orders(listing_id, status);
CREATE INDEX IF NOT EXISTS ry_order_buyer ON ry_orders(buyer_id);
CREATE TABLE IF NOT EXISTS ry_messages (
 id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES ry_orders(id), sender_id TEXT NOT NULL REFERENCES ry_users(id),
 body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 1000), created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS ry_messages_order ON ry_messages(order_id,created_at);
CREATE TABLE IF NOT EXISTS ry_notifications (
 id TEXT PRIMARY KEY, recipient_id TEXT NOT NULL REFERENCES ry_users(id), order_id TEXT NOT NULL REFERENCES ry_orders(id),
 kind TEXT NOT NULL, body TEXT NOT NULL, created_at BIGINT NOT NULL, read_at BIGINT
);
CREATE INDEX IF NOT EXISTS ry_notifications_recipient ON ry_notifications(recipient_id,read_at,created_at);
