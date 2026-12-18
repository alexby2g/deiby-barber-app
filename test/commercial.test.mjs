import test from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../db.mjs';
import {marketplace} from '../market.mjs';
import {administration} from '../admin.mjs';
import {commerce} from '../business.mjs';
import {growthService} from '../growth.mjs';
import {commercialService} from '../commercial.mjs';
import {makeServer} from '../server.mjs';
import {createHash} from 'node:crypto';
async function setup(t){
 const db=await openDb({url:'',filename:':memory:'});t.after(()=>db.close());
 const [seller,buyer,other,staff]=['seller','buyer','other','staff'].map(id=>({id,name:id,city:'Trinidad'}));
 for(const u of [seller,buyer,other,staff])await db.query('INSERT INTO ry_users VALUES(?,?,?,?,?,?)',u.id,u.name,u.id+'@example.test','x',u.city,Date.now());
 await db.query('INSERT INTO ry_admin_claim(id,token_hash,expires,claimed_by,claimed_at) VALUES(1,?,?,?,?)','test',Date.now()+100000,staff.id,Date.now());
 const market=marketplace(db),admin=administration(db),business=commerce(db,market),commercial=commercialService(db,admin),growth=growthService(db,market,business,admin);
 const profile={name:'Comercio local',kind:'Ferretería',description:'Herramientas',city:'Trinidad',visible:true};
 const publish=(user=seller,title='Producto')=>market.publish(user,{kind:'offer',title,description:'Detalle',category:'Otros',city:'Trinidad',pickup:'Retiro privado',price:1500,stock:2,deposit:0});
 const complete=async(owner,customer,l)=>{const o=await market.request(customer,l.id,{qty:1});await market.action(owner,o.id,'accept');const order=(await market.orders(customer)).find(x=>x.id===o.id);await market.action(owner,o.id,'pickup',order.code);return o};
 return {db,seller,buyer,other,staff,market,admin,business,commercial,growth,profile,publish,complete};
}
test('Negocio Plus: consentimiento, perfil público, autorización administrativa, periodo y una prueba por cuenta',async t=>{
 const {db,seller,buyer,staff,business,commercial,profile}=await setup(t);
 await assert.rejects(commercial.request(seller,{confirmed:true}),/perfil comercial/);
 await business.save(seller,profile);
 await assert.rejects(commercial.request(seller,{confirmed:false}),/Confirma/);
 const r=await Promise.allSettled([commercial.request(seller,{confirmed:true}),commercial.request(seller,{confirmed:true})]);
 assert.equal(r.filter(x=>x.status==='fulfilled').length,1);
 const id=r.find(x=>x.status==='fulfilled').value.id;
 assert.equal((await commercial.mine(seller)).plus,false);
 await assert.rejects(commercial.decide(buyer,id,{action:'approve',reason:'No permitido'}),/Solo administración/);
 await assert.rejects(commercial.cancel(buyer,id),/no encontrada/);
 await commercial.decide(staff,id,{action:'approve',reason:'Prueba aprobada'});
 let p=await commercial.mine(seller);assert.equal(p.plus,true);assert.equal(Number(p.history[0].ends_at)-Number(p.history[0].starts_at),30*86400000);
 await business.save(seller,{...profile,visible:false});assert.equal((await commercial.mine(seller)).plus,false);await assert.rejects(commercial.advanced(seller,30),/prueba Negocio Plus/);
 await business.save(seller,profile);assert.equal((await commercial.mine(seller)).plus,true);
 await db.query('UPDATE ry_memberships SET ends_at=? WHERE id=?',Date.now()-1,id);
 p=await commercial.mine(seller);assert.equal(p.plus,false);assert.equal(p.history[0].status,'expired');assert.equal(p.eligible,false);
 await assert.rejects(commercial.request(seller,{confirmed:true}),/usaste la prueba/);
});
test('tarifas de referencia: solo administrador, pausa nuevas pruebas, no activa cobros o limita anuncios gratuitos',async t=>{
 const {seller,buyer,staff,business,commercial,growth,publish,profile}=await setup(t);
 const config={pilotEnabled:false,day1:100,day3:500,day7:1000,plus:4900};
 await assert.rejects(commercial.config(buyer,config),/Solo administración/);
 await assert.rejects(commercial.config(staff,{...config,plus:-1}),/tarifas/);
 await business.save(seller,profile);const pending=await commercial.request(seller,{confirmed:true});
 await commercial.config(staff,config);
 await business.save(buyer,{...profile,name:'Otro negocio'});
 await assert.rejects(commercial.request(buyer,{confirmed:true}),/pausadas/);
 await commercial.decide(staff,pending.id,{action:'approve',reason:'Existente'});
 assert.equal((await commercial.mine(seller)).plus,true);
 const l=await publish();assert.equal((await growth.mine(seller,l.id)).plans.find(x=>x.days===3).fee,0);
 const p=await growth.request(seller,l.id,3);await growth.decide(staff,p.id,{action:'approve',reason:'Beta gratuita'});
 const {commercial:c}=await commercial.queue(staff);assert.equal(c.config.ref_plus,4900);assert.equal(c.paymentProcessing,false);assert.equal(c.stats.active,1);assert.equal(c.stats.promotions30['3'],1);
});
test('rechazo y cambio de perfil, cancelación de prueba sin posibilidad de repetir',async t=>{
 const {seller,staff,business,commercial,profile}=await setup(t);await business.save(seller,profile);
 const a=await commercial.request(seller,{confirmed:true});await business.save(seller,{...profile,name:'Nuevo negocio'});
 await assert.rejects(commercial.decide(staff,a.id,{action:'approve',reason:'Nombre cambió'}),/cambió su nombre/);
 await commercial.decide(staff,a.id,{action:'reject',reason:'Revisar datos'});
 const b=await commercial.request(seller,{confirmed:true});await commercial.decide(staff,b.id,{action:'approve',reason:'Aprobado'});
 await commercial.cancel(seller,b.id);assert.equal((await commercial.mine(seller)).plus,false);await assert.rejects(commercial.request(seller,{confirmed:true}),/usaste la prueba/);
});
test('estadísticas avanzadas: solo comercio titular, periodo y operaciones completadas, no incluye datos privados',async t=>{
 const {seller,buyer,other,staff,business,commercial,profile,publish,complete,market}=await setup(t);
 await business.save(seller,profile);await assert.rejects(commercial.advanced(seller,30),/prueba Negocio Plus/);
 const p=await commercial.request(seller,{confirmed:true});await commercial.decide(staff,p.id,{action:'approve',reason:'Aprobado'});
 const l=await publish(seller,'Primera publicación'),l2=await publish(seller,'Pendiente'),l3=await publish(other,'Otra cuenta');
 await complete(seller,buyer,l);await market.request(buyer,l2.id,{qty:1});await complete(other,buyer,l3);
 const r=await commercial.advanced(seller,30);assert.equal(r.products.length,1);assert.equal(r.products[0].id,l.id);assert.equal(r.completed,1);assert.equal(r.amount,1500);assert.ok(!JSON.stringify(r).includes('Retiro privado'));assert.ok(!JSON.stringify(r).includes('Otra cuenta'));
 assert.equal((await business.stats(seller,30)).amount,r.amount);
 await assert.rejects(commercial.advanced(staff,30),/prueba Negocio Plus/);
 await assert.rejects(commercial.advanced(seller,31),/Selecciona/);
});
test('HTTP: planes, administración y exportación protegidos, precios comerciales no públicos',async t=>{
 const {db,seller,buyer,staff,business,profile}=await setup(t);await business.save(seller,profile);const tokens={};
 for(const u of [seller,buyer,staff]){const raw=createHash('sha256').update('test:'+u.id).digest('hex');tokens[u.id]=raw;await db.query('INSERT INTO ry_sessions VALUES(?,?,?)',createHash('sha256').update(raw).digest('hex'),u.id,Date.now()+100000)}
 const server=await makeServer({db,secure:false});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const call=async(path,u,b)=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{method:b===undefined?'GET':'POST',headers:{...(u?{Cookie:'ry_session='+tokens[u.id]}:{}),...(b===undefined?{}:{'Content-Type':'application/json'})},body:b===undefined?undefined:JSON.stringify(b)});return {status:r.status,data:await r.json()}};
 assert.equal((await call('my-plan')).status,401);assert.equal((await call('advanced-stats',buyer)).status,403);
 const a=await call('my-plan',seller,{confirmed:true});assert.equal(a.status,201);
 assert.equal((await call('admin/memberships/'+a.data.id,buyer,{action:'approve',reason:'No autorizado'})).status,403);
 assert.equal((await call('admin/memberships/'+a.data.id,staff,{action:'approve',reason:'Autorizado'})).status,200);
 assert.equal((await call('advanced-stats?days=30',seller)).status,200);assert.equal((await call('my-plan',seller)).data.plus,true);
 assert.equal((await call('my-plan',seller)).data.ref_plus,undefined);
 assert.equal((await call('admin',staff)).data.commercial.paymentProcessing,false);
});
