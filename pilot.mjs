import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {Problem} from './market.mjs';
import {requireTerms} from './payments.mjs';
const fail=(m,s=400)=>{throw new Problem(m,s)};
const one=async(q,s,...p)=>(await q(s,...p))[0];
const digest=v=>createHash('sha256').update(v).digest('hex');
const focuses=['rental','food','offer','buyer'];
const supportStates=['new','supporting','oriented'];
const DAY=86400000;
const txt=(v,min,max)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail('Revisa el texto ingresado.');return v.trim()};
const focus=v=>{if(!focuses.includes(v))fail('Selecciona un tipo de participación.');return v};
const state=(r,now)=>r.used_at!=null?'used':r.revoked_at!=null?'revoked':Number(r.expires_at)<=now?'expired':'open';
const inviteFields='id,label,focus,created_at,expires_at,used_at,revoked_at';
const participantFields='p.user_id,p.focus,p.status,p.joined_at,p.updated_at,p.support_status,p.support_revision';
const activity=`(SELECT COUNT(*) FROM ry_listings l WHERE l.owner_id=p.user_id) AS listings,
 (SELECT COUNT(*) FROM ry_listings l LEFT JOIN ry_moderation m ON m.listing_id=l.id LEFT JOIN ry_listing_schedule s ON s.listing_id=l.id WHERE l.owner_id=p.user_id AND l.active=1 AND COALESCE(m.hidden,0)=0 AND (l.expires IS NULL OR l.expires>?) AND (s.starts_at IS NULL OR s.starts_at<=?) AND (l.kind='rental' OR l.stock>0)) AS available,
 (SELECT COUNT(*) FROM ry_orders o JOIN ry_listings l ON o.listing_id=l.id WHERE l.owner_id=p.user_id AND o.status='completed') AS sold,
 (SELECT COUNT(*) FROM ry_orders o WHERE o.buyer_id=p.user_id AND o.status='completed') AS bought,
 (SELECT COUNT(*) FROM ry_business_profiles b WHERE b.user_id=p.user_id AND b.visible=1 AND b.moderated=0) AS business,
 (SELECT r.status FROM ry_account_reviews r WHERE r.user_id=p.user_id) AS review_status`;
const counts=r=>({...r,listings:Number(r.listings),available:Number(r.available),sold:Number(r.sold),bought:Number(r.bought),business:!!Number(r.business),support_revision:Number(r.support_revision)});
export const isPilotCode=v=>typeof v==='string'&&/^ry-/i.test(v.trim());
export function pilotService(db,admin){
 const q=db.query;
 const staff=async(u,q)=>{if(!await admin.isAdmin(u.id,q))fail('Solo administración.',403)};
 const lockUser=(q,id)=>one(q,'SELECT id FROM ry_users WHERE id=?'+db.lock,id);
 return {
  // Lock, validate and consume in the same transaction as account creation and terms acceptance.
  async redeem(q,raw,userId){
   if(typeof raw!=='string'||!/^RY-[a-f0-9]{48}$/i.test(raw.trim()))fail('Invitación individual inválida, vencida o utilizada.',403);
   const normalized=raw.trim().toUpperCase();
   const row=await one(q,'SELECT id,used_at,revoked_at,expires_at FROM ry_pilot_invites WHERE token_hash=?'+db.lock,digest(normalized));
   const now=Date.now();if(!row||state(row,now)!=='open')fail('Invitación individual inválida, vencida o utilizada.',403);
   await q('UPDATE ry_pilot_invites SET used_by=?,used_at=? WHERE id=?',userId,now,row.id);
  },
  async create(u,b){return db.transaction(async q=>{
   await staff(u,q);await lockUser(q,u.id);
   const label=txt(b.label,3,80),kind=focus(b.focus),now=Date.now();
   if(b.confirmed!==true)fail('Confirma que compartirás la invitación de forma individual.');
   const open=await one(q,'SELECT COUNT(*) AS n FROM ry_pilot_invites WHERE used_by IS NULL AND revoked_at IS NULL AND expires_at>?',now);
   if(Number(open.n)>=50)fail('Hay 50 invitaciones vigentes. Revoca alguna antes de generar otra.',409);
   const code='RY-'+randomBytes(24).toString('hex').toUpperCase(),id=randomUUID(),end=now+7*DAY;
   await q('INSERT INTO ry_pilot_invites(id,token_hash,label,focus,created_by,created_at,expires_at) VALUES(?,?,?,?,?,?,?)',id,digest(code),label,kind,u.id,now,end);
   return {id,code,expiresAt:end};
  })},
  async revoke(u,id){return db.transaction(async q=>{
   await staff(u,q);
   const row=await one(q,'SELECT '+inviteFields+' FROM ry_pilot_invites WHERE id=?'+db.lock,id);
   if(!row)fail('Invitación no encontrada.',404);
   const now=Date.now();if(state(row,now)!=='open')fail('Solo se pueden revocar invitaciones vigentes sin usar.',409);
   await q('UPDATE ry_pilot_invites SET revoked_at=? WHERE id=?',now,id);return {ok:true};
  })},
  async mine(u){
   const now=Date.now(),[p,inv]=await Promise.all([
    one(q,'SELECT '+participantFields+','+activity+' FROM ry_pilot_participants p WHERE p.user_id=?',now,now,u.id),
    one(q,'SELECT focus FROM ry_pilot_invites WHERE used_by=?',u.id)
   ]);
   return {participant:p?counts(p):null,suggestedFocus:inv?.focus||null};
  },
  async join(u,b){return db.transaction(async q=>{
   await requireTerms(q,u.id);await lockUser(q,u.id);
   const kind=focus(b.focus),now=Date.now();
   if(b.confirmed!==true)fail('Confirma tu participación voluntaria.');
   const p=await one(q,'SELECT status FROM ry_pilot_participants WHERE user_id=?',u.id);
   if(p?.status==='active')fail('Ya formas parte de la prueba piloto.',409);
   await q("INSERT INTO ry_pilot_participants(user_id,focus,status,joined_at,updated_at,support_status,support_revision) VALUES(?,?,'active',?,?,'new',0) ON CONFLICT(user_id) DO UPDATE SET focus=excluded.focus,status='active',joined_at=excluded.joined_at,updated_at=excluded.updated_at,support_status='new',support_note=NULL,support_revision=ry_pilot_participants.support_revision+1",u.id,kind,now,now);
   return {ok:true};
  })},
  async withdraw(u){return db.transaction(async q=>{
   await lockUser(q,u.id);
   const p=await one(q,'SELECT status FROM ry_pilot_participants WHERE user_id=?',u.id);
   if(p?.status!=='active')fail('No tienes participación activa.',409);
   await q("UPDATE ry_pilot_participants SET status='withdrawn',updated_at=?,support_note=NULL,support_revision=support_revision+1 WHERE user_id=?",Date.now(),u.id);return {ok:true};
  })},
  async overview(u){
   await staff(u,q);const now=Date.now();
   const [invites,summary,participants,totals]=await Promise.all([
    q('SELECT '+inviteFields+' FROM ry_pilot_invites ORDER BY CASE WHEN used_at IS NULL AND revoked_at IS NULL AND expires_at>? THEN 0 ELSE 1 END,created_at DESC LIMIT 100',now),
    one(q,`SELECT COUNT(*) AS issued, SUM(CASE WHEN used_at IS NOT NULL THEN 1 ELSE 0 END) AS used, SUM(CASE WHEN revoked_at IS NOT NULL THEN 1 ELSE 0 END) AS revoked, SUM(CASE WHEN used_at IS NULL AND revoked_at IS NULL AND expires_at<=? THEN 1 ELSE 0 END) AS expired, SUM(CASE WHEN used_at IS NULL AND revoked_at IS NULL AND expires_at>? THEN 1 ELSE 0 END) AS open FROM ry_pilot_invites`,now,now),
    q('SELECT '+participantFields+',u.name,u.city,p.support_note,'+activity+" FROM ry_pilot_participants p JOIN ry_users u ON u.id=p.user_id WHERE p.status='active' ORDER BY CASE p.support_status WHEN 'new' THEN 0 WHEN 'supporting' THEN 1 ELSE 2 END,p.joined_at DESC LIMIT 150",now,now),
    one(q,`SELECT SUM(CASE WHEN p.status='active' THEN 1 ELSE 0 END) AS active,
     SUM(CASE WHEN p.status='withdrawn' THEN 1 ELSE 0 END) AS withdrawn,
     SUM(CASE WHEN p.status='active' AND p.support_status='new' THEN 1 ELSE 0 END) AS awaiting,
     SUM(CASE WHEN p.status='active' AND EXISTS(SELECT 1 FROM ry_listings l WHERE l.owner_id=p.user_id) THEN 1 ELSE 0 END) AS published,
     SUM(CASE WHEN p.status='active' AND EXISTS(SELECT 1 FROM ry_orders o JOIN ry_listings l ON l.id=o.listing_id WHERE o.status='completed' AND (o.buyer_id=p.user_id OR l.owner_id=p.user_id)) THEN 1 ELSE 0 END) AS completed
     FROM ry_pilot_participants p`)
   ]);
   const numeric=x=>Object.fromEntries(Object.entries(x).map(([k,v])=>[k,Number(v||0)]));
   return {invites:invites.map(r=>({...r,status:state(r,now)})),invitationTotals:numeric(summary),participants:participants.map(counts),participantTotals:numeric(totals),generatedAt:now};
  },
  async followup(u,id,b){return db.transaction(async q=>{
   await staff(u,q);await lockUser(q,id);
   const p=await one(q,'SELECT status,support_revision FROM ry_pilot_participants WHERE user_id=?',id);
   if(p?.status!=='active')fail('La participación no está activa.',409);
   if(!supportStates.includes(b.status)||!Number.isSafeInteger(b.revision)||b.revision<0)fail('Selecciona un estado válido.');
   if(Number(p.support_revision)!==b.revision)fail('El seguimiento cambió. Actualiza antes de guardar.',409);
   const note=txt(b.note,5,300),now=Date.now();
   await q('UPDATE ry_pilot_participants SET support_status=?,support_note=?,support_revision=support_revision+1,updated_at=? WHERE user_id=?',b.status,note,now,id);
   return {ok:true};
  })}
 };
}
