import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {Problem} from './market.mjs';
const DAY=86400000;
const fail=(msg,status=400)=>{throw new Problem(msg,status)};
const one=async(q,sql,...args)=>(await q(sql,...args))[0];
const digest=v=>createHash('sha256').update(v).digest('hex');
const text=(v,min,max)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail('Revisa los datos de tu solicitud.');return v.trim()};
const email=v=>{const s=text(v,3,150).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))fail('Correo inválido.');return s};
const token=v=>{if(typeof v!=='string'||!/^RQ-[a-f0-9]{48}$/i.test(v.trim()))fail('Solicitud o invitación no válida.',403);return digest(v.trim().toUpperCase())};
const focuses=['rental','food','offer','buyer'];
const statusOf=(r,now=Date.now())=>['pending','approved'].includes(r.status)&&Number(r.expires_at)<=now?'expired':r.status;
export const isBetaRequestCode=v=>typeof v==='string'&&/^rq-/i.test(v.trim());
export async function betaRequestService(db,admin){
 const q=db.query;let enabled=false;
 try{await q('SELECT 1 FROM ry_beta_requests LIMIT 1');enabled=true}catch(e){if(e.code!=='42P01'&&e.code!=='42501'&&!String(e.message).includes('no such table'))throw e}
 function ready(){if(!enabled)fail('La solicitud de invitaciones aún no está disponible.',503)}
 const staff=async(u,q)=>{ready();if(!await admin.isAdmin(u.id,q))fail('Solo administración.',403)};
 const publicState=r=>({status:statusOf(r),expiresAt:Number(r.expires_at)});
 return {
  enabled,
  async request(b){ready();const name=text(b.name,2,80),mail=email(b.email),city=text(b.city,2,80),reason=text(b.reason??'',0,300);
   if(!focuses.includes(b.focus)||b.confirmed!==true)fail('Selecciona el motivo y confirma el tratamiento de estos datos.');
   return db.transaction(async q=>{
    const now=Date.now(),recent=await one(q,'SELECT COUNT(*) AS n FROM ry_beta_requests WHERE email=? AND created_at>?',mail,now-DAY);
    if(Number(recent.n)>=3)fail('Ya se solicitaron varias invitaciones para ese correo. Usa tu enlace de seguimiento o vuelve mañana.',429);
    const pending=await one(q,"SELECT COUNT(*) AS n FROM ry_beta_requests WHERE status='pending' AND expires_at>?",now);
    if(Number(pending.n)>=200)fail('Hay muchas solicitudes pendientes. Intenta más tarde.',503);
    // Unlike an admin invitation, the private tracking code is only activated upon approval.
    const code='RQ-'+randomBytes(24).toString('hex').toUpperCase(),id=randomUUID(),end=now+30*DAY;
    await q("INSERT INTO ry_beta_requests(id,token_hash,name,email,city,focus,reason,status,created_at,expires_at) VALUES(?,?,?,?,?,?,?,'pending',?,?)",id,digest(code),name,mail,city,b.focus,reason,now,end);
    return {code,status:'pending',expiresAt:end};
   });
  },
  async track(raw){ready();const r=await one(q,'SELECT status,expires_at FROM ry_beta_requests WHERE token_hash=?',token(raw));if(!r)fail('Solicitud o invitación no válida.',403);return publicState(r)},
  async redeem(q,raw,u){ready();const r=await one(q,'SELECT id,email,status,expires_at FROM ry_beta_requests WHERE token_hash=?'+db.lock,token(raw));
   if(!r||statusOf(r)!=='approved'||r.email!==u.email)fail('Invitación no aprobada, vencida, utilizada o asociada a otro correo.',403);
   await q("UPDATE ry_beta_requests SET status='used',used_by=?,used_at=? WHERE id=?",u.id,Date.now(),r.id);
  },
  async queue(u){await staff(u,q);const now=Date.now();
   const [rows,t]=await Promise.all([q("SELECT id,name,email,city,focus,reason,status,created_at,expires_at,reviewed_at,used_at FROM ry_beta_requests ORDER BY CASE WHEN status='pending' AND expires_at>? THEN 0 ELSE 1 END,created_at DESC LIMIT 200",now),one(q,"SELECT COUNT(*) AS n FROM ry_beta_requests WHERE status='pending' AND expires_at>?",now)]);
   return {requests:rows.map(r=>({...r,status:statusOf(r,now)})),pending:Number(t.n)};
  },
  async decide(u,id,action){return db.transaction(async q=>{
   await staff(u,q);await one(q,'SELECT id FROM ry_users WHERE id=?'+db.lock,u.id);
   const r=await one(q,'SELECT id,status,expires_at,email FROM ry_beta_requests WHERE id=?'+db.lock,id),now=Date.now();
   if(!r)fail('Solicitud no encontrada.',404);
   const status=statusOf(r,now);
   if(action==='approve'){
    if(status!=='pending')fail('Solo puedes aprobar solicitudes pendientes vigentes.',409);
    if(await one(q,'SELECT id FROM ry_users WHERE email=?',r.email))fail('Este correo ya tiene cuenta. Rechaza la solicitud y pide que inicie sesión.',409);
    const count=await one(q,"SELECT COUNT(*) AS n FROM ry_beta_requests WHERE status='approved' AND expires_at>?",now);
    if(Number(count.n)>=50)fail('Hay 50 solicitudes aprobadas vigentes.',409);
    await q("UPDATE ry_beta_requests SET status='approved',reviewer_id=?,reviewed_at=?,expires_at=? WHERE id=?",u.id,now,now+7*DAY,id);
   }else if(action==='reject'){
    if(!['pending','approved'].includes(status))fail('La solicitud no admite cambios.',409);
    await q("UPDATE ry_beta_requests SET status='rejected',reviewer_id=?,reviewed_at=? WHERE id=?",u.id,now,id);
   }else fail('Acción no válida.');
   return {ok:true};
  })}
 };
}
