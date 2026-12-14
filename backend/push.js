'use strict';
const {timingSafeEqual}=require('node:crypto');
const tokenOK=t=>typeof t==='string'&&t.length>=20&&t.length<=4096&&/^[A-Za-z0-9_:\-]+$/.test(t);
function register(app,{pool,auth,allow,fail}){
 const signed=[auth,allow('client','barber','admin')];
 app.post('/api/push/device',...signed,async(req,res)=>{
  const token=req.body?.token;if(!tokenOK(token))throw fail(400,'Dispositivo inválido');
  await pool.query('INSERT INTO push_devices(token,profile_id,session_hash,enabled) VALUES($1,$2,$3,true) ON CONFLICT(token) DO UPDATE SET profile_id=EXCLUDED.profile_id,session_hash=EXCLUDED.session_hash,enabled=true,updated_at=now()',[token,req.user.id,req.tokenHash]);res.json({ok:true});
 });
 app.post('/api/push/disable',...signed,async(req,res)=>{
  const token=req.body?.token;if(!tokenOK(token))throw fail(400,'Dispositivo inválido');
  await pool.query('UPDATE push_devices SET enabled=false,updated_at=now() WHERE token=$1 AND profile_id=$2 AND session_hash=$3',[token,req.user.id,req.tokenHash]);res.json({ok:true});
 });
 app.get('/api/push/reminders',auth,allow('client'),async(req,res)=>{
  const {rows}=await pool.query("SELECT id,starts_at FROM appointments WHERE client_id=$1 AND status='confirmed' AND starts_at>now() AND starts_at<=now()+interval '90 days' ORDER BY starts_at LIMIT 100",[req.user.client_id]);res.json(rows);
 });
}
module.exports={register,tokenOK};
