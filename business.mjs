import {Problem,today} from './market.mjs';
const fail=(m,s=400)=>{throw new Problem(m,s)};
const txt=(v,max,min=1)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail('Revisa los campos del perfil comercial.');return v.trim()};
const types=['Restaurante','Panadería','Tienda','Ferretería','Emprendimiento','Otros'];
const first=async(q,sql,...p)=>(await q(sql,...p))[0];
const dayMs=86400000,offset=14400000;
export function commerce(db,market){
 const q=db.query;
 return {
  async mine(user){return {profile:await first(q,'SELECT name,kind,description,city,visible,moderated,moderation_reason FROM ry_business_profiles WHERE user_id=?',user.id)||null}},
  async save(user,b){
   if(!types.includes(b.kind)||typeof b.visible!=='boolean')fail('Selecciona el tipo de negocio y si quieres mostrarlo.');
   const name=txt(b.name,80),description=txt(b.description,500,0),city=txt(b.city,80),now=Date.now();
   await db.transaction(async q=>{
    await first(q,'SELECT id FROM ry_users WHERE id=?'+db.lock,user.id);
    const old=await first(q,'SELECT name,kind,description,city,visible FROM ry_business_profiles WHERE user_id=?',user.id);
    if(!old||old.name!==name||old.kind!==b.kind||old.description!==description||old.city!==city||Boolean(old.visible)!==b.visible)await q("UPDATE ry_account_reviews SET status='revoked',decision='Datos comerciales modificados. Solicita una revisión nueva.',updated_at=? WHERE user_id=? AND status IN ('pending','approved')",now,user.id);
    await q('INSERT INTO ry_business_profiles(user_id,name,kind,description,city,visible,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name,kind=excluded.kind,description=excluded.description,city=excluded.city,visible=excluded.visible,updated_at=excluded.updated_at',user.id,name,b.kind,description,city,b.visible?1:0,now,now);
   });
   return {ok:true};
  },
  async directory(following=null){const now=Date.now();return q("SELECT b.user_id,b.name,b.kind,b.description,b.city,CASE WHEN EXISTS(SELECT 1 FROM ry_account_reviews ar WHERE ar.user_id=b.user_id AND ar.scope='business' AND ar.status='approved') THEN 1 ELSE 0 END AS reviewed,(SELECT COUNT(*) FROM ry_listings l LEFT JOIN ry_moderation m ON m.listing_id=l.id LEFT JOIN ry_listing_schedule s ON s.listing_id=l.id WHERE l.owner_id=b.user_id AND l.active=1 AND COALESCE(m.hidden,0)=0 AND (l.expires IS NULL OR l.expires>?) AND (s.starts_at IS NULL OR s.starts_at<=?) AND (l.kind='rental' OR l.stock>0)) AS available FROM ry_business_profiles b WHERE b.visible=1 AND b.moderated=0 "+(following?" AND EXISTS(SELECT 1 FROM ry_follows f WHERE f.business_id=b.user_id AND f.user_id=?)":"")+" ORDER BY b.updated_at DESC LIMIT "+(following?300:100),now,now,...(following?[following]:[]))},
  async publicProfile(id){
   const profile=await first(q,"SELECT b.user_id,b.name,b.kind,b.description,b.city,CASE WHEN EXISTS(SELECT 1 FROM ry_account_reviews ar WHERE ar.user_id=b.user_id AND ar.scope='business' AND ar.status='approved') THEN 1 ELSE 0 END AS reviewed FROM ry_business_profiles b WHERE b.user_id=? AND b.visible=1 AND b.moderated=0",id);
   if(!profile)fail('Perfil comercial no disponible.',404);
   const [listings,reputation]=await Promise.all([market.listings(id,true),market.reputation(id)]);
   return {profile,listings,reputation};
  },
  async stats(user,days){
   if(![7,30,90].includes(days))fail('Selecciona 7, 30 o 90 días.');
   const endDay=today(),endIndex=Math.floor(Date.parse(endDay)/dayMs),startIndex=endIndex-days+1,start=startIndex*dayMs+offset,end=(endIndex+1)*dayMs+offset;
   // Completed orders only; deposits and uncompleted requests are not included.
   const lifetime=await first(q,"SELECT COUNT(*) AS completed,COALESCE(SUM(o.total),0) AS amount FROM ry_orders o JOIN ry_listings l ON l.id=o.listing_id WHERE l.owner_id=? AND o.status='completed'",user.id);
   const states=await q("SELECT o.status,COUNT(*) AS count FROM ry_orders o JOIN ry_listings l ON l.id=o.listing_id WHERE l.owner_id=? AND o.status IN ('pending','accepted','picked_up','return_requested') GROUP BY o.status",user.id);
   const data=await q("SELECT CAST((o.updated_at-14400000)/86400000 AS BIGINT) AS day_index,l.kind,COUNT(*) AS count,SUM(o.total) AS amount FROM ry_orders o JOIN ry_listings l ON l.id=o.listing_id WHERE l.owner_id=? AND o.status='completed' AND o.updated_at>=? AND o.updated_at<? GROUP BY CAST((o.updated_at-14400000)/86400000 AS BIGINT),l.kind",user.id,start,end);
   const byDay=Array.from({length:days},(_,i)=>({date:new Date((startIndex+i)*dayMs).toISOString().slice(0,10),count:0,amount:0})),byKind=['rental','food','offer'].map(kind=>({kind,count:0,amount:0}));
   for(const r of data){const d=byDay[Number(r.day_index)-startIndex],k=byKind.find(k=>k.kind===r.kind);if(!d||!k)continue;d.count+=Number(r.count);d.amount+=Number(r.amount);k.count+=Number(r.count);k.amount+=Number(r.amount)}
   return {days,from:byDay[0].date,to:endDay,completed:byDay.reduce((a,b)=>a+b.count,0),amount:byDay.reduce((a,b)=>a+b.amount,0),lifetime:{amount:Number(lifetime.amount),completed:Number(lifetime.completed)},pending:Number(states.find(s=>s.status==='pending')?.count||0),inProgress:states.filter(s=>s.status!=='pending').reduce((a,s)=>a+Number(s.count),0),byDay,byKind};
  }
 };
}
