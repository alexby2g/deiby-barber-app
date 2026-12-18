-- All records here are illustrative. No balances or transactions of actual users.
CREATE TABLE IF NOT EXISTS ry_finance_sim_rates (
 id TEXT PRIMARY KEY, sale_bps INTEGER NOT NULL CHECK(sale_bps BETWEEN 0 AND 10000),
 rental_bps INTEGER NOT NULL CHECK(rental_bps BETWEEN 0 AND 10000),
 storage_cents INTEGER NOT NULL CHECK(storage_cents BETWEEN 0 AND 1000000),
 created_by TEXT NOT NULL REFERENCES ry_users(id), created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS ry_finance_sim_operations (
 id TEXT PRIMARY KEY, move_id TEXT UNIQUE NOT NULL REFERENCES ry_warehouse_sim_moves(id),
 rate_id TEXT NOT NULL REFERENCES ry_finance_sim_rates(id), kind TEXT NOT NULL CHECK(kind IN ('sale','rental')),
 qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 1000), price_cents BIGINT NOT NULL CHECK(price_cents BETWEEN 1 AND 10000000),
 rental_days INTEGER NOT NULL CHECK(rental_days BETWEEN 1 AND 365), storage_days INTEGER NOT NULL CHECK(storage_days BETWEEN 0 AND 365),
 gross_cents BIGINT NOT NULL CHECK(gross_cents>0), commission_cents BIGINT NOT NULL CHECK(commission_cents>=0),
 storage_cents BIGINT NOT NULL CHECK(storage_cents>=0), owner_cents BIGINT NOT NULL CHECK(owner_cents>=0),
 status TEXT NOT NULL CHECK(status IN ('quoted','received','settled','void')),
 created_by TEXT NOT NULL REFERENCES ry_users(id), created_at BIGINT NOT NULL,
 CHECK(gross_cents=commission_cents+storage_cents+owner_cents)
);
CREATE TABLE IF NOT EXISTS ry_finance_sim_events (
 id TEXT PRIMARY KEY, operation_id TEXT NOT NULL REFERENCES ry_finance_sim_operations(id),
 status TEXT NOT NULL CHECK(status IN ('quoted','received','settled','void')), note TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES ry_users(id), created_at BIGINT NOT NULL,
 UNIQUE(operation_id,status)
);
CREATE TABLE IF NOT EXISTS ry_finance_sim_cash (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('expense','featured','plus')),
 label TEXT NOT NULL, amount_cents BIGINT NOT NULL CHECK(amount_cents BETWEEN 1 AND 100000000),
 status TEXT NOT NULL CHECK(status IN ('recorded','void')), created_by TEXT NOT NULL REFERENCES ry_users(id),
 created_at BIGINT NOT NULL, void_by TEXT REFERENCES ry_users(id), void_at BIGINT, void_reason TEXT
);
CREATE INDEX IF NOT EXISTS ry_finance_rates_created ON ry_finance_sim_rates(created_at);
CREATE INDEX IF NOT EXISTS ry_finance_ops_created ON ry_finance_sim_operations(created_at);
CREATE INDEX IF NOT EXISTS ry_finance_cash_created ON ry_finance_sim_cash(created_at);
