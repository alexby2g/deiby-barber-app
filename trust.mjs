import {randomUUID} from 'node:crypto';
import {Problem} from './market.mjs';
const fail=(m,s=400)=>{throw new Problem(m,s)};
const one=async(q,sql,...p)=>(await q(sql,...p))[0];
const txt=(v,n,min=1)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>n)fail('Revisa el texto ingresado.');return v.trim()};
const active=['open','review'], eligible=['accepted','picked_up','return_requested','completed','cancelled'];
const categories=['Entrega o retiro','Daño o devolución','Garantía acordada','Producto diferente','Otro'];
export function trustService(db,admin){
 const q=db.query;
 const order=async(q,id,lock=false)=>{
  if(lock&&!await one(q,'SELECT id FROM ry_orders WHERE id=?'+db.lock,id))fail('Pedido no encontrado.',404);
  const o=await one(q,'SELECT o.id,o.buyer_id,o.status,o.deposit,l.owner_id,l.kind,COALESCE(d.title,l.title) AS title FROM ry_orders o JOIN ry_listings l ON l.id=o.listing_id LEFT JOIN ry_order_details d ON d.order_id=o.id WHERE o.id=?',id);
  if(!o)fail('Pedido no encontrado.',404);return o;
 };
 const participant=(u,o)=>[o.buyer_id,o.owner_id].includes(u.id);
 const other=(u,o)=>u.id===o.buyer_id?o.owner_id:o.buyer_id;
 const staff=async(u,q)=>{if(!await admin.isAdmin(u.id,q))fail('Solo administración.',403)};
 const notify=(q,recipient,id,body)=>q('INSERT INTO ry_notifications(id,recipient_id,order_id,kind,body,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),recipient,id,'trust',body,Date.now());
 const audit=(q,u,id,action,reason)=>q('INSERT INTO ry_admin_audit(id,admin_id,target_id,action,reason,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),u.id,id,action,reason,Date.now());
 const claim=async(q,id)=>one(q,'SELECT * FROM ry_disputes WHERE order_id=?',id);
 const guaranteeState=async(q,u,o)=>{
  const rows=await q('SELECT stage,actor_id FROM ry_deposit_ack WHERE order_id=?',o.id);
  const stage=s=>({count:rows.filter(r=>r.stage===s).length,mine:rows.some(r=>r.stage===s&&r.actor_id===u.id)});
  return {amount:o.deposit,status:o.status,role:u.id===o.buyer_id?'buyer':'seller',received:stage('received'),returned:stage('returned')};
 };
 const checkDeposit=(u,o)=>{if(!participant(u,o))fail('Pedido no encontrado.',404);if(o.kind!=='rental'||!Number(o.deposit))fail('Este pedido no tiene garantía acordada.',409)};
 const profileSnapshot=async(q,id)=>{
  const u=await one(q,'SELECT name,city FROM ry_users WHERE id=?',id);
  const b=await one(q,'SELECT name,city,kind,description FROM ry_business_profiles WHERE user_id=? AND visible=1 AND moderated=0',id);
  return b?{scope:'business',...b}:{scope:'person',...u,kind:null,description:null};
 };
 return {
  async dispute(u,id){
   const o=await order(q,id),isParty=participant(u,o);if(!isParty&&!await admin.isAdmin(u.id))fail('Pedido no encontrado.',404);
   const d=await claim(q,id);if(!isParty&&!d)fail('Reclamo no encontrado.',404);
   const messages=d?await q('SELECT m.id,m.sender_id,m.body,m.created_at,u.name AS sender FROM ry_dispute_messages m JOIN ry_users u ON u.id=m.sender_id WHERE m.dispute_id=? ORDER BY m.created_at,m.id LIMIT 200',d.id):[];
   return {order:{id:o.id,title:o.title,status:o.status},role:isParty?'participant':'admin',canOpen:isParty&&eligible.includes(o.status)&&!d,dispute:d||null,messages};
  },
  async disputeAction(u,id,b){return db.transaction(async q=>{
   const o=await order(q,id,true),isParty=participant(u,o),d=await claim(q,id),now=Date.now();
   if(!isParty&&!await admin.isAdmin(u.id,q))fail('Pedido no encontrado.',404);
   if(b.action==='open'){
    if(!isParty||!eligible.includes(o.status)||d)fail('No puedes abrir otro reclamo para este pedido.',409);
    if(!categories.includes(b.category))fail('Selecciona un motivo.');
    await q("INSERT INTO ry_disputes(id,order_id,opened_by,category,summary,status,created_at,updated_at) VALUES(?,?,?,?,?,'open',?,?)",randomUUID(),id,u.id,b.category,txt(b.summary,1000,10),now,now);
    await notify(q,other(u,o),id,'Se abrió un reclamo en un pedido.');return {ok:true,recipient:other(u,o)};
   }
   if(!d||!active.includes(d.status))fail('Reclamo no disponible o ya cerrado.',409);
   if(b.action==='reply'){
    if(!isParty)fail('Solo compradores y vendedores pueden responder.',403);
    const count=await one(q,'SELECT COUNT(*) AS n FROM ry_dispute_messages WHERE dispute_id=?',d.id);if(Number(count.n)>=200)fail('El reclamo alcanzó el límite de mensajes.',409);
    await q('INSERT INTO ry_dispute_messages(id,dispute_id,sender_id,body,created_at) VALUES(?,?,?,?,?)',randomUUID(),d.id,u.id,txt(b.text,1000),now);
    await q('UPDATE ry_disputes SET updated_at=? WHERE id=?',now,d.id);
    await notify(q,other(u,o),id,'Hay una respuesta en un reclamo.');return {ok:true,recipient:other(u,o)};
   }
   if(b.action==='withdraw'){
    if(!isParty||d.opened_by!==u.id)fail('Solo quien abrió el reclamo puede retirarlo.',403);
    await q("UPDATE ry_disputes SET status='withdrawn',updated_at=? WHERE id=?",now,d.id);
    await notify(q,other(u,o),id,'El reclamo fue retirado.');return {ok:true,recipient:other(u,o)};
   }
   await staff(u,q);if(isParty)fail('No puedes resolver un reclamo de tu propia operación.',403);
   if(!['review','resolved'].includes(b.action)||b.action==='review'&&d.status==='review')fail('Acción no disponible.',409);
   const note=txt(b.note,1000,5);
   await q('UPDATE ry_disputes SET status=?,decision=?,reviewer_id=?,updated_at=? WHERE id=?',b.action,note,u.id,now,d.id);
   await audit(q,u,d.id,'dispute_'+b.action,note);
   for(const idParty of [o.buyer_id,o.owner_id])await notify(q,idParty,id,'Administración actualizó el estado de un reclamo.');
   return {ok:true,recipients:[o.buyer_id,o.owner_id]};
  })},
  async guarantee(u,id){const o=await order(q,id);checkDeposit(u,o);return guaranteeState(q,u,o)},
  async acknowledge(u,id,stage){return db.transaction(async q=>{
   const o=await order(q,id,true);checkDeposit(u,o);
   const g=await guaranteeState(q,u,o);
   if(!['received','returned'].includes(stage)||!eligible.includes(o.status))fail('Confirmación no disponible.',409);
   if(g[stage].mine)return {ok:true};
   if(stage==='returned'&&(!['completed','cancelled'].includes(o.status)||g.received.count!==2))fail('Primero ambas partes deben confirmar la entrega de la garantía y finalizar el pedido.',409);
   await q('INSERT INTO ry_deposit_ack(order_id,stage,actor_id,created_at) VALUES(?,?,?,?)',id,stage,u.id,Date.now());
   await notify(q,other(u,o),id,stage==='received'?'La otra parte registró la entrega de la garantía.':'La otra parte registró la devolución de la garantía.');
   return {ok:true,recipient:other(u,o)};
  })},
  async myReview(u){return {review:await one(q,'SELECT scope,name,city,kind,status,decision,created_at,updated_at FROM ry_account_reviews WHERE user_id=?',u.id)||null,profile:await profileSnapshot(q,u.id)}},
  async requestReview(u,b){return db.transaction(async q=>{
   await one(q,'SELECT id FROM ry_users WHERE id=?'+db.lock,u.id);
   const old=await one(q,'SELECT status FROM ry_account_reviews WHERE user_id=?',u.id);
   if(old&&['pending','approved'].includes(old.status))fail('Ya tienes una revisión vigente.',409);
   const p=await profileSnapshot(q,u.id),ref=txt(b.reference,500,10),now=Date.now();
   await q("INSERT INTO ry_account_reviews(user_id,scope,name,city,kind,description,reference,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'pending',?,?) ON CONFLICT(user_id) DO UPDATE SET scope=excluded.scope,name=excluded.name,city=excluded.city,kind=excluded.kind,description=excluded.description,reference=excluded.reference,status='pending',decision=NULL,reviewer_id=NULL,created_at=excluded.created_at,updated_at=excluded.updated_at",u.id,p.scope,p.name,p.city,p.kind,p.description,ref,now,now);
   return {ok:true};
  })},
  async decideReview(u,id,b){return db.transaction(async q=>{
   await staff(u,q);if(u.id===id)fail('No puedes revisar tu propia cuenta.',403);
   await one(q,'SELECT id FROM ry_users WHERE id=?'+db.lock,id);
   const r=await one(q,'SELECT * FROM ry_account_reviews WHERE user_id=?',id);
   if(!r||!(r.status==='pending'&&['approved','rejected'].includes(b.status)||r.status==='approved'&&b.status==='revoked'))fail('Revisión no disponible.',409);
   const p=await profileSnapshot(q,id);if(b.status==='approved'&&Object.keys(p).some(k=>p[k]!==r[k]))fail('El perfil cambió. Solicita una revisión nueva.',409);
   const note=txt(b.note,500,5);
   await q('UPDATE ry_account_reviews SET status=?,decision=?,reviewer_id=?,updated_at=? WHERE user_id=?',b.status,note,u.id,Date.now(),id);
   await audit(q,u,id,'profile_'+b.status,note);return {ok:true};
  })},
  async adminQueue(u){
   await staff(u,q);
   const disputes=await q("SELECT d.id,d.order_id,d.category,d.status,d.updated_at,COALESCE(od.title,l.title) AS title,o.buyer_id,l.owner_id FROM ry_disputes d JOIN ry_orders o ON o.id=d.order_id JOIN ry_listings l ON l.id=o.listing_id LEFT JOIN ry_order_details od ON od.order_id=o.id ORDER BY CASE WHEN d.status IN ('open','review') THEN 0 ELSE 1 END,d.updated_at DESC LIMIT 100");
   const accountReviews=await q("SELECT user_id,scope,name,city,kind,description,reference,status,decision,updated_at FROM ry_account_reviews ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END,updated_at DESC LIMIT 100");
   return {disputes,accountReviews};
  }
 };
}
