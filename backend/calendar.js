'use strict';
const {parseRange}=require('./analytics');
const SLOT=900000,DAY=86400000;
function instant(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value))return null;
 const date=new Date(value);if(!Number.isFinite(date.getTime())||date.getTime()%SLOT)return null;
 const local=value.slice(0,10);if(!parseRange({from:local,to:local}))return null;
 return date;
}
const bounds="WITH bounds AS (SELECT ($1::date::timestamp AT TIME ZONE 'America/La_Paz') AS lo,(($2::date+1)::timestamp AT TIME ZONE 'America/La_Paz') AS hi) ";
const appointmentsSQL=bounds+"SELECT a.id,a.barber_id,a.service_id,a.starts_at,a.ends_at,a.price,a.status,s.name AS service,b.name AS barber,c.name AS client FROM appointments a JOIN services s ON s.id=a.service_id JOIN barbers b ON b.id=a.barber_id JOIN clients c ON c.id=a.client_id CROSS JOIN bounds WHERE a.starts_at<hi AND a.ends_at>lo";
const blocksSQL=bounds+"SELECT k.id,k.barber_id,k.starts_at,k.ends_at,k.reason,b.name AS barber FROM barber_blocks k JOIN barbers b ON b.id=k.barber_id CROSS JOIN bounds WHERE k.active AND k.starts_at<hi AND k.ends_at>lo";
const gamingSQL=bounds+"SELECT g.id,g.station_id,g.starts_at,g.ends_at,g.price,g.status,s.name AS station,c.name AS client FROM gaming_reservations g JOIN gaming_stations s ON s.id=g.station_id JOIN clients c ON c.id=g.client_id CROSS JOIN bounds WHERE g.starts_at<hi AND g.ends_at>lo";
const hoursSQL="SELECT 1 FROM barber_hours h JOIN barbers b ON b.id=h.barber_id AND b.active WHERE h.barber_id=$1 AND h.weekday=extract(dow FROM $2::timestamptz AT TIME ZONE 'America/La_Paz') AND ($2::timestamptz AT TIME ZONE 'America/La_Paz')::date=($3::timestamptz AT TIME ZONE 'America/La_Paz')::date AND h.opens_at<=($2::timestamptz AT TIME ZONE 'America/La_Paz')::time AND h.closes_at>=($3::timestamptz AT TIME ZONE 'America/La_Paz')::time LIMIT 1";
function register(app,{pool,tx,auth,allow,fail,uuid}){
 const signed=[auth,allow('client','barber','admin')],staff=[auth,allow('barber','admin')];
 const range=req=>{const r=parseRange(req.query);if(!r||r.days>42)throw fail(400,'Selecciona hasta 42 días');return r;};
 function barberScope(req){const id=req.query.barberId;if(id!==undefined&&!uuid(id))throw fail(400,'Barbero inválido');if(req.user.role==='barber'){if(id&&id!==req.user.barber_id)throw fail(403,'Acceso no autorizado');return req.user.barber_id;}return id;}
 function ensureBarber(req,id){if(req.user.role==='barber'&&req.user.barber_id!==id)throw fail(403,'Acceso no autorizado');}
 const windowOK=start=>start&&start.getTime()>Date.now()&&start.getTime()<=Date.now()+90*DAY;
 app.get('/api/calendar',...signed,async(req,res)=>{
  const r=range(req),mode=req.query.mode||'barber';
  if(!['barber','gaming'].includes(mode))throw fail(400,'Calendario inválido');
  const params=[r.from,r.to];let query,filter='';
  if(mode==='gaming'){
   if(req.user.role==='barber')throw fail(403,'Acceso no autorizado');
   query=gamingSQL;
   if(req.user.role==='client'){params.push(req.user.client_id);filter+=' AND g.client_id=$'+params.length;}
   if(req.query.stationId!==undefined){if(!uuid(req.query.stationId))throw fail(400,'Estación inválida');params.push(req.query.stationId);filter+=' AND g.station_id=$'+params.length;}
  }else{
   query=appointmentsSQL;const bid=barberScope(req);
   if(req.user.role==='client'){params.push(req.user.client_id);filter+=' AND a.client_id=$'+params.length;}
   if(bid){params.push(bid);filter+=' AND a.barber_id=$'+params.length;}
  }
  const {rows}=await pool.query(query+filter+' ORDER BY starts_at,id LIMIT 2001',params);
  let blocks=[];
  if(mode==='barber'&&req.user.role!=='client'){
   const bid=barberScope(req),values=[r.from,r.to];if(bid)values.push(bid);
   blocks=(await pool.query(blocksSQL+(bid?' AND k.barber_id=$3':'')+' ORDER BY starts_at,id LIMIT 2001',values)).rows;
  }
  res.json({events:rows.slice(0,2000),blocks:blocks.slice(0,2000),truncated:rows.length>2000||blocks.length>2000,timezone:'America/La_Paz'});
 });
 app.patch('/api/calendar/appointments/:id/reschedule',...staff,async(req,res)=>{
  const id=req.params.id,start=instant(req.body?.startsAt);
  if(!uuid(id)||!windowOK(start))throw fail(400,'Selecciona un turno futuro en intervalos de 15 minutos');
  const result=await tx(async db=>{
   const {rows:[a]}=await db.query('SELECT * FROM appointments WHERE id=$1 FOR UPDATE',[id]);if(!a)throw fail(404,'Cita inexistente');
   ensureBarber(req,a.barber_id);
   if(!['pending','confirmed'].includes(a.status)||new Date(a.starts_at).getTime()<=Date.now())throw fail(409,'Solo se pueden reprogramar citas futuras pendientes o confirmadas');
   const duration=new Date(a.ends_at)-new Date(a.starts_at),end=new Date(start.getTime()+duration);
   if(!Number.isFinite(duration)||duration<=0||duration%SLOT||duration>480*60000)throw fail(409,'Duración inválida');
   const h=await db.query(hoursSQL,[a.barber_id,start,end]);if(!h.rowCount)throw fail(409,'Fuera del horario del barbero');
   await db.query('DELETE FROM appointment_slots WHERE appointment_id=$1',[id]);
   await db.query("INSERT INTO appointment_slots(barber_id,slot_start,appointment_id) SELECT $1,t,$2 FROM generate_series($3::timestamptz,$4::timestamptz-interval '15 minutes',interval '15 minutes') t",[a.barber_id,id,start,end]);
   const {rows:[updated]}=await db.query('UPDATE appointments SET starts_at=$2,ends_at=$3 WHERE id=$1 RETURNING id,starts_at,ends_at,status',[id,start,end]);return updated;
  });res.json(result);
 });
 app.post('/api/calendar/blocks',...staff,async(req,res)=>{
  const {barberId,startsAt,endsAt,reason}=req.body||{},start=instant(startsAt),end=instant(endsAt);
  if(!uuid(barberId)||!windowOK(start)||!end||end<=start||end-start>31*DAY||end.getTime()>Date.now()+90*DAY||typeof reason!=='string'||reason.trim().length<2||reason.trim().length>160)throw fail(400,'Bloqueo inválido: futuro, máximo 31 días y dentro de los próximos 90 días');
  ensureBarber(req,barberId);
  const result=await tx(async db=>{
   const b=await db.query('SELECT id FROM barbers WHERE id=$1 AND active FOR SHARE',[barberId]);if(!b.rowCount)throw fail(404,'Barbero no disponible');
   const {rows:[block]}=await db.query('INSERT INTO barber_blocks(barber_id,starts_at,ends_at,reason,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id,starts_at,ends_at',[barberId,start,end,reason.trim(),req.user.id]);
   await db.query("INSERT INTO appointment_slots(barber_id,slot_start,block_id) SELECT $1,t,$2 FROM generate_series($3::timestamptz,$4::timestamptz-interval '15 minutes',interval '15 minutes') t",[barberId,block.id,start,end]);return block;
  });res.status(201).json(result);
 });
 app.patch('/api/calendar/blocks/:id/cancel',...staff,async(req,res)=>{
  const id=req.params.id;if(!uuid(id))throw fail(400,'Bloqueo inválido');
  await tx(async db=>{
   const {rows:[b]}=await db.query('SELECT id,barber_id,active FROM barber_blocks WHERE id=$1 FOR UPDATE',[id]);if(!b)throw fail(404,'Bloqueo inexistente');ensureBarber(req,b.barber_id);if(!b.active)return;
   await db.query('DELETE FROM appointment_slots WHERE block_id=$1',[id]);await db.query('UPDATE barber_blocks SET active=false WHERE id=$1',[id]);
  });res.json({ok:true});
 });
}
module.exports={register,instant,appointmentsSQL,blocksSQL,gamingSQL,hoursSQL};
