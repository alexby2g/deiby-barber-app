ALTER TABLE profiles ADD COLUMN IF NOT EXISTS marketing_opt_in boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS connect_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recipient_id uuid NOT NULL REFERENCES profiles(id),
 title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 120),
 body text NOT NULL CHECK(char_length(body) BETWEEN 1 AND 500),
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS connect_events_recipient_idx ON connect_events(recipient_id,created_at DESC);

CREATE TABLE IF NOT EXISTS connect_campaigns (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL CHECK(char_length(title) BETWEEN 2 AND 120),
 body text NOT NULL CHECK(char_length(body) BETWEEN 2 AND 500),
 kind text NOT NULL CHECK(kind IN ('promotion','product','announcement')),
 audience text NOT NULL CHECK(audience IN ('clients','members')),
 starts_at timestamptz NOT NULL DEFAULT now(), ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
 active boolean NOT NULL DEFAULT true, created_by uuid NOT NULL REFERENCES profiles(id),
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS connect_reads (
 profile_id uuid NOT NULL REFERENCES profiles(id), notice_key text NOT NULL CHECK(char_length(notice_key)<=150),
 read_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(profile_id,notice_key)
);

CREATE OR REPLACE FUNCTION connect_appointment_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE label text; message text;
BEGIN
 IF TG_OP='INSERT' THEN label:='Nueva solicitud de cita';
 ELSIF NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.ends_at IS DISTINCT FROM OLD.ends_at THEN label:='Cita reprogramada';
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
  label:=CASE NEW.status WHEN 'confirmed' THEN 'Cita confirmada' WHEN 'cancelled' THEN 'Cita cancelada' WHEN 'completed' THEN 'Servicio completado' WHEN 'no_show' THEN 'Cita marcada como no asistida' ELSE 'Cita actualizada' END;
 ELSE RETURN NEW; END IF;
 message:='Horario: '||to_char(NEW.starts_at AT TIME ZONE 'America/La_Paz','DD/MM/YYYY HH24:MI')||' (Bolivia). Consulta tu agenda para ver los detalles.';
 INSERT INTO connect_events(recipient_id,title,body)
 SELECT DISTINCT p.id,label,message FROM profiles p WHERE p.active AND (p.role='admin' OR p.id IN (SELECT profile_id FROM clients WHERE id=NEW.client_id UNION SELECT profile_id FROM barbers WHERE id=NEW.barber_id));
 RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS connect_appointment_event_trigger ON appointments;

CREATE TRIGGER connect_appointment_event_trigger AFTER INSERT OR UPDATE OF status,starts_at,ends_at ON appointments FOR EACH ROW EXECUTE FUNCTION connect_appointment_event();

INSERT INTO schema_migrations(version) VALUES ('007_connect') ON CONFLICT DO NOTHING;
