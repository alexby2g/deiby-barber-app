'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const business=require('../business');
const settings=require('../settings');
const club=require('../club');
const analytics=require('../analytics');
const calendar=require('../calendar');
const connect=require('../connect');
const pay=require('../pay');
const {register,signature,LIMIT}=require('../media');
function harness(){
 const routes=new Map();const app={};for(const m of ['get','post','patch'])app[m]=(p,...h)=>routes.set(m+' '+p,h);
 const auth=(req,res,next)=>req.user?next():next(Object.assign(new Error('auth'),{status:401}));
 const allow=(...roles)=>(req,res,next)=>roles.includes(req.user.role)?next():next(Object.assign(new Error('role'),{status:403}));
 const fail=(status,msg)=>Object.assign(new Error(msg),{status});
 const uuid=x=>typeof x==='string'&&/^[0-9a-f-]{36}$/i.test(x);
 const pool={query:async()=>({rows:[],rowCount:0})};
 const opts={pool,tx:fn=>fn(pool),auth,allow,fail,uuid,nameOK:x=>typeof x==='string'&&x.length>1,express:{raw:()=> (req,res,next)=>next()},env:{}};
 business(app,opts);register(app,opts);settings.register(app,opts);club.register(app,opts);analytics.register(app,opts);calendar.register(app,opts);connect.register(app,opts);pay.register(app,opts);return routes;
}
async function request(routes,key,req){const res={status(n){this.code=n;return this},json(d){this.data=d;return this}};const h=routes.get(key);assert.ok(h);let i=0;async function next(e){if(e)throw e;const fn=h[i++];if(fn)return fn(req,res,next);}await next();return res;}
test('all business and media routes require authentication',async()=>{const r=harness();assert.equal(r.size,58);for(const k of r.keys())await assert.rejects(request(r,k,{}),{status:401});});
test('client cannot use administrative finance, accounts or media uploads',async()=>{const r=harness();for(const k of ['get /api/admin/accounts','post /api/admin/cash/expenses','post /api/admin/media','patch /api/admin/media/:id','patch /api/orders/:id/status'])await assert.rejects(request(r,k,{user:{role:'client'}}),{status:403});});
test('barber cannot access client purchasing or admin inventory',async()=>{const r=harness();for(const k of ['post /api/orders','post /api/admin/products','get /api/admin/cash/movements'])await assert.rejects(request(r,k,{user:{role:'barber'}}),{status:403});});
test('availability rejects invalid ids',async()=>{await assert.rejects(request(harness(),'get /api/availability',{user:{role:'client'},query:{barberId:'bad',serviceId:'bad',date:'2026-12-31'}}),{status:400});});
test('R2 disabled when environment missing',async()=>{const r=harness();const x=await request(r,'get /api/media',{user:{role:'admin'}});assert.equal(x.data.configured,false);assert.equal(x.data.maxBytes,LIMIT);await assert.rejects(request(r,'post /api/admin/media',{user:{role:'admin'}}),{status:503});});
test('signature validation rejects HTML and mismatched image types',()=>{const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);assert.equal(signature(png,'image/png'),true);assert.equal(signature(png,'image/jpeg'),false);assert.equal(signature(Buffer.from('<html>unsafe</html>'),'image/png'),false);assert.equal(signature(Buffer.alloc(4),'video/mp4'),false);});

test('branding update and R2 diagnostic are restricted to administrators',async()=>{const r=harness();for(const role of ['client','barber'])for(const k of ['patch /api/admin/settings','get /api/admin/media/status'])await assert.rejects(request(r,k,{user:{role}}),{status:403});});
test('branding rejects invalid colors, lengths and banner IDs',()=>{const uuid=x=>typeof x==='string'&&/^[0-9a-f-]{36}$/.test(x);const d={brandName:' DB ',tagline:'Digital Experience',welcomeText:'Tu estilo',accent:'red',phone:'',address:'',bannerMediaId:null};assert.equal(settings.validate(d,uuid).brandName,'DB');assert.equal(settings.validate({...d,accent:'url(bad)'},uuid),null);assert.equal(settings.validate({...d,brandName:'X'.repeat(61)},uuid),null);assert.equal(settings.validate({...d,bannerMediaId:'bad'},uuid),null);});
test('R2 diagnostic reports missing config without making network calls',async()=>{const x=await request(harness(),'get /api/admin/media/status',{user:{role:'admin'}});assert.equal(x.data.status,'not_configured');});

test('Club DB admin operations are forbidden to clients and barbers',async()=>{const r=harness();for(const role of ['client','barber'])for(const k of ['get /api/admin/club','post /api/admin/club/rewards','patch /api/admin/club/redemptions/:id','post /api/admin/club/memberships'])await assert.rejects(request(r,k,{user:{role}}),{status:403});});
test('invalid redemption and plan values are rejected',async()=>{const r=harness();await assert.rejects(request(r,'post /api/club/redemptions',{user:{role:'client'},body:{rewardId:'bad'}}),{status:400});await assert.rejects(request(r,'post /api/admin/club/plans',{user:{role:'admin'},body:{name:'VIP',benefits:'Benefits',price:-1}}),{status:400});});
test('insufficient points cannot debit the ledger',async()=>{
 const routes=new Map(),app={};for(const m of ['get','post','patch'])app[m]=(p,...h)=>routes.set(m+' '+p,h);
 const id='11111111-1111-4111-8111-111111111111',rewardId='22222222-2222-4222-8222-222222222222',requestKey='33333333-3333-4333-8333-333333333333';
 const queries=[];
 const db={query:async(sql)=>{queries.push(sql);if(sql.includes('FROM clients WHERE'))return{rowCount:1,rows:[{id}]};if(sql.includes('FROM club_redemptions'))return{rows:[]};if(sql.includes('FROM club_rewards'))return{rows:[{id:rewardId,name:'Test',points_cost:5}]};if(sql.includes('sum(points)'))return{rows:[{points:2}]};throw Error('Unexpected write');}};
 club.register(app,{pool:db,tx:fn=>fn(db),auth:(q,s,n)=>n(),allow:()=> (q,s,n)=>n(),fail:(status,msg)=>Object.assign(new Error(msg),{status}),uuid:x=>typeof x==='string'&&x.length===36});
 await assert.rejects(request(routes,'post /api/club/redemptions',{user:{role:'client',client_id:id},body:{rewardId,requestKey}}),{status:409});
 assert.equal(queries.some(q=>/INSERT|UPDATE loyalty_entries/.test(q)),false);
});

test('analytics reports and exports are admin only',async()=>{const r=harness();for(const role of ['client','barber'])for(const k of ['get /api/admin/analytics','get /api/admin/analytics/export'])await assert.rejects(request(r,k,{user:{role}}),{status:403});});
test('analytics rejects invalid and excessive date ranges',async()=>{
 const r=harness();for(const query of [{from:'2026-02-30',to:'2026-03-02'},{from:'2026-12-13',to:'2026-12-01'},{from:'2025-01-01',to:'2026-12-13'}])await assert.rejects(request(r,'get /api/admin/analytics',{user:{role:'admin'},query}),{status:400});
 assert.equal(analytics.parseRange({from:'2026-12-01',to:'2026-12-13'}).days,13);
 await assert.rejects(request(r,'get /api/admin/analytics/export',{user:{role:'admin'},query:{from:'2026-12-01',to:'2026-12-13',format:'exe'}}),{status:400});
});
test('analytics generates real PDF and XLSX buffers with numeric cells',async()=>{
 const r={period:{from:'2026-12-01',to:'2026-12-01',days:1},summary:{income:100,expense:25,balance:75,commission:10,total:1,completed:1,confirmed:0,pending:0,cancelled:0,no_show:0},daily:[{day:'2026-12-01',income:'100.00',expense:'25.00'}],sources:[{source:'Servicios',total:'100'}],staff:[],services:[],movements:[{moment:'2026-12-01 10:00',direction:'income',description:'=1+1',amount:'100'}],movementsTruncated:false};
 const p=await analytics.pdf(r),x=await analytics.xlsx(r);assert.equal(p.subarray(0,5).toString(),'%PDF-');assert.equal(x.subarray(0,2).toString(),'PK');
 const ExcelJS=require('exceljs'),w=new ExcelJS.Workbook();await w.xlsx.load(x);
 assert.equal(w.getWorksheet('Caja diaria').getCell('B2').value,100);
 assert.equal(w.getWorksheet('Movimientos').getCell('C2').value,'=1+1');
});

test('calendar restricts staff operations and gaming view',async()=>{
 const r=harness();for(const k of ['patch /api/calendar/appointments/:id/reschedule','post /api/calendar/blocks','patch /api/calendar/blocks/:id/cancel'])await assert.rejects(request(r,k,{user:{role:'client'}}),{status:403});
 await assert.rejects(request(r,'get /api/calendar',{user:{role:'barber'},query:{from:'2026-12-01',to:'2026-12-02',mode:'gaming'}}),{status:403});
});
test('calendar validates date range and slot boundaries',async()=>{
 const r=harness();await assert.rejects(request(r,'get /api/calendar',{user:{role:'admin'},query:{from:'2026-01-01',to:'2026-03-01'}}),{status:400});
 assert.equal(calendar.instant('2026-12-31T10:00:00-04:00').toISOString(),'2026-12-31T14:00:00.000Z');
 assert.equal(calendar.instant('2026-12-31T10:07:00-04:00'),null);
 assert.equal(calendar.instant('2026-02-30T10:00:00-04:00'),null);
});
test('calendar scopes client rows and hides private block reasons',async()=>{
 const routes=new Map(),app={};for(const m of ['get','post','patch'])app[m]=(p,...h)=>routes.set(m+' '+p,h);
 const calls=[],id='11111111-1111-4111-8111-111111111111',barber='22222222-2222-4222-8222-222222222222';
 const pool={query:async(sql,args)=>{calls.push({sql,args});return{rows:[]};}};
 calendar.register(app,{pool,tx:fn=>fn(pool),auth:(q,s,n)=>n(),allow:()=> (q,s,n)=>n(),fail:(status,msg)=>Object.assign(new Error(msg),{status}),uuid:x=>typeof x==='string'&&x.length===36});
 const q={from:'2026-12-01',to:'2026-12-07'};
 const x=await request(routes,'get /api/calendar',{user:{role:'client',client_id:id},query:q});
 assert.equal(calls.length,1);assert.ok(calls[0].sql.includes('a.client_id=$3'));assert.equal(calls[0].args[2],id);assert.equal(x.data.blocks.length,0);
 await assert.rejects(request(routes,'get /api/calendar',{user:{role:'barber',barber_id:id},query:{...q,barberId:barber}}),{status:403});
});

test('Connect restricts campaigns to administrators and preferences to clients',async()=>{const r=harness();for(const role of ['client','barber'])for(const k of ['get /api/admin/connect/campaigns','post /api/admin/connect/campaigns','patch /api/admin/connect/campaigns/:id/archive'])await assert.rejects(request(r,k,{user:{role}}),{status:403});await assert.rejects(request(r,'patch /api/connect/preferences',{user:{role:'barber'}}),{status:403});});
test('Connect validates campaigns and explicit consent',async()=>{const r=harness();const d={title:'Oferta DB',body:'Consulta los beneficios',kind:'promotion',audience:'clients',days:7};assert.equal(connect.campaignInput(d).days,7);assert.equal(connect.campaignInput({...d,days:31}),null);assert.equal(connect.campaignInput({...d,audience:'everyone'}),null);await assert.rejects(request(r,'patch /api/connect/preferences',{user:{role:'client'},body:{marketingOptIn:'true'}}),{status:400});});
test('Connect read receipts are scoped to authenticated profile',async()=>{const routes=new Map(),app={};for(const m of ['get','post','patch'])app[m]=(p,...h)=>routes.set(m+' '+p,h);const calls=[],id='11111111-1111-4111-8111-111111111111';const pool={query:async(sql,args)=>{calls.push({sql,args});return {rows:[],rowCount:0};}};connect.register(app,{pool,auth:(q,s,n)=>n(),allow:()=> (q,s,n)=>n(),fail:(status,msg)=>Object.assign(new Error(msg),{status}),uuid:x=>typeof x==='string'&&x.length===36});await request(routes,'patch /api/connect/read',{user:{id,role:'client'},body:{key:'event:other',profileId:'other'}});assert.equal(calls[0].args[0],id);assert.ok(calls[0].sql.includes('WHERE key=$2'));assert.ok(calls[0].sql.includes('JOIN me ON me.id=e.recipient_id'));});

test('DB Pay restricts QR activation and review to administrators',async()=>{const r=harness();for(const k of ['post /api/admin/pay/qr','patch /api/admin/pay/qr','patch /api/admin/pay/receipts/:id'])await assert.rejects(request(r,k,{user:{role:'client'}}),{status:403});await assert.rejects(request(r,'get /api/pay',{user:{role:'barber'}}),{status:403});});
test('DB Pay requires explicit owner and bank confirmations',async()=>{const r=harness();await assert.rejects(request(r,'patch /api/admin/pay/qr',{user:{role:'admin'},body:{active:true}}),{status:400});await assert.rejects(request(r,'patch /api/admin/pay/receipts/:id',{user:{role:'admin'},params:{id:'11111111-1111-4111-8111-111111111111'},body:{status:'approved',note:''}}),{status:400});});
test('DB Pay receipt image query limits access to owner or administrator',async()=>{const routes=new Map(),app={};for(const m of ['get','post','patch'])app[m]=(p,...h)=>routes.set(m+' '+p,h);const calls=[],id='11111111-1111-4111-8111-111111111111',client='22222222-2222-4222-8222-222222222222';pay.register(app,{pool:{query:async(sql,args)=>{calls.push({sql,args});return{rows:[]};}},auth:(q,s,n)=>n(),allow:()=> (q,s,n)=>n(),fail:(status,msg)=>Object.assign(new Error(msg),{status}),uuid:x=>typeof x==='string'&&x.length===36,express:{raw:()=> (q,s,n)=>n()}});await assert.rejects(request(routes,'get /api/pay/receipts/:id/image',{params:{id},user:{role:'client',client_id:client}}),{status:404});assert.ok(calls[0].sql.includes('client_id=$3'));assert.equal(calls[0].args[1],false);assert.equal(calls[0].args[2],client);});
