import {randomUUID} from 'node:crypto';
import {Problem} from './market.mjs';
const bad=(message,status=400)=>{throw new Problem(message,status)};
const one=async(q,s,...p)=>(await q(s,...p))[0];
const clean=(s,max,min=1)=>{if(typeof s!=='string'||s.trim().length<min||s.trim().length>max)bad('Revisa la longitud del mensaje o los detalles.');return s.trim()};
const reasons=['Acoso o insultos','Fraude o estafa','Spam','Contenido inapropiado','Otro'];
const fields="l.id,l.owner_id,l.title,l.kind,l.active,l.stock,l.expires,COALESCE(m.hidden,0) AS hidden,s.starts_at,u.name AS seller";
const eligible=l=>!!l&&Number(l.active)===1&&!Number(l.hidden)&&(!l.expires||Number(l.expires)>Date.now())&&(!l.starts_at||Number(l.starts_at)<=Date.now())&&(l.kind==='rental'||Number(l.stock)>0);
const threadFields="t.id,t.listing_id,t.buyer_id,t.seller_id,t.created_at,t.updated_at,l.title,l.kind,l.active,l.stock,l.expires,COALESCE(m.hidden,0) AS hidden,s.starts_at,b.name AS buyer_name,u.name AS seller_name";
const threadJoin=" FROM ry_inquiry_threads t JOIN ry_listings l ON l.id=t.listing_id JOIN ry_users b ON b.id=t.buyer_id JOIN ry_users u ON u.id=t.seller_id LEFT JOIN ry_moderation m ON m.listing_id=l.id LEFT JOIN ry_listing_schedule s ON s.listing_id=l.id ";
export function inquiryService(db,admin){
 const Q=db.query;
 const listing=(q,id)=>one(q,'SELECT '+fields+' FROM ry_listings l JOIN ry_users u ON u.id=l.owner_id LEFT JOIN ry_moderation m ON l.id=m.listing_id LEFT JOIN ry_listing_schedule s ON s.listing_id=l.id WHERE l.id=?',id);
 async function participant(q,u,id){
  const t=await one(q,'SELECT '+threadFields+threadJoin+'WHERE t.id=? AND (t.buyer_id=? OR t.seller_id=?)',id,u.id,u.id);
  if(!t)bad('Conversación no encontrada.',404);return t;
 }
 const peer=(u,t)=>u.id===t.buyer_id?t.seller_id:t.buyer_id;
 async function lockPair(q,a,b){
  // Serialize contact creation, sends and blocking across all listings between the same people.
  await q('SELECT id FROM ry_users WHERE id IN (?,?) ORDER BY id'+db.lock,a,b);
 }
 async function blockState(q,u,other){
  const rows=await q('SELECT blocker_id FROM ry_inquiry_blocks WHERE active=1 AND ((blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?))',u.id,other,other,u.id);
  return {blocked:rows.length>0,blockedByMe:rows.some(r=>r.blocker_id===u.id)};
 }
 function header(u,t){
  return {id:t.id,listing_id:t.listing_id,buyer_id:t.buyer_id,seller_id:t.seller_id,title:t.title,kind:t.kind,peer_name:u.id===t.buyer_id?t.seller_name:t.buyer_name,can_request:u.id===t.buyer_id&&eligible(t),updated_at:t.updated_at};
 }
 async function append(q,u,t,text){
  const other=peer(u,t);
  if((await blockState(q,u,other)).blocked)bad('No puedes enviar mensajes en esta consulta.',409);
  if(Number(t.hidden))bad('Esta publicación está suspendida. La consulta es de solo lectura.',409);
  const msg=randomUUID();
  const timestamp=Math.max(Date.now(),Number(t.updated_at)+1);
  await q('INSERT INTO ry_inquiry_messages(id,thread_id,sender_id,recipient_id,body,created_at) VALUES(?,?,?,?,?,?)',msg,t.id,u.id,other,text,timestamp);
  await q('UPDATE ry_inquiry_threads SET updated_at=? WHERE id=?',timestamp,t.id);
  return {id:t.id,messageId:msg,recipient:other};
 }
 return {
  async forListing(u,id){
   const l=await listing(Q,id);if(!l||!eligible(l))bad('Publicación no disponible.',404);
   if(l.owner_id===u.id)bad('No puedes consultarte a ti mismo.');
   const t=await one(Q,'SELECT id FROM ry_inquiry_threads WHERE listing_id=? AND buyer_id=?',id,u.id);
   const b=await blockState(Q,u,l.owner_id);
   return {threadId:t?.id||null,listing_id:l.id,title:l.title,kind:l.kind,peer_name:l.seller,...b};
  },
  async start(u,id,text){const message=clean(text,1000);return db.transaction(async q=>{
   let l=await listing(q,id);if(!l||!eligible(l))bad('Publicación no disponible.',404);
   if(l.owner_id===u.id)bad('No puedes consultarte a ti mismo.');
   await lockPair(q,u.id,l.owner_id);
   await one(q,'SELECT id FROM ry_listings WHERE id=?'+db.lock,id);
   l=await listing(q,id);if(!eligible(l))bad('Publicación no disponible.',409);
   if((await blockState(q,u,l.owner_id)).blocked)bad('No puedes enviar mensajes en esta consulta.',409);
   let t=await one(q,'SELECT '+threadFields+threadJoin+'WHERE t.listing_id=? AND t.buyer_id=?',id,u.id);
   if(!t){const threadId=randomUUID(),now=Date.now();await q('INSERT INTO ry_inquiry_threads(id,listing_id,buyer_id,seller_id,created_at,updated_at) VALUES(?,?,?,?,?,?)',threadId,id,u.id,l.owner_id,now,now);t=await participant(q,u,threadId)}
   return append(q,u,t,message);
  })},
  async send(u,id,text){const message=clean(text,1000);return db.transaction(async q=>{
   let t=await participant(q,u,id);await lockPair(q,u.id,peer(u,t));
   t=await participant(q,u,id);return append(q,u,t,message);
  })},
  async inbox(u){
   const threads=await Q('SELECT '+threadFields+', (SELECT COUNT(*) FROM ry_inquiry_messages x WHERE x.thread_id=t.id AND x.recipient_id=? AND x.read_at IS NULL) AS unread, (SELECT x.body FROM ry_inquiry_messages x WHERE x.thread_id=t.id ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS preview'+threadJoin+'WHERE t.buyer_id=? OR t.seller_id=? ORDER BY t.updated_at DESC,t.id DESC LIMIT 100',u.id,u.id,u.id);
   return threads.map(t=>({...header(u,t),unread:Number(t.unread),preview:t.preview||''}));
  },
  async conversation(u,id,known,before){
   const t=await participant(Q,u,id),b=await blockState(Q,u,peer(u,t));
   const latest=await one(Q,'SELECT id FROM ry_inquiry_messages WHERE thread_id=? ORDER BY created_at DESC,id DESC LIMIT 1',id);
   let messages=null,hasOlder=false;
   if(before||known===undefined||known!==(latest?.id||'')){
    let args=[id],filter='';
    if(before){const m=await one(Q,'SELECT created_at FROM ry_inquiry_messages WHERE id=? AND thread_id=?',before,id);if(!m)bad('Mensaje no encontrado.',404);filter=' AND (m.created_at<? OR (m.created_at=? AND m.id<?))';args.push(m.created_at,m.created_at,before)}
    const rows=await Q('SELECT m.id,m.sender_id,m.body,m.created_at,m.read_at,u.name AS sender FROM ry_inquiry_messages m JOIN ry_users u ON u.id=m.sender_id WHERE m.thread_id=?'+filter+' ORDER BY m.created_at DESC,m.id DESC LIMIT 101',...args);
    hasOlder=rows.length>100;messages=rows.slice(0,100).reverse();
   }
   const relatedOrders=await Q("SELECT id,status,created_at FROM ry_orders WHERE listing_id=? AND buyer_id=? ORDER BY CASE WHEN status IN ('pending','accepted','picked_up','return_requested') THEN 0 ELSE 1 END,created_at DESC,id DESC LIMIT 20",t.listing_id,t.buyer_id);
   return {...header(u,t),...b,can_send:!b.blocked&&!Number(t.hidden),messages,latest:latest?.id||null,hasOlder,relatedOrders};
  },
  async read(u,id,message){return db.transaction(async q=>{
   await participant(q,u,id);
   const m=await one(q,'SELECT created_at FROM ry_inquiry_messages WHERE id=? AND thread_id=?',message,id);if(!m)bad('Mensaje no encontrado.',404);
   const now=Date.now();
   await q('UPDATE ry_inquiry_messages SET read_at=COALESCE(read_at,?),notice_read_at=COALESCE(notice_read_at,?) WHERE thread_id=? AND recipient_id=? AND (created_at<? OR (created_at=? AND id<=?)) AND (read_at IS NULL OR notice_read_at IS NULL)',now,now,id,u.id,m.created_at,m.created_at,message);
   return {ok:true};
  })},
  async block(u,id,active){if(typeof active!=='boolean')bad('Acción inválida.');return db.transaction(async q=>{
   const t=await participant(q,u,id),other=peer(u,t);
   await lockPair(q,u.id,other);
   await q('INSERT INTO ry_inquiry_blocks(blocker_id,blocked_id,active,updated_at) VALUES(?,?,?,?) ON CONFLICT(blocker_id,blocked_id) DO UPDATE SET active=excluded.active,updated_at=excluded.updated_at',u.id,other,active?1:0,Date.now());
   return {ok:true,recipient:other};
  })},
  async report(u,id,b){if(!reasons.includes(b.reason))bad('Selecciona un motivo.');const detail=clean(b.detail??'',500,0);return db.transaction(async q=>{
   const t=await participant(q,u,id),other=peer(u,t);
   await lockPair(q,u.id,other);
   const msg=await one(q,'SELECT id FROM ry_inquiry_messages WHERE id=? AND thread_id=? AND sender_id=? AND recipient_id=?',b.message,id,other,u.id);if(!msg)bad('Selecciona un mensaje recibido de esta consulta.',404);
   if(await one(q,'SELECT id FROM ry_inquiry_reports WHERE message_id=? AND reporter_id=?',msg.id,u.id))bad('Ya reportaste este mensaje.',409);
   const reportId=randomUUID();await q("INSERT INTO ry_inquiry_reports(id,thread_id,message_id,reporter_id,reported_id,reason,detail,status,created_at) VALUES(?,?,?,?,?,?,?,'open',?)",reportId,id,msg.id,u.id,other,b.reason,detail,Date.now());return {id:reportId};
  })},
  async notices(u){
   return Q("SELECT m.id,m.thread_id AS inquiry_id,'inquiry' AS kind,'Nueva consulta sobre ' || l.title AS body,m.created_at,m.notice_read_at AS read_at FROM ry_inquiry_messages m JOIN ry_inquiry_threads t ON t.id=m.thread_id JOIN ry_listings l ON l.id=t.listing_id WHERE m.recipient_id=? ORDER BY CASE WHEN m.notice_read_at IS NULL THEN 0 ELSE 1 END,m.created_at DESC,m.id DESC LIMIT 100",u.id);
  },
  async readNotices(u){await Q('UPDATE ry_inquiry_messages SET notice_read_at=? WHERE recipient_id=? AND notice_read_at IS NULL',Date.now(),u.id);return {ok:true}},
  async reports(u){
   if(!await admin.isAdmin(u.id))bad('Solo administración.',403);
   return Q("SELECT r.id,r.reason,r.detail,r.status,r.created_at,l.title,a.name AS reporter,b.name AS reported,m.body AS evidence FROM ry_inquiry_reports r JOIN ry_inquiry_threads t ON t.id=r.thread_id JOIN ry_listings l ON l.id=t.listing_id JOIN ry_users a ON a.id=r.reporter_id JOIN ry_users b ON b.id=r.reported_id JOIN ry_inquiry_messages m ON m.id=r.message_id ORDER BY CASE WHEN r.status='open' THEN 0 ELSE 1 END,r.created_at DESC LIMIT 100");
  },
  async resolve(u,id,status){if(!['resolved','dismissed'].includes(status))bad('Estado inválido.');return db.transaction(async q=>{
   if(!await admin.isAdmin(u.id,q))bad('Solo administración.',403);
   const r=await one(q,'SELECT status FROM ry_inquiry_reports WHERE id=?'+db.lock,id);if(!r)bad('Reporte no encontrado.',404);if(r.status!=='open')bad('Reporte ya cerrado.',409);
   const now=Date.now();await q('UPDATE ry_inquiry_reports SET status=?,resolved_at=?,resolved_by=? WHERE id=?',status,now,u.id,id);
   await q('INSERT INTO ry_admin_audit(id,admin_id,target_id,action,reason,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),u.id,id,'inquiry_report_'+status,'Revisión del mensaje reportado.',now);
   return {ok:true};
  })}
 };
}
