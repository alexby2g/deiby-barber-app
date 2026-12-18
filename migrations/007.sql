CREATE TABLE IF NOT EXISTS ry_disputes (
 id TEXT PRIMARY KEY, order_id TEXT NOT NULL UNIQUE REFERENCES ry_orders(id), opened_by TEXT NOT NULL REFERENCES ry_users(id),
 category TEXT NOT NULL, summary TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','review','resolved','withdrawn')),
 decision TEXT, reviewer_id TEXT REFERENCES ry_users(id), created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS ry_dispute_messages (
 id TEXT PRIMARY KEY, dispute_id TEXT NOT NULL REFERENCES ry_disputes(id), sender_id TEXT NOT NULL REFERENCES ry_users(id),
 body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 1000), created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS ry_disputes_status ON ry_disputes(status,updated_at);
CREATE INDEX IF NOT EXISTS ry_dispute_messages_thread ON ry_dispute_messages(dispute_id,created_at);
CREATE TABLE IF NOT EXISTS ry_deposit_ack (
 order_id TEXT NOT NULL REFERENCES ry_orders(id), stage TEXT NOT NULL CHECK(stage IN ('received','returned')),
 actor_id TEXT NOT NULL REFERENCES ry_users(id), created_at BIGINT NOT NULL, PRIMARY KEY(order_id,stage,actor_id)
);
CREATE TABLE IF NOT EXISTS ry_account_reviews (
 user_id TEXT PRIMARY KEY REFERENCES ry_users(id), scope TEXT NOT NULL CHECK(scope IN ('person','business')),
 name TEXT NOT NULL, city TEXT NOT NULL, kind TEXT, description TEXT, reference TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','revoked')), decision TEXT,
 reviewer_id TEXT REFERENCES ry_users(id), created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS ry_account_reviews_status ON ry_account_reviews(status,updated_at);
