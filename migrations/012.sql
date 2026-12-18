-- Pre-opening planning and a segregated simulation. No actual warehouse inventory.
CREATE TABLE IF NOT EXISTS ry_warehouse_plans (
 id TEXT PRIMARY KEY, proposal_id TEXT NOT NULL REFERENCES ry_hub_requests(id),
 planned_qty INTEGER NOT NULL CHECK(planned_qty BETWEEN 1 AND 1000),
 planned_zone TEXT NOT NULL, notes TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('draft','cancelled')),
 created_by TEXT NOT NULL REFERENCES ry_users(id), created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
 cancel_reason TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ry_warehouse_plan_open ON ry_warehouse_plans(proposal_id) WHERE status='draft';
CREATE INDEX IF NOT EXISTS ry_warehouse_plan_created ON ry_warehouse_plans(created_at);
CREATE TABLE IF NOT EXISTS ry_warehouse_sim_lots (
 id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('consignment','rental','donation')),
 title TEXT NOT NULL, zone TEXT NOT NULL, condition_note TEXT NOT NULL,
 total_qty INTEGER NOT NULL CHECK(total_qty BETWEEN 1 AND 1000),
 available_qty INTEGER NOT NULL CHECK(available_qty>=0), reserved_qty INTEGER NOT NULL CHECK(reserved_qty>=0),
 loan_qty INTEGER NOT NULL CHECK(loan_qty>=0), quarantine_qty INTEGER NOT NULL CHECK(quarantine_qty>=0),
 exited_qty INTEGER NOT NULL CHECK(exited_qty>=0),
 created_by TEXT NOT NULL REFERENCES ry_users(id), created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
 CHECK(available_qty+reserved_qty+loan_qty+quarantine_qty+exited_qty=total_qty),
 CHECK(mode='rental' OR loan_qty=0)
);
CREATE TABLE IF NOT EXISTS ry_warehouse_sim_moves (
 id TEXT PRIMARY KEY, lot_id TEXT NOT NULL REFERENCES ry_warehouse_sim_lots(id),
 seq INTEGER NOT NULL CHECK(seq>=1),
 action TEXT NOT NULL CHECK(action IN ('receive','reserve','release','sale_delivery','donation_delivery','loan_out','loan_return','loan_return_quarantine','quarantine','release_quarantine','return_owner','return_quarantine')),
 qty INTEGER NOT NULL CHECK(qty>0), note TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES ry_users(id),
 available_after INTEGER NOT NULL, reserved_after INTEGER NOT NULL, loan_after INTEGER NOT NULL,
 quarantine_after INTEGER NOT NULL, exited_after INTEGER NOT NULL, created_at BIGINT NOT NULL,
 UNIQUE(lot_id,seq)
);
CREATE INDEX IF NOT EXISTS ry_warehouse_sim_move_lot ON ry_warehouse_sim_moves(lot_id,seq);
