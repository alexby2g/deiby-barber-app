CREATE TABLE IF NOT EXISTS booking_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES clients(id),
 service_text text NOT NULL CHECK(char_length(service_text) BETWEEN 2 AND 120),
 preferred_at timestamptz NOT NULL,note text NOT NULL DEFAULT '' CHECK(char_length(note)<=300),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','booked','cancelled','declined')),
 appointment_id uuid UNIQUE REFERENCES appointments(id),created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),CHECK((status='booked')=(appointment_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS booking_requests_one_pending ON booking_requests(client_id) WHERE status='pending';

CREATE INDEX IF NOT EXISTS booking_requests_status_idx ON booking_requests(status,created_at);

INSERT INTO schema_migrations(version) VALUES ('012_booking_requests') ON CONFLICT DO NOTHING;
