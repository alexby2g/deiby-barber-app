// Execute the real browser script against a minimal document stub and real isolated HTTP API.
// This checks navigation/rendering and roles, not browser layout or physical-device gestures.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {openDb} from '../db.mjs';
import {makeServer} from '../server.mjs';
import {TERMS_VERSION} from '../payments.mjs';
import {today} from '../market.mjs';
function browserHarness(source,index,origin,cookie=''){
 const staticNodes=new Map(),dynamic=new Map(),handlers={};
 const klass={toggle(){},add(){},remove(){},contains(){return false}};
 const node=(name)=>({name,html:'',dataset:{},hidden:false,open:false,scrollHeight:0,scrollTop:0,clientHeight:500,isConnected:true,classList:klass,
  attributes:{},elements:{email:{value:''},invite:{value:''}},setAttribute(k,v){this.attributes[k]=v},removeAttribute(k){delete this.attributes[k]},getAttribute(k){return this.attributes[k]},addEventListener(){},focus(){},close(){this.open=false},showModal(){this.open=true},querySelector(){return null},querySelectorAll(){return []},scrollIntoView(){},
  get innerHTML(){return this.html},set innerHTML(v){this.html=v;if(['main','dialog-content'].includes(name)){for(const k of dynamic.values())k.isConnected=false;dynamic.clear()}},textContent:''});
 for(const x of index.matchAll(/id="([^"]+)"/g))staticNodes.set(x[1],node(x[1]));
 const header=node('header'),root=node('root'),meta=node('meta');
 const get=sel=>{
  if(sel==='.header-inner')return header;if(sel.startsWith('meta['))return meta;
  if(!sel.startsWith('#'))return null;
  const key=sel.slice(1);if(staticNodes.has(key))return staticNodes.get(key);
  const all=staticNodes.get('main').innerHTML+staticNodes.get('dialog-content').innerHTML;
  if(!all.includes('id="'+key+'"'))return null;
  if(!dynamic.has(key))dynamic.set(key,node(key));return dynamic.get(key);
 };
 const document={querySelector:get,querySelectorAll(){return []},documentElement:root,hidden:false,addEventListener(name,fn){(handlers[name]??=[]).push(fn)}};
 const sandbox={document,window:{addEventListener(){},scrollTo(){}},location:{origin,hash:'',search:'',pathname:'/'},navigator:{},history:{replaceState(){}},URL,URLSearchParams,Intl,Date,JSON,console,
  localStorage:{getItem(){return null}},setTimeout(){return 0},clearTimeout(){},setInterval(){},requestAnimationFrame(){},
  // Allow the startup IIFE to suspend; navigation below explicitly fetches real API data.
  fetch:()=>new Promise(()=>{})};
 const ctx=vm.createContext(sandbox);vm.runInContext(source,ctx);
 ctx.fetch=(path,opt={})=>fetch(origin+path,{...opt,headers:{...opt.headers,...(cookie?{Cookie:cookie}:{})}});
 const run=code=>vm.runInContext(code,ctx);
 return {run,get,main:()=>get('#main').innerHTML,dialog:()=>get('#dialog-content').innerHTML};
}
test('ejecución de interfaz con API de ensayo: visitante, comprador, vendedor, administración y seguimiento de acceso',async t=>{
 const db=await openDb({url:'',filename:':memory:'}),server=await makeServer({db,secure:false,invite:'render-test'});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close()});
 const origin='http://127.0.0.1:'+server.address().port;
 const [source,index]=await Promise.all([readFile(new URL('../public/app.js',import.meta.url),'utf8'),readFile(new URL('../public/index.html',import.meta.url),'utf8')]);
 const call=async(path,body,u)=>{const r=await fetch(origin+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(u?{Cookie:u.cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});assert.ok(r.ok,path+': '+r.status);return {data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}};
 const reg=name=>call('register',{name,email:name+'@example.test',password:'test-client-password',city:'Trinidad',invite:'render-test',termsAccepted:true,termsVersion:TERMS_VERSION});
 const seller=await reg('Vendedor'),buyer=await reg('Cliente'),staff=await reg('Admin');
 await db.query('INSERT INTO ry_admin_claim(id,token_hash,expires,claimed_by,claimed_at) VALUES(1,?,?,?,?)','test',Date.now()+100000,staff.data.id,Date.now());
 const l=(await call('listings',{kind:'rental',title:'Taladro UI',description:'Producto ficticio',city:'Trinidad',category:'Herramientas',stock:1,price:2500,pickup:'Ubicación no pública'},seller)).data;
 const guest=browserHarness(source,index,origin);

 await guest.run("(async()=>{state.config=await api('config');await go('home')})()");
 assert.match(guest.main(),/Taladro UI/);assert.doesNotMatch(guest.main(),/Ubicación no pública/);
 assert.equal(guest.get('#inquiry-button').hidden,true);
 await guest.run('contactSeller('+JSON.stringify(l.id)+')');assert.match(guest.dialog(),/Ingresa a RindeYa/);
 guest.run('auth(true)');assert.match(guest.dialog(),/Solicitar invitación/);
 const r=(await call('beta/request',{name:'Visitante',email:'visitante@example.test',city:'Trinidad',focus:'buyer',confirmed:true})).data;
 guest.run('betaShow('+JSON.stringify(r.code)+','+JSON.stringify(r)+')');
 assert.match(guest.dialog(),/Estado|Pendiente de revisión/);assert.ok(guest.get('#beta-auto-status'));
 const q=(await call('admin/beta-requests',undefined,staff)).data;
 await call('admin/beta-requests/'+q.requests[0].id,{action:'approve'},staff);
 await guest.run('refreshBetaStatus()');assert.match(guest.dialog(),/Invitación aprobada/);assert.match(guest.dialog(),/Crear mi cuenta/);
 const thread=(await call('listings/'+l.id+'/inquiry',{text:'¿Disponible?'},buyer)).data;
 const order=(await call('listings/'+l.id+'/request',{start:today(),end:today()},buyer)).data;
 for(const [user,role] of [[buyer,'buy'],[seller,'sell']]){
  const b=browserHarness(source,index,origin,user.cookie);
  await b.run("(async()=>{state.user=await api('me');state.config=await api('config');state.tab="+JSON.stringify(role)+";await go('orders')})()");
  assert.match(b.main(),/Taladro UI/);assert.match(b.main(),/Consulta previa/);
  assert.match(b.main(),role==='sell'?/Aceptar solicitud/:/Esperando aceptación/);
  assert.equal(b.get('#inquiry-button').hidden,false);
  await b.run('openInquiry('+JSON.stringify(thread.id)+')');
  assert.match(b.get('#inquiry-related').innerHTML,new RegExp(order.id));
  assert.match(b.get('#inquiry-messages').innerHTML,/¿Disponible\?/);
  await b.run('closeDialog();go("admin")');assert.doesNotMatch(b.main(),/Centro de control/);
 }
 const admin=browserHarness(source,index,origin,staff.cookie);
 await admin.run("(async()=>{state.user=await api('me');state.config=await api('config');await go('admin')})()");
 assert.match(admin.main(),/Centro de control/);assert.match(admin.main(),/Solicitudes de acceso/);assert.match(admin.main(),/Reportes de consultas privadas/);
 assert.doesNotMatch(admin.main(),/Ubicación no pública|¿Disponible/);
 await admin.run('account()');assert.match(admin.dialog(),/Panel de administración/);assert.match(admin.dialog(),/Descargar aplicación · Código QR/);
});
