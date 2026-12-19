import {randomInt,randomUUID,createHmac,timingSafeEqual} from 'node:crypto';
import {Problem} from './market.mjs';

const minute=60000, lifetime=10*minute, daily=24*60*minute;
const problem=(message,status=400)=>new Problem(message,status);
const valid=(row,u)=>!!row?.verified_at&&row.email===u.email;

export function resendDelivery({apiKey,from,fetcher=fetch}){
 return async({email,code,challengeId})=>{
  const result=await fetcher('https://api.resend.com/emails',{
   method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':'rindeya-email-'+challengeId},
   signal:AbortSignal.timeout(12000),
   body:JSON.stringify({from,to:[email],subject:'Confirma tu correo en RindeYa',
    text:'Tu código de verificación de RindeYa es: '+code+'\nVálido durante 10 minutos. No lo compartas con nadie. Si no solicitaste verificar tu correo, ignora este mensaje.'})
  });
  if(!result.ok)throw new Error('Email provider rejected request');
 };
}

export async function emailVerification(db,options={}){
 const enabled=options.enabled??process.env.EMAIL_VERIFICATION_ENABLED==='true';
 const required=options.required??process.env.EMAIL_VERIFICATION_REQUIRED==='true';
 const secret=options.secret??process.env.EMAIL_VERIFICATION_SECRET;
 const apiKey=process.env.RESEND_API_KEY,from=process.env.EMAIL_FROM;
 if(required&&!enabled)throw new Error('Email verification requirement needs enabled delivery.');
 if(enabled&&(!secret||secret.length<32||(!options.deliver&&(!apiKey||!from))))throw new Error('Email verification configuration is incomplete.');
 if(enabled)await db.query('SELECT 1 FROM ry_email_verification LIMIT 1');
 const deliver=options.deliver??resendDelivery({apiKey,from}),now=options.now??Date.now;
 const digest=(u,id,code)=>createHmac('sha256',secret).update(JSON.stringify([u.id,u.email,id,code])).digest('hex');
 const row=async(q,u)=>(await q('SELECT * FROM ry_email_verification WHERE user_id=?',u.id))[0];
 const lockedUser=async(q,u,token)=>{
  const current=(await q('SELECT id,email FROM ry_users WHERE id=?'+db.lock,u.id))[0];
  const session=(await q('SELECT token FROM ry_sessions WHERE token=? AND user_id=? AND expires>?',token,u.id,now()))[0];
  if(!current||!session)throw problem('La sesión ha vencido. Ingresa de nuevo.',401);
  return current;
 };
 const ensureEnabled=()=>{if(!enabled)throw problem('La verificación por correo todavía no está disponible.',503)};
 const verified=async u=>enabled&&valid(await row(db.query,u),u);
 return {
  enabled,required,verified,
  async require(u){if(required&&!await verified(u))throw problem('Verifica tu correo desde Mi cuenta antes de publicar.',403)},
  async status(u){if(!enabled)return {enabled:false,verified:false,required:false};const r=await row(db.query,u);const time=now(),same=r?.email===u.email;return {enabled:true,required,verified:valid(r,u),codePending:!!(same&&r.code_hash&&Number(r.expires_at)>time&&Number(r.attempts)<5),retryAfterSeconds:same&&r.sent_at?Math.max(0,Math.ceil((Number(r.sent_at)+minute-time)/1000)):0}},
  async send(user,token){
   ensureEnabled();
   const challenge=await db.transaction(async q=>{
    const u=await lockedUser(q,user,token),r=await row(q,u),time=now();
    if(valid(r,u))return null;
    if(r&&time-Number(r.sent_at)<minute)throw problem('Espera un minuto antes de pedir otro código.',429);
    const windowAt=r&&time-Number(r.window_at)<daily?Number(r.window_at):time;
    const count=r&&windowAt===Number(r.window_at)?Number(r.send_count)+1:1;
    if(count>5)throw problem('Alcanzaste el límite de códigos. Intenta mañana.',429);
    const code=String(randomInt(0,100000000)).padStart(8,'0'),id=randomUUID();
    await q('INSERT INTO ry_email_verification(user_id,email,challenge_id,code_hash,expires_at,sent_at,attempts,window_at,send_count,verified_at) VALUES(?,?,?,?,?,?,0,?,?,NULL) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,challenge_id=excluded.challenge_id,code_hash=excluded.code_hash,expires_at=excluded.expires_at,sent_at=excluded.sent_at,attempts=0,window_at=excluded.window_at,send_count=excluded.send_count,verified_at=NULL',u.id,u.email,id,digest(u,id,code),time+lifetime,time,windowAt,count);
    return {email:u.email,code,challengeId:id};
   });
   if(!challenge)return {verified:true};
   try{await deliver(challenge)}catch{throw problem('No se pudo confirmar el envío del correo. Espera un minuto y vuelve a intentar.',503)}
   return {verified:false,sent:true,expiresInSeconds:lifetime/1000,retryAfterSeconds:60};
  },
  async confirm(user,token,code){
   ensureEnabled();
   if(typeof code!=='string'||!/^\d{8}$/.test(code.trim()))throw problem('Introduce el código de ocho dígitos.');
   const result=await db.transaction(async q=>{
    const u=await lockedUser(q,user,token),r=await row(q,u),time=now();
    if(valid(r,u))return {verified:true};
    if(!r||r.email!==u.email||!r.code_hash||Number(r.expires_at)<=time||Number(r.attempts)>=5)return {error:'Código vencido o agotado. Solicita uno nuevo.'};
    const match=timingSafeEqual(Buffer.from(r.code_hash,'hex'),Buffer.from(digest(u,r.challenge_id,code.trim()),'hex'));
    if(!match){
     const attempts=Number(r.attempts)+1;
     await q('UPDATE ry_email_verification SET attempts=?,code_hash=? WHERE user_id=?',attempts,attempts===5?null:r.code_hash,u.id);
     return {error:attempts===5?'Se agotaron los intentos. Solicita otro código.':'Código incorrecto. Revisa tu correo.'};
    }
    await q('UPDATE ry_email_verification SET verified_at=?,code_hash=NULL WHERE user_id=?',time,u.id);
    return {verified:true};
   });
   if(result.error)throw problem(result.error);
   return result;
  }
 };
}
