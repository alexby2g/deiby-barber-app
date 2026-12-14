'use strict';
const {createPrivateKey,sign}=require('node:crypto');
const PROJECT='deiby-barber',OAUTH='https://oauth2.googleapis.com/token';
const SCOPE='https://www.googleapis.com/auth/firebase.messaging';
const FCM='https://fcm.googleapis.com/v1/projects/'+PROJECT+'/messages:send';
const enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
function loadConfig(raw){
 if(!raw)return null;
 const c=JSON.parse(raw);
 if(c.type!=='service_account'||c.project_id!==PROJECT||!c.client_email?.endsWith('@'+PROJECT+'.iam.gserviceaccount.com')||c.token_uri!==OAUTH)throw Error('Invalid Firebase configuration');
 return {email:c.client_email,key:createPrivateKey(c.private_key),kid:c.private_key_id};
}
function createSender({raw=process.env.FIREBASE_SERVICE_ACCOUNT_JSON,request=globalThis.fetch,clock=Date.now}={}){
 let conf,invalid=false;
 try{conf=loadConfig(raw);}catch{invalid=true;}
 let cached=null,pending=null;
 async function token(){
  if(!conf)throw Error(invalid?'invalid_configuration':'not_configured');
  const now=Math.floor(clock()/1000);if(cached&&cached.expires>now+60)return cached.value;
  if(pending)return pending;
  pending=(async()=>{
   const payload=enc({alg:'RS256',typ:'JWT',kid:conf.kid})+'.'+enc({iss:conf.email,scope:SCOPE,aud:OAUTH,iat:now,exp:now+3600});
   const assertion=payload+'.'+sign('RSA-SHA256',Buffer.from(payload),conf.key).toString('base64url');
   const r=await request(OAUTH,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:AbortSignal.timeout(10000),redirect:'error'});
   if(!r.ok)throw Error('oauth_'+r.status);
   const d=await r.json();if(typeof d.access_token!=='string'||!Number.isFinite(d.expires_in))throw Error('invalid_oauth_response');
   cached={value:d.access_token,expires:now+d.expires_in};return cached.value;
  })();
  try{return await pending;}finally{pending=null;}
 }
 async function send(device,{title='Deiby Barber',body='Tienes una nueva notificación. Consulta la aplicación.',dryRun=false}={}){
  const bearer=await token();
  const message={token:device,notification:{title,body},android:{priority:'HIGH',ttl:'300s',notification:{channel_id:'db-appointments',sound:'default',visibility:'PRIVATE'}}};
  const r=await request(FCM,{method:'POST',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},body:JSON.stringify({validate_only:dryRun,message}),signal:AbortSignal.timeout(10000),redirect:'error'});
  if(!r.ok){if(r.status===401)cached=null;const d=await r.json().catch(()=>({}));const detail=d.error?.details?.find(x=>x['@type']==='type.googleapis.com/google.firebase.fcm.v1.FcmError');const e=Error('fcm_'+r.status);e.unregistered=detail?.errorCode==='UNREGISTERED';throw e;}
  return true;
 }
 async function probe(){if(!conf)return invalid?'invalid_configuration':'not_configured';try{await token();return 'authenticated';}catch(e){return /^oauth_\d+$/.test(e.message)?e.message:'unavailable';}}
 return {send,probe};
}
module.exports={createSender,loadConfig};
