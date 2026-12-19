import {activitySummary,readNotice} from './activity.mjs';
import {inquiryService} from './inquiries.mjs';
import {createServer} from 'node:http';
import {randomUUID,randomBytes,createHash,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {openDb} from './db.mjs';
import {emailVerification} from './email-verification.mjs';
import {marketplace,Problem} from './market.mjs';
import {administration} from './admin.mjs';
import {pushService} from './push.mjs';
import {commerce} from './business.mjs';
import {trustService} from './trust.mjs';
import {growthService} from './growth.mjs';
import {commercialService} from './commercial.mjs';
import {betaRequestService,isBetaRequestCode} from './beta-requests.mjs';
import {pilotService,isPilotCode} from './pilot.mjs';
import {launchService} from './launch.mjs';
import {operationsService} from './operations.mjs';
import {financeService} from './finance.mjs';
import {warehouseService} from './warehouse.mjs';
import {hubService,HUB_PILOT_VERSION} from './hub.mjs';
import {paymentService,TERMS_VERSION,acceptedTerms,acceptTerms,requireTerms,requireTermsInput} from './payments.mjs';
const derive=promisify(scrypt);
const hash=t=>createHash('sha256').update(t).digest('hex');
const passwordHash=async(p,salt=randomBytes(16).toString('hex'))=>salt+':'+(await derive(p,salt,64)).toString('hex');
const checkPassword=async(p,s)=>{const [salt,h]=s.split(':');return timingSafeEqual(Buffer.from((await passwordHash(p,salt)).split(':')[1],'hex'),Buffer.from(h,'hex'))};
const bad=(m,s=400)=>{throw new Problem(m,s)};
const clean=(v,n=80)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>n)bad('Completa los datos solicitados.');return v.trim()};
const emailOf=v=>{const email=clean(v,150).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))bad('Correo inválido.');return email};
const passOf=v=>{if(typeof v!=='string'||v.length<10||v.length>128)bad('Usa una contraseña de 10 a 128 caracteres.');return v};
const sessionCookie=(token,age,secure)=>'ry_session='+token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(secure?'; Secure':'');
async function body(req,max=1100000){
 if(!String(req.headers['content-type']).startsWith('application/json'))bad('Se requiere JSON.',415);
 let size=0,parts=[];
 for await(const chunk of req){size+=chunk.length;if(size>max)bad('Archivo o solicitud demasiado grande.',413);parts.push(chunk)}
 try{const b=JSON.parse(Buffer.concat(parts));if(!b||typeof b!=='object'||Array.isArray(b))bad('Datos inválidos.');return b}catch{bad('Datos inválidos.')}
}
const files={'/descargar':['downloads/index.html','text/html; charset=utf-8'],'/descargar/':['downloads/index.html','text/html; charset=utf-8'],'/descargar.css':['downloads/download.css','text/css; charset=utf-8'],'/descargar/qr.png':['downloads/qr.png','image/png'],'/.well-known/assetlinks.json':['downloads/assetlinks.json','application/json; charset=utf-8'],'/mascot-welcome.webp':['mascot-welcome.webp','image/webp'],'/mascot-guide.webp':['mascot-guide.webp','image/webp'],'/mascot-success.webp':['mascot-success.webp','image/webp'],'/mascot-safety.webp':['mascot-safety.webp','image/webp'],'/mascot-solidary.webp':['mascot-solidary.webp','image/webp'],'/document.css':['document.css','text/css; charset=utf-8'],'/document.js':['document.js','text/javascript; charset=utf-8'],'/terms.html':['terms.html','text/html; charset=utf-8'],'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/manifest.webmanifest':['manifest.webmanifest','application/manifest+json'],'/sw.js':['sw.js','text/javascript; charset=utf-8'],'/icon-192.png':['icon-192.png','image/png'],'/icon-512.png':['icon-512.png','image/png'],'/offline.html':['offline.html','text/html; charset=utf-8'],'/logo.svg':['logo.svg','image/svg+xml'],'/ui-icons.svg':['ui-icons.svg','image/svg+xml'],'/hero-mascot.webp':['hero-mascot.webp','image/webp'],'/hero-community.webp':['hero-community.webp','image/webp'],'/dm-sans-regular.woff':['dm-sans-regular.woff','font/woff'],'/dm-sans-bold.woff':['dm-sans-bold.woff','font/woff'],'/dm-sans-OFL.txt':['dm-sans-OFL.txt','text/plain; charset=utf-8']};
export async function makeServer({db,secure=process.env.NODE_ENV==='production',invite=process.env.BETA_INVITE||'',pushOptions,emailOptions}={}) {
 db??=await openDb();const market=marketplace(db),admin=administration(db),push=pushService(db,pushOptions),business=commerce(db,market),trust=trustService(db,admin),growth=growthService(db,market,business,admin),commercial=commercialService(db,admin),payments=paymentService(db),hub=hubService(db,admin),warehouse=warehouseService(db,admin),finance=financeService(db,admin),operations=operationsService(db,admin),launch=launchService(db,admin),pilot=pilotService(db,admin);
 const inquiries=inquiryService(db,admin);
 const verification=await emailVerification(db,emailOptions),betaRequests=await betaRequestService(db,admin);
 const rates=new Map();
 function limit(key,max,ms){const now=Date.now();if(rates.size>5000)for(const [k,v] of rates)if(v.until<=now)rates.delete(k);if(rates.size>10000)rates.clear();let x=rates.get(key);if(!x||x.until<=now)x={count:0,until:now+ms};rates.set(key,x);if(++x.count>max)bad('Demasiados intentos, espera unos minutos.',429)}
 // Private invalidation stream: no message text, order id or user data is transmitted.
 // Each update is retrieved through the existing authenticated API.
 const liveClients=new Map();let liveCount=0;
 function liveStream(req,res,u,token){
  let clients=liveClients.get(u.id);if(!clients){clients=new Set();liveClients.set(u.id,clients)}
  if(clients.size>=5||liveCount>=200){if(!clients.size)liveClients.delete(u.id);bad('Demasiadas conexiones de actividad.',429)}
  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-store, no-transform','X-Accel-Buffering':'no','Connection':'keep-alive'});
  res.flushHeaders();res.write('retry: 3000\n: connected\n\n');
  const client={res,token};clients.add(client);liveCount++;
  const heartbeat=setInterval(()=>{if(!res.writableEnded)res.write(': heartbeat\n\n')},15000);
  const expiry=setTimeout(()=>res.end(),60000);
  res.on('close',()=>{clearInterval(heartbeat);clearTimeout(expiry);if(clients.delete(client))liveCount--;if(!clients.size)liveClients.delete(u.id)});
 }
 async function signal(id){
  const clients=liveClients.get(id);if(!clients?.size)return;
  for(const c of [...clients]){
   try{const valid=(await db.query('SELECT 1 FROM ry_sessions WHERE token=? AND user_id=? AND expires>?',c.token,id,Date.now())).length;
    if(!valid||!c.res.writable||c.res.writableEnded)c.res.end();else if(!c.res.write('event: activity\ndata: refresh\n\n'))c.res.end();
   }catch{c.res.end()}
  }
 }
 const signalAdmin=async()=>{const [owner]=await db.query('SELECT claimed_by FROM ry_admin_claim WHERE id=1');if(owner?.claimed_by)await signal(owner.claimed_by)};
 const rawSession=req=>(req.headers.cookie||'').match(/(?:^|;\s*)ry_session=([a-f0-9]{64})(?:;|$)/)?.[1];
 const tokenOf=req=>rawSession(req)?hash(rawSession(req)):null;
 async function user(req){const raw=rawSession(req);if(!raw)return null;const rows=await db.query('SELECT u.id,u.name,u.email,u.city FROM ry_sessions s JOIN ry_users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?',hash(raw),Date.now());const u=rows[0];return u?{...u,admin:await admin.isAdmin(u.id),termsAccepted:await acceptedTerms(db.query,u.id),emailVerified:await verification.verified(u)}:null}
 async function session(res,u,q=db.query){const token=randomBytes(32).toString('hex');await q('DELETE FROM ry_sessions WHERE expires<=?',Date.now());await q('INSERT INTO ry_sessions(token,user_id,expires) VALUES(?,?,?)',hash(token),u.id,Date.now()+7*86400000);res.setHeader('Set-Cookie',sessionCookie(token,604800,secure))}
 const srv=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Permissions-Policy','geolocation=(self), camera=(), microphone=()');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  res.setHeader('Cache-Control','no-store');
  const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))};
  try{
   const url=new URL(req.url,'http://local'),path=url.pathname,method=req.method;
   if(method==='GET'&&path==='/healthz')return send({ok:true,app:'RindeYa',version:'0.18.2'});
   if(method==='GET'&&path==='/api/config')return send({inviteRequired:!!invite,betaRequestsEnabled:betaRequests.enabled&&!!invite,pushPublicKey:push.publicKey,termsVersion:TERMS_VERSION,hubPilotVersion:HUB_PILOT_VERSION,emailVerificationEnabled:verification.enabled,emailVerificationRequired:verification.required,version:'0.18.2'});
   if((method==='GET'||method==='HEAD')&&path==='/descargar/RindeYa.apk'){
    const apk=await readFile(new URL('./public/downloads/RindeYa-Beta.apk',import.meta.url));
    res.writeHead(200,{'Content-Type':'application/vnd.android.package-archive','Content-Disposition':'attachment; filename="RindeYa-Beta.apk"','Content-Length':apk.length});
    return res.end(method==='HEAD'?undefined:apk);
   }
   if(method==='GET'&&files[path]){const [f,type]=files[path];res.writeHead(200,{'Content-Type':type});return res.end(await readFile(new URL('./public/'+f,import.meta.url)))}
   if(method==='GET'&&path==='/api/listings')return send(await market.listings());
   if(method==='GET'&&path==='/api/businesses')return send(await business.directory());
   const storefront=path.match(/^\/api\/business\/([a-f0-9-]+)$/);
   if(method==='GET'&&storefront)return send(await business.publicProfile(storefront[1]));
   const image=path.match(/^\/api\/images\/([a-f0-9-]+)(?:\/([0-3]))?$/);
   if(method==='GET'&&image){const pos=Number(image[2]||0);let item=await market.image(image[1],pos);if(!item?.image&&rawSession(req))item=await market.image(image[1],pos,await user(req));if(!item?.image)bad('Foto no encontrada.',404);const [,type,encoded]=item.image.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/)||[];if(!encoded)bad('Foto inválida.',404);res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});return res.end(Buffer.from(encoded,'base64'))}
   const availability=path.match(/^\/api\/listings\/([a-f0-9-]+)\/availability$/);
   if(method==='GET'&&availability)return send(await market.availability(availability[1],await user(req)));
   if(method==='POST'){
    // Same-origin requests only, plus JSON requirement; cookies never exposed to JavaScript.
    if(req.headers['sec-fetch-site']==='cross-site')bad('Origen no permitido.',403);
    if(req.headers.origin){let host;try{host=new URL(req.headers.origin).host}catch{bad('Origen no permitido.',403)}if(host!==req.headers.host)bad('Origen no permitido.',403)}
    if(path==='/api/beta/request'){if(!invite)bad('El registro está abierto. Crea tu cuenta directamente.',409);limit('beta-request:'+req.socket.remoteAddress,12,600000);const b=await body(req,5000);const result=await betaRequests.request(b);send(result,201);signalAdmin().catch(()=>{});return}
    if(path==='/api/beta/status'){limit('beta-status:'+req.socket.remoteAddress,120,600000);const b=await body(req,1000);return send(await betaRequests.track(b.code))}
    if(path==='/api/register'||path==='/api/login'){
     limit('auth:'+req.socket.remoteAddress,30,600000);
     const b=await body(req),email=emailOf(b.email),password=passOf(b.password);
     limit('auth-email:'+email,12,600000);
     if(path==='/api/register'){
      if(b.confirm!==undefined&&b.confirm!==password)bad('Las contraseñas no coinciden.');
      const individual=isPilotCode(b.invite),requested=isBetaRequestCode(b.invite);
      if(!individual&&!requested&&invite&&(typeof b.invite!=='string'||!timingSafeEqual(Buffer.from(hash(b.invite.trim())),Buffer.from(hash(invite)))))bad('Invitación de registro inválida. Usa el código de la beta, no la clave de administrador.',403);
      requireTermsInput(b);
      const u={id:randomUUID(),name:clean(b.name),email,city:clean(b.city)};
      if((await db.query('SELECT id FROM ry_users WHERE email=?',email)).length)bad('El correo ya está registrado.',409);
      try{const ph=await passwordHash(password);await db.transaction(async q=>{await q('INSERT INTO ry_users(id,name,email,password,city,created_at) VALUES(?,?,?,?,?,?)',u.id,u.name,u.email,ph,u.city,Date.now());await acceptTerms(q,u.id,b);if(individual)await pilot.redeem(q,b.invite,u.id);if(requested)await betaRequests.redeem(q,b.invite,u)})}catch(e){if(e.code==='23505'||String(e.message).includes('UNIQUE constraint'))bad('El correo ya está registrado.',409);throw e}
      await session(res,u);return send({...u,termsAccepted:true,emailVerified:false},201);
     }
     const u=await db.transaction(async q=>{const u=(await q('SELECT id,name,email,password,city FROM ry_users WHERE email=?'+db.lock,email))[0];if(!u||!await checkPassword(password,u.password))bad('Correo o contraseña incorrectos.',401);delete u.password;await session(res,u,q);return u});return send({...u,admin:await admin.isAdmin(u.id),termsAccepted:await acceptedTerms(db.query,u.id),emailVerified:await verification.verified(u)});
    }
    if(path==='/api/recover'){
     limit('recover:'+req.socket.remoteAddress,20,600000);const b=await body(req),email=emailOf(b.email),password=passOf(b.password);limit('recover-email:'+email,8,600000);
     const code=typeof b.code==='string'?b.code.replace(/\s|-/g,'').toLowerCase():'';
     if(!/^[a-f0-9]{32}$/.test(code))bad('Correo o código de recuperación incorrectos.',401);
     await db.transaction(async q=>{const u=(await q('SELECT id,password FROM ry_users WHERE email=?'+db.lock,email))[0];const r=u&&(await q('SELECT token_hash FROM ry_recovery_codes WHERE user_id=?',u.id))[0];if(!r||!timingSafeEqual(Buffer.from(r.token_hash),Buffer.from(hash(code))))bad('Correo o código de recuperación incorrectos.',401);
      await q('UPDATE ry_users SET password=? WHERE id=?',await passwordHash(password),u.id);await q('DELETE FROM ry_recovery_codes WHERE user_id=?',u.id);await q('DELETE FROM ry_sessions WHERE user_id=?',u.id);
     });res.setHeader('Set-Cookie',sessionCookie('',0,secure));return send({ok:true});
    }
    if(path==='/api/logout'){await body(req);const raw=(req.headers.cookie||'').match(/(?:^|;\s*)ry_session=([a-f0-9]{64})(?:;|$)/)?.[1];if(raw)await db.query('DELETE FROM ry_sessions WHERE token=?',hash(raw));res.setHeader('Set-Cookie',sessionCookie('',0,secure));return send({ok:true})}
   }
   const u=await user(req);
   if(method==='GET'&&path==='/api/me')return send(u);
   if(!path.startsWith('/api/'))bad('Página no encontrada.',404);
   if(!u)bad('Inicia sesión para continuar.',401);
   if(method==='GET'&&path==='/api/activity-stream')return liveStream(req,res,u,tokenOf(req));
   if(method==='GET'&&path==='/api/activity-summary')return send(await activitySummary(db,u,{betaEnabled:!!invite&&betaRequests.enabled}));
   const noticeRead=path.match(/^\/api\/notifications\/([a-f0-9-]+)\/read$/);
   if(method==='GET'&&path==='/api/security/email')return send(await verification.status(u));
   if(method==='GET'&&path==='/api/security/sessions'){const sessions=await db.query('SELECT COUNT(*) AS n FROM ry_sessions WHERE user_id=? AND token<>? AND expires>?',u.id,tokenOf(req),Date.now());return send({otherSessions:Number(sessions[0].n)})}
   if(method==='GET'&&path==='/api/push')return send(await push.status(tokenOf(req)));
   const edit=path.match(/^\/api\/listings\/([a-f0-9-]+)\/edit$/);
   if(method==='GET'&&edit)return send(await market.editable(u,edit[1]));
   const memberCancel=path.match(/^\/api\/memberships\/([a-f0-9-]+)\/cancel$/);
   const memberAdmin=path.match(/^\/api\/admin\/memberships\/([a-f0-9-]+)$/);
   if(method==='GET'&&path==='/api/my-plan')return send(await commercial.mine(u));
   if(method==='GET'&&path==='/api/advanced-stats')return send(await commercial.advanced(u,Number(url.searchParams.get('days')||30)));
   const preference=path.match(/^\/api\/preferences\/(favorite|follow)\/([a-f0-9-]+)$/);
   const promoListing=path.match(/^\/api\/listings\/([a-f0-9-]+)\/promotion$/);
   const promoCancel=path.match(/^\/api\/promotions\/([a-f0-9-]+)\/cancel$/);
   const promoAdmin=path.match(/^\/api\/admin\/promotions\/([a-f0-9-]+)$/);
   const chatRead=path.match(/^\/api\/orders\/([a-f0-9-]+)\/messages-read$/);
   if(method==='GET'&&path==='/api/preferences')return send(await growth.preferences(u));
   if(method==='GET'&&path==='/api/saved')return send(await growth.saved(u));
   if(method==='GET'&&promoListing)return send(await growth.mine(u,promoListing[1]));
   const trustOrder=path.match(/^\/api\/orders\/([a-f0-9-]+)\/(dispute|guarantee)$/);
   const profileReview=path.match(/^\/api\/admin\/profile-review\/([a-f0-9-]+)$/);
   if(method==='GET'&&trustOrder)return send(await (trustOrder[2]==='dispute'?trust.dispute(u,trustOrder[1]):trust.guarantee(u,trustOrder[1])));
   if(method==='GET'&&path==='/api/my-review')return send(await trust.myReview(u));
   if(method==='GET'&&path==='/api/my-business')return send(await business.mine(u));
   if(method==='GET'&&path==='/api/my-stats')return send(await business.stats(u,Number(url.searchParams.get('days')||30)));
   if(method==='GET'&&path==='/api/mine')return send(await market.listings(u.id));
   if(method==='GET'&&path==='/api/orders')return send(await market.orders(u));
   const payment=path.match(/^\/api\/orders\/([a-f0-9-]+)\/payment$/);
   const qrImage=path.match(/^\/api\/orders\/([a-f0-9-]+)\/payment-qr\/([a-f0-9-]+)$/);
   if(method==='GET'&&payment)return send(await payments.details(u,payment[1]));
   if(method==='GET'&&qrImage){const data=await payments.image(u,qrImage[1],qrImage[2]);const [,type,encoded]=data.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/)||[];if(!encoded)bad('QR no disponible.',404);res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store, private','Content-Disposition':'inline'});return res.end(Buffer.from(encoded,'base64'))}

   const pilotRevoke=path.match(/^\/api\/admin\/pilot\/invites\/([a-f0-9-]+)\/revoke$/);
   const pilotFollowup=path.match(/^\/api\/admin\/pilot\/participants\/([a-f0-9-]+)$/);
   if(method==='GET'&&path==='/api/my-pilot')return send(await pilot.mine(u));
   const betaDecision=path.match(/^\/api\/admin\/beta-requests\/([a-f0-9-]+)$/);
   if(method==='GET'&&path==='/api/admin/beta-requests')return send(await betaRequests.queue(u));
   if(method==='GET'&&path==='/api/admin/pilot')return send(await pilot.overview(u));
   const launchTask=path.match(/^\/api\/admin\/launch\/([a-z-]+)$/);
   if(method==='GET'&&path==='/api/admin/launch')return send(await launch.overview(u));
   if(method==='GET'&&launchTask)return send(await launch.history(u,launchTask[1]));
   const operationsDoc=path.match(/^\/api\/admin\/operations\/document\/(plan|agreement|label|move|settlement)\/([a-f0-9-]+)$/);
   const operationsQr=path.match(/^\/api\/admin\/operations\/qr\/([a-f0-9-]+)$/);
   const ownerTrack=path.match(/^\/api\/hub\/([a-f0-9-]+)\/(track|summary)$/);
   const sendPrivate=(content,type)=>{res.writeHead(200,{'Content-Type':type,'Cache-Control':'private, no-store'});res.end(content)};
   if(method==='GET'&&path==='/api/admin/operations')return send(await operations.overview(u));
   if(method==='GET'&&path==='/api/admin/operations/lookup')return send(await operations.lookup(u,url.searchParams.get('code')));
   if(method==='GET'&&operationsDoc)return sendPrivate(await operations.document(u,operationsDoc[1],operationsDoc[2]),'text/html; charset=utf-8');
   if(method==='GET'&&operationsQr)return sendPrivate(await operations.qr(u,operationsQr[1]),'image/svg+xml; charset=utf-8');
   if(method==='GET'&&ownerTrack)return ownerTrack[2]==='track'?send(await operations.tracking(u,ownerTrack[1])):sendPrivate(await operations.ownerDocument(u,ownerTrack[1]),'text/html; charset=utf-8');
   const financeOp=path.match(/^\/api\/admin\/finance\/operations\/([a-f0-9-]+)$/);
   const financeVoid=path.match(/^\/api\/admin\/finance\/cash\/([a-f0-9-]+)\/void$/);
   if(method==='GET'&&path==='/api/admin/finance')return send(await finance.overview(u));
   if(method==='GET'&&financeOp)return send(await finance.history(u,financeOp[1]));
   const warehousePlanCancel=path.match(/^\/api\/admin\/warehouse\/plans\/([a-f0-9-]+)\/cancel$/);
   const warehouseLot=path.match(/^\/api\/admin\/warehouse\/simulation\/([a-f0-9-]+)$/);
   const warehouseMove=path.match(/^\/api\/admin\/warehouse\/simulation\/([a-f0-9-]+)\/move$/);
   if(method==='GET'&&path==='/api/admin/warehouse')return send(await warehouse.overview(u));
   if(method==='GET'&&warehouseLot)return send(await warehouse.simulationDetail(u,warehouseLot[1]));
   if(method==='GET'&&path==='/api/my-hub')return send(await hub.mine(u));
   const hubWithdraw=path.match(/^\/api\/hub\/([a-f0-9-]+)\/withdraw$/);
   const hubReview=path.match(/^\/api\/admin\/hub\/([a-f0-9-]+)$/);
   if(method==='GET'&&path==='/api/admin')return send({...await admin.overview(u),...await trust.adminQueue(u),...await growth.queue(u),...await commercial.queue(u),...await hub.queue(u)});
   if(method==='GET'&&path==='/api/my-reputation'){const r=await market.reputation(u.id);return send({average:r.average,count:r.count})}
   if(method==='GET'&&path==='/api/notifications'){
    const [orderNotices,inquiryNotices]=await Promise.all([market.notifications(u),inquiries.notices(u)]);
    return send([...orderNotices,...inquiryNotices].sort((a,b)=>Number(!!a.read_at)-Number(!!b.read_at)||Number(b.created_at)-Number(a.created_at)||b.id.localeCompare(a.id)).slice(0,100));
   }
   const inquiryListing=path.match(/^\/api\/listings\/([a-f0-9-]+)\/inquiry$/);
   const inquiryThread=path.match(/^\/api\/inquiries\/([a-f0-9-]+)(?:\/(messages|read|block|report))?$/);
   const inquiryReport=path.match(/^\/api\/admin\/inquiry-reports\/([a-f0-9-]+)$/);
   if(method==='GET'&&path==='/api/inquiries')return send(await inquiries.inbox(u));
   if(method==='GET'&&path==='/api/admin/inquiry-reports')return send(await inquiries.reports(u));
   if(method==='GET'&&inquiryListing)return send(await inquiries.forListing(u,inquiryListing[1]));
   if(method==='GET'&&inquiryThread&&!inquiryThread[2])return send(await inquiries.conversation(u,inquiryThread[1],url.searchParams.has('known')?url.searchParams.get('known').slice(0,80):undefined,url.searchParams.get('before')?.slice(0,80)));
   const messages=path.match(/^\/api\/orders\/([a-f0-9-]+)\/messages$/);
   if(method==='GET'&&messages)return send(await market.messages(u,messages[1]));
   const conversation=path.match(/^\/api\/orders\/([a-f0-9-]+)\/conversation$/);
   if(method==='GET'&&conversation){const known=url.searchParams.get('known');return send(await market.conversation(u,conversation[1],known===null?undefined:known.slice(0,80)))}
   if(method==='POST'){
    limit('write:'+u.id,120,60000);
    const b=await body(req,(path==='/api/listings'||edit)?4200000:1100000);
    if(path==='/api/push/enable'){limit('push:'+u.id,10,60000);return send(await push.enable(tokenOf(req),b))}
    if(path==='/api/push/disable')return send(await push.disable(tokenOf(req)));
    if(path==='/api/security/email/send'){limit('email-send:'+u.id,8,3600000);limit('email-send-global',80,3600000);return send(await verification.send(u,tokenOf(req)))}
    if(path==='/api/security/email/confirm'){limit('email-confirm:'+u.id,20,900000);return send(await verification.confirm(u,tokenOf(req),b.code))}
    if(['/api/security/recovery','/api/security/password','/api/security/sessions'].includes(path)){
     limit('security:'+u.id,8,600000);const password=passOf(b.current);
     const change=path.endsWith('/password'),next=change?passOf(b.password):null;
     const result=await db.transaction(async q=>{const account=(await q('SELECT password FROM ry_users WHERE id=?'+db.lock,u.id))[0];const valid=(await q('SELECT token FROM ry_sessions WHERE token=? AND expires>?',tokenOf(req),Date.now()))[0];if(!valid||!account||!await checkPassword(password,account.password))bad('Contraseña actual incorrecta o sesión vencida.',401);
      if(path==='/api/security/sessions'){await q('DELETE FROM ry_sessions WHERE user_id=? AND token<>?',u.id,tokenOf(req));return {ok:true,otherSessions:0}}
      if(change){if(next===password)bad('Elige una contraseña diferente.');await q('UPDATE ry_users SET password=? WHERE id=?',await passwordHash(next),u.id);await q('DELETE FROM ry_recovery_codes WHERE user_id=?',u.id);await q('DELETE FROM ry_sessions WHERE user_id=?',u.id);return {ok:true}}
      const code=randomBytes(16).toString('hex');await q('INSERT INTO ry_recovery_codes(user_id,token_hash,created_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,created_at=excluded.created_at',u.id,hash(code),Date.now());return {code};
     });if(change)res.setHeader('Set-Cookie',sessionCookie('',0,secure));return send(result);
    }
    const notify=(result,status=200)=>{const {recipient,recipients=[],...data}=result;send(data,status);for(const id of new Set([recipient,...recipients].filter(Boolean))){signal(id).catch(()=>{});push.send(id).catch(()=>console.warn('Notificación push no enviada.'))}signal(u.id).catch(()=>{})};
    if(path==='/api/terms/accept'){await acceptTerms(db.query,u.id,b);return send({termsAccepted:true})}
    if(payment){limit('payment:'+u.id,20,60000);return notify(await payments.action(u,payment[1],b))}
    if(path==='/api/my-pilot'){limit('pilot-join:'+u.id,8,600000);return send(await pilot.join(u,b),201)}
    if(path==='/api/my-pilot/withdraw')return send(await pilot.withdraw(u));
    if(betaDecision){send(await betaRequests.decide(u,betaDecision[1],b.action));signalAdmin().catch(()=>{});return}
    if(path==='/api/admin/pilot/invites')return send(await pilot.create(u,b),201);
    if(pilotRevoke)return send(await pilot.revoke(u,pilotRevoke[1]));
    if(pilotFollowup)return send(await pilot.followup(u,pilotFollowup[1],b));
    if(launchTask)return send(await launch.update(u,launchTask[1],b));
    if(path==='/api/admin/finance/rates')return send(await finance.rates(u,b),201);
    if(path==='/api/admin/finance/operations')return send(await finance.quote(u,b),201);
    if(financeOp)return send(await finance.transition(u,financeOp[1],b));
    if(path==='/api/admin/finance/cash')return send(await finance.addCash(u,b),201);
    if(financeVoid)return send(await finance.voidCash(u,financeVoid[1],b));
    if(path==='/api/admin/warehouse/plans')return send(await warehouse.plan(u,b),201);
    if(warehousePlanCancel)return send(await warehouse.cancelPlan(u,warehousePlanCancel[1],b));
    if(path==='/api/admin/warehouse/simulation')return send(await warehouse.createSimulation(u,b),201);
    if(warehouseMove)return send(await warehouse.simulationMove(u,warehouseMove[1],b));
    if(path==='/api/my-hub'){limit('hub-request:'+u.id,10,600000);return send(await hub.request(u,b),201)}
    if(hubWithdraw)return send(await hub.withdraw(u,hubWithdraw[1]));
    if(hubReview)return send(await hub.decide(u,hubReview[1],b));
    if(path==='/api/my-plan'){limit('membership:'+u.id,10,600000);return send(await commercial.request(u,b),201)}
    if(memberCancel)return send(await commercial.cancel(u,memberCancel[1]));
    if(memberAdmin)return send(await commercial.decide(u,memberAdmin[1],b));
    if(path==='/api/admin/commercial-config')return send(await commercial.config(u,b));
    if(preference)return send(await growth.setPreference(u,preference[1],preference[2],b.enabled));
    if(promoListing){limit('promotion:'+u.id,15,600000);return send(await growth.request(u,promoListing[1],b.days),201)}
    if(promoCancel)return send(await growth.cancel(u,promoCancel[1]));
    if(promoAdmin)return send(await growth.decide(u,promoAdmin[1],b));
    if(chatRead){const {recipient,...result}=await market.readChat(u,chatRead[1],b.message);send(result);if(recipient)signal(recipient).catch(()=>{});return}
    if(trustOrder)return notify(await (trustOrder[2]==='dispute'?trust.disputeAction(u,trustOrder[1],b):trust.acknowledge(u,trustOrder[1],b.stage)));
    if(path==='/api/my-review'){limit('profile-review:'+u.id,6,600000);return send(await trust.requestReview(u,b),201)}
    if(profileReview)return send(await trust.decideReview(u,profileReview[1],b));
    if(path==='/api/my-business')return send(await business.save(u,b));
    const moderateBusiness=path.match(/^\/api\/admin\/business\/([a-f0-9-]+)$/);
    if(moderateBusiness)return send(await admin.moderateBusiness(u,moderateBusiness[1],b.hidden,b.reason));
    if(edit){await verification.require(u);await requireTerms(db.query,u.id);return send(await market.edit(u,edit[1],b))}
    if(availability)return send(await market.block(u,availability[1],b));
    if(path==='/api/listings'){await verification.require(u);await requireTerms(db.query,u.id);return send(await market.publish(u,b),201)}
    if(path==='/api/admin/claim'){limit('admin-claim:'+u.id,5,600000);limit('admin-claim-global',20,600000);return send(await admin.claim(u,b.code))}
    const moderate=path.match(/^\/api\/admin\/listings\/([a-f0-9-]+)$/);
    if(moderate)return send(await admin.moderate(u,moderate[1],b.hidden,b.reason));
    const report=path.match(/^\/api\/listings\/([a-f0-9-]+)\/report$/);
    if(report){send(await admin.report(u,report[1],b.reason,b.detail),201);signalAdmin().catch(()=>{});return}
    const resolve=path.match(/^\/api\/admin\/reports\/([a-f0-9-]+)$/);
    if(resolve){send(await admin.resolve(u,resolve[1],b.status));signalAdmin().catch(()=>{});return}
    const review=path.match(/^\/api\/orders\/([a-f0-9-]+)\/review$/);
    if(review)return send(await market.rate(u,review[1],b.stars,''),201);
    if(path==='/api/notifications/read'){await Promise.all([market.readNotifications(u),inquiries.readNotices(u)]);send({ok:true});signal(u.id).catch(()=>{});return}
    if(noticeRead){send(await readNotice(db,u,noticeRead[1]));signal(u.id).catch(()=>{});return}
    if(inquiryListing){await requireTerms(db.query,u.id);limit('inquiry-start:'+u.id,15,60000);return notify(await inquiries.start(u,inquiryListing[1],b.text),201)}
    if(inquiryThread){
     const [,id,action]=inquiryThread;
     if(action==='messages'){await requireTerms(db.query,u.id);limit('inquiry-send:'+u.id,45,60000);return notify(await inquiries.send(u,id,b.text),201)}
     if(action==='read')return send(await inquiries.read(u,id,b.message));
     if(action==='block'){limit('inquiry-block:'+u.id,15,60000);const {recipient,...result}=await inquiries.block(u,id,b.active);send(result);signal(recipient).catch(()=>{});signal(u.id).catch(()=>{});return}
     if(action==='report'){limit('inquiry-report:'+u.id,8,600000);send(await inquiries.report(u,id,b),201);signalAdmin().catch(()=>{});return}
    }
    if(inquiryReport){send(await inquiries.resolve(u,inquiryReport[1],b.status));signalAdmin().catch(()=>{});return}
    if(messages){limit('chat-message:'+u.id,45,60000);return notify(await market.sendMessage(u,messages[1],b.text),201)}
    const route=path.match(/^\/api\/(listings|orders)\/([a-f0-9-]+)\/(request|toggle|action)$/);
    if(route){const [,type,id,cmd]=route;
     if(type==='listings'&&cmd==='toggle'){if(b.active===true)await verification.require(u);return send(await market.toggle(u,id,b.active))}
     if(type==='listings'&&cmd==='request'){await requireTerms(db.query,u.id);return notify(await market.request(u,id,b),201)}
     if(type==='orders'&&cmd==='action'){if(b.action==='accept')await requireTerms(db.query,u.id);if(b.action==='pickup')limit('pickup:'+u.id+':'+id,8,300000);return notify(await market.action(u,id,b.action,b.code))}
    }
   }
   bad('Ruta no encontrada.',404);
  }catch(e){if(!e.status)console.error(e.message);if(!res.headersSent)send({error:e.status?e.message:'No se pudo completar la operación.'},e.status||500);else res.end()}
 });
 return srv;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.env.NODE_ENV==='production'&&!process.env.DATABASE_URL)throw new Error('DATABASE_URL required for production');
 if(process.env.NODE_ENV==='production'&&!process.env.BETA_INVITE)throw new Error('BETA_INVITE required for private beta');
 const db=await openDb();const server=await makeServer({db});server.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('RindeYa listo'));
 process.once('SIGTERM',()=>server.close(async()=>{await db.close();process.exit(0)}));
}
