'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const business=require('../business');
const settings=require('../settings');
const {register,signature,LIMIT}=require('../media');
function harness(){
 const routes=new Map();const app={};for(const m of ['get','post','patch'])app[m]=(p,...h)=>routes.set(m+' '+p,h);
 const auth=(req,res,next)=>req.user?next():next(Object.assign(new Error('auth'),{status:401}));
 const allow=(...roles)=>(req,res,next)=>roles.includes(req.user.role)?next():next(Object.assign(new Error('role'),{status:403}));
 const fail=(status,msg)=>Object.assign(new Error(msg),{status});
 const uuid=x=>typeof x==='string'&&/^[0-9a-f-]{36}$/i.test(x);
 const pool={query:async()=>({rows:[],rowCount:0})};
 const opts={pool,tx:fn=>fn(pool),auth,allow,fail,uuid,nameOK:x=>typeof x==='string'&&x.length>1,express:{raw:()=> (req,res,next)=>next()},env:{}};
 business(app,opts);register(app,opts);settings.register(app,opts);return routes;
}
async function request(routes,key,req){const res={status(n){this.code=n;return this},json(d){this.data=d;return this}};const h=routes.get(key);assert.ok(h);let i=0;async function next(e){if(e)throw e;const fn=h[i++];if(fn)return fn(req,res,next);}await next();return res;}
test('all business and media routes require authentication',async()=>{const r=harness();assert.equal(r.size,28);for(const k of r.keys())await assert.rejects(request(r,k,{}),{status:401});});
test('client cannot use administrative finance, accounts or media uploads',async()=>{const r=harness();for(const k of ['get /api/admin/accounts','post /api/admin/cash/expenses','post /api/admin/media','patch /api/admin/media/:id','patch /api/orders/:id/status'])await assert.rejects(request(r,k,{user:{role:'client'}}),{status:403});});
test('barber cannot access client purchasing or admin inventory',async()=>{const r=harness();for(const k of ['post /api/orders','post /api/admin/products','get /api/admin/cash/movements'])await assert.rejects(request(r,k,{user:{role:'barber'}}),{status:403});});
test('availability rejects invalid ids',async()=>{await assert.rejects(request(harness(),'get /api/availability',{user:{role:'client'},query:{barberId:'bad',serviceId:'bad',date:'2026-12-31'}}),{status:400});});
test('R2 disabled when environment missing',async()=>{const r=harness();const x=await request(r,'get /api/media',{user:{role:'admin'}});assert.equal(x.data.configured,false);assert.equal(x.data.maxBytes,LIMIT);await assert.rejects(request(r,'post /api/admin/media',{user:{role:'admin'}}),{status:503});});
test('signature validation rejects HTML and mismatched image types',()=>{const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);assert.equal(signature(png,'image/png'),true);assert.equal(signature(png,'image/jpeg'),false);assert.equal(signature(Buffer.from('<html>unsafe</html>'),'image/png'),false);assert.equal(signature(Buffer.alloc(4),'video/mp4'),false);});

test('branding update and R2 diagnostic are restricted to administrators',async()=>{const r=harness();for(const role of ['client','barber'])for(const k of ['patch /api/admin/settings','get /api/admin/media/status'])await assert.rejects(request(r,k,{user:{role}}),{status:403});});
test('branding rejects invalid colors, lengths and banner IDs',()=>{const uuid=x=>typeof x==='string'&&/^[0-9a-f-]{36}$/.test(x);const d={brandName:' DB ',tagline:'Digital Experience',welcomeText:'Tu estilo',accent:'red',phone:'',address:'',bannerMediaId:null};assert.equal(settings.validate(d,uuid).brandName,'DB');assert.equal(settings.validate({...d,accent:'url(bad)'},uuid),null);assert.equal(settings.validate({...d,brandName:'X'.repeat(61)},uuid),null);assert.equal(settings.validate({...d,bannerMediaId:'bad'},uuid),null);});
test('R2 diagnostic reports missing config without making network calls',async()=>{const x=await request(harness(),'get /api/admin/media/status',{user:{role:'admin'}});assert.equal(x.data.status,'not_configured');});
