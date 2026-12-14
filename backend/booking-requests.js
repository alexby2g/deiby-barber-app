'use strict';
const validText=(x,min,max)=>typeof x==='string'&&x.trim().length>=min&&x.trim().length<=max;
function startOf(x,now=Date.now()){if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00-04:00$/.test(x))return null;const ms=Date.parse(x);if(!Number.isFinite(ms)||ms<=now||ms>now+90*86400000||ms%900000!==0)return null;return new Date(ms);}
function register(app,{pool,tx,auth,allow,fail,uuid}){
 const signed=[auth,allow('client','admin')],staff=[auth,allow('admin','barber')];
 app.get('/api/booking-requests',auth,allow('client','admin','barber'),async(req,res)=>{
  const role=req.user.role,client=role==='client',barber=role==='barber';
  if(barber&&!uuid(req.user.barber_id))throw fail(403,'Profesional no disponible');
  const where=client?"WHERE r.client_id=$1 ":barber?"WHERE EXISTS (SELECT 1 FROM barbers b WHERE b.id=$1 AND b.active) AND ((r.status='pending' AND (r.preferred_barber_id IS NULL OR r.preferred_barber_id=$1)) OR a.barber_id=$1 OR r.preferred_barber_id=$1) ":"";
  const {rows}=await pool.query("SELECT r.id,r.client_id,r.service_text,r.preferred_at,r.note,r.status,r.appointment_id,r.preferred_barber_id,c.name AS client,pb.name AS preferred_barber,a.starts_at AS booked_at,a.status AS appointment_status,a.price AS booked_price,s.name AS booked_service,ab.name AS booked_barber FROM booking_requests r JOIN clients c ON c.id=r.client_id LEFT JOIN barbers pb ON pb.id=r.preferred_barber_id LEFT JOIN appointments a ON a.id=r.appointment_id LEFT JOIN services s ON s.id=a.service_id LEFT JOIN barbers ab ON ab.id=a.barber_id "+where+"ORDER BY CASE WHEN r.status='pending' THEN 0 ELSE 1 END,r.created_at DESC LIMIT 100",client?[req.user.client_id]:barber?[req.user.barber_id]:[]);res.json(rows);
 });
 app.post('/api/booking-requests',auth,allow('client'),async(req,res)=>{
  const {service,preferredAt,note='',barberId=null}=req.body||{},at=startOf(preferredAt);
  if(!validText(service,2,120)||!validText(note,0,300)||!at||(barberId!==null&&!uuid(barberId)))throw fail(400,'Elige un servicio y horario futuro válido');
  const row=await tx(async db=>{
   if(barberId&&!(await db.query('SELECT id FROM barbers WHERE id=$1 AND active',[barberId])).rowCount)throw fail(404,'Profesional no disponible');
   const {rows:[r]}=await db.query('INSERT INTO booking_requests(client_id,service_text,preferred_at,note,preferred_barber_id) VALUES($1,$2,$3,$4,$5) RETURNING id,status',[req.user.client_id,service.trim(),at,note.trim(),barberId]);
   await db.query("INSERT INTO connect_events(recipient_id,title,body) SELECT DISTINCT p.id,'Nueva solicitud de cita','Tienes una solicitud pendiente. Revisa Solicitudes.' FROM profiles p WHERE p.active AND (p.role='admin' OR p.id IN (SELECT b.profile_id FROM barbers b WHERE b.active AND ($1::uuid IS NULL OR b.id=$1)))",[barberId]);return r;
  });res.status(201).json(row);
 });
 app.patch('/api/booking-requests/:id',...signed,async(req,res)=>{const id=req.params.id,status=req.body?.status;if(!uuid(id)||status!==(req.user.role==='client'?'cancelled':'declined'))throw fail(400,'Operación no válida');await tx(async db=>{const {rows:[r]}=await db.query("UPDATE booking_requests SET status=$2,updated_at=now() WHERE id=$1 AND status='pending' AND ($3::uuid IS NULL OR client_id=$3) RETURNING client_id",[id,status,req.user.role==='client'?req.user.client_id:null]);if(!r)throw fail(409,'Solicitud no disponible');if(status==='declined')await db.query("INSERT INTO connect_events(recipient_id,title,body) SELECT profile_id,'Solicitud no confirmada','No se pudo atender tu solicitud. Puedes pedir otra cita.' FROM clients WHERE id=$1 AND profile_id IS NOT NULL",[r.client_id]);});res.json({ok:true});});
 app.post('/api/admin/booking-requests/:id/confirm',...staff,async(req,res)=>{const id=req.params.id,{serviceId,startsAt}=req.body||{},barberId=req.user.role==='barber'?req.user.barber_id:req.body?.barberId,start=startOf(startsAt);if(req.user.role==='barber'&&req.body?.barberId&&req.body.barberId!==barberId)throw fail(403,'Solo puedes aceptar para tu propia agenda');if(!uuid(id)||!uuid(barberId)||!uuid(serviceId)||!start)throw fail(400,'Selecciona servicio, barbero y horario futuro');const result=await tx(async db=>{
  const {rows:[r]}=await db.query("SELECT r.client_id,r.preferred_barber_id,r.preferred_at FROM booking_requests r JOIN clients c ON c.id=r.client_id JOIN profiles p ON p.id=c.profile_id AND p.active WHERE r.id=$1 AND r.status='pending' FOR UPDATE OF r",[id]);if(!r)throw fail(409,'Solicitud no disponible');
  if(req.user.role==='barber'&&r.preferred_barber_id&&r.preferred_barber_id!==barberId)throw fail(403,'Solicitud asignada a otro profesional');
  if(start.getTime()!==new Date(r.preferred_at).getTime())throw fail(409,'El horario debe coincidir con la solicitud; pide al cliente que elija otro horario si no está disponible');
  await db.query('SELECT id FROM clients WHERE id=$1 FOR UPDATE',[r.client_id]);
  const {rows:[service]}=await db.query('SELECT price,duration_minutes FROM services WHERE id=$1 AND active FOR SHARE',[serviceId]);if(!service)throw fail(404,'Servicio no disponible');
  const end=new Date(start.getTime()+service.duration_minutes*60000);
  if(!(await db.query("SELECT 1 FROM barber_hours h JOIN barbers b ON b.id=h.barber_id AND b.active WHERE h.barber_id=$1 AND h.weekday=extract(dow FROM $2::timestamptz AT TIME ZONE 'America/La_Paz') AND ($2::timestamptz AT TIME ZONE 'America/La_Paz')::date=($3::timestamptz AT TIME ZONE 'America/La_Paz')::date AND h.opens_at<=($2::timestamptz AT TIME ZONE 'America/La_Paz')::time AND h.closes_at>=($3::timestamptz AT TIME ZONE 'America/La_Paz')::time LIMIT 1",[barberId,start,end])).rowCount)throw fail(409,'Fuera del horario del barbero');
  if((await db.query("SELECT 1 FROM appointments WHERE client_id=$1 AND status IN ('pending','confirmed') AND starts_at<$3 AND ends_at>$2 LIMIT 1",[r.client_id,start,end])).rowCount)throw fail(409,'El cliente ya tiene una cita en ese horario');
  const {rows:[a]}=await db.query("INSERT INTO appointments(client_id,barber_id,service_id,starts_at,ends_at,price,status) VALUES($1,$2,$3,$4,$5,$6,'confirmed') RETURNING id",[r.client_id,barberId,serviceId,start,end,service.price]);
  await db.query("INSERT INTO appointment_slots(barber_id,slot_start,appointment_id) SELECT $1,t,$2 FROM generate_series($3::timestamptz,$4::timestamptz-interval '15 minutes',interval '15 minutes') t",[barberId,a.id,start,end]);
  await db.query("UPDATE booking_requests SET status='booked',appointment_id=$2,updated_at=now() WHERE id=$1",[id,a.id]);return a;
 });res.status(201).json(result);});
}
module.exports={register,startOf,validText};
