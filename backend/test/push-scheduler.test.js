'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign}=require('node:crypto');
const {claimsOK,authenticator,candidatesSQL,claimSQL}=require('../push-scheduler');
const now=Math.floor(Date.now()/1000);
const valid={iss:'https://token.actions.githubusercontent.com',aud:'deiby-barber-notification-scheduler',repository:'alexby2g/deiby-barber-app',repository_id:'1495543766',ref:'refs/heads/main',workflow_ref:'alexby2g/deiby-barber-app/.github/workflows/db-notifications.yml@refs/heads/main',event_name:'schedule',iat:now,nbf:now-1,exp:now+300};
test('scheduler only trusts the specific main workflow and short-lived audience',()=>{
 assert.equal(claimsOK(valid,now),true);
 for(const bad of [{repository_id:'999'},{ref:'refs/heads/other'},{workflow_ref:'other'},{aud:'other'},{event_name:'pull_request'},{exp:now-1},{exp:now+3600}])assert.equal(claimsOK({...valid,...bad},now),false);
});
test('scheduler verifies actual RSA signature and refuses tampering',async()=>{
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});const key={...publicKey.export({format:'jwk'}),kid:'test'};
 const auth=authenticator(async()=>({ok:true,json:async()=>({keys:[key]})}));
 const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
 const h=enc({alg:'RS256',kid:'test'}),p=enc(valid),sig=sign('RSA-SHA256',Buffer.from(h+'.'+p),privateKey).toString('base64url');
 assert.equal(await auth('Bearer '+h+'.'+p+'.'+sig),true);
 assert.equal(await auth('Bearer '+h+'.'+enc({...valid,exp:now+301})+'.'+sig),false);
});
test('scheduler candidate and claim statements limit retries and honor local and marketing preferences',()=>{
 assert.ok(candidatesSQL.includes('e.local_plan ?'));assert.ok(candidatesSQL.includes('e.marketing_opt_in'));assert.ok(candidatesSQL.includes("a.status='confirmed'"));assert.ok(claimSQL.includes('attempts<3'));
});
