CREATE TABLE IF NOT EXISTS pay_qr (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 recipient text NOT NULL CHECK(char_length(recipient) BETWEEN 2 AND 120),
 image bytea NOT NULL CHECK(octet_length(image) BETWEEN 12 AND 1048576),
 mime text NOT NULL CHECK(mime IN ('image/png','image/jpeg')),
 active boolean NOT NULL DEFAULT false,
 updated_by uuid NOT NULL REFERENCES profiles(id), updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pay_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 appointment_id uuid NOT NULL REFERENCES appointments(id),
 client_id uuid NOT NULL REFERENCES clients(id),
 amount numeric(12,2) NOT NULL CHECK(amount>0),
 reference text NOT NULL CHECK(char_length(reference) BETWEEN 3 AND 100),
 image bytea NOT NULL CHECK(octet_length(image) BETWEEN 12 AND 1048576),
 mime text NOT NULL CHECK(mime IN ('image/png','image/jpeg')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 note text NOT NULL DEFAULT '' CHECK(char_length(note)<=240),
 reviewed_by uuid REFERENCES profiles(id), reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS pay_receipts_active_appointment_idx ON pay_receipts(appointment_id) WHERE status IN ('pending','approved');

CREATE UNIQUE INDEX IF NOT EXISTS pay_receipts_active_reference_idx ON pay_receipts(lower(reference)) WHERE status IN ('pending','approved');

CREATE INDEX IF NOT EXISTS pay_receipts_client_idx ON pay_receipts(client_id,created_at DESC);

INSERT INTO schema_migrations(version) VALUES ('008_pay') ON CONFLICT DO NOTHING;
