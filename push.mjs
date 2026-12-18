import * as webpush from 'web-push';
import {Problem} from './market.mjs';
const validKey=(v,length)=>typeof v==='string'&&/^[A-Za-z0-9_-]+$/.test(v)&&Buffer.from(v,'base64url').length===length;
// Accept only known browser-operated push services, not arbitrary URLs.
const hosts=['fcm.googleapis.com','push.services.mozilla.com','push.apple.com','notify.windows.com','wns.windows.com','push.microsoft.com'];
export function subscription(b){
 let url;try{url=new URL(b.endpoint)}catch{throw new Problem('Suscripción inválida.')}
 if(typeof b.endpoint!=='string'||b.endpoint.length>2048||url.protocol!=='https:'||url.port||url.username||url.password||url.hash||!hosts.some(h=>url.hostname===h||url.hostname.endsWith('.'+h))||!validKey(b.keys?.p256dh,65)||Buffer.from(b.keys.p256dh,'base64url')[0]!==4||!validKey(b.keys?.auth,16))throw new Problem('Suscripción de navegador inválida o no compatible.');
 return {endpoint:url.href,p256dh:b.keys.p256dh,auth:b.keys.auth};
}
export function pushService(db,{publicKey=process.env.VAPID_PUBLIC_KEY,privateKey=process.env.VAPID_PRIVATE_KEY,deliver=webpush.sendNotification.bind(webpush)}={}){
 const enabled=!!(publicKey&&privateKey);
 return {publicKey:enabled?publicKey:null,async enable(token,b){
  if(!enabled)throw new Problem('Las notificaciones push todavía no están disponibles.',503);
  const s=subscription(b);await db.transaction(async q=>{
   // One subscription per session; subscriptions disappear on session revocation.
   await q('DELETE FROM ry_push_subscriptions WHERE session_token=?',token);
   await q('INSERT INTO ry_push_subscriptions(endpoint,session_token,p256dh,auth,created_at) VALUES(?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET session_token=excluded.session_token,p256dh=excluded.p256dh,auth=excluded.auth,created_at=excluded.created_at',s.endpoint,token,s.p256dh,s.auth,Date.now());
  });return {ok:true};
 },async disable(token){await db.query('DELETE FROM ry_push_subscriptions WHERE session_token=?',token);return {ok:true}},
 async status(token){return {enabled:!!(await db.query('SELECT endpoint FROM ry_push_subscriptions WHERE session_token=?',token))[0]}},
 async send(userId){if(!enabled||!userId)return;const rows=await db.query('SELECT p.endpoint,p.p256dh,p.auth,p.session_token FROM ry_push_subscriptions p JOIN ry_sessions s ON s.token=p.session_token WHERE s.user_id=? AND s.expires>? ORDER BY p.created_at DESC LIMIT 10',userId,Date.now());
  await Promise.allSettled(rows.map(async p=>{try{const s=subscription({endpoint:p.endpoint,keys:{p256dh:p.p256dh,auth:p.auth}});await deliver({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth}},JSON.stringify({title:'RindeYa',body:'Tienes actividad nueva. Abre RindeYa para revisarla.'}),{TTL:300,timeout:5000,vapidDetails:{subject:'https://rindeya-beta.onrender.com',publicKey,privateKey}})}catch(e){if([404,410].includes(e.statusCode))await db.query('DELETE FROM ry_push_subscriptions WHERE endpoint=? AND session_token=?',p.endpoint,p.session_token);else console.warn('No se pudo entregar una notificación push.')}}));
 }
 };
}
