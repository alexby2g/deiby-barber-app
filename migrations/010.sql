-- Direct QR payment declarations, not bank transactions or balances.
CREATE TABLE IF NOT EXISTS ry_terms_acceptances (
 user_id TEXT NOT NULL REFERENCES ry_users(id), version TEXT NOT NULL, accepted_at BIGINT NOT NULL,
 PRIMARY KEY(user_id,version)
);
CREATE TABLE IF NOT EXISTS ry_order_payments (
 order_id TEXT PRIMARY KEY REFERENCES ry_orders(id),
 status TEXT NOT NULL CHECK(status IN ('offered','reported','received','withdrawn')),
 amount BIGINT NOT NULL CHECK(amount>0), beneficiary TEXT NOT NULL, bank TEXT NOT NULL,
 qr_image TEXT, revision TEXT NOT NULL, offered_at BIGINT NOT NULL,
 reported_at BIGINT, received_at BIGINT, updated_at BIGINT NOT NULL
);
