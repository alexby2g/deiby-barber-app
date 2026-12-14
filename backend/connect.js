'use strict';
const visibleSQL=String.raw`WITH me AS (SELECT id,role,marketing_opt_in FROM profiles WHERE id=$1 AND active),
notices AS (
 SELECT 'event:'||e.id AS key,'event' AS kind,e.title,e.body,e.created_at AS at
 FROM connect_events e JOIN me ON me.id=e.recipient_id WHERE e.created_at>=now()-interval '90 days'
 UNION ALL
 SELECT 'appointment:'||a.id||':'||extract(epoch FROM a.starts_at)::bigint,'reminder','Recordatorio de cita',
 'Tu cita es el '||to_char(a.starts_at AT TIME ZONE 'America/La_Paz','DD/MM/YYYY HH24:MI')||' (Bolivia).',a.starts_at-interval '24 hours'
 FROM appointments a JOIN clients c ON c.id=a.client_id JOIN me ON me.id=c.profile_id
 WHERE a.status='confirmed' AND a.starts_at>now() AND a.starts_at<=now()+interval '24 hours'
 UNION ALL
 SELECT 'membership:'||m.id,'reminder','Membresía por vencer','Tu membresía '||m.plan_name||' vence el '||to_char(m.ends_at AT TIME ZONE 'America/La_Paz','DD/MM/YYYY')||'. Consulta al administrador para renovar.',m.ends_at-interval '7 days'
 FROM club_memberships m JOIN clients c ON c.id=m.client_id JOIN me ON me.id=c.profile_id
 WHERE m.status='active' AND m.ends_at>now() AND m.ends_at<=now()+interval '7 days'
 UNION ALL
 SELECT 'campaign:'||p.id,p.kind,p.title,p.body,p.starts_at
 FROM connect_campaigns p CROSS JOIN me WHERE me.role='client' AND me.marketing_opt_in AND p.active AND p.starts_at<=now() AND p.ends_at>now()
 AND (p.audience='clients' OR EXISTS(SELECT 1 FROM club_memberships m JOIN clients c ON c.id=m.client_id WHERE c.profile_id=me.id AND m.status='active' AND m.starts_at<=now() AND m.ends_at>now()))
) `;
const inboxSQL=visibleSQL+"SELECT n.key,n.kind,n.title,n.body,n.at,(r.read_at IS NOT NULL) AS read FROM notices n LEFT JOIN connect_reads r ON r.profile_id=$1 AND r.notice_key=n.key ORDER BY n.at DESC,n.key LIMIT 100";
const unreadSQL=visibleSQL+"SELECT count(*)::int AS unread FROM notices n WHERE NOT EXISTS(SELECT 1 FROM connect_reads r WHERE r.profile_id=$1 AND r.notice_key=n.key)";
const markSQL=visibleSQL+"INSERT INTO connect_reads(profile_id,notice_key) SELECT $1,key FROM notices WHERE key=$2 ON CONFLICT DO NOTHING";
const markAllSQL=visibleSQL+"INSERT INTO connect_reads(profile_id,notice_key) SELECT $1,key FROM notices ON CONFLICT DO NOTHING";
function campaignInput(d){
 if(!d||typeof d!=='object')return null;
 const {title,body,kind,audience,days}=d;
 if(typeof title!=='string'||title.trim().length<2||title.trim().length>120||typeof body!=='string'||body.trim().length<2||body.trim().length>500||!['promotion','product','announcement'].includes(kind)||!['clients','members'].includes(audience)||!Number.isInteger(days)||days<1||days>30)return null;
 return {title:title.trim(),body:body.trim(),kind,audience,days};
}
function register(app,{pool,auth,allow,fail,uuid}){
 const signed=[auth,allow('admin','barber','client')],admin=[auth,allow('admin')],client=[auth,allow('client')];
 app.get('/api/connect',...signed,async(req,res)=>{
  const id=req.user.id;
  const [inbox,count,pref]=await Promise.all([pool.query(inboxSQL,[id]),pool.query(unreadSQL,[id]),pool.query('SELECT marketing_opt_in FROM profiles WHERE id=$1',[id])]);
  res.json({items:inbox.rows,unread:count.rows[0]?.unread||0,marketingOptIn:pref.rows[0]?.marketing_opt_in===true});
 });
 app.patch('/api/connect/read',...signed,async(req,res)=>{
  const key=req.body?.key;if(typeof key!=='string'||key.length<1||key.length>150)throw fail(400,'Aviso inválido');
  await pool.query(markSQL,[req.user.id,key]);res.json({ok:true});
 });
 app.post('/api/connect/read-all',...signed,async(req,res)=>{await pool.query(markAllSQL,[req.user.id]);res.json({ok:true});});
 app.patch('/api/connect/preferences',...client,async(req,res)=>{
  const opt=req.body?.marketingOptIn;if(typeof opt!=='boolean')throw fail(400,'Preferencia inválida');
  await pool.query('UPDATE profiles SET marketing_opt_in=$2 WHERE id=$1 AND role=$3',[req.user.id,opt,'client']);res.json({ok:true});
 });
 app.get('/api/admin/connect/campaigns',...admin,async(req,res)=>{
  const {rows}=await pool.query("SELECT id,title,body,kind,audience,starts_at,ends_at,active FROM connect_campaigns ORDER BY created_at DESC LIMIT 100");res.json(rows);
 });
 app.post('/api/admin/connect/campaigns',...admin,async(req,res)=>{
  const d=campaignInput(req.body);if(!d)throw fail(400,'Anuncio inválido: duración entre 1 y 30 días');
  const {rows:[r]}=await pool.query("INSERT INTO connect_campaigns(title,body,kind,audience,ends_at,created_by) VALUES($1,$2,$3,$4,now()+make_interval(days=>$5),$6) RETURNING id",[d.title,d.body,d.kind,d.audience,d.days,req.user.id]);res.status(201).json(r);
 });
 app.patch('/api/admin/connect/campaigns/:id/archive',...admin,async(req,res)=>{
  if(!uuid(req.params.id))throw fail(400,'Anuncio inválido');
  const r=await pool.query('UPDATE connect_campaigns SET active=false WHERE id=$1',[req.params.id]);if(!r.rowCount)throw fail(404,'Anuncio inexistente');res.json({ok:true});
 });
}
module.exports={register,campaignInput,inboxSQL,unreadSQL,markSQL,markAllSQL};
