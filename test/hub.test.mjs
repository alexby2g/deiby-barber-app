import test from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../db.mjs';
import {makeServer} from '../server.mjs';
import {TERMS_VERSION} from '../payments.mjs';
import {HUB_PILOT_VERSION} from '../hub.mjs';
async function fixture(t){
 const db=await openDb({url:'',filename:':memory:'}),srv=await makeServer({db,secure:false,invite:''});await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>srv.close(r));db.close()});
 const root='http://127.0.0.1:'+srv.address().port+'/api/';
 const call=async(path,b,cookie)=>{const r=await fetch(root+path,{method:b===undefined?'GET':'POST',headers:{...(b===undefined?{}:{'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},body:b===undefined?undefined:JSON.stringify(b)});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}};
 const reg=async name=>call('register',{name,city:'Trinidad',email:name+'@example.test',password:'password-test-123',termsAccepted:true,termsVersion:TERMS_VERSION});
 const [seller,other,staff]=await Promise.all(['seller','other','staff'].map(reg));await db.query('INSERT INTO ry_admin_claim(id,token_hash,expires,claimed_by,claimed_at) VALUES(1,?,?,?,?)','test',Date.now()+100000,staff.data.id,Date.now());
 const proposal={mode:'consignment',category:'tools',title:'Taladro usado de prueba',description:'Equipo de demostración, no debe entregarse.',city:'Trinidad',qty:2,indicativePrice:30000,confirmed:true,pilotVersion:HUB_PILOT_VERSION};
 return {db,call,seller,other,staff,proposal};
}
test('preapertura: propuestas privadas, consentimiento y evaluación administrativa sin crear pedidos, cobros ni recepción',async t=>{
 const {db,call,seller,other,staff,proposal}=await fixture(t);
 assert.equal((await call('my-hub')).status,401);
 assert.equal((await call('my-hub',{...proposal,confirmed:false},seller.cookie)).status,400);
 assert.equal((await call('my-hub',{...proposal,pilotVersion:'otro'},seller.cookie)).status,400);
 await db.query('DELETE FROM ry_terms_acceptances WHERE user_id=?',seller.data.id);
 assert.equal((await call('my-hub',proposal,seller.cookie)).status,428);
 await call('terms/accept',{termsAccepted:true,termsVersion:TERMS_VERSION},seller.cookie);
 const p=await call('my-hub',proposal,seller.cookie);assert.equal(p.status,201);assert.equal(p.data.phase,'preopening');
 assert.equal((await call('my-hub',undefined,other.cookie)).data.requests.length,0);
 assert.equal((await call('admin/hub/'+p.data.id,{status:'viable',reason:'Propuesta de prueba'},other.cookie)).status,403);
 assert.equal((await call('hub/'+p.data.id+'/withdraw',{},other.cookie)).status,404);
 assert.equal((await call('admin/hub/'+p.data.id,{status:'viable',reason:'Interés preliminar, sin recepción.'},staff.cookie)).status,200);
 const mine=(await call('my-hub',undefined,seller.cookie)).data.requests[0];assert.equal(mine.status,'viable');assert.match(mine.reason,/sin recepción/);
 const queue=(await call('admin',undefined,staff.cookie)).data.hub;assert.equal(queue.proposals.length,1);assert.equal(queue.counts[0].mode,'consignment');
 assert.equal((await call('admin/hub/'+p.data.id,{status:'not_now',reason:'Duplicada'},staff.cookie)).status,409);
 assert.equal((await call('hub/'+p.data.id+'/withdraw',{},seller.cookie)).status,200);
 assert.equal((await call('my-hub',undefined,seller.cookie)).data.requests[0].status,'withdrawn');
 for(const table of ['ry_listings','ry_orders','ry_order_payments'])assert.equal(Number((await db.query('SELECT COUNT(*) AS n FROM '+table))[0].n),0);
});
test('donación separada y sin precio; alimentos solo no perecederos en empaque cerrado',async t=>{
 const {call,seller,proposal}=await fixture(t);
 const donation={...proposal,mode:'donation',category:'packaged_food'};
 assert.equal((await call('my-hub',donation,seller.cookie)).status,400);
 assert.equal((await call('my-hub',{...donation,sealedFood:true},seller.cookie)).status,400);
 assert.equal((await call('my-hub',{...donation,indicativePrice:null,sealedFood:true},seller.cookie)).status,201);
 assert.equal((await call('my-hub',{...donation,mode:'rental',sealedFood:true},seller.cookie)).status,400);
 const list=(await call('my-hub',undefined,seller.cookie)).data.requests;assert.equal(list.length,1);assert.equal(list[0].indicative_price,null);assert.equal(list[0].mode,'donation');
});
test('vincular publicación propia no la mueve ni la altera, evita duplicados y otras cuentas',async t=>{
 const {call,seller,other,proposal}=await fixture(t);
 const p=await call('listings',{kind:'offer',title:'Taladro de prueba',description:'Simulación',category:'Herramientas',city:'Trinidad',stock:2,price:30000,pickup:'Privado'},seller.cookie);
 const b={...proposal,listingId:p.data.id};
 assert.equal((await call('my-hub',b,other.cookie)).status,404);
 assert.equal((await call('my-hub',{...b,mode:'rental'},seller.cookie)).status,400);
 assert.equal((await call('my-hub',b,seller.cookie)).status,201);
 assert.equal((await call('my-hub',b,seller.cookie)).status,409);
 const l=(await call('listings')).data[0];assert.equal(l.id,p.data.id);assert.equal(Number(l.stock),2);assert.equal(Number(l.price),30000);
 const f=await call('listings',{kind:'food',title:'Comida del día de prueba',description:'Simulación',category:'Restaurante',city:'Trinidad',stock:2,price:500,pickup:'Privado',foodSafe:true,expires:Date.now()+3600000},seller.cookie);
 assert.equal((await call('my-hub',{...proposal,listingId:f.data.id,mode:'donation',indicativePrice:null},seller.cookie)).status,400);
});
