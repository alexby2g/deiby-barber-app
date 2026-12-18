import {randomUUID} from 'node:crypto';
import {Problem} from './market.mjs';
import {requireTerms} from './payments.mjs';
export const HUB_PILOT_VERSION='preapertura-v1';
const fail=(m,s=400)=>{throw new Problem(m,s)};
const one=async(q,sql,...p)=>(await q(sql,...p))[0];
const clean=(v,min,max)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail('Completa los campos de la propuesta.');return v.trim()};
const modes=['consignment','rental','donation'];
const categories=['tools','home','technology','clothing','events','packaged_food','other'];
export function hubService(db,admin){
 const q=db.query;
 const check=async(u,q)=>{if(!await admin.isAdmin(u.id,q))fail('Solo administración.',403)};
 return{
  async mine(u){return {phase:'preopening',requests:await q('SELECT id,listing_id,mode,category,title,description,city,qty,indicative_price,status,created_at,updated_at,reviewed_at,reason FROM ry_hub_requests WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 100',u.id)}},
  async request(u,b){return db.transaction(async q=>{
   await requireTerms(q,u.id);
   if(b.confirmed!==true||b.pilotVersion!==HUB_PILOT_VERSION)fail('Confirma que entiendes las condiciones de preapertura.');
   if(!modes.includes(b.mode)||!categories.includes(b.category))fail('Selecciona una modalidad y categoría.');
   if(b.mode==='rental'&&b.category==='packaged_food')fail('Los alimentos no se alquilan.');
   if(b.category==='packaged_food'&&b.sealedFood!==true)fail('Solo se consideran alimentos no perecederos, en envases originales cerrados y vigentes. No recibimos comida preparada.');
   const qty=b.qty;if(!Number.isSafeInteger(qty)||qty<1||qty>1000)fail('Indica de 1 a 1000 unidades.');
   let price=null;if(b.indicativePrice!==null&&b.indicativePrice!==undefined&&b.indicativePrice!==''){
    if(b.mode==='donation')fail('Las donaciones no tienen precio.');
    price=b.indicativePrice;if(!Number.isSafeInteger(price)||price<1||price>100000000)fail('Precio orientativo inválido.');
   }
   // Serialize submissions per owner to protect the open-proposal limit.
   await one(q,'SELECT id FROM ry_users WHERE id=?'+db.lock,u.id);
   const n=await one(q,"SELECT COUNT(*) AS n FROM ry_hub_requests WHERE user_id=? AND status IN ('pending','viable')",u.id);
   if(Number(n.n)>=20)fail('Tienes 20 propuestas abiertas. Retira alguna antes de enviar otra.',409);
   const listingId=b.listingId||null;
   if(listingId){
    if(typeof listingId!=='string'||listingId.length>80)fail('Publicación inválida.');
    const l=await one(q,'SELECT l.id,l.owner_id,l.kind,COALESCE(m.hidden,0) AS hidden FROM ry_listings l LEFT JOIN ry_moderation m ON m.listing_id=l.id WHERE l.id=?',listingId);
    if(!l||l.owner_id!==u.id||l.hidden)fail('Publicación propia no disponible.',404);
    if(l.kind==='food')fail('Las publicaciones de comida del día no se trasladan al almacén piloto. Propón únicamente alimentos no perecederos y cerrados.');
    if(b.mode==='rental'&&l.kind!=='rental'||b.mode==='consignment'&&l.kind!=='offer')fail('La modalidad debe corresponder a la publicación.');
    if(await one(q,"SELECT id FROM ry_hub_requests WHERE user_id=? AND listing_id=? AND mode=? AND status IN ('pending','viable')",u.id,listingId,b.mode))fail('Ya existe una propuesta abierta para esa publicación.',409);
   }
   const id=randomUUID(),now=Date.now();
   await q("INSERT INTO ry_hub_requests(id,user_id,listing_id,mode,category,title,description,city,qty,indicative_price,sealed_food,status,consent_version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending',?,?,?)",id,u.id,listingId,b.mode,b.category,clean(b.title,3,100),clean(b.description,5,1000),clean(b.city,2,80),qty,price,b.category==='packaged_food'?1:0,HUB_PILOT_VERSION,now,now);
   // Do not modify listings, create orders, charge, change ownership or claim physical reception.
   return {id,status:'pending',phase:'preopening'};
  })},
  async withdraw(u,id){return db.transaction(async q=>{
   const p=await one(q,'SELECT id,status FROM ry_hub_requests WHERE id=? AND user_id=?'+db.lock,id,u.id);
   if(!p)fail('Propuesta no encontrada.',404);
   if(!['pending','viable'].includes(p.status))fail('La propuesta ya está cerrada.',409);
   await q("UPDATE ry_hub_requests SET status='withdrawn',updated_at=? WHERE id=?",Date.now(),id);
   return {status:'withdrawn'};
  })},
  async queue(u){
   await check(u,q);
   const proposals=await q("SELECT p.id,p.user_id,p.listing_id,p.mode,p.category,p.title,p.description,p.city,p.qty,p.indicative_price,p.status,p.created_at,p.updated_at,p.reviewed_at,p.reason,u.name AS proposer FROM ry_hub_requests p JOIN ry_users u ON u.id=p.user_id ORDER BY CASE WHEN p.status='pending' THEN 0 ELSE 1 END,p.created_at DESC,p.id DESC LIMIT 150");
   const counts=await q("SELECT mode,status,COUNT(*) AS requests,SUM(qty) AS units FROM ry_hub_requests GROUP BY mode,status");
   return {hub:{phase:'preopening',proposals,counts}};
  },
  async decide(u,id,b){return db.transaction(async q=>{
   await check(u,q);
   if(!['viable','not_now'].includes(b.status))fail('Selecciona una decisión preliminar.');
   const p=await one(q,'SELECT id,status FROM ry_hub_requests WHERE id=?'+db.lock,id);
   if(!p)fail('Propuesta no encontrada.',404);if(p.status!=='pending')fail('La propuesta ya fue revisada o retirada.',409);
   const reason=clean(b.reason,5,500),now=Date.now();
   await q('UPDATE ry_hub_requests SET status=?,reviewer_id=?,reviewed_at=?,updated_at=?,reason=? WHERE id=?',b.status,u.id,now,now,reason,id);
   await q('INSERT INTO ry_admin_audit(id,admin_id,target_id,action,reason,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),u.id,id,'hub_'+b.status,reason,now);
   return {status:b.status,phase:'preopening'};
  })}
 };
}
