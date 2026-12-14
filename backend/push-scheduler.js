'use strict';
const {createHash,createPublicKey,verify}=require('node:crypto');
const ISS='https://token.actions.githubusercontent.com';
const AUD='deiby-barber-notification-scheduler';
const REPO='alexby2g/deiby-barber-app',REF='refs/heads/main';
const WORKFLOW=REPO+'/.github/workflows/db-notifications.yml@'+REF;
function claimsOK(c,now=Math.floor(Date.now()/1000)){
 return c.iss===ISS&&c.aud===AUD&&c.repository===REPO&&String(c.repository_id)==='1495543766'&&c.ref===REF&&c.workflow_ref===WORKFLOW&&['schedule','workflow_dispatch','push'].includes(c.event_name)&&Number.isInteger(c.exp)&&Number.isInteger(c.iat)&&Number.isInteger(c.nbf)&&c.exp>now&&c.nbf<=now+30&&c.iat<=now+30&&c.exp-c.iat<=900;
}
function authenticator(request=globalThis.fetch){
 let keys=[],until=0;
 return async function authenticate(header){
  const m=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(header||'');
  if(!m||m[1].length>12000)return false;
  try{
   const [h,p,s]=m[1].split('.'),head=JSON.parse(Buffer.from(h,'base64url')),claims=JSON.parse(Buffer.from(p,'base64url'));
   if(head.alg!=='RS256'||typeof head.kid!=='string'||!claimsOK(claims))return false;
   if(Date.now()>=until){const r=await request(ISS+'/.well-known/jwks',{signal:AbortSignal.timeout(8000),redirect:'error'});if(!r.ok)return false;keys=(await r.json()).keys||[];until=Date.now()+300000;}
   const k=keys.find(x=>x.kid===head.kid&&x.kty==='RSA');if(!k)return false;
   return verify('RSA-SHA256',Buffer.from(h+'.'+p),createPublicKey({key:k,format:'jwk'}),Buffer.from(s,'base64url'));
  }catch{return false;}
 };
}
const candidatesSQL=`WITH eligible AS (
 SELECT d.token,d.profile_id,d.local_plan,encode(sha256(convert_to(d.token,'UTF8')),'hex') AS device_hash,p.marketing_opt_in,p.role
 FROM push_devices d JOIN profiles p ON p.id=d.profile_id AND p.active
 WHERE d.enabled AND d.updated_at>now()-interval '90 days'
), notices AS (
 SELECT e.profile_id,'event:'||n.id AS notice_key,'event' AS kind,n.created_at AS due,NULL::uuid AS appointment_id,NULL::timestamptz AS appointment_start,e.token,e.device_hash
 FROM eligible e JOIN connect_events n ON n.recipient_id=e.profile_id
 WHERE n.created_at>=now()-interval '24 hours'
 UNION ALL
 SELECT e.profile_id,'appointment:'||a.id||':'||extract(epoch FROM a.starts_at)::bigint||':'||v.minutes,'appointment',a.starts_at-make_interval(mins=>v.minutes),a.id,a.starts_at,e.token,e.device_hash
 FROM eligible e JOIN clients c ON c.profile_id=e.profile_id JOIN appointments a ON a.client_id=c.id
 CROSS JOIN LATERAL (SELECT CASE WHEN a.starts_at>now()+interval '2 hours' THEN 1440 WHEN a.starts_at>now()+interval '30 minutes' THEN 120 ELSE 30 END AS minutes) v
 WHERE a.status='confirmed' AND a.starts_at>now() AND a.starts_at<=now()+interval '24 hours'
 AND NOT(e.local_plan ? ('appointment:'||a.id||':'||extract(epoch FROM a.starts_at)::bigint||':'||v.minutes))
 UNION ALL
 SELECT e.profile_id,'membership:'||m.id,'membership',m.ends_at-interval '3 days',NULL::uuid,NULL::timestamptz,e.token,e.device_hash
 FROM eligible e JOIN clients c ON c.profile_id=e.profile_id JOIN club_memberships m ON m.client_id=c.id
 WHERE m.status='active' AND m.ends_at>now() AND m.ends_at<=now()+interval '3 days'
 UNION ALL
 SELECT e.profile_id,'return:'||c.id||':'||extract(epoch FROM v.last_visit)::bigint,'return',v.last_visit+interval '15 days',NULL::uuid,NULL::timestamptz,e.token,e.device_hash
 FROM eligible e JOIN clients c ON c.profile_id=e.profile_id
 CROSS JOIN LATERAL (SELECT max(completed_at) AS last_visit FROM appointments WHERE client_id=c.id AND status='completed') v
 WHERE e.marketing_opt_in AND v.last_visit<=now()-interval '15 days' AND v.last_visit>now()-interval '22 days'
 AND NOT EXISTS(SELECT 1 FROM appointments a WHERE a.client_id=c.id AND a.status IN ('pending','confirmed') AND a.starts_at>now())
 UNION ALL
 SELECT e.profile_id,'reward:'||r.id,'reward',now(),NULL::uuid,NULL::timestamptz,e.token,e.device_hash
 FROM eligible e JOIN clients c ON c.profile_id=e.profile_id
 CROSS JOIN LATERAL (SELECT coalesce(sum(points),0) AS points FROM loyalty_entries WHERE client_id=c.id) b
 JOIN club_rewards r ON r.active AND r.points_cost<=b.points
 WHERE e.marketing_opt_in
 UNION ALL
 SELECT e.profile_id,'campaign:'||c.id,'campaign',c.starts_at,NULL::uuid,NULL::timestamptz,e.token,e.device_hash
 FROM eligible e CROSS JOIN connect_campaigns c WHERE e.role='client' AND e.marketing_opt_in AND c.active AND c.starts_at<=now() AND c.starts_at>now()-interval '24 hours' AND c.ends_at>now()
 AND (c.audience='clients' OR EXISTS(SELECT 1 FROM clients cl JOIN club_memberships m ON m.client_id=cl.id WHERE cl.profile_id=e.profile_id AND m.status='active' AND m.starts_at<=now() AND m.ends_at>now()))
)
SELECT n.* FROM notices n LEFT JOIN push_deliveries d ON d.notice_key=n.notice_key AND d.device_hash=n.device_hash AND d.profile_id=n.profile_id
WHERE d.notice_key IS NULL OR (d.status IN ('retry','sending') AND d.attempts<3 AND d.updated_at<now()-interval '5 minutes')
ORDER BY CASE n.kind WHEN 'event' THEN 0 WHEN 'appointment' THEN 1 WHEN 'membership' THEN 2 ELSE 3 END,n.due,n.notice_key LIMIT 12`;
const claimSQL="INSERT INTO push_deliveries(notice_key,device_hash,profile_id,status) VALUES($1,$2,$3,'sending') ON CONFLICT(notice_key,device_hash,profile_id) DO UPDATE SET status='sending',attempts=push_deliveries.attempts+1,updated_at=now() WHERE push_deliveries.status IN ('retry','sending') AND push_deliveries.attempts<3 AND push_deliveries.updated_at<now()-interval '5 minutes' RETURNING attempts";
const marketing=new Set(['return','reward','campaign']);
const messages={event:'Hay una actualización en tu agenda. Consulta la aplicación.',appointment:'Recuerda tu cita próxima. Verifica el horario vigente en tu agenda.',membership:'Tu membresía está próxima a vencer. Consulta Club DB.',return:'¿Listo para renovar tu estilo? Reserva tu próximo corte.',reward:'Tienes beneficios disponibles. Consulta Club DB.',campaign:'Hay novedades en Deiby Barber. Consulta DB Connect.'};
async function dispatch(pool,sender){
 const db=await pool.connect();let locked=false;
 const result={sent:0,retry:0,failed:0,skipped:0};
 try{
  locked=(await db.query('SELECT pg_try_advisory_lock(62470103) AS acquired')).rows[0].acquired;
  if(!locked)return {...result,busy:true};
  if(await sender.probe()!=='authenticated')return {...result,unavailable:true};
  const {rows}=await db.query(candidatesSQL);
  for(const n of rows){
   const args=[n.notice_key,n.device_hash,n.profile_id];
   const claim=await db.query(claimSQL,args);if(!claim.rowCount){result.skipped++;continue;}
   let status='sent';
   try{
    const {rowCount}=await db.query('SELECT 1 FROM push_devices d JOIN profiles p ON p.id=d.profile_id AND p.active WHERE d.token=$1 AND d.profile_id=$2 AND d.enabled AND (NOT $3 OR p.marketing_opt_in)',[n.token,n.profile_id,marketing.has(n.kind)]);
    if(!rowCount){status='failed';}
    else if(n.kind==='appointment'&&!(await db.query("SELECT 1 FROM appointments a JOIN clients c ON c.id=a.client_id WHERE a.id=$1 AND a.starts_at=$2 AND a.status='confirmed' AND a.starts_at>now() AND c.profile_id=$3",[n.appointment_id,n.appointment_start,n.profile_id])).rowCount){status='failed';}
    else {let body=messages[n.kind];if(n.kind==='event'){const eventId=n.notice_key.slice(6);const {rows:[event]}=await db.query('SELECT title FROM connect_events WHERE id=$1 AND recipient_id=$2',[eventId,n.profile_id]);const safeTitles=new Set(['Nueva solicitud de cita','Cita confirmada','Cita cancelada','Cita reprogramada','Propuesta de cita','Propuesta no aceptada','Solicitud no confirmada','Servicio completado','Cita marcada como no asistida']);if(event&&safeTitles.has(event.title))body=event.title+'. Abre la aplicación para ver los detalles.';}await sender.send(n.token,{title:'Deiby Barber',body});}
   }catch(e){
    status=e.unregistered||claim.rows[0].attempts>=3?'failed':'retry';
    if(e.unregistered)await db.query('UPDATE push_devices SET enabled=false WHERE token=$1 AND profile_id=$2',[n.token,n.profile_id]);
   }
   await db.query('UPDATE push_deliveries SET status=$4,updated_at=now() WHERE notice_key=$1 AND device_hash=$2 AND profile_id=$3',[...args,status]);result[status]++;
  }
  return result;
 }finally{try{if(locked)await db.query('SELECT pg_advisory_unlock(62470103)');}finally{db.release();}}
}
function register(app,{pool,sender,fail}){
 const authenticate=authenticator();
 app.post('/api/internal/push/run',async(req,res)=>{
  if(!await authenticate(req.get('Authorization')))throw fail(403,'Acceso no autorizado');
  const result=await dispatch(pool,sender);res.status(result.unavailable?503:200).json(result);
 });
}
module.exports={register,claimsOK,authenticator,candidatesSQL,claimSQL,dispatch};
