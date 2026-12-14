'use strict';
const {signature}=require('./media');
const LIMIT=2*1024*1024;
function reviewInput(d){return d&&Number.isInteger(d.rating)&&d.rating>=1&&d.rating<=5&&typeof d.comment==='string'&&d.comment.trim().length<=500?{rating:d.rating,comment:d.comment.trim()}:null;}
function preferenceInput(d,uuid){return d&&typeof d.notes==='string'&&d.notes.trim().length<=500&&(d.favoriteBarberId===null||uuid(d.favoriteBarberId))?{notes:d.notes.trim(),favoriteBarberId:d.favoriteBarberId}:null;}
async function normalizePhoto(buffer,mime,sharp=require('sharp')){
 if(!['image/jpeg','image/png','image/webp'].includes(mime)||!Buffer.isBuffer(buffer)||buffer.length>LIMIT||!signature(buffer,mime))throw Error('invalid image');
 const input=sharp(buffer,{limitInputPixels:20000000,failOn:'error',animated:false});
 for(const size of [1200,900,640]){const out=await input.clone().rotate().resize({width:size,height:size,fit:'inside',withoutEnlargement:true}).flatten({background:'#fff'}).jpeg({quality:80}).toBuffer();if(out.length<=524288)return out;}
 throw Error('image too large');
}
function register(app,{pool,tx,auth,allow,fail,uuid,express,normalize=normalizePhoto}){
 const client=[auth,allow('client')],admin=[auth,allow('admin')],raw=express.raw({type:'application/octet-stream',limit:LIMIT});
 let inflight=0;
 function reserve(req,res,next){if(inflight>=2)return next(fail(429,'Hay cargas en curso'));inflight++;let released=false;const release=()=>{if(!released){released=true;inflight--;}};res.once('finish',release);res.once('close',release);next();}
 async function owned(db,req,lock=false){const id=req.params.id;if(!uuid(id)||!uuid(req.user.client_id))throw fail(400,'Cita inválida');const r=await db.query("SELECT id FROM appointments WHERE id=$1 AND client_id=$2 AND status='completed'"+(lock?' FOR UPDATE':''),[id,req.user.client_id]);if(!r.rowCount)throw fail(404,'Servicio completado no disponible');}
 app.get('/api/style',...client,async(req,res)=>{
  const id=req.user.client_id;
  const [p,h,b]=await Promise.all([
   pool.query('SELECT favorite_barber_id,notes FROM client_style_preferences WHERE client_id=$1',[id]),
   pool.query("SELECT a.id,a.starts_at,a.completed_at,a.price,a.service_id,a.barber_id,s.name AS service,b.name AS barber,s.active AS service_active,b.active AS barber_active,r.rating,r.comment,(f.appointment_id IS NOT NULL) AS has_photo FROM appointments a JOIN services s ON s.id=a.service_id JOIN barbers b ON b.id=a.barber_id LEFT JOIN appointment_reviews r ON r.appointment_id=a.id LEFT JOIN appointment_style_photos f ON f.appointment_id=a.id WHERE a.client_id=$1 AND a.status='completed' ORDER BY a.completed_at DESC NULLS LAST,a.starts_at DESC LIMIT 100",[id]),
   pool.query('SELECT id,name FROM barbers WHERE active ORDER BY name')
  ]);
  res.json({preferences:p.rows[0]||{favorite_barber_id:null,notes:''},history:h.rows,barbers:b.rows,maxPhotoBytes:LIMIT});
 });
 app.patch('/api/style/preferences',...client,async(req,res)=>{
  const d=preferenceInput(req.body,uuid);if(!d)throw fail(400,'Preferencias inválidas');
  await tx(async db=>{
   if(d.favoriteBarberId&&!(await db.query('SELECT id FROM barbers WHERE id=$1 AND active FOR SHARE',[d.favoriteBarberId])).rowCount)throw fail(404,'Profesional no disponible');
   await db.query('INSERT INTO client_style_preferences(client_id,favorite_barber_id,notes) VALUES($1,$2,$3) ON CONFLICT(client_id) DO UPDATE SET favorite_barber_id=EXCLUDED.favorite_barber_id,notes=EXCLUDED.notes,updated_at=now()',[req.user.client_id,d.favoriteBarberId,d.notes]);
  });res.json({ok:true});
 });
 app.post('/api/style/:id/review',...client,async(req,res)=>{
  const d=reviewInput(req.body);if(!d)throw fail(400,'Elige entre 1 y 5 estrellas');
  await tx(async db=>{await owned(db,req,true);await db.query('INSERT INTO appointment_reviews(appointment_id,rating,comment) VALUES($1,$2,$3) ON CONFLICT(appointment_id) DO UPDATE SET rating=EXCLUDED.rating,comment=EXCLUDED.comment,updated_at=now()',[req.params.id,d.rating,d.comment]);});res.json({ok:true});
 });
 app.post('/api/style/:id/photo',...client,reserve,raw,async(req,res)=>{
  await owned(pool,req);
  let image;try{image=await normalize(req.body,req.query.type);}catch{throw fail(400,'Imagen inválida o demasiado grande. Usa JPG, PNG o WEBP.');}
  if(!Buffer.isBuffer(image)||image.length>524288||!signature(image,'image/jpeg'))throw fail(400,'Imagen no disponible');
  await tx(async db=>{await owned(db,req,true);await db.query('INSERT INTO appointment_style_photos(appointment_id,image) VALUES($1,$2) ON CONFLICT(appointment_id) DO UPDATE SET image=EXCLUDED.image,created_at=now()',[req.params.id,image]);});res.status(201).json({ok:true});
 });
 app.get('/api/style/:id/photo',...client,async(req,res)=>{
  if(!uuid(req.params.id))throw fail(400,'Cita inválida');
  const {rows:[r]}=await pool.query("SELECT f.image FROM appointment_style_photos f JOIN appointments a ON a.id=f.appointment_id WHERE a.id=$1 AND a.client_id=$2 AND a.status='completed'",[req.params.id,req.user.client_id]);if(!r)throw fail(404,'Fotografía no disponible');res.set({'Content-Type':'image/jpeg','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}).send(r.image);
 });
 app.post('/api/style/:id/photo/remove',...client,async(req,res)=>{
  await tx(async db=>{await owned(db,req,true);await db.query('DELETE FROM appointment_style_photos WHERE appointment_id=$1',[req.params.id]);});res.json({ok:true});
 });
 app.get('/api/admin/style/reviews',...admin,async(req,res)=>{
  const [summary,rows]=await Promise.all([pool.query("SELECT count(*)::int AS total,coalesce(round(avg(rating)::numeric,2),0) AS average FROM appointment_reviews"),pool.query("SELECT r.rating,r.comment,r.updated_at,s.name AS service,b.name AS barber FROM appointment_reviews r JOIN appointments a ON a.id=r.appointment_id JOIN services s ON s.id=a.service_id JOIN barbers b ON b.id=a.barber_id ORDER BY r.updated_at DESC LIMIT 100")]);res.json({summary:summary.rows[0],reviews:rows.rows});
 });
}
module.exports={register,reviewInput,preferenceInput,normalizePhoto,LIMIT};
