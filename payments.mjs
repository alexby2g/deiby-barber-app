import {randomUUID} from 'node:crypto';
import {Problem} from './market.mjs';
export const TERMS_VERSION='2026-12-18-v1';
const fail=(m,s=400)=>{throw new Problem(m,s)};
const one=async(q,sql,...args)=>(await q(sql,...args))[0];
const text=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max)fail('Completa el beneficiario y la entidad financiera.');return v.trim()};
export async function acceptedTerms(q,id){return !!await one(q,'SELECT user_id FROM ry_terms_acceptances WHERE user_id=? AND version=?',id,TERMS_VERSION)}
export function requireTermsInput(b){if(b.termsAccepted!==true||b.termsVersion!==TERMS_VERSION)fail('Lee y acepta los términos y condiciones vigentes.',428)}
export async function acceptTerms(q,id,b){requireTermsInput(b);await q('INSERT INTO ry_terms_acceptances(user_id,version,accepted_at) VALUES(?,?,?) ON CONFLICT(user_id,version) DO NOTHING',id,TERMS_VERSION,Date.now())}
export async function requireTerms(q,id){if(!await acceptedTerms(q,id))fail('Acepta los términos y condiciones vigentes para continuar.',428)}
// Images are private to each confirmed order. File type is checked, not bank account ownership or QR contents.
function checkedImage(v){
 if(typeof v!=='string'||v.length>900000)fail('Sube una imagen QR JPG, PNG o WebP de hasta 650 KB.');
 const m=v.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
 if(!m||m[2].length%4!==0)fail('Imagen QR inválida.');
 const b=Buffer.from(m[2],'base64');
 const png=b.length>24&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&b.toString('ascii',12,16)==='IHDR';
 const jpg=b.length>4&&b[0]===255&&b[1]===216&&b[2]===255&&b[b.length-2]===255&&b[b.length-1]===217;
 const webp=b.length>16&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP';
 if(!(m[1]==='png'&&png||m[1]==='jpeg'&&jpg||m[1]==='webp'&&webp)||b.length>650*1024)fail('Imagen bancaria inválida o demasiado pesada.');
 return v;
}
const fields='order_id,status,amount,beneficiary,bank,revision,offered_at,reported_at,received_at,updated_at';
export function paymentService(db){
 const q=db.query;
 async function access(q,id,u,lock=false){
  // Lock listing then order in the same order as marketplace.action to serialize cancellation/collection.
  const ref=await one(q,'SELECT listing_id FROM ry_orders WHERE id=?',id);if(!ref)fail('Pedido no encontrado.',404);
  const l=await one(q,'SELECT owner_id FROM ry_listings WHERE id=?'+(lock?db.lock:''),ref.listing_id);
  const o=await one(q,'SELECT id,status,total,buyer_id FROM ry_orders WHERE id=?'+(lock?db.lock:''),id);
  if(!o||!l||![o.buyer_id,l.owner_id].includes(u.id))fail('Pedido no encontrado.',404);
  return {...o,seller:l.owner_id,sell:u.id===l.owner_id};
 }
 async function image(u,id,revision){
  const o=await access(q,id,u);
  await requireTerms(q,u.id);
  const p=await one(q,'SELECT qr_image FROM ry_order_payments WHERE order_id=? AND status=? AND revision=?',id,'offered',revision);
  if(o.status!=='accepted'||!p?.qr_image)fail('QR no disponible.',404);
  return p.qr_image;
 }
 async function details(u,id){
  const o=await access(q,id,u);
  const p=await one(q,'SELECT '+fields+' FROM ry_order_payments WHERE order_id=?',id);
  return {orderStatus:o.status,total:o.total,seller:o.sell,payment:p||null,qrAvailable:!!(p&&p.status==='offered'&&o.status==='accepted')};
 }
 async function action(u,id,b){return db.transaction(async q=>{
  await requireTerms(q,u.id);
  const o=await access(q,id,u,true),p=await one(q,'SELECT '+fields+' FROM ry_order_payments WHERE order_id=?',id);
  if(o.status!=='accepted')fail('El pedido debe estar aceptado y pendiente de entrega.',409);
  const now=Date.now();let status,body;
  if(b.action==='offer'){
   if(!o.sell)fail('Solo el vendedor puede compartir su QR.',403);
   if(p)fail('Este pedido ya tiene un registro QR. No solicites un segundo pago.',409);
   if(b.confirmed!==true||Number(b.amount)!==Number(o.total))fail('Confirma el importe exacto y que el QR pertenece a tu cuenta.');
   await q('INSERT INTO ry_order_payments(order_id,status,amount,beneficiary,bank,qr_image,revision,offered_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',id,'offered',o.total,text(b.beneficiary,100),text(b.bank,80),checkedImage(b.image),randomUUID(),now,now);
   status='offered';body='El vendedor compartió un QR para el pedido. Paga solo tras verificar el producto, destinatario e importe.';
  }else if(b.action==='report'){
   if(o.sell)fail('Solo el comprador puede declarar el pago.',403);
   if(!p||p.status!=='offered'||b.revision!==p.revision)fail('El QR ya no está disponible. No vuelvas a pagar; contacta al vendedor.',409);
   if(b.confirmed!==true)fail('Confirma que realmente realizaste la transferencia.');
   await q("UPDATE ry_order_payments SET status='reported',qr_image=NULL,reported_at=?,updated_at=? WHERE order_id=?",now,now,id);
   status='reported';body='El comprador declaró un pago QR. Revisa el abono real en tu banco antes de entregar.';
  }else if(b.action==='receive'){
   if(!o.sell)fail('Solo el vendedor puede confirmar la recepción.',403);
   if(!p||p.status!=='reported')fail('Todavía no hay un pago declarado por el comprador.',409);
   if(b.confirmed!==true)fail('Confirma que el importe completo se acreditó en tu cuenta bancaria.');
   await q("UPDATE ry_order_payments SET status='received',received_at=?,updated_at=? WHERE order_id=?",now,now,id);
   status='received';body='El vendedor declaró haber recibido el importe. Coordina la entrega.';
  }else if(b.action==='withdraw'){
   if(!o.sell)fail('Solo el vendedor puede retirar su QR.',403);
   if(!p||p.status!=='offered')fail('No puedes retirar un QR con pago declarado. Usa el reclamo.',409);
   if(b.confirmed!==true)fail('Confirma que acordaste el cambio de método y verificaste que no recibiste un pago.');
   await q("UPDATE ry_order_payments SET status='withdrawn',qr_image=NULL,updated_at=? WHERE order_id=?",now,id);
   status='withdrawn';body='El vendedor retiró el QR. Si ya pagaste, no pagues de nuevo y abre un reclamo.';
  }else fail('Acción de pago inválida.');
  const recipient=o.sell?o.buyer_id:o.seller;
  await q('INSERT INTO ry_notifications(id,recipient_id,order_id,kind,body,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),recipient,id,'payment',body,now);
  return {status,recipient};
 })}
 return {details,image,action};
}
