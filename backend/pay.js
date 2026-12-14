'use strict';
const {signature}=require('./media');
const LIMIT=1048576;
function imageOK(b,t){return ['image/png','image/jpeg'].includes(t)&&Buffer.isBuffer(b)&&b.length<=LIMIT&&signature(b,t);}
function register(app,{pool,tx,auth,allow,fail,uuid,express}){
 const admin=[auth,allow('admin')],client=[auth,allow('client')],signed=[auth,allow('admin','client')];
 const raw=express.raw({type:'application/octet-stream',limit:LIMIT});
 let inflight=0;
 function reserve(req,res,next){if(inflight>=2)return next(fail(429,'Hay cargas en curso'));inflight++;let released=false;const release=()=>{if(!released){released=true;inflight--;}};res.once('finish',release);res.once('close',release);next();}
 const meta='SELECT recipient,active,updated_at FROM pay_qr WHERE singleton';
 app.get('/api/pay',...signed,async(req,res)=>{
  const isAdmin=req.user.role==='admin',params=isAdmin?[]:[req.user.client_id];
  const q=await pool.query(meta);
  const {rows}=await pool.query("SELECT r.id,r.appointment_id,r.amount,r.reference,r.status,r.note,r.created_at,r.reviewed_at,c.name AS client,a.status AS appointment_status FROM pay_receipts r JOIN clients c ON c.id=r.client_id JOIN appointments a ON a.id=r.appointment_id "+(isAdmin?'':'WHERE r.client_id=$1 ')+ "ORDER BY r.created_at DESC LIMIT 100",params);
  res.json({qr:isAdmin||q.rows[0]?.active?q.rows[0]||null:null,receipts:rows,currency:'BOB'});
 });
 app.get('/api/pay/qr',...signed,async(req,res)=>{
  const {rows:[r]}=await pool.query("SELECT image,mime FROM pay_qr WHERE singleton AND (active OR $1)",[req.user.role==='admin']);
  if(!r)throw fail(404,'QR no disponible');res.set({'Content-Type':r.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});res.send(r.image);
 });
 app.post('/api/admin/pay/qr',...admin,reserve,raw,async(req,res)=>{
  const {recipient,type}=req.query;if(typeof recipient!=='string'||recipient.trim().length<2||recipient.trim().length>120||!imageOK(req.body,type))throw fail(400,'QR inválido: PNG/JPG hasta 1 MB y titular requerido');
  await pool.query("INSERT INTO pay_qr(recipient,image,mime,active,updated_by) VALUES($1,$2,$3,false,$4) ON CONFLICT(singleton) DO UPDATE SET recipient=EXCLUDED.recipient,image=EXCLUDED.image,mime=EXCLUDED.mime,active=false,updated_by=EXCLUDED.updated_by,updated_at=now()",[recipient.trim(),req.body,type,req.user.id]);res.status(201).json({ok:true,active:false});
 });
 app.patch('/api/admin/pay/qr',...admin,async(req,res)=>{
  const {active,confirmedOwner,recipient}=req.body||{};
  if(typeof active!=='boolean'||(active&&confirmedOwner!==true))throw fail(400,'Confirma titular y vigencia del QR antes de habilitarlo');
  if(recipient!==undefined&&(typeof recipient!=='string'||recipient.trim().length<2||recipient.trim().length>120))throw fail(400,'Titular inválido');
  const q=await pool.query("UPDATE pay_qr SET active=$1,updated_by=$2,recipient=coalesce($3,recipient) WHERE singleton AND (NOT $1 OR coalesce($3,recipient)<>'Titular pendiente de confirmar')",[active,req.user.id,recipient?.trim()||null]);if(!q.rowCount)throw fail(409,'Carga un QR y confirma el nombre real del titular');res.json({ok:true});
 });
 app.post('/api/pay/receipts',...client,reserve,raw,async(req,res)=>{
  const {appointmentId,reference,type}=req.query;
  if(!uuid(appointmentId)||!uuid(req.user.client_id)||typeof reference!=='string'||reference.trim().length<3||reference.trim().length>100||!imageOK(req.body,type))throw fail(400,'Comprobante inválido');
  const result=await tx(async db=>{
   const {rows:[a]}=await db.query("SELECT id,price,status FROM appointments WHERE id=$1 AND client_id=$2 FOR UPDATE",[appointmentId,req.user.client_id]);
   if(!a)throw fail(404,'Cita no disponible');if(a.status!=='confirmed'||Number(a.price)<=0)throw fail(409,'Solo citas confirmadas con precio positivo');
   const q=await db.query('SELECT 1 FROM pay_qr WHERE singleton AND active');if(!q.rowCount)throw fail(409,'Pagos QR no habilitados');
   const {rows:[r]}=await db.query('INSERT INTO pay_receipts(appointment_id,client_id,amount,reference,image,mime) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,status,amount',[a.id,req.user.client_id,a.price,reference.trim(),req.body,type]);return r;
  });res.status(201).json(result);
 });
 app.get('/api/pay/receipts/:id/image',...signed,async(req,res)=>{
  if(!uuid(req.params.id))throw fail(400,'Comprobante inválido');
  const {rows:[r]}=await pool.query('SELECT image,mime FROM pay_receipts WHERE id=$1 AND ($2 OR client_id=$3)',[req.params.id,req.user.role==='admin',req.user.client_id||null]);
  if(!r)throw fail(404,'Comprobante no disponible');res.set({'Content-Type':r.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});res.send(r.image);
 });
 app.patch('/api/admin/pay/receipts/:id',...admin,async(req,res)=>{
  const {status,note,verifiedBank}=req.body||{};
  if(!uuid(req.params.id)||!['approved','rejected'].includes(status)||typeof note!=='string'||note.trim().length>240||(status==='rejected'&&note.trim().length<2)||(status==='approved'&&verifiedBank!==true))throw fail(400,'Confirma el abono bancario o indica el motivo del rechazo');
  await tx(async db=>{
   const {rows:[r]}=await db.query('SELECT r.id,r.status,r.amount,a.status AS appointment_status,a.price FROM pay_receipts r JOIN appointments a ON a.id=r.appointment_id WHERE r.id=$1 FOR UPDATE OF r,a',[req.params.id]);if(!r)throw fail(404,'Comprobante inexistente');
   if(r.status===status)return;if(r.status!=='pending')throw fail(409,'Comprobante ya revisado');
   if(status==='approved'&&(!['confirmed','completed'].includes(r.appointment_status)||Number(r.amount)!==Number(r.price)))throw fail(409,'La cita cambió; revisa el pago antes de resolverlo');
   await db.query('UPDATE pay_receipts SET status=$2,note=$3,reviewed_by=$4,reviewed_at=now() WHERE id=$1',[r.id,status,note.trim(),req.user.id]);
  });res.json({ok:true});
 });
}
module.exports={register,imageOK,LIMIT};
