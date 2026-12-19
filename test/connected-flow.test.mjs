import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {openDb} from '../db.mjs';
import {makeServer} from '../server.mjs';
import {today} from '../market.mjs';
import {TERMS_VERSION} from '../payments.mjs';

const terms={termsAccepted:true,termsVersion:TERMS_VERSION};
const password='test-flow-password-123';
const invite='connected-test-only';
const adminCode='local-admin-claim-only';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1kAAAAASUVORK5CYII=';
const product={kind:'rental',title:'Taladro de ensayo',description:'Artículo ficticio para la auditoría',city:'Trinidad',category:'Herramientas',stock:1,price:2500,pickup:'Punto privado de prueba',deposit:1000};
async function fixture(t){
 const db=await openDb({url:'',filename:':memory:'});
 const srv=await makeServer({db,secure:false,invite});await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+srv.address().port,root=origin+'/api/';
 t.after(async()=>{srv.closeAllConnections();await new Promise(r=>srv.close(r));db.close()});
 const raw=(path,body,user)=>fetch(root+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(user?{Cookie:user.cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 const call=async(path,body,user)=>{const r=await raw(path,body,user);return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}};
 const reg=async(name,code=invite,extra={})=>call('register',{name,email:name+'@example.test',city:'Trinidad',password,confirm:password,invite:code,...terms,...extra});
 const login=name=>call('login',{email:name+'@example.test',password});
 const ok=async(path,body,user,status=200)=>{const r=await call(path,body,user);assert.equal(r.status,status,JSON.stringify({path,response:r.data}));return r.data};
 const staff=await reg('staff'),seller=await reg('seller'),outsider=await reg('outsider');
 for(const u of [staff,seller,outsider])assert.equal(u.status,201);
 await db.query('INSERT INTO ry_admin_claim(id,token_hash,expires) VALUES(1,?,?)',createHash('sha256').update(adminCode).digest('hex'),Date.now()+600000);
 assert.equal((await call('admin/claim',{code:adminCode},staff)).status,200);
 assert.equal((await call('admin/claim',{code:adminCode},outsider)).status,403);
 assert.equal((await call('me',undefined,staff)).data.admin,true);
 const summary=u=>ok('activity-summary',undefined,u);
 const openStream=async u=>{
  const ctrl=new AbortController(),r=await fetch(root+'activity-stream',{signal:ctrl.signal,headers:{Cookie:u.cookie}});
  assert.equal(r.status,200);const reader=r.body.getReader(),dec=new TextDecoder();
  assert.match(dec.decode((await reader.read()).value),/connected/);
  const close=()=>{ctrl.abort();return reader.cancel().catch(()=>{})};
  t.after(close);
  return {close,async check(){
   let timer;try{const chunk=await Promise.race([reader.read(),new Promise((_,rej)=>{timer=setTimeout(()=>rej(Error('Sin aviso de actividad')),2500)})]);const data=dec.decode(chunk.value);assert.match(data,/event: activity\ndata: refresh/);assert.doesNotMatch(data,/example\.test|Taladro|privado/)}finally{clearTimeout(timer)}
  }};
 };
 return {db,origin,raw,call,ok,reg,login,staff,seller,outsider,summary,openStream};
}

test('recorrido integrado: espectador, invitación, cuenta, vendedor, consulta, solicitud, QR, entrega, devolución, reputación',async t=>{
 const {db,origin,raw,call,ok,reg,login,staff,seller,outsider,summary,openStream}=await fixture(t);
 for(const page of ['/','/descargar','/terms.html','/manifest.webmanifest','/healthz'])assert.equal((await fetch(origin+page)).status,200,page);
 assert.equal((await ok('me')),null);
 for(const path of ['orders','inquiries','notifications','activity-summary','admin','admin/beta-requests','admin/inquiry-reports','admin/launch','mine'])assert.equal((await call(path)).status,401,path);
 const config=await ok('config');assert.ok(config.inviteRequired&&config.betaRequestsEnabled);assert.ok(!JSON.stringify(config).includes(invite));
 assert.equal((await reg('buyer','incorrect')).status,403);
 const staffFeed=await openStream(staff);
 const req=await ok('beta/request',{name:'Cliente ficticio',email:'buyer@example.test',city:'Trinidad',focus:'buyer',reason:'Prueba integrada',confirmed:true},undefined,201);
 await staffFeed.check();assert.equal((await summary(staff)).admin.beta_requests,1);assert.equal((await summary(seller)).admin,null);
 const queue=await ok('admin/beta-requests',undefined,staff),id=queue.requests[0].id;
 assert.equal(queue.pending,1);assert.ok(!JSON.stringify(queue).includes(req.code));
 assert.equal((await call('admin/beta-requests/'+id,{action:'approve'},outsider)).status,403);
 assert.equal((await reg('buyer',req.code)).status,403);
 await ok('admin/beta-requests/'+id,{action:'approve'},staff);
 assert.equal((await summary(staff)).admin.beta_requests,0);
 assert.equal((await ok('beta/status',{code:req.code})).status,'approved');
 assert.equal((await reg('wrong-email',req.code)).status,403);
 let buyer=await reg('buyer',req.code);assert.equal(buyer.status,201);
 assert.equal((await ok('beta/status',{code:req.code})).status,'used');
 assert.equal((await reg('buyer',req.code,{email:'reuse@example.test'})).status,403);
 await ok('logout',{},buyer);assert.equal(await ok('me',undefined,buyer),null);
 assert.equal((await call('login',{email:'buyer@example.test',password:'incorrect-password'})).status,401);
 buyer=await login('buyer');assert.equal(buyer.status,200);assert.equal((await ok('me',undefined,buyer)).admin,false);
 await staffFeed.close();
 // The general visitor can browse but cannot interact or see private pickup.
 const {id:listing}=await ok('listings',product,seller,201),lp='listings/'+listing;
 assert.equal((await ok('listings'))[0].pickup,undefined);
 assert.equal((await ok('listings'))[0].owner_id,seller.data.id);
 assert.equal((await call(lp+'/inquiry',{text:'Hola'})).status,401);
 assert.equal((await call(lp+'/request',{start:today(),end:today()})).status,401);
 assert.equal((await call(lp+'/edit',undefined,buyer)).status,404);
 const sf=await openStream(seller);
 const first=await ok(lp+'/inquiry',{text:'¿Está disponible para alquilar?'},buyer,201),ip='inquiries/'+first.id;
 await sf.check();
 assert.equal((await summary(seller)).inquiryUnread,1);
 assert.equal((await summary(seller)).noticeUnread,1);
 assert.equal((await ok('orders',undefined,seller)).length,0);
 assert.equal((await ok(ip,undefined,buyer)).relatedOrders.length,0);
 const second=await ok(ip+'/messages',{text:'¿Incluye accesorios?'},buyer,201);
 assert.equal((await summary(seller)).inquiryUnread,2);
 assert.equal((await summary(seller)).noticeUnread,2);
 // Reading an alert is different from reading a message, and only its owner can mark it.
 const note=(await ok('notifications',undefined,seller)).find(x=>x.id===first.messageId);
 assert.equal(note.inquiry_id,first.id);
 await ok('notifications/'+note.id+'/read',{},outsider);
 assert.equal((await summary(seller)).noticeUnread,2);
 await ok('notifications/'+note.id+'/read',{},seller);
 assert.equal((await summary(seller)).noticeUnread,1);
 assert.equal((await summary(seller)).inquiryUnread,2);
 await ok('notifications/read',{},seller);
 assert.equal((await summary(seller)).noticeUnread,0);assert.equal((await summary(seller)).inquiryUnread,2);
 await ok(ip+'/read',{message:second.messageId},seller);assert.equal((await summary(seller)).inquiryUnread,0);
 await ok(ip+'/messages',{text:'Sí, incluye accesorios.'},seller,201);
 assert.equal((await summary(buyer)).inquiryUnread,1);
 assert.equal((await call(ip,undefined,staff)).status,404);
 assert.equal((await call(ip,undefined,outsider)).status,404);
 // A related order is explicit and does not merge the two chats.
 const date=today(),{id:order}=await ok(lp+'/request',{start:date,end:date},buyer,201),op='orders/'+order;
 const other=await ok(lp+'/request',{start:date,end:date},outsider,201);
 for(const u of [buyer,seller]){
  assert.deepEqual((await ok(ip,undefined,u)).relatedOrders.map(o=>o.id),[order]);
  assert.equal((await ok('orders',undefined,u)).find(o=>o.id===order).inquiry_id,first.id);
 }
 assert.equal((await ok('orders',undefined,outsider))[0].inquiry_id,null);
 assert.equal((await ok('orders',undefined,staff)).length,0);
 assert.equal((await call(op+'/action',{action:'accept'},buyer)).status,409);
 await ok(op+'/action',{action:'accept'},seller);
 assert.equal((await call('orders/'+other.id+'/action',{action:'accept'},seller)).status,409);
 await ok('orders/'+other.id+'/action',{action:'decline'},seller);
 assert.equal((await ok(ip,undefined,buyer)).relatedOrders[0].status,'accepted');
 const sellerOrder=(await ok('orders',undefined,seller)).find(o=>o.id===order),buyerOrder=(await ok('orders',undefined,buyer))[0];
 assert.equal(sellerOrder.code,undefined);assert.equal(buyerOrder.pickup,product.pickup);assert.match(buyerOrder.code,/^\d{6}$/);
 // Manual payment fixture: no bank transfer or real payment occurs.
 const pay=op+'/payment',offer={action:'offer',bank:'Banco de ensayo',beneficiary:'Vendedor ficticio',confirmed:true,amount:2500,image:png};
 await ok(pay,offer,seller);
 let pd=await ok(pay,undefined,buyer);assert.equal(pd.payment.status,'offered');
 assert.equal((await raw(op+'/payment-qr/'+pd.payment.revision,undefined,outsider)).status,404);
 assert.equal((await call(op+'/action',{action:'pickup',code:buyerOrder.code},seller)).status,409);
 await ok(pay,{action:'report',confirmed:true,revision:pd.payment.revision},buyer);
 await ok(pay,{action:'receive',confirmed:true},seller);
 assert.equal((await ok(pay,undefined,buyer)).payment.status,'received');
 const orderMsg=await ok(op+'/messages',{text:'Coordino la entrega del pedido.'},buyer,201);
 assert.deepEqual((await ok(op+'/conversation',undefined,seller)).messages.map(m=>m.id),[orderMsg.id]);
 assert.equal((await ok(ip,undefined,seller)).messages.length,3);
 await ok(op+'/action',{action:'pickup',code:buyerOrder.code},seller);
 await ok(op+'/action',{action:'return'},buyer);
 assert.equal((await ok(ip,undefined,seller)).relatedOrders[0].status,'return_requested');
 await ok(op+'/action',{action:'complete'},seller);
 assert.equal((await ok(ip,undefined,buyer)).relatedOrders[0].status,'completed');
 await ok(op+'/review',{stars:5},buyer,201);await ok(op+'/review',{stars:4},seller,201);
 assert.equal((await ok('my-reputation',undefined,seller)).average,5);
 assert.equal((await ok('my-reputation',undefined,buyer)).average,4);
 assert.equal((await ok('admin',undefined,staff)).stats.completed,1);
 assert.equal(Number((await db.query('SELECT COUNT(*) AS n FROM ry_orders'))[0].n),2);
 assert.equal((await ok('listings'))[0].stock,1);
 await sf.close();
});

test('monitoreo administrador: reportes conectados, privacidad, suspensión y revisión, sin alterar pedidos',async t=>{
 const {call,ok,reg,staff,seller,outsider,summary,openStream}=await fixture(t);
 const buyer=await reg('buyer'),{id:listing}=await ok('listings',{...product,kind:'offer',stock:2},seller,201);
 const {id:thread,messageId}=await ok('listings/'+listing+'/inquiry',{text:'Mensaje que se reporta'},buyer,201);
 const ip='inquiries/'+thread;
 await ok(ip+'/messages',{text:'Respuesta privada que no se reporta'},seller,201);
 const o=await ok('listings/'+listing+'/request',{qty:1},buyer,201);
 const feed=await openStream(staff);
 const report=await ok(ip+'/report',{message:messageId,reason:'Otro',detail:'Reporte de prueba'},seller,201);await feed.check();
 const listReport=await ok('listings/'+listing+'/report',{reason:'Información incorrecta',detail:'Reporte ficticio'},outsider,201);await feed.check();
 const counts=(await summary(staff)).admin;assert.equal(counts.inquiry_reports,1);assert.equal(counts.reports,1);
 assert.equal((await summary(outsider)).admin,null);
 assert.equal((await call('admin/inquiry-reports',undefined,buyer)).status,403);
 const reports=await ok('admin/inquiry-reports',undefined,staff);
 assert.equal(reports[0].evidence,'Mensaje que se reporta');
 assert.doesNotMatch(JSON.stringify(reports),/Respuesta privada que no se reporta/);
 assert.equal((await call(ip,undefined,staff)).status,404);
 await ok('admin/inquiry-reports/'+report.id,{status:'resolved'},staff);
 assert.equal((await summary(staff)).admin.inquiry_reports,0);
 await ok('admin/listings/'+listing,{hidden:true,reason:'Suspensión ficticia para prueba'},staff);
 assert.ok(!(await ok('listings')).some(l=>l.id===listing));
 assert.equal((await ok(ip,undefined,buyer)).can_send,false);
 assert.equal((await call(ip+'/messages',{text:'No debe enviarse'},buyer)).status,409);
 assert.equal((await call('listings/'+listing+'/request',{qty:1},outsider)).status,409);
 assert.equal((await ok('orders',undefined,buyer)).find(x=>x.id===o.id).status,'pending');
 await ok('admin/reports/'+listReport.id,{status:'resolved'},staff);
 assert.equal((await summary(staff)).admin.reports,0);
 const adminData=await ok('admin',undefined,staff);
 assert.ok(adminData.audit.some(a=>a.action==='inquiry_report_resolved'&&a.target_id===report.id));
 assert.ok(adminData.audit.some(a=>a.action==='hide_listing'&&a.target_id===listing));
 await ok('admin/listings/'+listing,{hidden:false,reason:'Restauración ficticia'},staff);
 assert.ok((await ok('listings')).some(l=>l.id===listing));
 assert.equal((await ok(ip,undefined,buyer)).can_send,true);
 await feed.close();
});

test('avisos: los no leídos antiguos conservan prioridad y el contador no se limita a cien; borrado de avisos no lee consultas',async t=>{
 const {db,ok,reg,seller,outsider,summary}=await fixture(t);
 const buyer=await reg('buyer'),{id:listing}=await ok('listings',{...product,kind:'offer',stock:2},seller,201);
 const {id:thread,messageId:unread}=await ok('listings/'+listing+'/inquiry',{text:'Aviso antiguo'},buyer,201);
 const {id:order}=await ok('listings/'+listing+'/request',{qty:1},buyer,201);
 const now=Date.now();
 await db.transaction(async q=>{
  for(let i=0;i<110;i++)await q('INSERT INTO ry_notifications(id,recipient_id,order_id,kind,body,created_at,read_at) VALUES(?,?,?,?,?,?,?)',randomUUID(),seller.data.id,order,'message','Aviso de prueba',now+1000+i,i<105?null:now+3000);
  for(let i=0;i<105;i++)await q('INSERT INTO ry_inquiry_messages(id,thread_id,sender_id,recipient_id,body,created_at,read_at,notice_read_at) VALUES(?,?,?,?,?,?,?,?)',randomUUID(),thread,buyer.data.id,seller.data.id,'Mensaje leído de ensayo',now+2000+i,now+4000,now+4000);
 });
 const counts=await summary(seller);assert.equal(counts.inquiryUnread,1);assert.equal(counts.noticeUnread,107);
 const all=await ok('notifications',undefined,seller);assert.equal(all.length,100);assert.ok(all.every(n=>!n.read_at));
 assert.equal((await summary(outsider)).noticeUnread,0);
 // After reading order alerts, the older unread inquiry comes first even if newer read messages fill the history.
 await db.query('UPDATE ry_notifications SET read_at=? WHERE recipient_id=?',now+5000,seller.data.id);
 const after=await ok('notifications',undefined,seller);assert.equal(after[0].id,unread);
 await ok('notifications/'+unread+'/read',{},seller);assert.deepEqual(await summary(seller),{inquiryUnread:1,noticeUnread:0,admin:null});
});

test('interfaz: accesos entre consulta y pedido, aviso individual y resumen de pendientes',async ()=>{
 const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
 assert.match(app,/Pedidos de esta publicación/);
 assert.match(app,/button\('Consulta previa','inquiry-open'/);
 assert.match(app,/a==='related-order'\)await focusOrder/);
 assert.match(app,/a==='notification-inquiry'\)\{await markNotice/);
 assert.match(app,/inquiryUnread=state.user\?Number\(state.activity\?\.inquiryUnread/);
 assert.match(app,/Solicitudes de acceso',a\?\.beta_requests/);
 assert.match(app,/Reportes de consultas privadas',a\?\.inquiry_reports/);
 assert.match(html,/id="admin-pending"/);
});
