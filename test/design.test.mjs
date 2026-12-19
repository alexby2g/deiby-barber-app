import test from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../db.mjs';
import {makeServer} from '../server.mjs';

test('identidad visual: recursos locales, tipos MIME, iconos y tema', async t=>{
 const db=await openDb({url:'',filename:':memory:'});
 const server=await makeServer({db,secure:false,invite:'beta-test'});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>server.close(r));db.close()});
 const origin='http://127.0.0.1:'+server.address().port;
 const get=async(path,mime)=>{const r=await fetch(origin+path);assert.equal(r.status,200,path);assert.ok(r.headers.get('content-type').startsWith(mime),path);return r};
 assert.match(await (await get('/logo.svg','image/svg+xml')).text(),/<svg/);
 assert.match(await (await get('/ui-icons.svg','image/svg+xml')).text(),/<symbol/);
 const photo=Buffer.from(await (await get('/hero-mascot.webp','image/webp')).arrayBuffer());
 assert.equal(photo.toString('ascii',8,12),'WEBP');assert.ok(photo.length<350000,'Portada optimizada');
 for(const pose of ['welcome','guide','success','safety','solidary']){const b=Buffer.from(await(await get('/mascot-'+pose+'.webp','image/webp')).arrayBuffer());assert.equal(b.toString('ascii',8,12),'WEBP');assert.ok(b.length<50000)}
 for(const n of ['regular','bold']){const font=Buffer.from(await (await get('/dm-sans-'+n+'.woff','font/woff')).arrayBuffer());assert.equal(font.toString('ascii',0,4),'wOFF')}
 for(const size of [192,512]){const b=Buffer.from(await (await get('/icon-'+size+'.png','image/png')).arrayBuffer());assert.equal(b.readUInt32BE(16),size);assert.equal(b.readUInt32BE(20),size)}
 const html=await(await get('/','text/html')).text();assert.match(html,/logo\.svg/);assert.match(html,/theme-toggle/);assert.match(html,/viewport-fit=cover/);assert.match(html,/aria-labelledby="ry-dialog-title"/);assert.match(html,/id="confirm-dialog"[^>]*role="alertdialog"[^>]*aria-labelledby="confirm-title"[^>]*aria-describedby="confirm-message"/);assert.match(html,/id="confirm-back"[^>]*autofocus/);assert.match(html,/id="confirm-commit"/);
 const javascript=await(await get('/app.js','text/javascript')).text();assert.match(javascript,/function requestConfirmation/);assert.match(javascript,/src="\/hero-mascot\.webp"/);assert.doesNotMatch(javascript,/src="\/hero-community\.webp"/);assert.doesNotMatch(javascript,/\b(?:window\.)?(?:confirm|alert)\s*\(/);
 const manifest=await(await get('/manifest.webmanifest','application/manifest+json')).json();assert.equal(manifest.name,'RindeYa');assert.ok(manifest.icons.length>=2);
 const health=await(await get('/healthz','application/json')).json();assert.equal(health.version,'0.17.7');
});
