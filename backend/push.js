'use strict';
const {createSender}=require('./fcm');
const tokenOK=t=>typeof t==='string'&&t.length>=20&&t.length<=4096&&/^[A-Za-z0-9_:\-]+$/.test(t);
function register(app,{pool,auth,allow,fail,sender=createSender()}){
 const signed=[auth,allow('client','barber','admin')];
 app.post('/api/push/device',...signed,async(req,res)=>{
  const token=req.body?.token;if(!tokenOK(token))throw fail(400,'Dispositivo inválido');
  await pool.query('INSERT INTO push_devices(token,profile_id,session_hash,enabled) VALUES($1,$2,$3,true) ON CONFLICT(token) DO UPDATE SET profile_id=EXCLUDED.profile_id,session_hash=EXCLUDED.session_hash,enabled=true,local_plan=CASE WHEN push_devices.profile_id=EXCLUDED.profile_id THEN push_devices.local_plan ELSE jsonb_build_array() END,updated_at=now()',[token,req.user.id,req.tokenHash]);res.json({ok:true});
 });
 app.post('/api/push/disable',...signed,async(req,res)=>{
  const token=req.body?.token;if(!tokenOK(token))throw fail(400,'Dispositivo inválido');
  await pool.query('UPDATE push_devices SET enabled=false,updated_at=now() WHERE token=$1 AND profile_id=$2 AND session_hash=$3',[token,req.user.id,req.tokenHash]);res.json({ok:true});
 });
 app.get('/api/push/reminders',auth,allow('client'),async(req,res)=>{
  const {rows}=await pool.query("SELECT id,starts_at FROM appointments WHERE client_id=$1 AND status='confirmed' AND starts_at>now() AND starts_at<=now()+interval '90 days' ORDER BY starts_at LIMIT 100",[req.user.client_id]);res.json(rows);
 });

 app.post('/api/push/local-plan',auth,allow('client'),async(req,res)=>{
  const {token,keys}=req.body||{};
  if(!tokenOK(token)||!Array.isArray(keys)||keys.length>300||keys.some(k=>typeof k!=='string'||!/^appointment:[a-f0-9-]{36}:\d{9,12}:(1440|120|30)$/i.test(k)))throw fail(400,'Plan de alarmas inválido');
  const q=await pool.query('UPDATE push_devices SET local_plan=$4::jsonb,updated_at=now() WHERE token=$1 AND profile_id=$2 AND session_hash=$3 AND enabled',[token,req.user.id,req.tokenHash,JSON.stringify([...new Set(keys)])]);
  if(!q.rowCount)throw fail(409,'Dispositivo no registrado');
  res.json({ok:true});
 });
 const admin=[auth,allow('admin')];
 const cooldown=new Map();
 app.get('/api/admin/push/status',...admin,async(req,res)=>{
  const {rows:[r]}=await pool.query('SELECT count(*)::int AS devices FROM push_devices WHERE profile_id=$1 AND enabled',[req.user.id]);
  res.json({firebase:await sender.probe(),ownDevices:r.devices});
 });
 app.post('/api/admin/push/test',...admin,async(req,res)=>{
  const dryRun=req.body?.dryRun;
  if(typeof dryRun!=='boolean')throw fail(400,'Selecciona prueba o validación');
  const now=Date.now();for(const [k,t] of cooldown)if(now-t>60000)cooldown.delete(k);
  if(cooldown.has(req.user.id))throw fail(429,'Espera un minuto entre pruebas');
  cooldown.set(req.user.id,now);
  const {rows}=await pool.query('SELECT token FROM push_devices WHERE profile_id=$1 AND enabled ORDER BY updated_at DESC LIMIT 1',[req.user.id]);
  if(!rows.length)throw fail(409,'Activa las notificaciones en el APK con tu cuenta de administrador');
  try{await sender.send(rows[0].token,{title:'Deiby Barber · Prueba',body:'Notificaciones del servidor activas. Este es un aviso de prueba.',dryRun});}
  catch(e){if(e.unregistered)await pool.query('UPDATE push_devices SET enabled=false WHERE token=$1 AND profile_id=$2',[rows[0].token,req.user.id]);throw fail(502,'Firebase no aceptó la prueba; revisa la configuración y el registro del teléfono');}
  res.json({ok:true,dryRun});
 });
 return sender;

}
module.exports={register,tokenOK};
