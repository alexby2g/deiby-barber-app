-- Club DB: rewards, redemptions and manually managed memberships.
CREATE TABLE IF NOT EXISTS club_rewards (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK(char_length(name) BETWEEN 2 AND 100),
 description text NOT NULL DEFAULT '' CHECK(char_length(description)<=240),
 points_cost integer NOT NULL CHECK(points_cost BETWEEN 1 AND 10000),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS club_redemptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES clients(id),
 reward_id uuid NOT NULL REFERENCES club_rewards(id),
 reward_name text NOT NULL,
 points_cost integer NOT NULL CHECK(points_cost>0),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','fulfilled','cancelled')),
 request_key uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 resolved_at timestamptz,
 UNIQUE(client_id,request_key)
);
CREATE INDEX IF NOT EXISTS club_redemptions_client_idx ON club_redemptions(client_id,created_at DESC);
CREATE TABLE IF NOT EXISTS club_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK(char_length(name) BETWEEN 2 AND 100),
 benefits text NOT NULL CHECK(char_length(benefits) BETWEEN 2 AND 500),
 price numeric(12,2) NOT NULL CHECK(price>=0 AND price<=100000),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS club_memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES clients(id),
 plan_id uuid NOT NULL REFERENCES club_plans(id),
 plan_name text NOT NULL,
 benefits text NOT NULL,
 price numeric(12,2) NOT NULL CHECK(price>=0),
 starts_at timestamptz NOT NULL DEFAULT now(),
 ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','cancelled')),
 created_by uuid NOT NULL REFERENCES profiles(id)
);
CREATE INDEX IF NOT EXISTS club_memberships_client_idx ON club_memberships(client_id,ends_at DESC);
ALTER TABLE loyalty_entries ADD COLUMN IF NOT EXISTS redemption_id uuid REFERENCES club_redemptions(id);
CREATE UNIQUE INDEX IF NOT EXISTS loyalty_redemption_reason_idx ON loyalty_entries(redemption_id,reason) WHERE redemption_id IS NOT NULL;
INSERT INTO schema_migrations(version) VALUES ('005_club') ON CONFLICT DO NOTHING;
