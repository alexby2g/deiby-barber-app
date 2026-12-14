'use strict';
function register(app,{pool,tx,auth,allow,fail,uuid}){
 const admin=[auth,allow('admin')],client=[auth,allow('client')];
 const valid=(x,min,max)=>typeof x==='string'&&x.trim().length>=min&&x.trim().length<=max;
 const money=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=100000&&Math.abs(x*100-Math.round(x*100))<1e-5;
 const points=x=>Number.isInteger(x)&&x>=1&&x<=10000;
 async function lockClient(db,id){const r=await db.query('SELECT id FROM clients WHERE id=$1 FOR UPDATE',[id]);if(!r.rowCount)throw fail(404,'Cliente no disponible');}
 app.get('/api/club',...client,async(req,res)=>{
  const id=req.user.client_id;
  const [balance,rewards,redemptions,plans,memberships,visits]=await Promise.all([
   pool.query('SELECT coalesce(sum(points),0)::integer AS points FROM loyalty_entries WHERE client_id=$1',[id]),
   pool.query('SELECT id,name,description,points_cost FROM club_rewards WHERE active ORDER BY points_cost,name LIMIT 100'),
   pool.query('SELECT id,reward_name,points_cost,status,created_at FROM club_redemptions WHERE client_id=$1 ORDER BY created_at DESC LIMIT 100',[id]),
   pool.query('SELECT id,name,benefits,price FROM club_plans WHERE active ORDER BY price,name LIMIT 100'),
   pool.query("SELECT id,plan_name,benefits,price,starts_at,ends_at,CASE WHEN status='active' AND ends_at<=now() THEN 'expired' ELSE status END AS status FROM club_memberships WHERE client_id=$1 ORDER BY ends_at DESC LIMIT 50",[id]),
   pool.query("SELECT count(*)::int AS total,max(completed_at) AS last_visit FROM appointments WHERE client_id=$1 AND status='completed'",[id])
  ]);
  res.json({visits:visits.rows[0].total,lastVisit:visits.rows[0].last_visit,points:balance.rows[0].points,rewards:rewards.rows,redemptions:redemptions.rows,plans:plans.rows,memberships:memberships.rows});
 });
 app.post('/api/club/redemptions',...client,async(req,res)=>{
  const {rewardId,requestKey}=req.body||{},id=req.user.client_id;
  if(!uuid(id)||!uuid(rewardId)||!uuid(requestKey))throw fail(400,'Solicitud inválida');
  const result=await tx(async db=>{
   await lockClient(db,id);
   const {rows:[old]}=await db.query('SELECT id,reward_id,status FROM club_redemptions WHERE client_id=$1 AND request_key=$2',[id,requestKey]);if(old){if(old.reward_id!==rewardId)throw fail(409,'Solicitud ya utilizada');return old;}
   const {rows:[reward]}=await db.query('SELECT id,name,points_cost FROM club_rewards WHERE id=$1 AND active FOR SHARE',[rewardId]);if(!reward)throw fail(404,'Recompensa no disponible');
   const {rows:[b]}=await db.query('SELECT coalesce(sum(points),0) AS points FROM loyalty_entries WHERE client_id=$1',[id]);if(Number(b.points)<reward.points_cost)throw fail(409,'Puntos insuficientes');
   const {rows:[r]}=await db.query('INSERT INTO club_redemptions(client_id,reward_id,reward_name,points_cost,request_key) VALUES($1,$2,$3,$4,$5) RETURNING id,status',[id,rewardId,reward.name,reward.points_cost,requestKey]);
   await db.query("INSERT INTO loyalty_entries(client_id,redemption_id,points,reason) VALUES($1,$2,$3,'reward_redeemed')",[id,r.id,-reward.points_cost]);return r;
  });res.status(201).json(result);
 });
 app.get('/api/admin/club',...admin,async(req,res)=>{
  const [rewards,redemptions,plans,memberships,clients]=await Promise.all([
   pool.query('SELECT id,name,description,points_cost,active FROM club_rewards ORDER BY created_at DESC LIMIT 100'),
   pool.query('SELECT r.id,r.reward_name,r.points_cost,r.status,r.created_at,c.name AS client FROM club_redemptions r JOIN clients c ON c.id=r.client_id ORDER BY r.created_at DESC LIMIT 100'),
   pool.query('SELECT id,name,benefits,price,active FROM club_plans ORDER BY created_at DESC LIMIT 100'),
   pool.query("SELECT m.id,m.plan_name,m.price,m.ends_at,c.name AS client,CASE WHEN m.status='active' AND m.ends_at<=now() THEN 'expired' ELSE m.status END AS status FROM club_memberships m JOIN clients c ON c.id=m.client_id ORDER BY m.ends_at DESC LIMIT 100"),
   pool.query('SELECT c.id,c.name FROM clients c JOIN profiles p ON p.id=c.profile_id AND p.active ORDER BY c.name LIMIT 200')
  ]);res.json({rewards:rewards.rows,redemptions:redemptions.rows,plans:plans.rows,memberships:memberships.rows,clients:clients.rows});
 });
 app.post('/api/admin/club/rewards',...admin,async(req,res)=>{
  const {name,description,pointsCost}=req.body||{};if(!valid(name,2,100)||!valid(description,0,240)||!points(pointsCost))throw fail(400,'Recompensa inválida');
  const {rows:[r]}=await pool.query('INSERT INTO club_rewards(name,description,points_cost) VALUES($1,$2,$3) RETURNING id',[name.trim(),description.trim(),pointsCost]);res.status(201).json(r);
 });
 app.patch('/api/admin/club/rewards/:id',...admin,async(req,res)=>{
  const {active}=req.body||{};if(!uuid(req.params.id)||typeof active!=='boolean')throw fail(400,'Recompensa inválida');
  const r=await pool.query('UPDATE club_rewards SET active=$2 WHERE id=$1',[req.params.id,active]);if(!r.rowCount)throw fail(404,'Recompensa inexistente');res.json({ok:true});
 });
 app.patch('/api/admin/club/redemptions/:id',...admin,async(req,res)=>{
  const id=req.params.id,status=req.body?.status;if(!uuid(id)||!['fulfilled','cancelled'].includes(status))throw fail(400,'Estado inválido');
  await tx(async db=>{
   const {rows:[first]}=await db.query('SELECT client_id FROM club_redemptions WHERE id=$1',[id]);if(!first)throw fail(404,'Canje inexistente');
   await lockClient(db,first.client_id);
   const {rows:[r]}=await db.query('SELECT * FROM club_redemptions WHERE id=$1 FOR UPDATE',[id]);if(r.status===status)return;if(r.status!=='pending')throw fail(409,'Canje ya resuelto');
   if(status==='cancelled')await db.query("INSERT INTO loyalty_entries(client_id,redemption_id,points,reason) VALUES($1,$2,$3,'reward_refunded')",[r.client_id,id,r.points_cost]);
   await db.query('UPDATE club_redemptions SET status=$2,resolved_at=now() WHERE id=$1',[id,status]);
  });res.json({ok:true});
 });
 app.post('/api/admin/club/plans',...admin,async(req,res)=>{
  const {name,benefits,price}=req.body||{};if(!valid(name,2,100)||!valid(benefits,2,500)||!money(price))throw fail(400,'Plan inválido');
  const {rows:[r]}=await pool.query('INSERT INTO club_plans(name,benefits,price) VALUES($1,$2,$3) RETURNING id',[name.trim(),benefits.trim(),price]);res.status(201).json(r);
 });
 app.patch('/api/admin/club/plans/:id',...admin,async(req,res)=>{
  const {active}=req.body||{};if(!uuid(req.params.id)||typeof active!=='boolean')throw fail(400,'Plan inválido');
  const r=await pool.query('UPDATE club_plans SET active=$2 WHERE id=$1',[req.params.id,active]);if(!r.rowCount)throw fail(404,'Plan inexistente');res.json({ok:true});
 });
 app.post('/api/admin/club/memberships',...admin,async(req,res)=>{
  const {clientId,planId}=req.body||{};if(!uuid(clientId)||!uuid(planId))throw fail(400,'Membresía inválida');
  const result=await tx(async db=>{
   await lockClient(db,clientId);
   const {rowCount:active}=await db.query("SELECT 1 FROM clients c JOIN profiles p ON p.id=c.profile_id AND p.active WHERE c.id=$1",[clientId]);if(!active)throw fail(409,'Cliente inactivo');
   const {rowCount:existing}=await db.query("SELECT 1 FROM club_memberships WHERE client_id=$1 AND status='active' AND ends_at>now()",[clientId]);if(existing)throw fail(409,'El cliente ya tiene una membresía vigente');
   const {rows:[p]}=await db.query('SELECT id,name,benefits,price FROM club_plans WHERE id=$1 AND active FOR SHARE',[planId]);if(!p)throw fail(404,'Plan no disponible');
   const {rows:[r]}=await db.query("INSERT INTO club_memberships(client_id,plan_id,plan_name,benefits,price,ends_at,created_by) VALUES($1,$2,$3,$4,$5,now()+interval '1 month',$6) RETURNING id,ends_at",[clientId,planId,p.name,p.benefits,p.price,req.user.id]);return r;
  });res.status(201).json(result);
 });
 app.patch('/api/admin/club/memberships/:id',...admin,async(req,res)=>{
  const id=req.params.id;if(!uuid(id)||req.body?.status!=='cancelled')throw fail(400,'Estado inválido');
  await tx(async db=>{const {rows:[m]}=await db.query('SELECT client_id FROM club_memberships WHERE id=$1',[id]);if(!m)throw fail(404,'Membresía inexistente');await lockClient(db,m.client_id);await db.query("UPDATE club_memberships SET status='cancelled' WHERE id=$1",[id]);});res.json({ok:true});
 });
}
module.exports={register};
