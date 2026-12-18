import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {Problem} from './market.mjs';
const err=(m,s=400)=>{throw new Problem(m,s)};
const one=async(q,sql,...params)=>(await q(sql,...params))[0];
const digest=v=>createHash('sha256').update(v).digest('hex');
const text=(v,max,min=1)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)err('Revisa el texto de la solicitud.');return v.trim()};
export function administration(db){
 const q=db.query;
 const isAdmin=async(id,query=q)=>!!await one(query,'SELECT id FROM ry_admin_claim WHERE id=1 AND claimed_by=?',id);
 const check=async(user,query=q)=>{if(!await isAdmin(user.id,query))err('Solo administración.',403)};
 const audit=async(query,user,id,action,reason)=>query('INSERT INTO ry_admin_audit(id,admin_id,target_id,action,reason,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),user.id,id,action,reason,Date.now());
 return {
  isAdmin,
  async claim(user,code){return db.transaction(async q=>{
   const c=await one(q,'SELECT * FROM ry_admin_claim WHERE id=1'+db.lock);
   if(!c||c.claimed_by||Number(c.expires)<=Date.now()||typeof code!=='string'||code.length>128||!timingSafeEqual(Buffer.from(digest(code)),Buffer.from(c.token_hash)))err('Código de administrador inválido, vencido o utilizado.',403);
   await q('UPDATE ry_admin_claim SET claimed_by=?,claimed_at=? WHERE id=1',user.id,Date.now());
   await audit(q,user,user.id,'admin_claim','Activación única de administración.');
   return {admin:true};
  })},
  async report(user,id,reason,detail=''){return db.transaction(async q=>{
   const l=await one(q,'SELECT id,owner_id,active FROM ry_listings WHERE id=?'+db.lock,id);
   if(!l)err('Publicación no encontrada.',404);
   if(l.owner_id===user.id)err('No puedes reportar tu propia publicación.');
   if(!l.active||await one(q,'SELECT listing_id FROM ry_moderation WHERE listing_id=? AND hidden=1',id))err('Publicación no disponible.',409);
   if(!['Fraude o estafa','Producto prohibido','Alimento no apto','Información incorrecta','Otro'].includes(reason))err('Selecciona un motivo.');
   if(await one(q,'SELECT id FROM ry_reports WHERE listing_id=? AND reporter_id=?',id,user.id))err('Ya reportaste esta publicación.',409);
   const reportId=randomUUID();
   await q("INSERT INTO ry_reports(id,listing_id,reporter_id,reason,detail,status,created_at) VALUES(?,?,?,?,?,'open',?)",reportId,id,user.id,reason,text(detail,500,0),Date.now());
   return {id:reportId};
  })},
  async overview(user){
   await check(user);
   const stats=await one(q,`SELECT (SELECT COUNT(*) FROM ry_users) AS users,
    (SELECT COUNT(*) FROM ry_listings l LEFT JOIN ry_moderation m ON m.listing_id=l.id WHERE l.active=1 AND COALESCE(m.hidden,0)=0 AND (l.expires IS NULL OR l.expires>?) AND NOT EXISTS(SELECT 1 FROM ry_listing_schedule s WHERE s.listing_id=l.id AND s.starts_at>?) AND (l.kind='rental' OR l.stock>0)) AS active_listings,
    (SELECT COUNT(*) FROM ry_orders WHERE status='pending') AS pending,
    (SELECT COUNT(*) FROM ry_orders WHERE status='completed') AS completed,
    (SELECT COALESCE(SUM(total),0) FROM ry_orders WHERE status='completed') AS volume,
    (SELECT COUNT(*) FROM ry_reports WHERE status='open') AS open_reports,
    (SELECT COUNT(*) FROM ry_business_profiles WHERE visible=1 AND moderated=0) AS businesses,
    (SELECT COUNT(*) FROM ry_listing_schedule s JOIN ry_listings l ON l.id=s.listing_id LEFT JOIN ry_moderation m ON m.listing_id=l.id WHERE s.starts_at>? AND l.active=1 AND COALESCE(m.hidden,0)=0 AND (l.expires IS NULL OR l.expires>?) AND l.stock>0) AS scheduled`,Date.now(),Date.now(),Date.now(),Date.now());
   const listings=await q("SELECT l.id,l.title,l.kind,l.city,l.active,l.stock,l.expires,l.description,l.price,u.name AS seller,s.starts_at,COALESCE(m.hidden,0) AS hidden,m.reason AS moderation_reason FROM ry_listings l JOIN ry_users u ON u.id=l.owner_id LEFT JOIN ry_moderation m ON m.listing_id=l.id LEFT JOIN ry_listing_schedule s ON s.listing_id=l.id ORDER BY l.created_at DESC LIMIT 100");
   const reports=await q("SELECT r.id,r.listing_id,r.reason,r.detail,r.status,r.created_at,l.title,u.name AS reporter,COALESCE(m.hidden,0) AS hidden FROM ry_reports r JOIN ry_listings l ON l.id=r.listing_id JOIN ry_users u ON u.id=r.reporter_id LEFT JOIN ry_moderation m ON m.listing_id=l.id ORDER BY CASE WHEN r.status='open' THEN 0 ELSE 1 END,r.created_at DESC LIMIT 100");
   const auditRows=await q("SELECT a.action,a.reason,a.created_at,a.target_id FROM ry_admin_audit a ORDER BY a.created_at DESC LIMIT 50");
   const users=await q("SELECT u.id,u.name,u.city,u.created_at,(SELECT COUNT(*) FROM ry_listings l WHERE l.owner_id=u.id) AS listings FROM ry_users u ORDER BY u.created_at DESC LIMIT 100");
   const businesses=await q('SELECT user_id,name,kind,description,city,visible,moderated FROM ry_business_profiles ORDER BY updated_at DESC LIMIT 100');
   return {stats,listings,reports,audit:auditRows,users,businesses};
  },
  async moderateBusiness(user,id,hidden,reason){if(typeof hidden!=='boolean')err('Acción inválida.');
   return db.transaction(async q=>{await check(user,q);const why=text(reason,300,3);await one(q,'SELECT id FROM ry_users WHERE id=?'+db.lock,id);if(!await one(q,'SELECT user_id FROM ry_business_profiles WHERE user_id=?'+db.lock,id))err('Perfil comercial no encontrado.',404);
    await q('UPDATE ry_business_profiles SET moderated=?,moderation_reason=? WHERE user_id=?',hidden?1:0,why,id);
    if(hidden)await q("UPDATE ry_account_reviews SET status='revoked',decision='Perfil comercial suspendido.',updated_at=? WHERE user_id=? AND status IN ('pending','approved')",Date.now(),id);
    await audit(q,user,id,hidden?'hide_business':'restore_business',why);return {ok:true};
   });
  },
  async moderate(user,id,hidden,reason){if(typeof hidden!=='boolean')err('Acción inválida.');return db.transaction(async q=>{
   await check(user,q);const why=text(reason,300,3);const l=await one(q,'SELECT id FROM ry_listings WHERE id=?'+db.lock,id);if(!l)err('Publicación no encontrada.',404);
   await q('INSERT INTO ry_moderation(listing_id,hidden,reason,admin_id,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(listing_id) DO UPDATE SET hidden=excluded.hidden,reason=excluded.reason,admin_id=excluded.admin_id,updated_at=excluded.updated_at',id,hidden?1:0,why,user.id,Date.now());
   if(hidden)await q("UPDATE ry_promotions SET status='cancelled',reason='Publicación suspendida por administración.',updated_at=? WHERE listing_id=? AND (status='pending' OR (status='active' AND ends_at>?))",Date.now(),id,Date.now());
   await audit(q,user,id,hidden?'hide_listing':'restore_listing',why);return {ok:true};
  })},
  async resolve(user,id,status){return db.transaction(async q=>{
   await check(user,q);if(!['resolved','dismissed'].includes(status))err('Estado inválido.');
   const r=await one(q,'SELECT id,status FROM ry_reports WHERE id=?'+db.lock,id);if(!r)err('Reporte no encontrado.',404);if(r.status!=='open')err('Reporte ya cerrado.',409);
   await q('UPDATE ry_reports SET status=?,resolved_by=?,resolved_at=? WHERE id=?',status,user.id,Date.now(),id);
   await audit(q,user,id,'report_'+status,'Revisión del reporte.');return {ok:true};
  })}
 };
}
