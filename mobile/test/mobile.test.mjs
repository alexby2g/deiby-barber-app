import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const load=f=>readFile(new URL('../'+f,import.meta.url),'utf8');
test('mobile packages the complete existing authenticated UI locally',async()=>{
 const [markup,js]=await Promise.all([load('src/generated/markup.html'),load('src/generated/legacy-app.js')]);
 for(const id of ['loginForm','dashboard','workspace','nav','logout','notice'])assert.ok(markup.includes('id="'+id+'"'));
 assert.ok(!/<script\b/i.test(markup));assert.ok(markup.includes('2.8 MOBILE ALPHA'));
 for(const name of ['agenda','book','club','store','gaming','media','settings','analytics','calendar','connect','pay'])assert.match(js,new RegExp('async function '+name+'\\('));
 assert.ok(!/\bfetch\(/.test(js));assert.ok(js.includes('await saveReport(blob,'));
});
test('native config loads local assets and disallows cleartext',async()=>{
 const c=JSON.parse(await load('capacitor.config.json'));assert.equal(c.appId,'com.agrstudio.deibybarber');assert.equal(c.webDir,'dist');assert.equal(c.server.cleartext,false);assert.equal(c.server.url,undefined);assert.equal(c.server.androidScheme,'https');assert.equal(c.server.iosScheme,'capacitor');
});
test('the bridge sends requests only to fixed HTTPS API and keeps auth out of storage',async()=>{
 const bridge=await load('src/bridge.js'),js=await load('src/generated/legacy-app.js');
 assert.ok(bridge.includes("const API='https://deiby-barber-app.onrender.com'"));
 assert.ok(bridge.includes("redirect:'error'"));assert.ok(bridge.includes("credentials:'omit'"));
 assert.ok(!/localStorage|sessionStorage/.test(js));assert.ok(bridge.includes('Directory.Cache'));assert.ok(bridge.includes('Share.share'));
});

test('Firebase configuration matches the Android package',async()=>{const f=JSON.parse(await load('firebase/google-services.json'));const c=JSON.parse(await load('capacitor.config.json'));assert.equal(f.project_info.project_id,'deiby-barber');assert.ok(f.client.some(x=>x.client_info.android_client_info.package_name===c.appId));const js=await load('src/generated/legacy-app.js');assert.ok(js.includes('setNotificationSession(token,user)'));assert.ok(js.includes('enableNotifications()'));});

test('client loyalty card uses lifetime visits and actual rewards',async()=>{const s=await load('src/generated/legacy-app.js');assert.ok(s.includes('function loyaltyCard(x)'));assert.ok(s.includes('wrap.append(quick,loyaltyCard(c))'));assert.ok(s.includes('visits>=20'));assert.ok(s.includes('Number(r.points_cost)<=points'));});

test('mobile includes booking requests, native image picker and visible permission tools',async()=>{const [js,photo,noti,pkg]=await Promise.all([load('src/generated/legacy-app.js'),load('src/photos.js'),load('src/notifications.js'),load('package.json')]);assert.ok(js.includes('async function requests()'));assert.ok(js.includes('chooseNativePhoto(input,source)'));assert.ok(js.includes('Probar alarma en 20 segundos'));assert.ok(photo.includes('Camera.getPhoto'));assert.ok(photo.includes('saveToGallery:false'));assert.ok(noti.includes('changeExactNotificationSetting'));assert.ok(JSON.parse(pkg).dependencies['@capacitor/camera']);});

test('client onboarding and dynamic home use local supported views',async()=>{const js=await load('src/generated/legacy-app.js');assert.ok(js.includes('installClientRegistration()'));assert.ok(js.includes("api('/client-home')"));assert.ok(js.includes("api('/auth/register-client'"));assert.ok(js.includes('cfg.shortcuts.map'));});

test('style module preserves explicit booking selection and uses private camera upload',async()=>{const js=await load('src/generated/legacy-app.js');assert.ok(js.includes('async function myStyle()'));assert.ok(js.includes('async function styleReviews()'));assert.ok(js.includes('repeatSelection=null'));assert.ok(js.includes("api('/style/preferences'"));assert.ok(js.includes("apiFetch('/api/style/'+a.id+'/photo"));assert.ok(js.includes('Repetir este corte'));});

test('barber sees actionable requests and advanced permissions stay in settings',async()=>{const js=await load('src/generated/legacy-app.js');assert.ok(js.includes("['requests','Solicitudes']"));assert.ok(js.includes('b.id===user.barberId'));assert.ok(js.includes('Aceptar propuesta'));assert.ok(js.includes('Aceptar reserva'));assert.ok(js.includes("detail(n,'Ajustes avanzados y prueba')"));assert.ok(js.includes('Atender solicitudes'));});
