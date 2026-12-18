import test from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../db.mjs';
import {makeServer} from '../server.mjs';
import {TERMS_VERSION} from '../payments.mjs';
import {HUB_PILOT_VERSION} from '../hub.mjs';
import {TASKS} from '../launch.mjs';
async function setup(t){
 const db=await openDb({url:'',filename:':memory:'}),server=await makeServer({db,secure:false,invite:''});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>server.close(r));db.close()});
 const root='http://127.0.0.1:'+server.address().port+'/api/';
 const call=async(path,b,cookie)=>{const r=await fetch(root+path,{method:b===undefined?'GET':'POST',headers:{...(b===undefined?{}:{'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},body:b===undefined?undefined:JSON.stringify(b)});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}};
 const register=name=>call('register',{name,email:name+'@example.test',password:'password-test-123',city:'Trinidad',termsAccepted:true,termsVersion:TERMS_VERSION});
 const [customer,staff]=await Promise.all(['customer','staff'].map(register));
 await db.query('INSERT INTO ry_admin_claim(id,token_hash,expires,claimed_by,claimed_at) VALUES(1,?,?,?,?)','test',Date.now()+100000,staff.data.id,Date.now());
 const admin=(p,b)=>call('admin/'+p,b,staff.cookie),api=(p='',b)=>admin('launch'+p,b);
 return {db,call,customer,staff,admin,api};
}
const rev={status:'working',responsible:'technical',dueDate:'2027-01-15',note:'Preparación interna de prueba',revision:0};
test('centro de control: autorización, cifras separadas, requisitos pendientes sin datos personales',async t=>{
 const {api,call,customer,admin}=await setup(t);
 assert.equal((await call('admin/launch')).status,401);assert.equal((await call('admin/launch',undefined,customer.cookie)).status,403);assert.equal((await call('admin/launch/backup',rev,customer.cookie)).status,403);
 const d=(await api()).data;assert.equal(d.tasks.length,TASKS.length);assert.equal(d.marketplace.new_users,2);assert.ok(d.tasks.every(x=>x.status==='pending'&&x.revision===0));assert.equal(d.physicalOperationsEnabled,false);assert.equal(d.platformPaymentsEnabled,false);
 assert.doesNotMatch(JSON.stringify(d),/customer@example.test|staff@example.test|password-test/);
 const p=await call('my-hub',{mode:'donation',category:'tools',title:'Herramientas',description:'Prueba de propuesta privada',city:'Trinidad',qty:3,confirmed:true,pilotVersion:HUB_PILOT_VERSION},customer.cookie);assert.equal(p.status,201);
 let a=(await api()).data;assert.equal(a.preopening.pending,1);assert.equal(a.preopening.donations_proposed,1);assert.equal(a.simulation.donated_units,0);
 await admin('hub/'+p.data.id,{status:'viable',reason:'Propuesta a considerar'});
 a=(await api()).data;assert.equal(a.preopening.viable,1);assert.equal(a.preopening.plans_pending,1);
 await admin('warehouse/plans',{proposalId:p.data.id,qty:2,zone:'Zona hipotética',notes:'Planificación ficticia',confirmed:true});
 const l=await admin('warehouse/simulation',{mode:'donation',qty:5,title:'Lote ficticio',zone:'SIM-A1',condition:'Buen estado ficticio',simulation:true,confirmed:true});assert.equal(l.status,201);
 for(const action of ['reserve','donation_delivery'])assert.equal((await admin('warehouse/simulation/'+l.data.id+'/move',{action,qty:5,note:'Prueba de movimiento',simulation:true,confirmed:true})).status,200);
 a=(await api()).data;assert.equal(a.preopening.plans_prepared,1);assert.equal(a.preopening.plans_pending,0);assert.equal(a.preopening.donations_proposed,1);assert.equal(a.simulation.donated_units,5);assert.equal(a.marketplace.new_requests,0);
});
test('preparación: validación, revisión concurrente, historial y reapertura de pendiente',async t=>{
 const {db,api}=await setup(t);
 assert.equal((await api('/unknown',rev)).status,404);
 for(const b of [{status:'approved'},{responsible:'fraud'},{dueDate:'2027-02-30'},{note:'a'},{revision:-1}])assert.equal((await api('/backup',{...rev,...b})).status,400);
 assert.equal((await api('/backup',{...rev,status:'documented'})).status,400);
 const r=await Promise.all([api('/backup',rev),api('/backup',{...rev,note:'Segunda actualización concurrente'})]);assert.deepEqual(r.map(x=>x.status).sort(),[200,409]);
 const next=await api('/backup',{...rev,status:'documented',revision:1,confirmed:true,note:'Respaldo de prueba revisado internamente.'});assert.equal(next.status,200);assert.equal(next.data.task.revision,2);
 assert.equal((await api('/backup',{...rev,revision:2,status:'pending',dueDate:null,note:'Pendiente por revisión posterior'})).status,200);
 const h=(await api('/backup')).data.history;assert.deepEqual(h.map(x=>x.revision),[3,2,1]);assert.deepEqual(h.map(x=>x.status),['pending','documented','working']);
 assert.equal(Number((await db.query('SELECT COUNT(*) AS n FROM ry_launch_events'))[0].n),3);
});
test('preparación: documentar todos los requisitos no activa apertura, cobros, inventario ni órdenes',async t=>{
 const {api,db}=await setup(t);
 for(const task of TASKS){const r=await api('/'+task.key,{...rev,responsible:task.responsible,status:'documented',confirmed:true,note:'Referencia ficticia de revisión interna.'});assert.equal(r.status,200,task.key);assert.equal(r.data.physicalOperationsEnabled,false);assert.equal(r.data.platformPaymentsEnabled,false)}
 const d=(await api()).data;assert.ok(d.tasks.every(x=>x.status==='documented'));assert.equal(d.phase,'preopening');assert.equal(d.physicalOperationsEnabled,false);assert.equal(d.platformPaymentsEnabled,false);
 for(const table of ['ry_orders','ry_listings','ry_order_payments','ry_warehouse_plans','ry_warehouse_sim_lots','ry_finance_sim_operations'])assert.equal(Number((await db.query('SELECT COUNT(*) AS n FROM '+table))[0].n),0);
});
