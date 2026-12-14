CREATE OR REPLACE FUNCTION public.connect_appointment_event()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE label text; message text;
BEGIN
 IF TG_OP='INSERT' THEN label:=CASE WHEN NEW.status='confirmed' THEN 'Cita confirmada' ELSE 'Nueva solicitud de cita' END;
 ELSIF NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.ends_at IS DISTINCT FROM OLD.ends_at THEN label:='Cita reprogramada';
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
  label:=CASE NEW.status WHEN 'confirmed' THEN 'Cita confirmada' WHEN 'cancelled' THEN 'Cita cancelada' WHEN 'completed' THEN 'Servicio completado' WHEN 'no_show' THEN 'Cita marcada como no asistida' ELSE 'Cita actualizada' END;
 ELSE RETURN NEW; END IF;
 message:='Horario: '||to_char(NEW.starts_at AT TIME ZONE 'America/La_Paz','DD/MM/YYYY HH24:MI')||' (Bolivia). Consulta tu agenda para ver los detalles.';
 INSERT INTO connect_events(recipient_id,title,body)
 SELECT DISTINCT p.id,label,message FROM profiles p WHERE p.active AND (p.role='admin' OR p.id IN (SELECT profile_id FROM clients WHERE id=NEW.client_id UNION SELECT profile_id FROM barbers WHERE id=NEW.barber_id));
 RETURN NEW;
END $function$
;
INSERT INTO schema_migrations(version) VALUES ('017_booking_event_label') ON CONFLICT DO NOTHING;
