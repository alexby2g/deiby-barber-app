'use strict';
const codeOf=x=>typeof x==='string'?x.trim().toUpperCase().replace(/^DB-(ID|COUPON):/,''):'';
const validCode=x=>/^[A-F0-9]{32}$/.test(x);
const validBenefit=x=>typeof x==='string'&&x.trim().length>=2&&x.trim().length<=240;
const validDays=x=>Number.isInteger(x)&&x>=1&&x<=90;
async function qualify(db,clientId,appointmentId){
 const r=await db.query("UPDATE client_referrals SET qualified_at=now(),appointment_id=$2 WHERE invitee_id=$1 AND qualified_at IS NULL RETURNING inviter_id,invitee_id,benefit,validity_days",[clientId,appointmentId]);
 if(!r.rowCount)return false;
 const x=r.rows[0];
 await db.query("INSERT INTO client_coupons(client_id,benefit,source,referral_id,expires_at) SELECT id,$2,'referral',$1,now()+make_interval(days=>$3) FROM unnest($4::uuid[]) AS ids(id)",[clientId,x.benefit,x.validity_days,[x.inviter_id,x.invitee_id]]);
 return true;
}
function register(app,{pool,tx,auth,allow,fail,uuid}){
 const client=[auth,allow('client')],staff=[auth,allow('admin','barber')],admin=[auth,allow('admin')];
 app.get('/api/experience',...client,async(req,res)=>{
  const id=req.user.client_id;
  const identity=await pool.query("INSERT INTO client_identity(client_id) VALUES($1) ON CONFLICT(client_id) DO UPDATE SET client_id=EXCLUDED.client_id RETURNING code",[id]);
  const [cfg,ref,counts,coupons,visits]=await Promise.all([
   pool.query('SELECT active,benefit,validity_days FROM referral_config WHERE singleton'),
   pool.query('SELECT qualified_at,benefit FROM client_referrals WHERE invitee_id=$1',[id]),
   pool.query('SELECT count(*)::int AS invited,count(qualified_at)::int AS qualified FROM client_referrals WHERE inviter_id=$1',[id]),
   pool.query('SELECT code,benefit,source,expires_at,used_at FROM client_coupons WHERE client_id=$1 ORDER BY created_at DESC LIMIT 100',[id]),
   pool.query("SELECT count(*)::int AS total FROM appointments WHERE client_id=$1 AND status='completed'",[id])
  ]);
  res.json({code:identity.rows[0].code,config:cfg.rows[0],referral:ref.rows[0]||null,counts:counts.rows[0],coupons:coupons.rows,canJoin:!ref.rowCount&&!visits.rows[0].total&&cfg.rows[0].active});
 });
 app.get('/api/experience/qr',...client,async(req,res)=>{
  const q=await pool.query('SELECT code FROM client_identity WHERE client_id=$1',[req.user.client_id]);if(!q.rowCount)throw fail(404,'Abre tu tarjeta primero');
  const png=await require('qrcode').toBuffer('DB-ID:'+q.rows[0].code,{width:280,margin:4,errorCorrectionLevel:'M'});
  res.type('png').set('Cache-Control','private, no-store').send(png);
 });
 app.post('/api/experience/referral',...client,async(req,res)=>{
  const code=codeOf(req.body?.code),id=req.user.client_id;if(!validCode(code))throw fail(400,'Código inválido');
  await tx(async db=>{
   await db.query('SELECT id FROM clients WHERE id=$1 FOR UPDATE',[id]);
   const cfg=(await db.query('SELECT active,benefit,validity_days FROM referral_config WHERE singleton FOR SHARE')).rows[0];if(!cfg.active)throw fail(409,'Programa no habilitado');
   const r=await db.query('SELECT i.client_id FROM client_identity i JOIN clients c ON c.id=i.client_id JOIN profiles p ON p.id=c.profile_id AND p.active WHERE i.code=$1',[code]);if(!r.rowCount||r.rows[0].client_id===id)throw fail(400,'Código no disponible');
   if((await db.query("SELECT 1 FROM appointments WHERE client_id=$1 AND status='completed' LIMIT 1",[id])).rowCount)throw fail(409,'Solo antes de tu primer servicio completado');
   if((await db.query('SELECT 1 FROM client_referrals WHERE invitee_id=$1',[id])).rowCount)throw fail(409,'Ya registraste un referido');
   await db.query('INSERT INTO client_referrals(invitee_id,inviter_id,benefit,validity_days) VALUES($1,$2,$3,$4)',[id,r.rows[0].client_id,cfg.benefit,cfg.validity_days]);
  });res.status(201).json({ok:true});
 });
 app.post('/api/experience/lookup',...staff,async(req,res)=>{
  const code=codeOf(req.body?.code);if(!validCode(code))throw fail(400,'Código inválido');
  const {rows:[r]}=await pool.query("SELECT c.name,(SELECT count(*)::int FROM appointments a WHERE a.client_id=c.id AND a.status='completed') AS visits FROM client_identity i JOIN clients c ON c.id=i.client_id JOIN profiles p ON p.id=c.profile_id AND p.active WHERE i.code=$1 AND ($2::uuid IS NULL OR EXISTS(SELECT 1 FROM appointments a WHERE a.client_id=c.id AND a.barber_id=$2 AND a.status='confirmed' AND a.starts_at<now()+interval '1 day' AND a.ends_at>now()-interval '1 day'))",[code,req.user.role==='barber'?req.user.barber_id:null]);if(!r)throw fail(404,'Cliente no disponible');res.json(r);
 });
 app.get('/api/admin/experience',...admin,async(req,res)=>{
  const [cfg,counts,coupons]=await Promise.all([pool.query('SELECT active,benefit,validity_days FROM referral_config WHERE singleton'),pool.query('SELECT count(*)::int AS invited,count(qualified_at)::int AS qualified FROM client_referrals'),pool.query('SELECT c.code,c.benefit,c.source,c.expires_at,c.used_at,cl.name AS client FROM client_coupons c JOIN clients cl ON cl.id=c.client_id ORDER BY c.created_at DESC LIMIT 100')]);
  res.json({config:cfg.rows[0],counts:counts.rows[0],coupons:coupons.rows});
 });
 app.patch('/api/admin/experience/config',...admin,async(req,res)=>{
  const {active,benefit,days}=req.body||{};if(typeof active!=='boolean'||!validDays(days)||typeof benefit!=='string'||benefit.length>240||(active&&!validBenefit(benefit)))throw fail(400,'Configuración inválida');
  await pool.query('UPDATE referral_config SET active=$1,benefit=$2,validity_days=$3 WHERE singleton',[active,benefit.trim(),days]);res.json({ok:true});
 });
 app.post('/api/admin/experience/coupons',...admin,async(req,res)=>{
  const {clientId,benefit,days}=req.body||{};if(!uuid(clientId)||!validBenefit(benefit)||!validDays(days))throw fail(400,'Cupón inválido');
  const r=await pool.query("INSERT INTO client_coupons(client_id,benefit,source,expires_at) SELECT c.id,$2,'manual',now()+make_interval(days=>$3) FROM clients c JOIN profiles p ON p.id=c.profile_id AND p.active WHERE c.id=$1 RETURNING id",[clientId,benefit.trim(),days]);if(!r.rowCount)throw fail(404,'Cliente no disponible');res.status(201).json(r.rows[0]);
 });
 app.post('/api/admin/experience/coupons/redeem',...admin,async(req,res)=>{
  const code=codeOf(req.body?.code),identity=codeOf(req.body?.identity);if(!validCode(code)||!validCode(identity))throw fail(400,'Presenta cupón y tarjeta del cliente');
  const r=await pool.query("UPDATE client_coupons c SET used_at=now(),used_by=$3 FROM client_identity i,clients cl,profiles p WHERE c.code=$1 AND i.code=$2 AND i.client_id=c.client_id AND cl.id=c.client_id AND p.id=cl.profile_id AND p.active AND c.used_at IS NULL AND c.expires_at>now() RETURNING c.benefit",[code,identity,req.user.id]);if(!r.rowCount)throw fail(409,'Cupón vencido, utilizado o no corresponde a la tarjeta');res.json({ok:true,benefit:r.rows[0].benefit});
 });
}
module.exports={register,qualify,codeOf,validCode,validBenefit,validDays};
