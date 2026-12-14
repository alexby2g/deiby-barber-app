CREATE TABLE IF NOT EXISTS barber_blocks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 barber_id uuid NOT NULL REFERENCES barbers(id),
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 2 AND 160),
 active boolean NOT NULL DEFAULT true,
 created_by uuid NOT NULL REFERENCES profiles(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,barber_id)
);
ALTER TABLE appointment_slots ALTER COLUMN appointment_id DROP NOT NULL;
ALTER TABLE appointment_slots ADD COLUMN IF NOT EXISTS block_id uuid;
ALTER TABLE appointment_slots ADD CONSTRAINT appointment_slots_one_owner CHECK(num_nonnulls(appointment_id,block_id)=1);
ALTER TABLE appointment_slots ADD CONSTRAINT appointment_slots_block_fk FOREIGN KEY(block_id,barber_id) REFERENCES barber_blocks(id,barber_id);
CREATE INDEX IF NOT EXISTS barber_blocks_range_idx ON barber_blocks(barber_id,starts_at,ends_at) WHERE active;
CREATE INDEX IF NOT EXISTS appointment_slots_block_idx ON appointment_slots(block_id) WHERE block_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS appointment_slots_appointment_idx ON appointment_slots(appointment_id) WHERE appointment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS appointments_start_idx ON appointments(starts_at);
CREATE INDEX IF NOT EXISTS gaming_reservations_start_idx ON gaming_reservations(starts_at);
INSERT INTO schema_migrations(version) VALUES ('006_calendar') ON CONFLICT DO NOTHING;
