import test from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../db.mjs';
import {makeServer} from '../server.mjs';
import {resendDelivery} from '../email-verification.mjs';

async function fixture(t,{enabled=true,required=true,fail=false}={}){
 const db=await openDb({url:'',filename:':memory:'}),deliveries=[];
 let clock=Date.now();
 const server=await makeServer({db,secure:false,invite:'',emailOptions:{enabled,required,secret:'development-test-secret-only-not-for-production',now:()=>clock,deliver:async data=>{deliveries.push(data);if(fail)throw Error('temporary failure')}}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>server.close(r));db.close()});
 const base='http://127.0.0.1:'+server.address().port+'/api/';
 const call=async(path,b,cookie)=>{const r=await fetch(base+path,{method:b===undefined?'GET':'POST',headers:{...(b===undefined?{}:{'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},body:b===undefined?undefined:JSON.stringify(b)});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}};
 const register=email=>call('register',{termsAccepted:true,termsVersion:'2026-12-18-v1',name:'Prueba',email,city:'Trinidad',password:'test-password-123'});
 return {db,call,register,deliveries,advance:ms=>clock+=ms};
}
const listing={kind:'offer',title:'Producto',description:'Artículo de prueba',city:'Trinidad',category:'Otros',price:2500,pickup:'Retiro',stock:2};

test('deshabilitado: mantiene la beta y no simula confirmación',async t=>{
 const {call,register,deliveries}=await fixture(t,{enabled:false,required:false});const a=await register('beta@example.test');
 const config=(await call('config')).data;assert.equal(config.emailVerificationEnabled,false);assert.equal(config.emailVerificationRequired,false);
 assert.equal((await call('security/email',undefined,a.cookie)).data.verified,false);
 assert.equal((await call('security/email/send',{},a.cookie)).status,503);
 assert.equal((await call('security/email/confirm',{code:'12345678'},a.cookie)).status,503);
 assert.equal((await call('listings',listing,a.cookie)).status,201);assert.equal(deliveries.length,0);
});

test('código privado, usuario correcto, requisito de publicación y reactivación',async t=>{
 const {db,call,register,deliveries}=await fixture(t);const a=await register('seller@example.test'),b=await register('other@example.test');
 assert.equal(a.data.emailVerified,false);assert.equal((await call('security/email/send',{})).status,401);
 assert.equal((await call('listings',listing,a.cookie)).status,403);
 assert.equal((await call('security/email/send',{email:'victim@example.test'},a.cookie)).status,200);
 const c=deliveries[0];assert.equal(c.email,'seller@example.test');assert.match(c.code,/^[0-9]{8}$/);
 const row=(await db.query('SELECT * FROM ry_email_verification WHERE user_id=?',a.data.id))[0];assert.notEqual(row.code_hash,c.code);assert.ok(row.code_hash.length===64);
 assert.equal((await call('security/email/send',{},a.cookie)).status,429);
 assert.equal((await call('security/email/confirm',{code:c.code},b.cookie)).status,400);
 const wrong=c.code==='00000000'?'00000001':'00000000';
 assert.equal((await call('security/email/confirm',{code:wrong},a.cookie)).status,400);
 assert.equal((await db.query('SELECT attempts FROM ry_email_verification WHERE user_id=?',a.data.id))[0].attempts,1);
 assert.equal((await call('security/email/confirm',{code:c.code},a.cookie)).data.verified,true);
 assert.equal((await call('me',undefined,a.cookie)).data.emailVerified,true);
 assert.equal((await call('me',undefined,b.cookie)).data.emailVerified,false);
 assert.equal((await db.query('SELECT code_hash FROM ry_email_verification WHERE user_id=?',a.data.id))[0].code_hash,null);
 assert.equal((await call('security/email/send',{},a.cookie)).data.verified,true);assert.equal(deliveries.length,1);
 const l=await call('listings',listing,a.cookie);assert.equal(l.status,201);
 assert.equal((await call('listings/'+l.data.id+'/toggle',{active:false},a.cookie)).status,200);
 assert.equal((await call('listings/'+l.data.id+'/toggle',{active:true},a.cookie)).status,200);
 assert.equal((await call('listings/'+l.data.id+'/edit',undefined,b.cookie)).status,404);
});

test('caducidad, reenvío, límite de intentos persistido y límite diario',async t=>{
 const {db,call,register,deliveries,advance}=await fixture(t);const a=await register('limits@example.test');
 await call('security/email/send',{},a.cookie);const first=deliveries[0].code;advance(11*60000);
 assert.equal((await call('security/email/confirm',{code:first},a.cookie)).status,400);
 await call('security/email/send',{},a.cookie);const second=deliveries[1].code;
 const wrong=second==='00000000'?'00000001':'00000000';
 for(let i=0;i<5;i++)assert.equal((await call('security/email/confirm',{code:wrong},a.cookie)).status,400);
 assert.equal((await call('security/email/confirm',{code:second},a.cookie)).status,400);
 assert.equal((await db.query('SELECT attempts FROM ry_email_verification WHERE user_id=?',a.data.id))[0].attempts,5);
 for(let i=0;i<3;i++){advance(61000);assert.equal((await call('security/email/send',{},a.cookie)).status,200)}
 advance(61000);assert.equal((await call('security/email/send',{},a.cookie)).status,429);assert.equal(deliveries.length,5);
 assert.equal((await call('security/email/confirm',{code:deliveries[4].code},a.cookie)).data.verified,true);
});

test('fallo de proveedor no confirma correo, no expone código y limita reintento',async t=>{
 const {call,register,deliveries}=await fixture(t,{fail:true});const a=await register('delivery@example.test');
 const r=await call('security/email/send',{},a.cookie);assert.equal(r.status,503);assert.ok(!r.data.error.includes(deliveries[0].code));
 assert.equal((await call('security/email/send',{},a.cookie)).status,429);
 assert.equal((await call('me',undefined,a.cookie)).data.emailVerified,false);
 assert.equal((await call('listings',listing,a.cookie)).status,403);
});

test('adaptador de correo usa el remitente autorizado y el destinatario registrado, sin llamadas reales',async()=>{
 let request;const send=resendDelivery({apiKey:'test-key',from:'RindeYa <verify@example.test>',fetcher:async(url,options)=>{request={url,options};return {ok:true}}});
 await send({email:'buyer@example.test',code:'12345678',challengeId:'mock'});
 assert.equal(request.url,'https://api.resend.com/emails');assert.equal(request.options.headers.Authorization,'Bearer test-key');
 const payload=JSON.parse(request.options.body);assert.deepEqual(payload.to,['buyer@example.test']);assert.match(payload.text,/12345678/);assert.equal(payload.from,'RindeYa <verify@example.test>');
});
