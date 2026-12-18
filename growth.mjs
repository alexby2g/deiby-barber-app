import {randomUUID} from 'node:crypto';
import {Problem} from './market.mjs';
const fail=(m,s=400)=>{throw new Problem(m,s)};
const one=async(q,sql,...p)=>(await q(sql,...p))[0];
const DAY=86400000;
// Introductory beta: no fees or payment collection. The quoted fee is retained for transparent plan history.
const plans=[{days:1,fee:0},{days:3,fee:0},{days:7,fee:0}];
const available=(l,now)=>l&&l.active&&!l.hidden&&(!l.expires||Number(l.expires)>now)&&(!l.starts_at||Number(l.starts_at)<=now)&&(l.kind==='rental'||l.stock>0);
const status=(p,now=Date.now())=>p.status==='active'&&Number(p.ends_at)<=now?'expired':p.status;
const withStatus=p=>({...p,status:status(p)});
export function growthService(db,market,business,admin){
 const q=db.query;
 const check=async(u,q)=>{if(!await admin.isAdmin(u.id,q))fail('Solo administración.',403)};
 const lockUser=(q,id)=>one(q,'SELECT id FROM ry_users WHERE id=?'+db.lock,id);
 const getListing=async(q,id,lock=false)=>{
  if(lock&&!await one(q,'SELECT id FROM ry_listings WHERE id=?'+db.lock,id))fail('Publicación no encontrada.',404);
  return one(q,'SELECT l.id,l.owner_id,l.kind,l.title,l.stock,l.active,l.expires,s.starts_at,COALESCE(m.hidden,0) AS hidden FROM ry_listings l LEFT JOIN ry_moderation m ON m.listing_id=l.id LEFT JOIN ry_listing_schedule s ON s.listing_id=l.id WHERE l.id=?',id);
 };
 const audit=(q,u,p,action,reason)=>q('INSERT INTO ry_admin_audit(id,admin_id,target_id,action,reason,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),u.id,p.id,action,reason,Date.now());
 const rows=(u)=>Promise.all([q('SELECT listing_id FROM ry_favorites WHERE user_id=? ORDER BY created_at DESC',u.id),q('SELECT business_id FROM ry_follows WHERE user_id=? ORDER BY created_at DESC',u.id)]);
 return {
  plans,
  async preferences(u){const [f,b]=await rows(u);return {favorites:f.map(x=>x.listing_id),follows:b.map(x=>x.business_id)}},
  async saved(u){const [f,b,items,feed,stores]=await Promise.all([q('SELECT listing_id FROM ry_favorites WHERE user_id=? ORDER BY created_at DESC',u.id),q('SELECT business_id FROM ry_follows WHERE user_id=? ORDER BY created_at DESC',u.id),market.listings(null,false,{favorite:u.id}),market.listings(null,false,{following:u.id}),business.directory(u.id)]);return {favorites:f.map(x=>x.listing_id),follows:b.map(x=>x.business_id),items,feed,stores}},
  async setPreference(u,type,id,on){
   if(typeof on!=='boolean'||!['favorite','follow'].includes(type))fail('Acción inválida.');
   const [table,field]=type==='favorite'?['ry_favorites','listing_id']:['ry_follows','business_id'];
   return db.transaction(async q=>{
    await lockUser(q,u.id);
    if(!on){await q('DELETE FROM '+table+' WHERE user_id=? AND '+field+'=?',u.id,id);return {ok:true}}
    if(await one(q,'SELECT user_id FROM '+table+' WHERE user_id=? AND '+field+'=?',u.id,id))return {ok:true};
    if(type==='favorite'){
     const l=await getListing(q,id);if(!available(l,Date.now())||l.owner_id===u.id)fail('Publicación no disponible para guardar.',409);
    }else{
     if(id===u.id||!await one(q,'SELECT user_id FROM ry_business_profiles WHERE user_id=? AND visible=1 AND moderated=0',id))fail('Negocio no disponible para seguir.',409);
    }
    const c=await one(q,'SELECT COUNT(*) AS n FROM '+table+' WHERE user_id=?',u.id);if(Number(c.n)>=300)fail('Límite de 300. Quita alguno para guardar más.',409);
    await q('INSERT INTO '+table+'(user_id,'+field+',created_at) VALUES(?,?,?) ON CONFLICT(user_id,'+field+') DO NOTHING',u.id,id,Date.now());return {ok:true};
   });
  },
  async mine(u,id){
   const l=await getListing(q,id);if(!l||l.owner_id!==u.id)fail('Publicación no encontrada.',404);
   const history=(await q('SELECT id,listing_id,days,status,quoted_fee,title,requested_at,starts_at,ends_at,updated_at,reason FROM ry_promotions WHERE listing_id=? ORDER BY requested_at DESC,id DESC LIMIT 20',id)).map(withStatus);
   return {listing:{id:l.id,title:l.title,kind:l.kind,expires:l.expires},eligible:!!available(l,Date.now()),plans:plans.filter(p=>l.kind!=='food'||p.days===1),history};
  },
  async request(u,id,days){return db.transaction(async q=>{
   const l=await getListing(q,id,true),now=Date.now();if(l.owner_id!==u.id)fail('Sin permiso.',403);
   if(!available(l,now))fail('Solo se destacan publicaciones disponibles.',409);
   const plan=plans.find(p=>p.days===days);if(!plan||l.kind==='food'&&days!==1)fail('Elige un plazo válido.');
   const existing=await one(q,"SELECT id FROM ry_promotions WHERE listing_id=? AND (status='pending' OR (status='active' AND ends_at>?))",id,now);
   if(existing)fail('Ya tienes una solicitud o destacado vigente.',409);
   const p=randomUUID();await q("INSERT INTO ry_promotions(id,listing_id,requested_by,days,status,quoted_fee,title,requested_at,updated_at) VALUES(?,?,?,?,'pending',?,?,?,?)",p,id,u.id,days,plan.fee,l.title,now,now);return {id:p};
  })},
  async cancel(u,id){return db.transaction(async q=>{
   const before=await one(q,'SELECT listing_id FROM ry_promotions WHERE id=? AND requested_by=?',id,u.id);if(!before)fail('Solicitud no encontrada.',404);
   await getListing(q,before.listing_id,true);
   const p=await one(q,'SELECT * FROM ry_promotions WHERE id=? AND requested_by=?',id,u.id);
   if(!['pending','active'].includes(status(p)))fail('La solicitud ya está cerrada.',409);
   await q("UPDATE ry_promotions SET status='cancelled',reason='Cancelada por el propietario.',updated_at=? WHERE id=?",Date.now(),id);return {ok:true};
  })},
  async queue(u){
   await check(u,q);const now=Date.now();
   const promotions=(await q("SELECT p.*,u.name AS seller,l.kind,l.active,l.stock,l.expires,s.starts_at AS listing_starts,COALESCE(m.hidden,0) AS hidden FROM ry_promotions p JOIN ry_listings l ON l.id=p.listing_id JOIN ry_users u ON u.id=p.requested_by LEFT JOIN ry_moderation m ON m.listing_id=l.id LEFT JOIN ry_listing_schedule s ON s.listing_id=l.id ORDER BY CASE WHEN p.status='pending' THEN 0 WHEN p.status='active' AND p.ends_at>? THEN 1 ELSE 2 END,p.requested_at DESC LIMIT 100",now)).map(withStatus);
   const promoStats=await one(q,"SELECT SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,SUM(CASE WHEN status='active' AND ends_at>? THEN 1 ELSE 0 END) AS active FROM ry_promotions",now);
   return {promotions,promoStats:{pending:Number(promoStats.pending||0),active:Number(promoStats.active||0)}};
  },
  async decide(u,id,b){return db.transaction(async q=>{
   await check(u,q);
   const before=await one(q,'SELECT listing_id FROM ry_promotions WHERE id=?',id);if(!before)fail('Solicitud no encontrada.',404);
   const l=await getListing(q,before.listing_id,true),p=await one(q,'SELECT * FROM ry_promotions WHERE id=?',id),now=Date.now(),current=status(p,now);
   if(typeof b.reason!=='string'||b.reason.trim().length<3||b.reason.trim().length>300)fail('Escribe el motivo de la decisión.');
   const reason=b.reason.trim();
   if(b.action==='approve'){
    if(current!=='pending'||!available(l,now))fail('La publicación ya no está disponible para destacar.',409);
    const end=Math.min(now+p.days*DAY,l.expires?Number(l.expires):Infinity);
    if(end<=now)fail('La publicación ya venció.',409);
    await q("UPDATE ry_promotions SET status='active',starts_at=?,ends_at=?,updated_at=?,reason=?,reviewer_id=? WHERE id=?",now,end,now,reason,u.id,id);
   }else if(b.action==='reject'&&current==='pending'||b.action==='cancel'&&['pending','active'].includes(current)){
    await q('UPDATE ry_promotions SET status=?,updated_at=?,reason=?,reviewer_id=? WHERE id=?',b.action==='reject'?'rejected':'cancelled',now,reason,u.id,id);
   }else fail('Acción no disponible.',409);
   await audit(q,u,p,'promotion_'+b.action,reason);return {ok:true};
  })}
 };
}
