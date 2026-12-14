'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,verify}=require('node:crypto');
const {createSender}=require('../fcm');
test('FCM scopes signed OAuth requests, caches credentials and validates sends without real delivery',async()=>{
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const raw=JSON.stringify({type:'service_account',project_id:'deiby-barber',client_email:'test@deiby-barber.iam.gserviceaccount.com',token_uri:'https://oauth2.googleapis.com/token',private_key:privateKey.export({format:'pem',type:'pkcs8'}),private_key_id:'test'});
 const calls=[];
 const request=async(url,o)=>{calls.push(url);if(url.includes('oauth2')){
 const [header,claims,sig]=o.body.get('assertion').split('.');
 assert.ok(verify('RSA-SHA256',Buffer.from(header+'.'+claims),publicKey,Buffer.from(sig,'base64url')));
 assert.equal(JSON.parse(Buffer.from(claims,'base64url')).scope,'https://www.googleapis.com/auth/firebase.messaging');
 return {ok:true,json:async()=>({access_token:'test-token',expires_in:3600})};
 }
 assert.equal(o.headers.Authorization,'Bearer test-token');const body=JSON.parse(o.body);assert.equal(body.validate_only,true);assert.equal(body.message.token,'test-device');return {ok:true};};
 const sender=createSender({raw,request});assert.equal(await sender.probe(),'authenticated');assert.equal(await sender.send('test-device',{dryRun:true}),true);assert.equal(calls.length,2);
});
test('FCM missing or invalid config does not make a network request',async()=>{const request=()=>{throw Error('unexpected network')};assert.equal(await createSender({raw:'',request}).probe(),'not_configured');assert.equal(await createSender({raw:'{}',request}).probe(),'invalid_configuration');});
