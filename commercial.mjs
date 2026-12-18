import {randomUUID} from 'node:crypto';
import {Problem,today} from './market.mjs';
const fail=(m,s=400)=>{throw new Problem(m,s)};
const one=async(q,sql,...p)=>(await q(sql,...p))[0];
const DAY=86400000,TRIAL_DAYS=30,OFFSET=14400000;
const current=(r,now=Date.now())=>r.status==='active'&&Number(r.ends_at)<=now?'expired':r.status;
const display=r=>({...r,status:current(r)});
export function commercialService(db,admin){
 const q=db.query;
 const check=async(u,q)=>{if(!await admin.isAdmin(u.id,q))fail('Solo administración.',403)};
 const lockUser=(q,id)=>one(q,'SELECT id FROM ry_users WHERE id=?'+db.lock,id);
 const profile=(q,id)=>one(q,'SELECT name,visible,moderated FROM ry_business_profiles WHERE user_id=?',id);
 const publicProfile=p=>!!(p&&p.visible&&!p.moderated);
 const settings=(q,lock=false)=>one(q,'SELECT * FROM ry_commercial_config WHERE id=1'+(lock?db.lock:''));
 const live=(q,id,now)=>one(q,"SELECT id FROM ry_memberships WHERE user_id=? AND (status='pending' OR (status='active' AND ends_at>?))",id,now);
 const used=(q,id)=>one(q,'SELECT id FROM ry_memberships WHERE user_id=? AND starts_at IS NOT NULL LIMIT 1',id);
 const isPlus=(q,id,now)=>one(q,"SELECT m.id,m.ends_at FROM ry_memberships m JOIN ry_business_profiles p ON p.user_id=m.user_id WHERE m.user_id=? AND m.status='active' AND m.ends_at>? AND p.visible=1 AND p.moderated=0",id,now);
 const audit=(q,u,id,action,reason)=>q('INSERT INTO ry_admin_audit(id,admin_id,target_id,action,reason,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),u.id,id,action,reason,Date.now());
 return {
  async mine(u){
   const now=Date.now();const [p,c,rows,trialUsed,existing,entitlement]=await Promise.all([profile(q,u.id),settings(q),q('SELECT id,status,business_name,requested_at,starts_at,ends_at,updated_at,reason FROM ry_memberships WHERE user_id=? ORDER BY requested_at DESC,id DESC LIMIT 20',u.id),used(q,u.id),live(q,u.id,now),isPlus(q,u.id,now)]);
   return {business:p?{name:p.name,available:publicProfile(p)}:null,pilotOpen:!!c.pilot_enabled,trialDays:TRIAL_DAYS,eligible:!!(c.pilot_enabled&&publicProfile(p)&&!existing&&!trialUsed),trialUsed:!!trialUsed,plus:!!entitlement,history:rows.map(display)};
  },
  async request(u,b){return db.transaction(async q=>{
   if(b.confirmed!==true)fail('Confirma las condiciones de la prueba gratuita.');
   const c=await settings(q,true);if(!c.pilot_enabled)fail('Las nuevas solicitudes están pausadas.',409);
   await lockUser(q,u.id);const p=await profile(q,u.id);
   if(!publicProfile(p))fail('Necesitas un perfil comercial público y disponible.',409);
   if(await live(q,u.id,Date.now())||await used(q,u.id))fail('Ya tienes una solicitud o usaste la prueba gratuita.',409);
   const id=randomUUID(),now=Date.now();
   await q("INSERT INTO ry_memberships(id,user_id,status,business_name,requested_at,updated_at) VALUES(?,?,'pending',?,?,?)",id,u.id,p.name,now,now);
   return {id};
  })},
  async cancel(u,id){return db.transaction(async q=>{
   await lockUser(q,u.id);const r=await one(q,'SELECT * FROM ry_memberships WHERE id=? AND user_id=?',id,u.id);
   if(!r)fail('Solicitud no encontrada.',404);
   if(!['pending','active'].includes(current(r)))fail('La solicitud ya terminó.',409);
   await q("UPDATE ry_memberships SET status='cancelled',reason='Cancelada por el propietario.',updated_at=? WHERE id=?",Date.now(),id);return {ok:true};
  })},
  async decide(u,id,b){return db.transaction(async q=>{
   await check(u,q);const r0=await one(q,'SELECT user_id FROM ry_memberships WHERE id=?',id);if(!r0)fail('Solicitud no encontrada.',404);
   await lockUser(q,r0.user_id);const r=await one(q,'SELECT * FROM ry_memberships WHERE id=?',id),now=Date.now(),s=current(r,now);
   if(typeof b.reason!=='string'||b.reason.trim().length<3||b.reason.trim().length>300)fail('Escribe el motivo de la decisión.');
   const reason=b.reason.trim();
   if(b.action==='approve'&&s==='pending'){
    const p=await profile(q,r.user_id);
    if(!publicProfile(p)||p.name!==r.business_name)fail('El negocio ya no está disponible o cambió su nombre. Rechaza la solicitud y pide una nueva.',409);
    if(await used(q,r.user_id))fail('La cuenta ya usó su periodo gratuito.',409);
    await q("UPDATE ry_memberships SET status='active',starts_at=?,ends_at=?,updated_at=?,reviewer_id=?,reason=? WHERE id=?",now,now+TRIAL_DAYS*DAY,now,u.id,reason,id);
   }else if(b.action==='reject'&&s==='pending'||b.action==='cancel'&&['pending','active'].includes(s)){
    await q('UPDATE ry_memberships SET status=?,updated_at=?,reviewer_id=?,reason=? WHERE id=?',b.action==='reject'?'rejected':'cancelled',now,u.id,reason,id);
   }else fail('Acción no disponible.',409);
   await audit(q,u,r.id,'membership_'+b.action,reason);return {ok:true};
  })},
  async config(u,b){return db.transaction(async q=>{
   await check(u,q);await settings(q,true);
   if(typeof b.pilotEnabled!=='boolean'||!['day1','day3','day7','plus'].every(k=>Number.isInteger(b[k])&&b[k]>=0&&b[k]<=1000000))fail('Revisa las tarifas de referencia.');
   await q('UPDATE ry_commercial_config SET pilot_enabled=?,ref_day1=?,ref_day3=?,ref_day7=?,ref_plus=?,updated_at=? WHERE id=1',b.pilotEnabled?1:0,b.day1,b.day3,b.day7,b.plus,Date.now());
   await audit(q,u,'commercial-config','commercial_config','Tarifas de referencia actualizadas (sin activar cobros). Prueba: '+(b.pilotEnabled?'abierta':'pausada')+'.');
   return {ok:true};
  })},
  async queue(u){
   await check(u,q);const now=Date.now(),from=now-30*DAY;
   const [c,m,stats,promos]=await Promise.all([settings(q),q("SELECT m.id,m.user_id,m.status,m.business_name,m.requested_at,m.starts_at,m.ends_at,m.updated_at,m.reason,u.name AS owner FROM ry_memberships m JOIN ry_users u ON u.id=m.user_id ORDER BY CASE WHEN m.status='pending' THEN 0 WHEN m.status='active' AND m.ends_at>? THEN 1 ELSE 2 END,m.requested_at DESC LIMIT 100",now),one(q,"SELECT SUM(CASE WHEN m.status='pending' THEN 1 ELSE 0 END) AS pending,SUM(CASE WHEN m.status='active' AND m.ends_at>? AND p.visible=1 AND p.moderated=0 THEN 1 ELSE 0 END) AS active,SUM(CASE WHEN m.starts_at IS NOT NULL THEN 1 ELSE 0 END) AS used FROM ry_memberships m LEFT JOIN ry_business_profiles p ON p.user_id=m.user_id",now),q("SELECT days,COUNT(*) AS n FROM ry_promotions WHERE starts_at>=? AND starts_at<=? GROUP BY days",from,now)]);
   const counts=Object.fromEntries(promos.map(p=>[p.days,Number(p.n)]));
   return {commercial:{config:c,memberships:m.map(display),stats:{pending:Number(stats.pending||0),active:Number(stats.active||0),used:Number(stats.used||0),promotions30:counts},paymentProcessing:false}};
  },
  async advanced(u,days){return db.transaction(async q=>{
   if(![7,30,90].includes(days))fail('Selecciona 7, 30 o 90 días.');
   await lockUser(q,u.id);
   if(!await isPlus(q,u.id,Date.now()))fail('Necesitas una prueba Negocio Plus vigente y un perfil comercial público.',403);
   const to=today(),endIndex=Math.floor(Date.parse(to)/DAY),startIndex=endIndex-days+1,start=startIndex*DAY+OFFSET,end=(endIndex+1)*DAY+OFFSET,from=new Date(startIndex*DAY).toISOString().slice(0,10);
   const rows=await q("SELECT l.id,l.title,l.kind,COUNT(o.id) AS completed,COALESCE(SUM(o.total),0) AS amount FROM ry_orders o JOIN ry_listings l ON l.id=o.listing_id WHERE l.owner_id=? AND o.status='completed' AND o.updated_at>=? AND o.updated_at<? GROUP BY l.id,l.title,l.kind ORDER BY SUM(o.total) DESC,l.title,l.id",u.id,start,end);
   const products=rows.map(r=>({...r,completed:Number(r.completed),amount:Number(r.amount)}));
   return {days,from,to,products,amount:products.reduce((a,b)=>a+b.amount,0),completed:products.reduce((a,b)=>a+b.completed,0)};
  })}
 };
}
