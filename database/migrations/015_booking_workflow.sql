ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS preferred_barber_id uuid REFERENCES barbers(id);
CREATE INDEX IF NOT EXISTS booking_requests_barber_pending_idx ON booking_requests(preferred_barber_id,preferred_at) WHERE status='pending';
INSERT INTO schema_migrations(version) VALUES ('015_booking_workflow') ON CONFLICT DO NOTHING;
