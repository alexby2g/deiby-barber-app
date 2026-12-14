'use strict';
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const { Pool } = require('pg');
const { randomBytes, scrypt, timingSafeEqual, createHash } = require('node:crypto');
const { promisify } = require('node:util');
const derive = promisify(scrypt);
const env = process.env;
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const pool = new Pool({connectionString:env.DATABASE_URL,max:5,connectionTimeoutMillis:3000,idleTimeoutMillis:30000,statement_timeout:5000,query_timeout:6500});
pool.on('error', () => console.error('Unexpected database pool error'));
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({contentSecurityPolicy:{directives:{imgSrc:["'self'","data:","blob:"],mediaSrc:["'self'","blob:"]}}}));
const origins = new Set((env.ALLOWED_ORIGINS || '').split(',').map(s=>s.trim()).filter(Boolean));
// Capacitor local WebView origins; API authorization remains mandatory.
origins.add('https://localhost');
origins.add('capacitor://localhost');
app.use(cors({origin:(origin,cb)=>cb(null,!origin || origins.has(origin)),methods:['GET','POST','PATCH'],allowedHeaders:['Content-Type','Authorization']}));
app.use(express.json({limit:'24kb'}));
app.use('/api',rateLimit({windowMs:60000,limit:120,standardHeaders:'draft-7',legacyHeaders:false}));
app.use(['/api/auth/login','/api/auth/register-client'],rateLimit({windowMs:15*60000,limit:10,standardHeaders:'draft-7',legacyHeaders:false}));
app.use('/api', (req,res,next)=>{res.set('Cache-Control','no-store');next();});
const fail=(status,message)=>Object.assign(new Error(message),{status});
const emailOf=x=>typeof x==='string'?x.trim().toLowerCase():'';
const emailOK=x=>x.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
const validPassword=x=>typeof x==='string' && x.length>=14 && x.length<=128;
const nameOK=x=>typeof x==='string'&&x.trim().length>=2&&x.trim().length<=100;
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const digest=x=>createHash('sha256').update(x).digest('hex');
async function hashPassword(password) {
 const salt=randomBytes(16).toString('hex');
 const key=await derive(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
 return salt+':'+key.toString('hex');
}
const dummy='00000000000000000000000000000000:'+ '00'.repeat(64);
async function verifyPassword(password,encoded) {
 const [salt,hex]=(encoded||dummy).split(':');
 const expected=Buffer.from(hex,'hex');
 const actual=await derive(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
 return expected.length===actual.length&&timingSafeEqual(expected,actual);
}
async function tx(fn) {
 const db=await pool.connect();
 try{await db.query('BEGIN');const result=await fn(db);await db.query('COMMIT');return result;}
 catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}finally{db.release();}
}
async function auth(req,res,next){
 const m=/^Bearer ([a-f0-9]{64})$/.exec(req.get('Authorization')||'');
 if(!m)throw fail(401,'Autenticación requerida');
 const {rows}=await pool.query('SELECT p.id,p.role,p.display_name,c.id AS client_id,b.id AS barber_id,b.active AS barber_active FROM auth_sessions s JOIN profiles p ON p.id=s.profile_id LEFT JOIN clients c ON c.profile_id=p.id LEFT JOIN barbers b ON b.profile_id=p.id WHERE s.token_hash=$1 AND s.expires_at>now() AND p.active',[digest(m[1])]);
 if(!rows[0])throw fail(401,'Sesión inválida o expirada');
 req.user=rows[0];req.tokenHash=digest(m[1]);next();
}
const allow=(...roles)=>(req,res,next)=>{if(!roles.includes(req.user.role)||(req.user.role==='barber'&&(!req.user.barber_id||!req.user.barber_active)))return next(fail(403,'Acceso no autorizado'));next();};
async function addAccount(db,{email,passwordHash,name,role}){
 const {rows:[profile]}=await db.query('INSERT INTO profiles(display_name,role) VALUES($1,$2) RETURNING id,display_name,role',[name,role]);
 await db.query('INSERT INTO auth_accounts(profile_id,email,password_hash) VALUES($1,$2,$3)',[profile.id,email,passwordHash]);
 if(role==='client')await db.query('INSERT INTO clients(profile_id,name) VALUES($1,$2)',[profile.id,name]);
 if(role==='barber')await db.query('INSERT INTO barbers(profile_id,name) VALUES($1,$2)',[profile.id,name]);
 return profile;
}
async function bootstrap(){
 const email=emailOf(env.BOOTSTRAP_ADMIN_EMAIL);
 const password=env.BOOTSTRAP_ADMIN_PASSWORD;
 if(!email&&!password)return;
 if(!emailOK(email)||!validPassword(password))throw new Error('Invalid bootstrap configuration');
 await tx(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(4928621)');
  if((await db.query("SELECT 1 FROM profiles WHERE role='admin' LIMIT 1")).rowCount)return;
  await addAccount(db,{email,passwordHash:await hashPassword(password),name:'Administrador DB',role:'admin'});
  console.log('Initial administrator created; remove bootstrap environment variables');
 });
}
app.get('/',(req,res)=>res.json({service:'deiby-barber-api',version:'1.12.0-alpha.1',environment:'development'}));
app.get('/health',async(req,res)=>{
 try{
  const {rowCount}=await pool.query("SELECT 1 FROM schema_migrations WHERE version='002_auth'");
  res.status(rowCount?200:503).json({status:rowCount?'ok':'not_ready',database:rowCount?'connected':'migration_required'});
 }catch{res.status(503).json({status:'unavailable'});}
});
app.post('/api/auth/login',async(req,res)=>{
 const email=emailOf(req.body?.email),password=req.body?.password;
 if(!emailOK(email)||typeof password!=='string'||password.length>128||password.length<1)throw fail(400,'Credenciales inválidas');
 const {rows:[account]}=await pool.query('SELECT a.password_hash,p.id,p.role,p.display_name,p.active FROM auth_accounts a JOIN profiles p ON p.id=a.profile_id WHERE a.email=$1',[email]);
 const valid=await verifyPassword(password,account?.password_hash);
 if(!account||!account.active||!valid)throw fail(401,'Credenciales inválidas');
 const token=randomBytes(32).toString('hex');
 await pool.query("INSERT INTO auth_sessions(token_hash,profile_id,expires_at) VALUES($1,$2,now()+interval '8 hours')",[digest(token),account.id]);
 res.json({token,expiresIn:28800,user:{id:account.id,role:account.role,name:account.display_name}});
});
app.post('/api/auth/logout',auth,async(req,res)=>{await tx(async db=>{await db.query('UPDATE push_devices SET enabled=false,updated_at=now() WHERE session_hash=$1 AND profile_id=$2',[req.tokenHash,req.user.id]);await db.query('DELETE FROM auth_sessions WHERE token_hash=$1',[req.tokenHash]);});res.status(204).end();});
app.get('/api/me',auth,(req,res)=>res.json({id:req.user.id,role:req.user.role,name:req.user.display_name,clientId:req.user.client_id,barberId:req.user.barber_id}));
app.post('/api/admin/accounts',auth,allow('admin'),async(req,res)=>{
 const {name,password,role}=req.body||{};const email=emailOf(req.body?.email);
 if(!nameOK(name)||!emailOK(email)||!validPassword(password)||!['client','barber'].includes(role))throw fail(400,'Datos inválidos. Contraseña mínima de 14 caracteres.');
 const passwordHash=await hashPassword(password);
 const profile=await tx(db=>addAccount(db,{email,passwordHash,name:name.trim(),role}));res.status(201).json(profile);
});
app.get('/api/catalog',async(req,res)=>{
 const [services,barbers]=await Promise.all([pool.query('SELECT id,name,price,duration_minutes FROM services WHERE active ORDER BY name'),pool.query('SELECT id,name FROM barbers WHERE active ORDER BY name')]);
 res.json({services:services.rows,barbers:barbers.rows,currency:'BOB',timezone:'America/La_Paz'});
});
app.post('/api/admin/services',auth,allow('admin'),async(req,res)=>{
 const {name,price,durationMinutes}=req.body||{};
 if(!nameOK(name)||!Number.isFinite(price)||price<0||price>100000||Math.abs(price*100-Math.round(price*100))>0.00001||!Number.isInteger(durationMinutes)||durationMinutes<15||durationMinutes>480||durationMinutes%15)throw fail(400,'Servicio inválido');
 const {rows:[s]}=await pool.query('INSERT INTO services(name,price,duration_minutes) VALUES($1,$2,$3) RETURNING id,name,price,duration_minutes',[name.trim(),price,durationMinutes]);res.status(201).json(s);
});
app.post('/api/admin/barber-hours',auth,allow('admin'),async(req,res)=>{
 const {barberId,weekday,opensAt,closesAt}=req.body||{};
 const time=/^(?:[01][0-9]|2[0-3]):(?:00|15|30|45)$/;
 if(!uuid(barberId)||!Number.isInteger(weekday)||weekday<0||weekday>6||!time.test(opensAt)||!time.test(closesAt)||opensAt>=closesAt)throw fail(400,'Horario inválido');
 await pool.query('INSERT INTO barber_hours(barber_id,weekday,opens_at,closes_at) VALUES($1,$2,$3,$4) ON CONFLICT(barber_id,weekday,opens_at) DO UPDATE SET closes_at=EXCLUDED.closes_at',[barberId,weekday,opensAt,closesAt]);res.status(201).json({ok:true});
});
app.get('/api/appointments',auth,allow('client','barber','admin'),async(req,res)=>{
 let condition='TRUE',values=[];
 if(req.user.role==='client'){condition='a.client_id=$1';values=[req.user.client_id];}
 if(req.user.role==='barber'){condition='a.barber_id=$1';values=[req.user.barber_id];}
 const {rows}=await pool.query('SELECT a.id,a.starts_at,a.ends_at,a.price,a.status,s.name AS service,b.name AS barber,c.name AS client FROM appointments a JOIN services s ON s.id=a.service_id JOIN barbers b ON b.id=a.barber_id JOIN clients c ON c.id=a.client_id WHERE '+condition+' ORDER BY a.starts_at DESC LIMIT 100',values);res.json(rows);
});
app.post('/api/appointments',auth,allow('client'),async(req,res)=>{
 const {barberId,serviceId,startsAt}=req.body||{};
 if(!req.user.client_id||!uuid(barberId)||!uuid(serviceId)||typeof startsAt!=='string'||!/T.*(?:Z|[+-]\d\d:\d\d)$/.test(startsAt))throw fail(400,'Reserva inválida');
 const start=new Date(startsAt),ms=start.getTime();
 if(!Number.isFinite(ms)||ms%900000!==0||ms<=Date.now()||ms>Date.now()+90*86400000)throw fail(400,'Elige un turno futuro de 15 minutos dentro de los próximos 90 días');
 const result=await tx(async db=>{
  const {rows:[service]}=await db.query('SELECT price,duration_minutes FROM services WHERE id=$1 AND active FOR SHARE',[serviceId]);
  if(!service)throw fail(404,'Servicio no disponible');
  const end=new Date(ms+service.duration_minutes*60000);
  await db.query('SELECT id FROM clients WHERE id=$1 FOR UPDATE',[req.user.client_id]);
  if((await db.query("SELECT 1 FROM appointments WHERE client_id=$1 AND status IN ('pending','confirmed') AND starts_at<$3 AND ends_at>$2 LIMIT 1",[req.user.client_id,start,end])).rowCount)throw fail(409,'Ya tienes una cita en ese horario');
  const {rowCount}=await db.query("SELECT 1 FROM barber_hours h JOIN barbers b ON b.id=h.barber_id AND b.active WHERE h.barber_id=$1 AND h.weekday=extract(dow FROM $2::timestamptz AT TIME ZONE 'America/La_Paz') AND ($2::timestamptz AT TIME ZONE 'America/La_Paz')::date=($3::timestamptz AT TIME ZONE 'America/La_Paz')::date AND h.opens_at<=($2::timestamptz AT TIME ZONE 'America/La_Paz')::time AND h.closes_at>=($3::timestamptz AT TIME ZONE 'America/La_Paz')::time LIMIT 1",[barberId,start,end]);
  if(!rowCount)throw fail(409,'Fuera del horario del barbero');
  const {rows:[appointment]}=await db.query('INSERT INTO appointments(client_id,barber_id,service_id,starts_at,ends_at,price) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,starts_at,ends_at,price,status',[req.user.client_id,barberId,serviceId,start,end,service.price]);
  await db.query("INSERT INTO appointment_slots(barber_id,slot_start,appointment_id) SELECT $1,t,$2 FROM generate_series($3::timestamptz,$4::timestamptz-interval '15 minutes',interval '15 minutes') t",[barberId,appointment.id,start,end]);return appointment;
 });res.status(201).json(result);
});
app.patch('/api/appointments/:id/status',auth,allow('client','barber','admin'),async(req,res)=>{
 const id=req.params.id,status=req.body?.status;
 if(!uuid(id)||!['confirmed','cancelled','completed','no_show'].includes(status))throw fail(400,'Estado inválido');
 const result=await tx(async db=>{
  const {rows:[a]}=await db.query('SELECT * FROM appointments WHERE id=$1 FOR UPDATE',[id]);
  if(!a)throw fail(404,'Reserva inexistente');
  if(req.user.role==='client'&&(a.client_id!==req.user.client_id||status!=='cancelled'))throw fail(403,'Acceso no autorizado');
  if(req.user.role==='barber'&&a.barber_id!==req.user.barber_id)throw fail(403,'Acceso no autorizado');
  if(a.status===status)return {id,status};
  if(status==='confirmed'&&new Date(a.starts_at)<=new Date())throw fail(409,'No puedes confirmar una cita pasada');
  const transitions={pending:['confirmed','cancelled'],confirmed:['cancelled','completed','no_show']};
  if(!transitions[a.status]?.includes(status))throw fail(409,'Transición no permitida');
  if(status==='completed'){
   await db.query('SELECT id FROM clients WHERE id=$1 FOR UPDATE',[a.client_id]);
   if(new Date(a.starts_at)>new Date())throw fail(409,'El turno todavía no comenzó');
   const {rows:[b]}=await db.query('SELECT commission_rate FROM barbers WHERE id=$1',[a.barber_id]);
   await db.query('UPDATE appointments SET status=$2,completed_at=now(),commission_amount=round(price*$3::numeric/100,2) WHERE id=$1',[id,status,b.commission_rate]);
   await db.query("INSERT INTO loyalty_entries(client_id,appointment_id,points,reason) VALUES($1,$2,1,'appointment_completed')",[a.client_id,id]);
   await require('./experience').qualify(db,a.client_id,id);
   if(Number(a.price)>0)await db.query("INSERT INTO cash_movements(direction,amount,description,appointment_id,created_by) VALUES('income',$1,'Servicio completado',$2,$3)",[a.price,id,req.user.id]);
  }else{
   await db.query('UPDATE appointments SET status=$2 WHERE id=$1',[id,status]);
   if(['cancelled','no_show'].includes(status))await db.query('DELETE FROM appointment_slots WHERE appointment_id=$1',[id]);
  }return {id,status};
 });res.json(result);
});
app.get('/api/loyalty',auth,allow('client'),async(req,res)=>{
 const {rows:[r]}=await pool.query('SELECT coalesce(sum(points),0)::integer AS points FROM loyalty_entries WHERE client_id=$1',[req.user.client_id]);res.json(r);
});
app.get('/api/admin/cash',auth,allow('admin'),async(req,res)=>{
 const {rows}=await pool.query('SELECT direction,sum(amount) AS total FROM cash_movements GROUP BY direction');res.json({currency:'BOB',totals:rows});
});
require('./business')(app,{pool,tx,auth,allow,fail,uuid,nameOK});
const mediaService=require('./media').register(app,{pool,auth,allow,fail,uuid,express});
require('./settings').register(app,{pool,tx,auth,allow,fail,uuid});
require('./club').register(app,{pool,tx,auth,allow,fail,uuid});
require('./analytics').register(app,{pool,auth,allow,fail});
require('./calendar').register(app,{pool,tx,auth,allow,fail,uuid});
require('./connect').register(app,{pool,auth,allow,fail,uuid});
require('./pay').register(app,{pool,tx,auth,allow,fail,uuid,express});
const pushSender=require('./push').register(app,{pool,auth,allow,fail});
require('./push-scheduler').register(app,{pool,sender:pushSender,fail});
require('./experience').register(app,{pool,tx,auth,allow,fail,uuid});
require('./booking-requests').register(app,{pool,tx,auth,allow,fail,uuid});
require('./onboarding').register(app,{pool,tx,auth,allow,fail,uuid,nameOK,emailOK,emailOf,validPassword,hashPassword,addAccount});
require('./style').register(app,{pool,tx,auth,allow,fail,uuid,express});
app.use('/alpha', express.static(require('node:path').join(__dirname,'public'), {setHeaders:res=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Robots-Tag','noindex, nofollow');}}));
app.use((req,res)=>res.status(404).json({error:'Ruta no encontrada'}));
app.use((e,req,res,next)=>{
 if(res.headersSent)return next(e);
 if(e.code==='23505')return res.status(409).json({error:'Registro o turno ya ocupado'});
 if(['23503','23514','22P02'].includes(e.code))return res.status(400).json({error:'Datos no válidos'});
 const status=Number.isInteger(e.status)&&e.status>=400&&e.status<500?e.status:500;
 if(status===500)console.error('Request failed',e.code||e.name);
 res.status(status).json({error:status===500?'Error interno':e.message});
});
async function start(){
 await pool.query("SELECT 1 FROM schema_migrations WHERE version='016_booking_proposals'").then(r=>{if(!r.rowCount)throw new Error('Required migration missing');});
 await bootstrap();
 const server=app.listen(Number(env.PORT)||10000,'0.0.0.0',()=>{console.log('Deiby API ready');void pushSender.probe().then(status=>console.log('FCM authentication:',status));void mediaService.probe().then(r=>console.log('R2 connectivity:',r.status)).catch(()=>console.warn('R2 connectivity: unavailable'));});
 process.once('SIGTERM',()=>server.close(()=>pool.end().then(()=>process.exit(0))));
}
start().catch(e=>{console.error('Startup failed:',e.code||e.name);process.exit(1);});
