import { randomUUID, randomInt } from 'node:crypto';
export class Problem extends Error {constructor(message,status=400){super(message);this.status=status}}
const err=(msg,status=400)=>{throw new Problem(msg,status)};
export const kinds=['rental','food','offer'];
const clean=(v,max=250,min=1)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)err('Revisa los campos obligatorios.');return v.trim()};
const int=(v,min,max)=>{const n=Number(v);if(v===''||v===null||!Number.isInteger(n)||n<min||n>max)err('Cantidad o precio fuera del rango permitido.');return n};
const money=(v,min=1)=>int(v,min,100000000);
export const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const date=(v)=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)err('Fecha inválida.');return v};
const days=(s,e)=>{const d=(Date.parse(e)-Date.parse(s))/86400000+1;if(s<today()||d<1||d>90)err('Selecciona fechas futuras o de hoy, de hasta 90 días.');return d};
const row=async(q,sql,...p)=>(await q(sql,...p))[0];
const plusDays=(start,n)=>new Date(Date.parse(start)+n*86400000).toISOString().slice(0,10);
function imagesOf(b){if(b.images===undefined&&b.image===undefined)return null;const list=b.images===undefined?(b.image?[b.image]:[]):b.images;if(!Array.isArray(list)||list.length>4||list.some(img=>typeof img!=='string'||img.length>1000000||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img)))err('Sube hasta cuatro fotos JPG, PNG o WebP válidas.');return list}
function listingData(b){
 if(!kinds.includes(b.kind))err('Selecciona un tipo de publicación.');
 const price=money(b.price),original=b.original==null||b.original===''?null:money(b.original);
 if(original!==null&&original<price)err('El precio anterior no puede ser menor.');
 const now=Date.now();
 const starts=b.kind==='rental'||b.startsAt==null||b.startsAt===''?null:Number(b.startsAt);
 if(starts!==null&&(!Number.isSafeInteger(starts)||starts<=now||starts>now+(b.kind==='food'?7:90)*86400000))err('Selecciona una fecha de inicio futura dentro del plazo permitido.');
 const expires=b.kind==='rental'?null:b.expires==null||b.expires===''?null:Number(b.expires);
 if(b.kind==='food'&&(!expires||b.foodSafe!==true))err('Indica la hora límite y confirma que es apto para consumo.');
 if(expires!==null&&(!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+90*86400000))err('La fecha de vencimiento debe ser futura.');
 if(expires!==null&&starts!==null&&expires<=starts)err('El vencimiento debe ser posterior al inicio.');
 if(b.kind==='food'&&expires>(starts??now)+86400000)err('El rescate de alimentos debe finalizar dentro de las 24 horas siguientes al inicio.');
 let coords=null;
 if(b.location!==undefined&&b.location!==null){if(typeof b.location!=='object'||!Number.isFinite(b.location.lat)||!Number.isFinite(b.location.lon)||Math.abs(b.location.lat)>90||Math.abs(b.location.lon)>180)err('Ubicación no válida.');coords=[Math.round(b.location.lat*100),Math.round(b.location.lon*100)]}
 return {starts,values:[clean(b.title,100),clean(b.description,1500),clean(b.city,80),clean(b.category,60),price,original,b.kind==='rental'?1:int(b.stock,0,1000),b.kind==='rental'?money(b.deposit||0,0):0,clean(b.pickup,300),expires],coords,images:imagesOf(b)};
}
export function marketplace(db){
 const q=db.query;
 const notify=async(q,recipient,order,kind,body)=>q('INSERT INTO ry_notifications(id,recipient_id,order_id,kind,body,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),recipient,order,kind,body,Date.now());
 const participant=async(q,id,user)=>{const o=await row(q,'SELECT o.id,o.status,o.buyer_id,l.owner_id,COALESCE(d.title,l.title) AS title FROM ry_orders o JOIN ry_listings l ON l.id=o.listing_id LEFT JOIN ry_order_details d ON d.order_id=o.id WHERE o.id=?',id);if(!o)err('Solicitud no encontrada.',404);if(o.owner_id!==user.id&&o.buyer_id!==user.id)err('Sin permiso.',403);return o};
 const listingFields="l.id,l.owner_id,l.kind,l.title,l.description,l.city,l.category,l.price,l.original,l.stock,l.deposit,l.expires,l.active,l.created_at, CASE WHEN l.image IS NULL THEN 0 ELSE 1 END AS has_image,(CASE WHEN l.image IS NULL THEN 0 ELSE 1 END)+(SELECT COUNT(*) FROM ry_listing_photos p WHERE p.listing_id=l.id) AS photo_count,u.name AS seller,s.starts_at,bp.name AS business_name,bp.kind AS business_kind,promo.ends_at AS featured_until,CASE WHEN EXISTS(SELECT 1 FROM ry_account_reviews ar WHERE ar.user_id=l.owner_id AND ar.status='approved' AND ((ar.scope='business' AND bp.user_id IS NOT NULL) OR (ar.scope='person' AND bp.user_id IS NULL))) THEN 1 ELSE 0 END AS reviewed,g.lat_e2,g.lon_e2,COALESCE(m.hidden,0) AS moderated,m.reason AS moderation_reason, (SELECT AVG(r.stars) FROM ry_reviews r WHERE r.reviewee_id=l.owner_id) AS rating,(SELECT COUNT(*) FROM ry_reviews r WHERE r.reviewee_id=l.owner_id) AS rating_count";
 const eligible=l=>l.active===1&&(!l.starts_at||Number(l.starts_at)<=Date.now())&&(!l.expires||Number(l.expires)>Date.now())&&(l.kind==='rental'||l.stock>0);
 const lockListing=async(q,id)=>{const l=await row(q,'SELECT l.*,(SELECT starts_at FROM ry_listing_schedule WHERE listing_id=l.id) AS starts_at FROM ry_listings l WHERE l.id=?'+db.lock,id);if(!l)err('Publicación no encontrada.',404);return l};
 const moderated=async(q,id)=>!!(await row(q,'SELECT listing_id FROM ry_moderation WHERE listing_id=? AND hidden=1',id));
 async function checkRental(q,l,s,e){
  const overlap=await row(q,"SELECT id FROM ry_orders WHERE listing_id=? AND ((status='accepted' AND start_date<=? AND end_date>=?) OR status IN ('picked_up','return_requested')) LIMIT 1",l.id,e,s);
  const blocked=await row(q,'SELECT id FROM ry_rental_blocks WHERE listing_id=? AND start_date<=? AND end_date>=? LIMIT 1',l.id,e,s);
  if(blocked)err('El propietario bloqueó alguna de esas fechas.',409);
  if(overlap)err('Este artículo ya está reservado o aún no fue devuelto en esas fechas.',409);
 }
 return {
  async listings(owner,publicOnly=false,filters={}){const now=Date.now(),priv=!!owner&&!publicOnly;let where=priv?'l.owner_id=?':"l.active=1 AND COALESCE(m.hidden,0)=0 AND (l.expires IS NULL OR l.expires>?) AND (s.starts_at IS NULL OR s.starts_at<=?) AND (l.kind='rental' OR l.stock>0)";const args=priv?[owner]:[now,now];if(publicOnly&&owner){where+=' AND l.owner_id=?';args.push(owner)}if(filters.favorite){where+=' AND EXISTS(SELECT 1 FROM ry_favorites f WHERE f.listing_id=l.id AND f.user_id=?)';args.push(filters.favorite)}if(filters.following){where+=' AND bp.user_id IS NOT NULL AND EXISTS(SELECT 1 FROM ry_follows f WHERE f.business_id=l.owner_id AND f.user_id=?)';args.push(filters.following)}
   const rows=await q('SELECT '+listingFields+' FROM ry_listings l JOIN ry_users u ON u.id=l.owner_id LEFT JOIN ry_listing_locations g ON g.listing_id=l.id LEFT JOIN ry_moderation m ON m.listing_id=l.id LEFT JOIN ry_listing_schedule s ON s.listing_id=l.id LEFT JOIN ry_business_profiles bp ON bp.user_id=l.owner_id AND bp.visible=1 AND bp.moderated=0 LEFT JOIN (SELECT listing_id,MAX(ends_at) AS ends_at FROM ry_promotions WHERE status=\'active\' GROUP BY listing_id) promo ON promo.listing_id=l.id WHERE '+where+' ORDER BY CASE WHEN COALESCE(promo.ends_at,0)>? THEN 0 ELSE 1 END,l.created_at DESC LIMIT 300',...args,now);return priv?rows:rows.map(({moderation_reason,...l})=>l)},

  async image(id,pos=0,viewer=null){const fields=pos?'p.image':'l.image',join=pos?' JOIN ry_listing_photos p ON p.listing_id=l.id AND p.position=?':'';return row(q,'SELECT '+fields+' AS image FROM ry_listings l'+join+" LEFT JOIN ry_moderation m ON m.listing_id=l.id WHERE l.id=? AND COALESCE(m.hidden,0)=0 AND (l.owner_id=? OR (l.active=1 AND (l.expires IS NULL OR l.expires>?) AND NOT EXISTS(SELECT 1 FROM ry_listing_schedule s WHERE s.listing_id=l.id AND s.starts_at>?) AND (l.kind='rental' OR l.stock>0)))",...(pos?[pos]:[]),id,viewer?.id||'',Date.now(),Date.now())},
  async publish(user,b){const data=listingData(b),id=randomUUID();if(b.kind!=='rental'&&data.values[6]<1)err('Indica al menos una unidad.');
   return db.transaction(async q=>{
    await q('INSERT INTO ry_listings(id,owner_id,kind,title,description,city,category,price,original,stock,deposit,pickup,expires,image,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,user.id,b.kind,...data.values,data.images?.[0]||null,Date.now());
    if(data.starts!==null)await q('INSERT INTO ry_listing_schedule(listing_id,starts_at) VALUES(?,?)',id,data.starts);
    if(data.coords)await q('INSERT INTO ry_listing_locations(listing_id,lat_e2,lon_e2) VALUES(?,?,?)',id,...data.coords);
    for(let i=1;i<(data.images?.length||0);i++)await q('INSERT INTO ry_listing_photos(listing_id,position,image) VALUES(?,?,?)',id,i,data.images[i]);return {id};
   });
  },
  async editable(user,id){const l=await row(q,'SELECT '+listingFields+',l.pickup FROM ry_listings l JOIN ry_users u ON u.id=l.owner_id LEFT JOIN ry_listing_locations g ON g.listing_id=l.id LEFT JOIN ry_moderation m ON m.listing_id=l.id LEFT JOIN ry_listing_schedule s ON s.listing_id=l.id LEFT JOIN ry_business_profiles bp ON bp.user_id=l.owner_id AND bp.visible=1 AND bp.moderated=0 LEFT JOIN (SELECT listing_id,MAX(ends_at) AS ends_at FROM ry_promotions WHERE status=\'active\' GROUP BY listing_id) promo ON promo.listing_id=l.id WHERE l.id=? AND l.owner_id=?',id,user.id);if(!l)err('Publicación no encontrada.',404);const busy=await row(q,"SELECT id FROM ry_orders WHERE listing_id=? AND status IN ('pending','accepted','picked_up','return_requested') LIMIT 1",id);return {...l,editable:!busy&&!l.moderated}},
  async edit(user,id,b){return db.transaction(async q=>{const l=await lockListing(q,id);if(l.owner_id!==user.id)err('Sin permiso.',403);if(await moderated(q,id))err('La publicación está suspendida.',409);if(await row(q,"SELECT id FROM ry_orders WHERE listing_id=? AND status IN ('pending','accepted','picked_up','return_requested') LIMIT 1",id))err('Finaliza o resuelve las solicitudes activas antes de editar.',409);if(b.kind!==l.kind)err('No puedes modificar el tipo de publicación.');const data=listingData(b);
   // Editing cancels the approved content or pending promotion; it must be reviewed again.
   await q("UPDATE ry_promotions SET status='cancelled',reason='Publicación editada; solicita un nuevo destacado.',updated_at=? WHERE listing_id=? AND (status='pending' OR (status='active' AND ends_at>?))",Date.now(),id,Date.now());
   // Backfill any order made by an older deployment between the migration and rollout.
   await q('INSERT INTO ry_order_details(order_id,title,city,pickup,expires) SELECT o.id,?,?,?,? FROM ry_orders o WHERE o.listing_id=? AND NOT EXISTS (SELECT 1 FROM ry_order_details d WHERE d.order_id=o.id)',l.title,l.city,l.pickup,l.expires,id);
   await q('UPDATE ry_listings SET title=?,description=?,city=?,category=?,price=?,original=?,stock=?,deposit=?,pickup=?,expires=? WHERE id=?',...data.values,id);
   if(data.starts!==null)await q('INSERT INTO ry_listing_schedule(listing_id,starts_at) VALUES(?,?) ON CONFLICT(listing_id) DO UPDATE SET starts_at=excluded.starts_at',id,data.starts);else await q('DELETE FROM ry_listing_schedule WHERE listing_id=?',id);
   if(b.location!==undefined){if(data.coords)await q('INSERT INTO ry_listing_locations(listing_id,lat_e2,lon_e2) VALUES(?,?,?) ON CONFLICT(listing_id) DO UPDATE SET lat_e2=excluded.lat_e2,lon_e2=excluded.lon_e2',id,...data.coords);else await q('DELETE FROM ry_listing_locations WHERE listing_id=?',id)}
   if(data.images!==null){await q('UPDATE ry_listings SET image=? WHERE id=?',data.images[0]||null,id);await q('DELETE FROM ry_listing_photos WHERE listing_id=?',id);for(let i=1;i<data.images.length;i++)await q('INSERT INTO ry_listing_photos(listing_id,position,image) VALUES(?,?,?)',id,i,data.images[i])}
   return {ok:true};
  })},
  async availability(id,viewer){const l=await row(q,'SELECT id,owner_id,active,kind FROM ry_listings WHERE id=?',id);const own=l?.owner_id===viewer?.id;if(!l||l.kind!=='rental'||(!own&&(!l.active||await moderated(q,id))))err('Calendario no disponible.',404);const start=today(),end=plusDays(start,89);
   const ranges=await q("SELECT start_date,end_date,status FROM ry_orders WHERE listing_id=? AND ((status='accepted' AND end_date>=? AND start_date<=?) OR status IN ('picked_up','return_requested'))",id,start,end);
   const reserved=ranges.map(r=>r.status==='accepted'?{start:r.start_date,end:r.end_date,type:'reserved'}:{start,end,type:'outstanding'});
   const blocks=await q('SELECT id,start_date,end_date FROM ry_rental_blocks WHERE listing_id=? AND end_date>=? ORDER BY start_date LIMIT 100',id,start);
   return {start,end,own,reserved,blocks:blocks.map(b=>({...(own?{id:b.id}:{}),start:b.start_date,end:b.end_date,type:'blocked'}))};
  },
  async block(user,id,b){return db.transaction(async q=>{const l=await lockListing(q,id);if(l.owner_id!==user.id)err('Sin permiso.',403);if(l.kind!=='rental')err('Solo los alquileres tienen calendario.');
   if(b.remove){const block=await row(q,'SELECT id FROM ry_rental_blocks WHERE listing_id=? AND id=?',id,b.remove);if(!block)err('Bloqueo no encontrado.',404);await q('DELETE FROM ry_rental_blocks WHERE id=? AND listing_id=?',block.id,id);return {ok:true}}
   const s=date(b.start),e=date(b.end);days(s,e);if(e>plusDays(today(),365))err('El bloqueo debe estar dentro del próximo año.');if((await q('SELECT id FROM ry_rental_blocks WHERE listing_id=? AND end_date>=?',id,today())).length>=100)err('Límite de bloqueos alcanzado.');
   await checkRental(q,l,s,e);const key=randomUUID();await q('INSERT INTO ry_rental_blocks(id,listing_id,start_date,end_date,created_at) VALUES(?,?,?,?,?)',key,id,s,e,Date.now());return {id:key};
  })},
  async toggle(user,id,active){if(typeof active!=='boolean')err('Acción inválida.');return db.transaction(async q=>{const l=await lockListing(q,id);if(l.owner_id!==user.id)err('Sin permiso.',403);if(active&&await moderated(q,id))err('Publicación suspendida por moderación.',409);if(active&&l.expires&&Number(l.expires)<=Date.now())err('La oferta venció. Publica una nueva.');await q('UPDATE ry_listings SET active=? WHERE id=?',active?1:0,id);return {ok:true}})},
  async request(user,id,b){return db.transaction(async q=>{
   const l=await lockListing(q,id);if(!eligible(l)||await moderated(q,l.id))err('Ya no está disponible.',409);if(l.owner_id===user.id)err('No puedes solicitar tu propia publicación.');
   const rental=l.kind==='rental';const s=rental?date(b.start):null,e=rental?date(b.end):null;
   const qty=rental?1:int(b.qty,1,Math.min(l.stock,1000));const units=rental?days(s,e):qty;
   if(rental)await checkRental(q,l,s,e);
   const dup=await row(q,"SELECT id FROM ry_orders WHERE listing_id=? AND buyer_id=? AND status IN ('pending','accepted','picked_up','return_requested')",id,user.id);if(dup)err('Ya tienes una solicitud activa para esta publicación.',409);
   const orderId=randomUUID(),now=Date.now();
   await q("INSERT INTO ry_orders(id,listing_id,buyer_id,status,qty,start_date,end_date,total,unit_price,deposit,code,created_at,updated_at) VALUES(?,?,?,'pending',?,?,?,?,?,?,?,?,?)",orderId,id,user.id,qty,s,e,l.price*units,l.price,l.deposit,String(randomInt(100000,1000000)),now,now);
   await q('INSERT INTO ry_order_details(order_id,title,city,pickup,expires) VALUES(?,?,?,?,?)',orderId,l.title,l.city,l.pickup,l.expires);
   await notify(q,l.owner_id,orderId,'request','Nueva solicitud: '+l.title);
   return {id:orderId,status:'pending',recipient:l.owner_id};
  })},
  async orders(user){const rows=await q("SELECT o.*, l.kind,pay.status AS payment_status,(SELECT t.id FROM ry_inquiry_threads t WHERE t.listing_id=o.listing_id AND t.buyer_id=o.buyer_id AND t.seller_id=l.owner_id) AS inquiry_id,(SELECT COUNT(*) FROM ry_messages msg LEFT JOIN ry_chat_reads cr ON cr.order_id=msg.order_id AND cr.user_id=? WHERE msg.order_id=o.id AND msg.sender_id<>? AND (cr.through_at IS NULL OR msg.created_at>cr.through_at OR (msg.created_at=cr.through_at AND msg.id>cr.through_id))) AS unread_messages,(SELECT status FROM ry_disputes WHERE order_id=o.id) AS dispute_status,COALESCE(d.title,l.title) AS title,l.owner_id,COALESCE(d.pickup,l.pickup) AS pickup,CASE WHEN d.order_id IS NULL THEN l.expires ELSE d.expires END AS expires,COALESCE(d.city,l.city) AS city,u.name AS buyer,s.name AS seller FROM ry_orders o JOIN ry_listings l ON l.id=o.listing_id LEFT JOIN ry_order_payments pay ON pay.order_id=o.id LEFT JOIN ry_order_details d ON d.order_id=o.id JOIN ry_users u ON u.id=o.buyer_id JOIN ry_users s ON s.id=l.owner_id WHERE o.buyer_id=? OR l.owner_id=? ORDER BY o.updated_at DESC LIMIT 300",user.id,user.id,user.id,user.id);
   const reviews=await q('SELECT order_id,stars FROM ry_reviews WHERE reviewer_id=?',user.id);const rated=new Map(reviews.map(r=>[r.order_id,r.stars]));
   return rows.map(o=>{const buyer=o.buyer_id===user.id;const confirmed=['accepted','picked_up','return_requested','completed'].includes(o.status);return {...o,my_rating:rated.get(o.id)||null,code:buyer&&o.status==='accepted'?o.code:undefined,pickup:confirmed?o.pickup:undefined}});
  },
  async messages(user,id){
   await participant(q,id,user);
   const messages=await q('SELECT m.id,m.sender_id,m.body,m.created_at,u.name AS sender FROM ry_messages m JOIN ry_users u ON u.id=m.sender_id WHERE m.order_id=? ORDER BY m.created_at DESC,m.id DESC LIMIT 100',id);
   return messages.reverse();
  },
  // The live view returns the latest history only when its cursor changes.
  async conversation(user,id,known){
   const o=await participant(q,id,user),other=o.owner_id===user.id?o.buyer_id:o.owner_id;
   const [last,receipt]=await Promise.all([
    row(q,'SELECT id FROM ry_messages WHERE order_id=? ORDER BY created_at DESC,id DESC LIMIT 1',id),
    row(q,'SELECT through_at,through_id FROM ry_chat_reads WHERE order_id=? AND user_id=?',id,other)
   ]);
   const messages=known!==undefined&&known===(last?.id||'')?null:await this.messages(user,id);
   return {messages,latest:messages===null?(last?.id||null):(messages.at(-1)?.id||null),
    receipt:receipt?{at:Number(receipt.through_at),id:receipt.through_id}:null,
    open:['pending','accepted','picked_up','return_requested'].includes(o.status)};
  },
  async readChat(user,id,message){return db.transaction(async q=>{
   const o=await participant(q,id,user);
   // Serialize with message creation and order transitions.
   await row(q,'SELECT id FROM ry_orders WHERE id=?'+db.lock,id);
   if(typeof message!=='string'||message.length>80)err('Mensaje inválido.');
   const m=await row(q,'SELECT id,created_at FROM ry_messages WHERE id=? AND order_id=?',message,id);if(!m)err('Mensaje no encontrado.',404);
   const earlier=await row(q,'SELECT through_at,through_id FROM ry_chat_reads WHERE order_id=? AND user_id=?',id,user.id);
   const changed=!earlier||Number(earlier.through_at)<Number(m.created_at)||(Number(earlier.through_at)===Number(m.created_at)&&earlier.through_id<m.id);
   await q('INSERT INTO ry_chat_reads(order_id,user_id,through_at,through_id) VALUES(?,?,?,?) ON CONFLICT(order_id,user_id) DO UPDATE SET through_at=excluded.through_at,through_id=excluded.through_id WHERE ry_chat_reads.through_at<excluded.through_at OR (ry_chat_reads.through_at=excluded.through_at AND ry_chat_reads.through_id<excluded.through_id)',id,user.id,m.created_at,m.id);
   const latest=await row(q,'SELECT id,created_at FROM ry_messages WHERE order_id=? ORDER BY created_at DESC,id DESC LIMIT 1',id);
   const through=changed?m:{id:earlier.through_id,created_at:earlier.through_at};
   const allRead=!!latest&&(Number(through.created_at)>Number(latest.created_at)||(Number(through.created_at)===Number(latest.created_at)&&through.id>=latest.id));
   if(allRead)await q("UPDATE ry_notifications SET read_at=? WHERE recipient_id=? AND order_id=? AND kind='message' AND read_at IS NULL",Date.now(),user.id,id);
   return {ok:true,allRead,recipient:changed?(o.owner_id===user.id?o.buyer_id:o.owner_id):null};
  })},
  async sendMessage(user,id,text){return db.transaction(async q=>{
   // The order lock provides a strict message order, even for same-millisecond sends.
   await row(q,'SELECT id FROM ry_orders WHERE id=?'+db.lock,id);
   const o=await participant(q,id,user);
   if(!['pending','accepted','picked_up','return_requested'].includes(o.status))err('La conversación está cerrada.',409);
   const body=clean(text,1000),msg=randomUUID(),last=await row(q,'SELECT created_at FROM ry_messages WHERE order_id=? ORDER BY created_at DESC LIMIT 1',id);
   const created=Math.max(Date.now(),Number(last?.created_at||0)+1);
   await q('INSERT INTO ry_messages(id,order_id,sender_id,body,created_at) VALUES(?,?,?,?,?)',msg,id,user.id,body,created);
   await notify(q,o.owner_id===user.id?o.buyer_id:o.owner_id,id,'message','Nuevo mensaje sobre '+o.title);
   return {id:msg,recipient:o.owner_id===user.id?o.buyer_id:o.owner_id};
  })},
  async rate(user,id,stars,comment=''){return db.transaction(async q=>{
   const o=await participant(q,id,user);
   if(o.status!=='completed')err('Solo puedes calificar operaciones completadas.',409);
   const n=int(stars,1,5),msg=typeof comment==='string'&&comment.trim().length<=300?comment.trim():err('Comentario máximo de 300 caracteres.');
   if(await row(q,'SELECT order_id FROM ry_reviews WHERE order_id=? AND reviewer_id=?',id,user.id))err('Ya calificaste esta operación.',409);
   const other=o.buyer_id===user.id?o.owner_id:o.buyer_id;
   // Unique constraint is also authoritative under concurrent submissions.
   try{await q('INSERT INTO ry_reviews(order_id,reviewer_id,reviewee_id,stars,comment,created_at) VALUES(?,?,?,?,?,?)',id,user.id,other,n,msg,Date.now())}catch(e){if(e.code==='23505'||String(e.message).includes('UNIQUE constraint'))err('Ya calificaste esta operación.',409);throw e}
   return {ok:true};
  })},
  async reputation(id){const s=await row(q,'SELECT AVG(stars) AS average,COUNT(*) AS count FROM ry_reviews WHERE reviewee_id=?',id);return {average:s.average==null?null:Number(s.average),count:Number(s.count)}},
  async notifications(user){return q('SELECT id,order_id,kind,body,created_at,read_at FROM ry_notifications WHERE recipient_id=? ORDER BY CASE WHEN read_at IS NULL THEN 0 ELSE 1 END,created_at DESC,id DESC LIMIT 100',user.id)},
  async readNotifications(user){await q('UPDATE ry_notifications SET read_at=? WHERE recipient_id=? AND read_at IS NULL',Date.now(),user.id);return {ok:true}},
  async action(user,id,action,code){return db.transaction(async q=>{
   // Always lock listing first, then order, including when two requests compete.
   const ref=await row(q,'SELECT listing_id FROM ry_orders WHERE id=?',id);if(!ref)err('Solicitud no encontrada.',404);
   const l=await lockListing(q,ref.listing_id),o=await row(q,'SELECT * FROM ry_orders WHERE id=?'+db.lock,id);
   const seller=l.owner_id===user.id,buyer=o.buyer_id===user.id;
   if(!seller&&!buyer)err('Sin permiso.',403);
   let next;
   if(action==='accept'&&seller&&o.status==='pending'){
    if(!eligible(l)||await moderated(q,l.id))err('La publicación ya no está disponible.',409);
    if(l.kind==='rental'){days(o.start_date,o.end_date);await checkRental(q,l,o.start_date,o.end_date)}
    else{if(l.stock<o.qty)err('No quedan suficientes unidades.',409);await q('UPDATE ry_listings SET stock=stock-? WHERE id=?',o.qty,l.id)}
    next='accepted';
   }else if(action==='decline'&&seller&&o.status==='pending'){next='declined';
   }else if(action==='cancel'&&(seller||buyer)&&['pending','accepted'].includes(o.status)){
    if(o.status==='accepted')await q("UPDATE ry_order_payments SET qr_image=NULL,status=CASE WHEN status='offered' THEN 'withdrawn' ELSE status END,updated_at=? WHERE order_id=?",Date.now(),id);
    if(o.status==='accepted'&&l.kind!=='rental')await q('UPDATE ry_listings SET stock=stock+? WHERE id=?',o.qty,l.id);next='cancelled';
   }else if(action==='pickup'&&seller&&o.status==='accepted'){
    const payment=await row(q,'SELECT status FROM ry_order_payments WHERE order_id=?',id);if(payment&&['offered','reported'].includes(payment.status))err('Antes de entregar, confirma el abono QR declarado o acuerda retirar el QR sin pago. Si hay diferencias, abre un reclamo.',409);
    if(String(code)!==o.code)err('Código de entrega incorrecto.',409);
    if(l.kind==='rental'){
     if(today()<o.start_date||today()>o.end_date)err('La entrega debe realizarse dentro de las fechas reservadas.');
     const outstanding=await row(q,"SELECT id FROM ry_orders WHERE listing_id=? AND id<>? AND status IN ('picked_up','return_requested') LIMIT 1",l.id,o.id);
     if(outstanding)err('El alquiler anterior aún no fue devuelto.',409);
    }
    if(l.kind!=='rental'&&l.expires&&Number(l.expires)<=Date.now())err('La oferta venció. Cancela el pedido y coordina con el cliente.');
    next=l.kind==='rental'?'picked_up':'completed';
   }else if(action==='return'&&buyer&&o.status==='picked_up'&&l.kind==='rental'){next='return_requested';
   }else if(action==='complete'&&seller&&o.status==='return_requested'&&l.kind==='rental'){next='completed';
   }else err('Esta acción no está permitida desde el estado actual.',409);
   await q('UPDATE ry_orders SET status=?,updated_at=? WHERE id=?',next,Date.now(),id);
   const event={accepted:'Solicitud aceptada',declined:'Solicitud rechazada',cancelled:'Solicitud cancelada',picked_up:'Alquiler entregado',return_requested:'Devolución solicitada',completed:'Operación completada'};
   await notify(q,seller?o.buyer_id:l.owner_id,id,next,event[next]+': '+l.title);
   return {id,status:next,recipient:seller?o.buyer_id:l.owner_id};
  })}
 };
}
