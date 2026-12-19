import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createECDH} from 'node:crypto';
import {generateVAPIDKeys,generateRequestDetails} from 'web-push';
import {openDb} from '../db.mjs';
import {makeServer} from '../server.mjs';
import {subscription} from '../push.mjs';
async function fixture(t,options={}){const db=await openDb({url:'',filename:':memory:'});const server=await makeServer({db,secure:false,invite:'beta-test',...options});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>server.close(r));db.close()});const url='http://127.0.0.1:'+server.address().port+'/api/';
 const call=async(path,b,cookie)=>{const r=await fetch(url+path,{method:b===undefined?'GET':'POST',headers:{...(b===undefined?{}:{'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},body:b===undefined?undefined:JSON.stringify(b)});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}};
 const register=email=>call('register',{termsAccepted:true,termsVersion:'2026-12-18-v1',name:'Prueba',email,city:'Trinidad',password:'password-test-1',invite:'beta-test'});return {db,call,register}}
const pwd='password-test-1';
test('recuperación: código hash, reemplazo, un solo uso y revocación de todas las sesiones',async t=>{const {db,call,register}=await fixture(t);const email='recovery@example.test';const a=await register(email),b=await call('login',{email,password:pwd});assert.equal(a.status,201);assert.equal(b.status,200);
 assert.equal((await call('security/recovery',{current:'incorrect-password'},a.cookie)).status,401);
 const code1=(await call('security/recovery',{current:pwd},a.cookie)).data.code;const code2=(await call('security/recovery',{current:pwd},a.cookie)).data.code;assert.match(code1,/^[a-f0-9]{32}$/);assert.notEqual(code1,code2);assert.notEqual((await db.query('SELECT token_hash FROM ry_recovery_codes'))[0].token_hash,code2);
 assert.equal((await call('recover',{email,code:code1,password:'password-test-2'})).status,401);
 assert.equal((await call('recover',{email,code:code2.match(/.{1,4}/g).join('-'),password:'password-test-2'})).status,200);
 assert.equal((await call('me',undefined,a.cookie)).data,null);assert.equal((await call('me',undefined,b.cookie)).data,null);
 assert.equal((await call('recover',{email,code:code2,password:'password-test-3'})).status,401);assert.equal((await call('login',{email,password:pwd})).status,401);assert.equal((await call('login',{email,password:'password-test-2'})).status,200);
});
test('cambio de contraseña exige contraseña actual y revoca código anterior',async t=>{const {call,register}=await fixture(t);const email='change@example.test',a=await register(email);const code=(await call('security/recovery',{current:pwd},a.cookie)).data.code;assert.equal((await call('security/password',{current:'incorrect-password',password:'password-test-2'},a.cookie)).status,401);assert.equal((await call('security/password',{current:pwd,password:pwd},a.cookie)).status,400);assert.equal((await call('security/password',{current:pwd,password:'password-test-2'},a.cookie)).status,200);assert.equal((await call('me',undefined,a.cookie)).data,null);assert.equal((await call('recover',{email,code,password:'password-test-3'})).status,401);assert.equal((await call('login',{email,password:'password-test-2'})).status,200)});
function sub(endpoint='https://fcm.googleapis.com/fcm/send/test-sub'){const e=createECDH('prime256v1');e.generateKeys();return {endpoint,keys:{p256dh:e.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}}}
test('push valida proveedor y claves, cifrado web push funciona sin enviar tráfico',()=>{for(const endpoint of ['http://fcm.googleapis.com/foo','https://127.0.0.1/foo','https://fcm.googleapis.com.evil.test/','https://fcm.googleapis.com:8443/test','https://a:b@fcm.googleapis.com/path'])assert.throws(()=>subscription(sub(endpoint)),/inválida/);assert.throws(()=>subscription({endpoint:'https://fcm.googleapis.com/test',keys:{p256dh:'bad',auth:'bad'}}),/inválida/);const keys=generateVAPIDKeys();const r=generateRequestDetails(sub(),'actividad',{vapidDetails:{subject:'https://rindeya-beta.onrender.com',...keys},TTL:300});assert.ok(r.headers.Authorization);assert.ok(r.body.length>20)});
test('push: solo destinatario, mensaje genérico y logout elimina suscripción',async t=>{const deliveries=[];const keys=generateVAPIDKeys();const {call,register,db}=await fixture(t,{pushOptions:{...keys,deliver:async(s,p)=>deliveries.push({s,p})}});const a=await register('seller@example.test'),b=await register('buyer@example.test');assert.equal((await call('config')).data.pushPublicKey,keys.publicKey);assert.equal((await call('push/enable',sub(),undefined)).status,401);const sellerSub=sub();assert.equal((await call('push/enable',sellerSub,a.cookie)).status,200);assert.equal((await call('push',undefined,a.cookie)).data.enabled,true);assert.equal((await call('push/enable',sub('https://fcm.googleapis.com/fcm/send/buyer'),b.cookie)).status,200);
 const l=await call('listings',{kind:'offer',title:'Privado',description:'Artículo',city:'Trinidad',category:'Otros',price:2500,stock:2,pickup:'Retiro'},a.cookie);const o=await call('listings/'+l.data.id+'/request',{qty:1},b.cookie);assert.equal(o.status,201);assert.equal(o.data.recipient,undefined);await new Promise(r=>setTimeout(r,30));assert.equal(deliveries.length,1);assert.equal(deliveries[0].s.endpoint,sellerSub.endpoint);assert.ok(!deliveries[0].p.includes('Privado'));await call('logout',{},a.cookie);assert.equal((await db.query('SELECT endpoint FROM ry_push_subscriptions WHERE endpoint=?',sellerSub.endpoint)).length,0);
});

test('registro: confirmación incorrecta no crea cuenta ni sesión',async t=>{
 const {db,call}=await fixture(t);
 const base={name:'Prueba',city:'Trinidad',email:'CONFIRM@example.test',password:pwd,invite:'beta-test',termsAccepted:true,termsVersion:'2026-12-18-v1'};
 const mismatch=await call('register',{...base,confirm:'different-password'});
 assert.equal(mismatch.status,400);assert.equal(mismatch.cookie,undefined);
 assert.equal((await db.query('SELECT id FROM ry_users')).length,0);
 const success=await call('register',{...base,confirm:pwd});assert.equal(success.status,201);
 assert.equal(success.data.email,'confirm@example.test');assert.equal(success.data.password,undefined);
 assert.equal((await call('me',undefined,success.cookie)).data.id,success.data.id);
});

test('cerrar otras sesiones: autenticación, contraseña, privacidad y revocación selectiva',async t=>{
 const {db,call,register}=await fixture(t);
 const email='seller-sessions@example.test',a=await register(email),b=await call('login',{email,password:pwd}),other=await register('buyer-sessions@example.test');
 assert.equal((await call('security/sessions')).status,401);
 assert.equal((await call('security/sessions',undefined,a.cookie)).data.otherSessions,1);
 assert.equal((await call('security/sessions',undefined,other.cookie)).data.otherSessions,0);
 assert.equal((await call('security/sessions',{current:'incorrect-password'},a.cookie)).status,401);
 assert.equal((await call('me',undefined,b.cookie)).data.id,a.data.id);
 const result=await call('security/sessions',{current:pwd,userId:other.data.id},a.cookie);assert.equal(result.status,200);assert.equal(result.data.otherSessions,0);
 assert.equal((await call('me',undefined,b.cookie)).data,null);
 assert.equal((await call('me',undefined,a.cookie)).data.id,a.data.id);
 assert.equal((await call('me',undefined,other.cookie)).data.id,other.data.id);
 assert.equal((await db.query('SELECT token FROM ry_sessions WHERE user_id=?',a.data.id)).length,1);
});

test('publicaciones: acceso público de lectura, propiedad de la sesión y retiro privado',async t=>{
 const {call,register}=await fixture(t);
 const owner=await register('publisher@example.test'),visitor=await register('visitor@example.test');
 const payload={kind:'rental',title:'Taladro',description:'Equipo de prueba',city:'Trinidad',category:'Herramientas',price:2500,pickup:'Retiro privado',owner_id:visitor.data.id};
 assert.equal((await call('listings',payload)).status,401);
 const published=await call('listings',payload,owner.cookie);assert.equal(published.status,201);
 const listing=(await call('listings')).data.find(l=>l.id===published.data.id);
 assert.equal(listing.owner_id,owner.data.id);
 assert.equal(listing.pickup,undefined);assert.equal(listing.email,undefined);
 assert.equal((await call('listings/'+listing.id+'/edit',undefined,visitor.cookie)).status,404);
 assert.equal((await call('listings/'+listing.id+'/edit',undefined,owner.cookie)).data.pickup,'Retiro privado');
});
