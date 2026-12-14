import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,'../..'),out=resolve(here,'../src/generated');
const source=resolve(root,'backend/public');
const [html,js,css]=await Promise.all(['index.html','app.js','style.css'].map(f=>readFile(resolve(source,f),'utf8')));
const body=html.match(/<body>([\s\S]*?)<\/body>/i)?.[1];
if(!body||!body.includes('id="loginForm"')||!body.includes('id="workspace"')||/<script\b/i.test(body))throw Error('Legacy markup changed; review mobile adapter');
const markup=body.replace(/1\.8 ALPHA/,'2.8 MOBILE ALPHA');
let code=js.replace(/\bfetch\(/g,'apiFetch(');
const old="const url=URL.createObjectURL(blob),a=node('a');a.href=url;a.download='DB-Analytics-'+analyticsRange.from+'-'+analyticsRange.to+'.'+format;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);notice('Reporte generado.');";
const replacement="await saveReport(blob,'DB-Analytics-'+analyticsRange.from+'-'+analyticsRange.to+'.'+format);notice('Reporte generado.');";
if(!code.includes(old))throw Error('Report download changed; review mobile adapter');
code=code.replace(old,replacement);
const cameraStart=code.indexOf('async function choosePhoto(input,source){');
const cameraEnd=code.indexOf('async function prepareUpload(',cameraStart);
if(cameraStart<0||cameraEnd<0)throw Error('Photo adapter anchor changed');
code=code.slice(0,cameraStart)+"async function choosePhoto(input,source){return chooseNativePhoto(input,source);}\n"+code.slice(cameraEnd);
const hooks=[
 ["function clearSession(){","function clearSession(){clearNotificationSession();"],
 ["user=await api('/me');","user=await api('/me');setNotificationSession(token,user);"],
 ["try{await api('/auth/logout');","try{await disableNotifications();await api('/auth/logout');"],
 ["const data=await api('/connect'),role=user.role,p=panel('DB Connect'),wrap=node('div');","const data=await api('/connect'),role=user.role,p=panel('DB Connect'),wrap=node('div');if(notificationStatus().android){const n=panel('Avisos del teléfono');const status=node('p','Comprobando permisos…');n.append(status);const showStatus=async()=>{const p=await notificationPermissions();status.textContent=p.receive==='granted'?(p.registered?'Avisos activados en este dispositivo':'Permiso concedido · activa el registro'):'Notificaciones desactivadas';};void showStatus().catch(()=>{status.textContent='Comprueba los permisos de Android';});const advanced=detail(n,'Ajustes avanzados y prueba');actions(n,action('Activar avisos',async()=>{notice(await enableNotifications());await showStatus();},true),action('Actualizar estado',showStatus));actions(advanced,action('Actualizar alarmas',async()=>{await syncReminders();notice('Sincronización completada.');}),action('Desactivar avisos',async()=>{await disableNotifications();await showStatus();notice('Avisos desactivados.');}),action('Comprobar permisos',async()=>{const p=await notificationPermissions();notice('Notificaciones: '+(p.receive==='granted'?'permitidas':'no permitidas')+' · Alarmas exactas: '+(p.exact==='granted'?'permitidas':'no permitidas')+' · Dispositivo '+(p.registered?'registrado':'sin registrar'));}),action('Configurar alarmas exactas',async()=>notice(await configureExactAlarms())),action('Probar alarma en 20 segundos',async()=>notice(await localTest())));wrap.append(n);}"]
];
for(const [a,b] of hooks){if(!code.includes(a))throw Error('Notification adapter anchor changed');code=code.replace(a,b);}

if(/\bfetch\(/.test(code)||!code.includes("apiFetch('/api'+path"))throw Error('API migration incomplete');
await mkdir(out,{recursive:true});
await Promise.all([writeFile(resolve(out,'markup.html'),markup),writeFile(resolve(out,'legacy-app.js'),"import {apiFetch,saveReport} from '../bridge.js';\nimport {setNotificationSession,clearNotificationSession,enableNotifications,disableNotifications,syncReminders,notificationStatus,notificationPermissions,configureExactAlarms,localTest} from '../notifications.js';\nimport {chooseNativePhoto} from '../photos.js';\n"+code),writeFile(resolve(out,'legacy.css'),css)]);
console.log('Mobile compatibility assets generated from backend/public.');
