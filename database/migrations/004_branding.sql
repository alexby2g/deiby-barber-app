CREATE TABLE IF NOT EXISTS business_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 brand_name text NOT NULL CHECK(char_length(brand_name) BETWEEN 2 AND 60),
 tagline text NOT NULL CHECK(char_length(tagline) BETWEEN 2 AND 100),
 welcome_text text NOT NULL CHECK(char_length(welcome_text) BETWEEN 2 AND 240),
 accent text NOT NULL CHECK(accent IN ('red','gold','violet','blue','green')),
 phone text NOT NULL DEFAULT '' CHECK(char_length(phone)<=30),
 address text NOT NULL DEFAULT '' CHECK(char_length(address)<=160),
 banner_media_id uuid REFERENCES media_assets(id),
 updated_by uuid REFERENCES profiles(id),
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO business_settings(brand_name,tagline,welcome_text,accent) VALUES('DEIBY BARBER','DIGITAL EXPERIENCE','Tu corte, tu estilo, tu espacio.','red') ON CONFLICT(singleton) DO NOTHING;
INSERT INTO schema_migrations(version) VALUES ('004_branding') ON CONFLICT DO NOTHING;
