CREATE TABLE IF NOT EXISTS client_style_preferences (client_id uuid PRIMARY KEY REFERENCES clients(id), favorite_barber_id uuid REFERENCES barbers(id), notes text NOT NULL DEFAULT '' CHECK(char_length(notes)<=500), updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS appointment_reviews (appointment_id uuid PRIMARY KEY REFERENCES appointments(id), rating smallint NOT NULL CHECK(rating BETWEEN 1 AND 5), comment text NOT NULL DEFAULT '' CHECK(char_length(comment)<=500), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS appointment_style_photos (appointment_id uuid PRIMARY KEY REFERENCES appointments(id), image bytea NOT NULL CHECK(octet_length(image) BETWEEN 12 AND 524288), created_at timestamptz NOT NULL DEFAULT now());

INSERT INTO schema_migrations(version) VALUES ('014_client_style') ON CONFLICT DO NOTHING;
