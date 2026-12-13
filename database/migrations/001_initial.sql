-- DEIBY BARBER 1.0 | initial development schema
-- All amounts are BOB. Store timestamps with timezone; display America/La_Paz.
CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS profiles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), auth_subject text UNIQUE, display_name text NOT NULL,
 role text NOT NULL CHECK (role IN ('client','barber','admin')), active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS clients (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), profile_id uuid UNIQUE REFERENCES profiles(id),
 name text NOT NULL, phone text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS barbers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), profile_id uuid UNIQUE REFERENCES profiles(id),
 name text NOT NULL, commission_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (commission_rate BETWEEN 0 AND 100),
 active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS services (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE, price numeric(12,2) NOT NULL CHECK(price >= 0),
 duration_minutes integer NOT NULL CHECK(duration_minutes BETWEEN 15 AND 480 AND duration_minutes % 15 = 0),
 active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS barber_hours (
 barber_id uuid NOT NULL REFERENCES barbers(id), weekday smallint NOT NULL CHECK(weekday BETWEEN 0 AND 6),
 opens_at time NOT NULL, closes_at time NOT NULL CHECK(closes_at > opens_at),
 PRIMARY KEY(barber_id, weekday, opens_at)
);
CREATE TABLE IF NOT EXISTS appointments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES clients(id),
 barber_id uuid NOT NULL REFERENCES barbers(id), service_id uuid NOT NULL REFERENCES services(id),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at > starts_at),
 price numeric(12,2) NOT NULL CHECK(price >= 0),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','completed','cancelled','no_show')),
 commission_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK(commission_amount >= 0 AND commission_amount <= price),
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, UNIQUE(id,barber_id)
);
-- Reserve all 15-minute slots in the same transaction as booking; release them on cancellation.
CREATE TABLE IF NOT EXISTS appointment_slots (
 barber_id uuid NOT NULL REFERENCES barbers(id), slot_start timestamptz NOT NULL CHECK(mod(extract(epoch FROM slot_start)::numeric,900)=0),
 appointment_id uuid NOT NULL, PRIMARY KEY(barber_id,slot_start),
 FOREIGN KEY(appointment_id,barber_id) REFERENCES appointments(id,barber_id)
);
CREATE TABLE IF NOT EXISTS loyalty_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES clients(id),
 appointment_id uuid UNIQUE REFERENCES appointments(id), points integer NOT NULL CHECK(points <> 0),
 reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS products (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sku text UNIQUE NOT NULL, name text NOT NULL,
 price numeric(12,2) NOT NULL CHECK(price >= 0), stock integer NOT NULL DEFAULT 0 CHECK(stock >= 0),
 image_url text, active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES clients(id),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','delivered','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS order_items (
 order_id uuid NOT NULL REFERENCES orders(id), product_id uuid NOT NULL REFERENCES products(id),
 quantity integer NOT NULL CHECK(quantity > 0), unit_price numeric(12,2) NOT NULL CHECK(unit_price >= 0),
 PRIMARY KEY(order_id,product_id)
);
CREATE TABLE IF NOT EXISTS gaming_stations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE, active boolean NOT NULL DEFAULT true,
 hourly_price numeric(12,2) NOT NULL DEFAULT 0 CHECK(hourly_price >= 0)
);
CREATE TABLE IF NOT EXISTS gaming_reservations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES clients(id),
 station_id uuid NOT NULL REFERENCES gaming_stations(id), starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL CHECK(ends_at > starts_at), price numeric(12,2) NOT NULL CHECK(price >= 0),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','completed','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,station_id)
);
CREATE TABLE IF NOT EXISTS gaming_slots (
 station_id uuid NOT NULL REFERENCES gaming_stations(id), slot_start timestamptz NOT NULL CHECK(mod(extract(epoch FROM slot_start)::numeric,900)=0),
 reservation_id uuid NOT NULL, PRIMARY KEY(station_id,slot_start),
 FOREIGN KEY(reservation_id,station_id) REFERENCES gaming_reservations(id,station_id)
);
CREATE TABLE IF NOT EXISTS cash_movements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), direction text NOT NULL CHECK(direction IN ('income','expense')),
 amount numeric(12,2) NOT NULL CHECK(amount > 0), description text NOT NULL,
 appointment_id uuid UNIQUE REFERENCES appointments(id), order_id uuid UNIQUE REFERENCES orders(id),
 gaming_reservation_id uuid UNIQUE REFERENCES gaming_reservations(id), created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid REFERENCES profiles(id),
 CHECK(num_nonnulls(appointment_id,order_id,gaming_reservation_id) <= 1)
);
CREATE INDEX IF NOT EXISTS appointments_client_start_idx ON appointments(client_id,starts_at);
CREATE INDEX IF NOT EXISTS appointments_barber_start_idx ON appointments(barber_id,starts_at);
CREATE INDEX IF NOT EXISTS orders_client_idx ON orders(client_id,created_at);
CREATE INDEX IF NOT EXISTS loyalty_client_idx ON loyalty_entries(client_id,created_at);
CREATE INDEX IF NOT EXISTS cash_created_idx ON cash_movements(created_at);
CREATE INDEX IF NOT EXISTS gaming_client_idx ON gaming_reservations(client_id,starts_at);
INSERT INTO schema_migrations(version) VALUES ('001_initial') ON CONFLICT DO NOTHING;
