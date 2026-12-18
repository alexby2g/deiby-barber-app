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
export function marketplace(db){
 const q=db.query;
 const notify=async(q,recipient,order,kind,body)=>q('INSERT INTO ry_notifications(id,recipient_id,order_id,kind,body,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),recipient,order,kind,body,Date.now());
 const participant=async(q,id,user)=>{const o=await row(q,'SELECT o.id,o.status,o.buyer_id,l.owner_id,l.title FROM ry_orders o JOIN ry_listings l ON l.id=o.listing_id WHERE o.id=?',id);if(!o)err('Solicitud no encontrada.',404);if(o.owner_id!==user.id&&o.buyer_id!==user.id)err('Sin permiso.',403);return o};
 const listingFields='l.id,l.owner_id,l.kind,l.title,l.description,l.city,l.category,l.price,l.original,l.stock,l.deposit,l.expires,l.active,l.created_at, CASE WHEN l.image IS NULL THEN 0 ELSE 1 END AS has_image,u.name AS seller';
 const eligible=l=>l.active===1&&(!l.expires||Number(l.expires)>Date.now())&&(l.kind==='rental'||l.stock>0);
 const lockListing=async(q,id)=>{const l=await row(q,'SELECT * FROM ry_listings WHERE id=?'+db.lock,id);if(!l)err('Publicación no encontrada.',404);return l};
 async function checkRental(q,l,s,e){
  const overlap=await row(q,"SELECT id FROM ry_orders WHERE listing_id=? AND ((status='accepted' AND start_date<=? AND end_date>=?) OR status IN ('picked_up','return_requested')) LIMIT 1",l.id,e,s);
  if(overlap)err('Este artículo ya está reservado o aún no fue devuelto en esas fechas.',409);
 }
 return {
  async listings(owner){return q('SELECT '+listingFields+' FROM ry_listings l JOIN ry_users u ON u.id=l.owner_id WHERE '+(owner?'l.owner_id=?':"l.active=1 AND (l.expires IS NULL OR l.expires>?) AND (l.kind='rental' OR l.stock>0)")+' ORDER BY l.created_at DESC LIMIT 300',owner||Date.now())},
  async image(id){return row(q,'SELECT image FROM ry_listings WHERE id=?',id)},
  async publish(user,b){
   if(!kinds.includes(b.kind))err('Selecciona un tipo de publicación.');
   const price=money(b.price),original=b.original==null||b.original===''?null:money(b.original);
   if(original!==null&&original<price)err('El precio anterior no puede ser menor.');
   const expires=b.kind==='rental'?null:b.expires==null||b.expires===''?null:Number(b.expires);
   if(b.kind==='food'&&(!expires||b.foodSafe!==true))err('Indica la hora límite y confirma que es apto para consumo.');
   if(expires!==null&&(!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+90*86400000))err('La fecha de vencimiento debe ser futura.');
   if(b.kind==='food'&&expires>Date.now()+86400000)err('El rescate de alimentos debe finalizar dentro de las próximas 24 horas.');
   const image=b.image||null;
   if(image!==null&&(typeof image!=='string'||image.length>1000000||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)))err('Sube una foto JPG, PNG o WebP de hasta 750 KB.');
   const id=randomUUID();
   await q('INSERT INTO ry_listings(id,owner_id,kind,title,description,city,category,price,original,stock,deposit,pickup,expires,image,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,user.id,b.kind,clean(b.title,100),clean(b.description,1500),clean(b.city,80),clean(b.category,60),price,original,b.kind==='rental'?1:int(b.stock,1,1000),b.kind==='rental'?money(b.deposit||0,0):0,clean(b.pickup,300),expires,image,Date.now());return {id};
  },
  async toggle(user,id,active){if(typeof active!=='boolean')err('Acción inválida.');return db.transaction(async q=>{const l=await lockListing(q,id);if(l.owner_id!==user.id)err('Sin permiso.',403);if(active&&l.expires&&Number(l.expires)<=Date.now())err('La oferta venció. Publica una nueva.');await q('UPDATE ry_listings SET active=? WHERE id=?',active?1:0,id);return {ok:true}})},
  async request(user,id,b){return db.transaction(async q=>{
   const l=await lockListing(q,id);if(!eligible(l))err('Ya no está disponible.',409);if(l.owner_id===user.id)err('No puedes solicitar tu propia publicación.');
   const rental=l.kind==='rental';const s=rental?date(b.start):null,e=rental?date(b.end):null;
   const qty=rental?1:int(b.qty,1,Math.min(l.stock,1000));const units=rental?days(s,e):qty;
   if(rental)await checkRental(q,l,s,e);
   const dup=await row(q,"SELECT id FROM ry_orders WHERE listing_id=? AND buyer_id=? AND status IN ('pending','accepted','picked_up','return_requested')",id,user.id);if(dup)err('Ya tienes una solicitud activa para esta publicación.',409);
   const orderId=randomUUID(),now=Date.now();
   await q("INSERT INTO ry_orders(id,listing_id,buyer_id,status,qty,start_date,end_date,total,unit_price,deposit,code,created_at,updated_at) VALUES(?,?,?,'pending',?,?,?,?,?,?,?,?,?)",orderId,id,user.id,qty,s,e,l.price*units,l.price,l.deposit,String(randomInt(100000,1000000)),now,now);
   await notify(q,l.owner_id,orderId,'request','Nueva solicitud: '+l.title);
   return {id:orderId,status:'pending'};
  })},
  async orders(user){const rows=await q("SELECT o.*, l.kind,l.title,l.owner_id,l.pickup,l.expires,l.city,u.name AS buyer,s.name AS seller FROM ry_orders o JOIN ry_listings l ON l.id=o.listing_id JOIN ry_users u ON u.id=o.buyer_id JOIN ry_users s ON s.id=l.owner_id WHERE o.buyer_id=? OR l.owner_id=? ORDER BY o.updated_at DESC LIMIT 300",user.id,user.id);
   return rows.map(o=>{const buyer=o.buyer_id===user.id;const confirmed=['accepted','picked_up','return_requested','completed'].includes(o.status);return {...o,code:buyer&&o.status==='accepted'?o.code:undefined,pickup:confirmed?o.pickup:undefined}});
  },
  async messages(user,id){
   await participant(q,id,user);
   const messages=await q('SELECT m.id,m.sender_id,m.body,m.created_at,u.name AS sender FROM ry_messages m JOIN ry_users u ON u.id=m.sender_id WHERE m.order_id=? ORDER BY m.created_at DESC,m.id DESC LIMIT 100',id);
   return messages.reverse();
  },
  async sendMessage(user,id,text){return db.transaction(async q=>{
   const o=await participant(q,id,user);
   if(!['pending','accepted','picked_up','return_requested'].includes(o.status))err('La conversación está cerrada.',409);
   const body=clean(text,1000),msg=randomUUID();
   await q('INSERT INTO ry_messages(id,order_id,sender_id,body,created_at) VALUES(?,?,?,?,?)',msg,id,user.id,body,Date.now());
   await notify(q,o.owner_id===user.id?o.buyer_id:o.owner_id,id,'message','Nuevo mensaje sobre '+o.title);
   return {id:msg};
  })},
  async notifications(user){return q('SELECT id,order_id,kind,body,created_at,read_at FROM ry_notifications WHERE recipient_id=? ORDER BY created_at DESC,id DESC LIMIT 100',user.id)},
  async readNotifications(user){await q('UPDATE ry_notifications SET read_at=? WHERE recipient_id=? AND read_at IS NULL',Date.now(),user.id);return {ok:true}},
  async action(user,id,action,code){return db.transaction(async q=>{
   // Always lock listing first, then order, including when two requests compete.
   const ref=await row(q,'SELECT listing_id FROM ry_orders WHERE id=?',id);if(!ref)err('Solicitud no encontrada.',404);
   const l=await lockListing(q,ref.listing_id),o=await row(q,'SELECT * FROM ry_orders WHERE id=?'+db.lock,id);
   const seller=l.owner_id===user.id,buyer=o.buyer_id===user.id;
   if(!seller&&!buyer)err('Sin permiso.',403);
   let next;
   if(action==='accept'&&seller&&o.status==='pending'){
    if(!eligible(l))err('La publicación ya no está disponible.',409);
    if(l.kind==='rental'){days(o.start_date,o.end_date);await checkRental(q,l,o.start_date,o.end_date)}
    else{if(l.stock<o.qty)err('No quedan suficientes unidades.',409);await q('UPDATE ry_listings SET stock=stock-? WHERE id=?',o.qty,l.id)}
    next='accepted';
   }else if(action==='decline'&&seller&&o.status==='pending'){next='declined';
   }else if(action==='cancel'&&(seller||buyer)&&['pending','accepted'].includes(o.status)){
    if(o.status==='accepted'&&l.kind!=='rental')await q('UPDATE ry_listings SET stock=stock+? WHERE id=?',o.qty,l.id);next='cancelled';
   }else if(action==='pickup'&&seller&&o.status==='accepted'){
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
   return {id,status:next};
  })}
 };
}
