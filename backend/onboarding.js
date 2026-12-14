'use strict';
const {randomBytes,createHash}=require('node:crypto');
const shortcutIds=['book','requests','agenda','calendar','club','experience','myStyle','store','gaming','media','connect','pay'];
const inviteOf=x=>typeof x==='string'?x.trim().toUpperCase():'';
const inviteOK=x=>/^[A-F0-9]{32}$/.test(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
function homeConfig(x){
 if(!x||typeof x.headline!=='string'||x.headline.length>80||typeof x.message!=='string'||x.message.length>240||!Array.isArray(x.shortcuts)||x.shortcuts.length<1||x.shortcuts.length>6||new Set(x.shortcuts).size!==x.shortcuts.length||x.shortcuts.some(v=>!shortcutIds.includes(v)))return null;
 return {headline:x.headline.trim(),message:x.message.trim(),shortcuts:x.shortcuts};
}
function register(app,{pool,tx,auth,allow,fail,uuid,nameOK,emailOK,emailOf,validPassword,hashPassword,addAccount}){
 const admin=[auth,allow('admin')],signed=[auth,allow('client','barber','admin')];
 app.get('/api/client-home',...signed,async(req,res)=>{const {rows:[r]}=await pool.query('SELECT client_home FROM business_settings WHERE singleton');res.json(r.client_home);});
 app.patch('/api/admin/client-home',...admin,async(req,res)=>{const config=homeConfig(req.body);if(!config)throw fail(400,'Configuración de inicio inválida');await pool.query('UPDATE business_settings SET client_home=$1::jsonb,updated_at=now(),updated_by=$2 WHERE singleton',[JSON.stringify(config),req.user.id]);res.json({ok:true});});
 app.get('/api/admin/client-invites',...admin,async(req,res)=>{const {rows}=await pool.query('SELECT id,created_at,expires_at,used_at,revoked_at FROM client_invites ORDER BY created_at DESC LIMIT 50');res.json(rows);});
 app.post('/api/admin/client-invites',...admin,async(req,res)=>{const code=randomBytes(16).toString('hex').toUpperCase();const {rows:[r]}=await pool.query("INSERT INTO client_invites(token_hash,created_by,expires_at) VALUES($1,$2,now()+interval '7 days') RETURNING id,expires_at",[hash(code),req.user.id]);res.status(201).json({...r,code});});
 app.patch('/api/admin/client-invites/:id/revoke',...admin,async(req,res)=>{if(!uuid(req.params.id))throw fail(400,'Invitación inválida');const q=await pool.query('UPDATE client_invites SET revoked_at=now() WHERE id=$1 AND used_at IS NULL AND revoked_at IS NULL',[req.params.id]);if(!q.rowCount)throw fail(409,'Invitación no disponible');res.json({ok:true});});
 app.post('/api/auth/register-client',async(req,res)=>{
  const {name,password,marketingOptIn=false}=req.body||{},email=emailOf(req.body?.email),code=inviteOf(req.body?.code);
  if(!inviteOK(code)||!nameOK(name)||!emailOK(email)||!validPassword(password)||typeof marketingOptIn!=='boolean')throw fail(400,'Revisa la invitación y los datos. Contraseña de al menos 14 caracteres.');
  const tokenHash=hash(code);
  if(!(await pool.query('SELECT 1 FROM client_invites WHERE token_hash=$1 AND expires_at>now() AND used_at IS NULL AND revoked_at IS NULL',[tokenHash])).rowCount)throw fail(400,'Invitación inválida o vencida');
  const passwordHash=await hashPassword(password);
  await tx(async db=>{
   const {rows:[invite]}=await db.query('SELECT id FROM client_invites WHERE token_hash=$1 AND expires_at>now() AND used_at IS NULL AND revoked_at IS NULL FOR UPDATE',[tokenHash]);if(!invite)throw fail(409,'Invitación no disponible');
   const p=await addAccount(db,{email,passwordHash,name:name.trim(),role:'client'});
   if(marketingOptIn)await db.query('UPDATE profiles SET marketing_opt_in=true WHERE id=$1',[p.id]);
   await db.query('UPDATE client_invites SET used_at=now(),used_by=$2 WHERE id=$1',[invite.id,p.id]);
  });
  res.status(201).json({ok:true});
 });
}
module.exports={register,homeConfig,inviteOK,inviteOf};
