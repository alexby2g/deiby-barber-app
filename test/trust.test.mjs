import test from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../db.mjs';
import {marketplace,today} from '../market.mjs';
import {administration} from '../admin.mjs';
import {trustService} from '../trust.mjs';
import {commerce} from '../business.mjs';
import {makeServer} from '../server.mjs';
import {createHash} from 'node:crypto';
async function setup(t){
 const db=await openDb({url:'',filename:':memory:'});t.after(()=>db.close());
 const [seller,buyer,outsider,staff]=['seller','buyer','outsider','staff'].map(id=>({id,name:id,city:'Trinidad'}));
 for(const u of [seller,buyer,outsider,staff])await db.query('INSERT INTO ry_users VALUES(?,?,?,?,?,?)',u.id,u.name,u.id+'@example.test','x',u.city,Date.now());
 await db.query('INSERT INTO ry_admin_claim(id,token_hash,expires,claimed_by,claimed_at) VALUES(1,?,?,?,?)','test',Date.now()+100000,staff.id,Date.now());
 const market=marketplace(db),admin=administration(db),trust=trustService(db,admin),business=commerce(db,market);
 const rental=async(owner=seller,client=buyer)=>{const l=await market.publish(owner,{kind:'rental',title:'Taladro',description:'Herramienta',category:'Otros',city:'Trinidad',pickup:'Retiro privado',price:1500,stock:1,deposit:3000});return {l,o:await market.request(client,l.id,{start:today(),end:today()})}};
 return {db,seller,buyer,outsider,staff,market,admin,trust,business,rental};
}
test('reclamo: autorización, privacidad, mensajes, revisión y cierre independiente',async t=>{
 const {db,seller,buyer,outsider,staff,market,trust,rental}=await setup(t);
 const {o}=await rental(),open={action:'open',category:'Garantía acordada',summary:'No se llegó a un acuerdo sobre la garantía.'};
 await assert.rejects(trust.disputeAction(buyer,o.id,open),/No puedes abrir/);
 await market.action(seller,o.id,'accept');
 await assert.rejects(trust.dispute(outsider,o.id),/no encontrado/);
 await trust.disputeAction(buyer,o.id,open);
 await assert.rejects(trust.disputeAction(seller,o.id,open),/otro reclamo/);
 await trust.disputeAction(seller,o.id,{action:'reply',text:'Quiero entregar el importe completo.'});
 await market.sendMessage(buyer,o.id,'Conversación privada separada');
 const r=await trust.dispute(staff,o.id);assert.equal(r.role,'admin');assert.equal(r.messages.length,1);assert.ok(!JSON.stringify(r).includes('Conversación privada separada'));assert.ok(!JSON.stringify(r).includes('Retiro privado'));assert.equal(r.order.code,undefined);
 await assert.rejects(trust.disputeAction(seller,o.id,{action:'resolved',note:'No permitido'}),/Solo administración/);
 await trust.disputeAction(staff,o.id,{action:'review',note:'Solicitamos información a ambos.'});
 await trust.disputeAction(staff,o.id,{action:'resolved',note:'Reclamo cerrado sin cambiar el pedido.'});
 assert.equal((await trust.dispute(buyer,o.id)).dispute.status,'resolved');assert.equal((await market.orders(buyer))[0].status,'accepted');
 await assert.rejects(trust.disputeAction(buyer,o.id,{action:'reply',text:'Cerrado'}),/cerrado/);
 assert.equal((await trust.adminQueue(staff)).disputes.length,1);
 assert.equal((await db.query("SELECT COUNT(*) AS n FROM ry_notifications WHERE kind='trust'"))[0].n,6);
});
test('reclamo de administrador: no se permite resolver su propia operación',async t=>{
 const {staff,buyer,market,trust,rental}=await setup(t);const {o}=await rental(staff,buyer);await market.action(staff,o.id,'accept');
 await trust.disputeAction(buyer,o.id,{action:'open',category:'Otro',summary:'Se requiere revisión independiente.'});assert.equal((await trust.dispute(staff,o.id)).role,'participant');
 await assert.rejects(trust.disputeAction(staff,o.id,{action:'resolved',note:'No independiente'}),/propia operación/);
 await assert.rejects(trust.disputeAction(staff,o.id,{action:'withdraw'}),/Solo quien/);
 await trust.disputeAction(buyer,o.id,{action:'withdraw'});assert.equal((await trust.dispute(staff,o.id)).dispute.status,'withdrawn');
});
test('garantías: dos partes, sin duplicados, devolución solo tras finalizar',async t=>{
 const {seller,buyer,outsider,market,trust,rental}=await setup(t);const {o}=await rental();
 await assert.rejects(trust.acknowledge(buyer,o.id,'received'),/no disponible/);await market.action(seller,o.id,'accept');
 await assert.rejects(trust.guarantee(outsider,o.id),/no encontrado/);
 await Promise.all([trust.acknowledge(buyer,o.id,'received'),trust.acknowledge(buyer,o.id,'received')]);
 assert.deepEqual((await trust.guarantee(seller,o.id)).received,{count:1,mine:false});
 await trust.acknowledge(seller,o.id,'received');assert.equal((await trust.guarantee(buyer,o.id)).received.count,2);
 await assert.rejects(trust.acknowledge(seller,o.id,'returned'),/finalizar/);
 const code=(await market.orders(buyer))[0].code;await market.action(seller,o.id,'pickup',code);await market.action(buyer,o.id,'return');await market.action(seller,o.id,'complete');
 await trust.acknowledge(seller,o.id,'returned');await trust.acknowledge(buyer,o.id,'returned');assert.equal((await trust.guarantee(buyer,o.id)).returned.count,2);assert.equal((await market.orders(buyer))[0].deposit,3000);
});
test('revisión: sin autoaprobación, referencia privada, cambios invalidan etiqueta',async t=>{
 const {seller,staff,buyer,market,admin,trust,business,rental}=await setup(t);const {l}=await rental();
 const ref={reference:'Referencia pública para comprobar actividad'};
 await trust.requestReview(staff,ref);await assert.rejects(trust.decideReview(staff,staff.id,{status:'approved',note:'No permitido'}),/propia cuenta/);
 await assert.rejects(trust.adminQueue(buyer),/Solo administración/);
 const profile={name:'Comercio local',kind:'Ferretería',description:'Herramientas',city:'Trinidad',visible:true};
 await business.save(seller,profile);await trust.requestReview(seller,ref);
 await assert.rejects(trust.decideReview(buyer,seller.id,{status:'approved',note:'No permitido'}),/Solo administración/);
 await trust.decideReview(staff,seller.id,{status:'approved',note:'Referencia contrastada en prueba.'});
 assert.equal((await market.listings()).find(x=>x.id===l.id).reviewed,1);assert.equal((await business.publicProfile(seller.id)).profile.reviewed,1);
 assert.ok(!JSON.stringify(await business.directory()).includes(ref.reference));
 await business.save(seller,profile);assert.equal((await trust.myReview(seller)).review.status,'approved');
 await business.save(seller,{...profile,description:'Nuevo dato'});assert.equal((await trust.myReview(seller)).review.status,'revoked');assert.equal((await market.listings()).find(x=>x.id===l.id).reviewed,0);
 await trust.requestReview(seller,ref);await trust.decideReview(staff,seller.id,{status:'approved',note:'Referencia revisada'});
 await admin.moderateBusiness(staff,seller.id,true,'Moderación de prueba');assert.equal((await trust.myReview(seller)).review.status,'revoked');
});
test('HTTP: las rutas de confianza son privadas y no exponen datos del pedido',async t=>{
 const {db,seller,buyer,staff,market,rental}=await setup(t);const {o}=await rental();await market.action(seller,o.id,'accept');
 const tokens={};for(const u of [seller,buyer,staff]){const raw=createHash('sha256').update('test:'+u.id).digest('hex');tokens[u.id]=raw;await db.query('INSERT INTO ry_sessions VALUES(?,?,?)',createHash('sha256').update(raw).digest('hex'),u.id,Date.now()+100000)}
 const server=await makeServer({db,secure:false});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const call=async(path,u,b)=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{method:b?'POST':'GET',headers:{...(u?{Cookie:'ry_session='+tokens[u.id]}:{}),...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined});return {status:r.status,data:await r.json()}};
 assert.equal((await call('orders/'+o.id+'/dispute')).status,401);
 const opened=await call('orders/'+o.id+'/dispute',buyer,{action:'open',category:'Otro',summary:'Prueba de reclamo privado'});assert.equal(opened.status,200);assert.equal(opened.data.recipient,undefined);
 assert.equal((await call('orders/'+o.id+'/dispute',staff)).data.role,'admin');
 assert.equal((await call('orders/'+o.id+'/guarantee',staff)).status,404);
 assert.equal((await call('admin',buyer)).status,403);
 assert.equal((await call('admin',staff)).data.disputes.length,1);
});
