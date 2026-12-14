'use strict';
const validText=(x,min,max)=>typeof x==='string'&&x.trim().length>=min&&x.trim().length<=max;
function startOf(x,now=Date.now()){if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00-04:00$/.test(x))return null;const ms=Date.parse(x);if(!Number.isFinite(ms)||ms<=now||ms>now+90*86400000||ms%900000!==0)return null;return new Date(ms);}
function register(app,{pool,tx,auth,allow,fail,uuid}){
 const signed=[auth,allow('client','admin')],staff=[auth,allow('admin','barber')];
 app.get('/api/booking-requests',auth,allow('client','admin','barber'),async(req,res)=>{
  const role=req.user.role,client=role==='client',barber=role==='barber';
  if(barber&&!uuid(req.user.barber_id))throw fail(403,'Profesional no disponible');
  const where=client?"WHERE r.client_id=$1 ":barber?"WHERE EXISTS (SELECT 1 FROM barbers b WHERE b.id=$1 AND b.active) AND ((r.status='pending' AND (r.preferred_barber_id IS NULL OR r.preferred_barber_id=$1) AND (r.proposed_barber_id IS NULL OR r.proposed_barber_id=$1)) OR a.barber_id=$1 OR (r.status<>'pending' AND r.appointment_id IS NULL AND r.preferred_barber_id=$1)) ":"";
  const {rows}=await pool.query("SELECT r.id,r.client_id,r.service_text,r.preferred_at,r.note,r.status,r.appointment_id,r.preferred_barber_id,r.proposed_barber_id,r.proposed_service_id,r.proposed_at,r.proposed_price,r.proposed_duration,r.proposal_version,ob.name AS proposed_barber,os.name AS proposed_service,c.name AS client,pb.name AS preferred_barber,a.starts_at AS booked_at,a.status AS appointment_status,a.price AS booked_price,s.name AS booked_service,ab.name AS booked_barber FROM booking_requests r JOIN clients c ON c.id=r.client_id LEFT JOIN barbers pb ON pb.id=r.preferred_barber_id LEFT JOIN barbers ob ON ob.id=r.proposed_barber_id LEFT JOIN services os ON os.id=r.proposed_service_id LEFT JOIN appointments a ON a.id=r.appointment_id LEFT JOIN services s ON s.id=a.service_id LEFT JOIN barbers ab ON ab.id=a.barber_id "+where+"ORDER BY CASE WHEN r.status='pending' THEN 0 ELSE 1 END,r.created_at DESC LIMIT 100",client?[req.user.client_id]:barber?[req.user.barber_id]:[]);res.json(rows);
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
 async function lockedRequest(db,id){
  const {rows:[r]}=await db.query("SELECT r.* FROM booking_requests r JOIN clients c ON c.id=r.client_id JOIN profiles p ON p.id=c.profile_id AND p.active WHERE r.id=$1 AND r.status='pending' FOR UPDATE OF r",[id]);if(!r)throw fail(409,'Solicitud no disponible');return r;
 }
 function staffChoice(req,r,barberId){
  if(req.user.role==='barber'&&(barberId!==req.user.barber_id||(r.preferred_barber_id&&r.preferred_barber_id!==barberId)||(r.proposed_barber_id&&r.proposed_barber_id!==barberId)))throw fail(403,'Solicitud asignada a otro profesional');
 }
 async function checkSlot(db,r,barberId,serviceId,start){
  if(!start||start.getTime()<=Date.now())throw fail(409,'El turno ya pasó');
  await db.query('SELECT id FROM clients WHERE id=$1 FOR UPDATE',[r.client_id]);
  const {rows:[service]}=await db.query('SELECT name,price,duration_minutes FROM services WHERE id=$1 AND active FOR SHARE',[serviceId]);if(!service)throw fail(404,'Servicio no disponible');
  const end=new Date(start.getTime()+service.duration_minutes*60000);
  if(!(await db.query("SELECT 1 FROM barber_hours h JOIN barbers b ON b.id=h.barber_id AND b.active WHERE h.barber_id=$1 AND h.weekday=extract(dow FROM $2::timestamptz AT TIME ZONE 'America/La_Paz') AND ($2::timestamptz AT TIME ZONE 'America/La_Paz')::date=($3::timestamptz AT TIME ZONE 'America/La_Paz')::date AND h.opens_at<=($2::timestamptz AT TIME ZONE 'America/La_Paz')::time AND h.closes_at>=($3::timestamptz AT TIME ZONE 'America/La_Paz')::time LIMIT 1",[barberId,start,end])).rowCount)throw fail(409,'Fuera del horario del barbero. Selecciona otro turno.');
  if((await db.query("SELECT 1 FROM appointments WHERE client_id=$1 AND status IN ('pending','confirmed') AND starts_at<$3 AND ends_at>$2 LIMIT 1",[r.client_id,start,end])).rowCount)throw fail(409,'El cliente ya tiene una cita en ese horario');
  if((await db.query("SELECT 1 FROM appointment_slots WHERE barber_id=$1 AND slot_start >= $2 AND slot_start < $3 LIMIT 1",[barberId,start,end])).rowCount)throw fail(409,'El horario ya está ocupado');
  return {service,end};
 }
 async function createBooking(db,r,barberId,serviceId,start,{service,end}){
  const {rows:[a]}=await db.query("INSERT INTO appointments(client_id,barber_id,service_id,starts_at,ends_at,price,status) VALUES($1,$2,$3,$4,$5,$6,'confirmed') RETURNING id",[r.client_id,barberId,serviceId,start,end,service.price]);
  await db.query("INSERT INTO appointment_slots(barber_id,slot_start,appointment_id) SELECT $1,t,$2 FROM generate_series($3::timestamptz,$4::timestamptz-interval '15 minutes',interval '15 minutes') t",[barberId,a.id,start,end]);
  await db.query("UPDATE booking_requests SET status='booked',appointment_id=$2,updated_at=now() WHERE id=$1",[r.id,a.id]);return a;
 }
 function staffInput(req){const id=req.params.id,{serviceId,startsAt}=req.body||{},barberId=req.user.role==='barber'?req.user.barber_id:req.body?.barberId,start=startOf(startsAt);if(req.user.role==='barber'&&req.body?.barberId&&req.body.barberId!==barberId)throw fail(403,'Solo puedes gestionar tu propia agenda');if(!uuid(id)||!uuid(barberId)||!uuid(serviceId)||!start)throw fail(400,'Selecciona servicio, barbero y horario futuro');return{id,serviceId,barberId,start};}
 app.post('/api/admin/booking-requests/:id/confirm',...staff,async(req,res)=>{
  const {id,serviceId,barberId,start}=staffInput(req);
  const result=await tx(async db=>{const r=await lockedRequest(db,id);staffChoice(req,r,barberId);
   if(r.proposal_version)throw fail(409,'El cliente debe responder a la propuesta');
   if(start.getTime()!==new Date(r.preferred_at).getTime()||(r.preferred_barber_id&&r.preferred_barber_id!==barberId))throw fail(409,'Envía una propuesta para cambiar el turno o profesional');
   const slot=await checkSlot(db,r,barberId,serviceId,start);if(slot.service.name.trim().toLowerCase()!==r.service_text.trim().toLowerCase())throw fail(409,'Envía una propuesta para confirmar el servicio y precio');return createBooking(db,r,barberId,serviceId,start,slot);
  });res.status(201).json(result);
 });
 app.post('/api/admin/booking-requests/:id/propose',...staff,async(req,res)=>{
  const {id,serviceId,barberId,start}=staffInput(req);
  await tx(async db=>{const r=await lockedRequest(db,id);staffChoice(req,r,barberId);const {service}=await checkSlot(db,r,barberId,serviceId,start);
   await db.query("UPDATE booking_requests SET proposed_barber_id=$2,proposed_service_id=$3,proposed_at=$4,proposed_price=$5,proposed_duration=$6,proposal_version=gen_random_uuid(),updated_at=now() WHERE id=$1",[id,barberId,serviceId,start,service.price,service.duration_minutes]);
   await db.query("INSERT INTO connect_events(recipient_id,title,body) SELECT profile_id,'Propuesta de cita','Tu barbería te ofrece un horario y precio. Revisa Solicitudes para aceptarlo.' FROM clients WHERE id=$1 AND profile_id IS NOT NULL",[r.client_id]);
  });res.json({ok:true});
 });
 app.post('/api/booking-requests/:id/accept-proposal',auth,allow('client'),async(req,res)=>{
  if(!uuid(req.params.id)||!uuid(req.body?.version))throw fail(400,'Propuesta inválida');
  const result=await tx(async db=>{const r=await lockedRequest(db,req.params.id);if(r.client_id!==req.user.client_id)throw fail(404,'Solicitud no disponible');
   if(!r.proposal_version||r.proposal_version!==req.body.version)throw fail(409,'La propuesta cambió. Actualiza la pantalla.');
   const start=new Date(r.proposed_at),slot=await checkSlot(db,r,r.proposed_barber_id,r.proposed_service_id,start);
   if(Number(slot.service.price)!==Number(r.proposed_price)||slot.service.duration_minutes!==r.proposed_duration)throw fail(409,'El servicio cambió. Solicita una nueva propuesta.');
   return createBooking(db,r,r.proposed_barber_id,r.proposed_service_id,start,slot);
  });res.status(201).json(result);
 });
 app.post('/api/booking-requests/:id/decline-proposal',auth,allow('client'),async(req,res)=>{
  if(!uuid(req.params.id)||!uuid(req.body?.version))throw fail(400,'Propuesta inválida');
  await tx(async db=>{const r=await lockedRequest(db,req.params.id);if(r.client_id!==req.user.client_id)throw fail(404,'Solicitud no disponible');
   if(r.proposal_version!==req.body.version)throw fail(409,'La propuesta cambió. Actualiza la pantalla.');
   await db.query("UPDATE booking_requests SET proposed_barber_id=NULL,proposed_service_id=NULL,proposed_at=NULL,proposed_price=NULL,proposed_duration=NULL,proposal_version=NULL,updated_at=now() WHERE id=$1",[r.id]);
   await db.query("INSERT INTO connect_events(recipient_id,title,body) SELECT DISTINCT p.id,'Propuesta no aceptada','El cliente solicita otra opción. Revisa Solicitudes.' FROM profiles p WHERE p.active AND (p.role='admin' OR p.id IN (SELECT profile_id FROM barbers WHERE id=$1))",[r.proposed_barber_id]);
  });res.json({ok:true});
 });
}
module.exports={register,startOf,validText};
