import test from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../db.mjs';
import {marketplace,today} from '../market.mjs';
import {administration} from '../admin.mjs';
import {commerce} from '../business.mjs';
import {growthService} from '../growth.mjs';
import {makeServer} from '../server.mjs';
import {createHash} from 'node:crypto';
async function setup(t){
 const db=await openDb({url:'',filename:':memory:'});
 t.after(()=>db.close());
 const [seller,buyer,other,staff]=['seller','buyer','other','staff'].map(id=>({id,name:id,city:'Trinidad'}));
 for(const u of [seller,buyer,other,staff])await db.query('INSERT INTO ry_users VALUES(?,?,?,?,?,?)',u.id,u.name,u.id+'@example.test','x',u.city,Date.now());
 await db.query('INSERT INTO ry_admin_claim(id,token_hash,expires,claimed_by,claimed_at) VALUES(1,?,?,?,?)','test',Date.now()+100000,staff.id,Date.now());
 const market=marketplace(db),admin=administration(db),business=commerce(db,market),growth=growthService(db,market,business,admin);
 const payload={kind:'offer',title:'Herramienta en oferta',description:'Detalle',category:'Otros',city:'Trinidad',pickup:'Retiro privado',price:1500,stock:2,deposit:0};
 const publish=(extra={},owner=seller)=>market.publish(owner,{...payload,...extra});
 const profile={name:'Comercio local',kind:'Ferretería',description:'Herramientas',city:'Trinidad',visible:true};
 return {db,seller,buyer,other,staff,market,admin,business,growth,publish,profile,payload};
}
test('favoritos y seguimiento: privacidad, idempotencia, anuncios no públicos y eliminación',async t=>{
 const {seller,buyer,other,staff,market,admin,business,growth,publish,profile}=await setup(t);
 const l=await publish();
 await assert.rejects(growth.setPreference(seller,'favorite',l.id,true),/no disponible/);
 await Promise.all([growth.setPreference(buyer,'favorite',l.id,true),growth.setPreference(buyer,'favorite',l.id,true)]);
 assert.deepEqual((await growth.preferences(buyer)).favorites,[l.id]);assert.deepEqual((await growth.preferences(other)).favorites,[]);
 assert.equal((await growth.saved(buyer)).items.length,1);
 await assert.rejects(growth.setPreference(buyer,'follow',seller.id,true),/no disponible/);
 await business.save(seller,profile);
 await growth.setPreference(buyer,'follow',seller.id,true);
 assert.equal((await growth.saved(buyer)).feed[0].id,l.id);assert.equal((await growth.saved(buyer)).stores.length,1);
 await admin.moderate(staff,l.id,true,'Moderación de prueba');
 const r=await growth.saved(buyer);assert.deepEqual(r.favorites,[l.id]);assert.deepEqual(r.items,[]);assert.deepEqual(r.feed,[]);assert.ok(!JSON.stringify(r).includes('Retiro privado'));
 await admin.moderateBusiness(staff,seller.id,true,'Moderación de prueba');assert.equal((await growth.saved(buyer)).stores.length,0);
 await growth.setPreference(buyer,'favorite',l.id,false);await growth.setPreference(buyer,'follow',seller.id,false);
 assert.deepEqual(await growth.preferences(buyer),{favorites:[],follows:[]});
});
test('destacados: solicitud única, autorización administrativa, orden de catálogo, caducidad y cancelación por edición',async t=>{
 const {db,seller,buyer,staff,market,admin,growth,publish,payload}=await setup(t);
 const l=await publish();await new Promise(r=>setTimeout(r,2));const newer=await publish({title:'Publicación reciente'});assert.equal((await market.listings())[0].id,newer.id);
 await assert.rejects(growth.request(buyer,l.id,3),/Sin permiso/);
 const p=await growth.request(seller,l.id,3);await assert.rejects(growth.request(seller,l.id,7),/vigente/);
 assert.equal((await market.listings()).find(x=>x.id===l.id).featured_until,null);
 await assert.rejects(growth.decide(buyer,p.id,{action:'approve',reason:'Revisión'}),/Solo administración/);
 await growth.decide(staff,p.id,{action:'approve',reason:'Aprobado en prueba'});
 assert.equal((await market.listings())[0].id,l.id);assert.ok(Number((await market.listings())[0].featured_until)>Date.now());assert.equal((await growth.mine(seller,l.id)).history.find(x=>x.id===p.id).status,'active');
 await market.toggle(seller,l.id,false);assert.ok(!(await market.listings()).some(x=>x.id===l.id));await market.toggle(seller,l.id,true);
 await db.query('UPDATE ry_promotions SET ends_at=? WHERE id=?',Date.now()-1,p.id);assert.equal((await growth.mine(seller,l.id)).history.find(x=>x.id===p.id).status,'expired');assert.equal((await market.listings())[0].id,newer.id);
 const p2=await growth.request(seller,l.id,7);await growth.decide(staff,p2.id,{action:'approve',reason:'Aprobado en prueba'});
 await market.edit(seller,l.id,{...payload,title:'Título modificado'});
 assert.equal((await growth.mine(seller,l.id)).history.find(x=>x.id===p2.id).status,'cancelled');assert.equal((await market.listings()).find(x=>x.id===l.id).featured_until < Date.now(),true);
 const p3=await growth.request(seller,l.id,1);await admin.moderate(staff,l.id,true,'Suspender');assert.equal((await growth.mine(seller,l.id)).history.find(x=>x.id===p3.id).status,'cancelled');await assert.rejects(growth.decide(staff,p3.id,{action:'approve',reason:'No permitido'}),/no está disponible/);
});
test('destacados de comida no superan su hora de retiro; rechazo y cancelación preservan historial',async t=>{
 const {seller,staff,other,growth,publish}=await setup(t);
 const expires=Date.now()+7200000,l=await publish({kind:'food',foodSafe:true,expires,title:'Comida del día'});
 await assert.rejects(growth.request(seller,l.id,3),/plazo válido/);
 const p=await growth.request(seller,l.id,1);await growth.decide(staff,p.id,{action:'approve',reason:'Aprobado en prueba'});
 const history=(await growth.mine(seller,l.id)).history;assert.equal(Number(history[0].ends_at),expires);
 await assert.rejects(growth.cancel(other,p.id),/no encontrada/);await growth.cancel(seller,p.id);
 const p2=await growth.request(seller,l.id,1);await growth.decide(staff,p2.id,{action:'reject',reason:'No apto para destacar'});
 const final=(await growth.mine(seller,l.id)).history;assert.equal(final.find(x=>x.id===p2.id).status,'rejected');assert.equal(final.find(x=>x.id===p.id).status,'cancelled');
});
test('chat: mensajes sin leer por participante, lectura monotónica y sin acceso de terceros',async t=>{
 const {seller,buyer,other,market,publish}=await setup(t);const l=await publish(),o=await market.request(buyer,l.id,{qty:1});
 const a=await market.sendMessage(buyer,o.id,'Primer mensaje');await new Promise(r=>setTimeout(r,2));const b=await market.sendMessage(buyer,o.id,'Segundo mensaje');
 assert.equal(Number((await market.orders(seller))[0].unread_messages),2);assert.equal(Number((await market.orders(buyer))[0].unread_messages),0);
 await assert.rejects(market.readChat(other,o.id,b.id),/Sin permiso/);await market.readChat(seller,o.id,b.id);await market.readChat(seller,o.id,a.id);
 assert.equal(Number((await market.orders(seller))[0].unread_messages),0);
 await new Promise(r=>setTimeout(r,2));await market.sendMessage(buyer,o.id,'Nuevo mensaje');
 assert.equal(Number((await market.orders(seller))[0].unread_messages),1);
});
test('HTTP 0.8: preferencias protegidas, destacado solicitado y aprobado, catálogo público',async t=>{
 const {db,seller,buyer,staff,publish}=await setup(t);const l=await publish(),tokens={};
 for(const u of [seller,buyer,staff]){const raw=createHash('sha256').update('test:'+u.id).digest('hex');tokens[u.id]=raw;await db.query('INSERT INTO ry_sessions VALUES(?,?,?)',createHash('sha256').update(raw).digest('hex'),u.id,Date.now()+100000)}
 const server=await makeServer({db,secure:false});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const call=async(path,u,b)=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{method:b===undefined?'GET':'POST',headers:{...(u?{Cookie:'ry_session='+tokens[u.id]}:{}),...(b===undefined?{}:{'Content-Type':'application/json'})},body:b===undefined?undefined:JSON.stringify(b)});return {status:r.status,data:await r.json()}};
 assert.equal((await call('saved')).status,401);
 assert.equal((await call('preferences/favorite/'+l.id,buyer,{enabled:true})).status,200);
 assert.equal((await call('saved',buyer)).data.items[0].id,l.id);
 assert.equal((await call('listings/'+l.id+'/promotion',buyer)).status,404);
 const p=await call('listings/'+l.id+'/promotion',seller,{days:3});assert.equal(p.status,201);
 assert.equal((await call('admin/promotions/'+p.data.id,buyer,{action:'approve',reason:'No autorizado'})).status,403);
 assert.equal((await call('admin/promotions/'+p.data.id,staff,{action:'approve',reason:'Prueba'})).status,200);
 assert.ok(Number((await call('listings')).data[0].featured_until)>Date.now());
 assert.equal((await call('admin',staff)).data.promotions[0].quoted_fee,0);
});
