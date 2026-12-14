import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,'../..'),out=resolve(here,'../src/generated');
const source=resolve(root,'backend/public');
const [html,js,css]=await Promise.all(['index.html','app.js','style.css'].map(f=>readFile(resolve(source,f),'utf8')));
const body=html.match(/<body>([\s\S]*?)<\/body>/i)?.[1];
if(!body||!body.includes('id="loginForm"')||!body.includes('id="workspace"')||/<script\b/i.test(body))throw Error('Legacy markup changed; review mobile adapter');
const markup=body.replace(/1\.8 ALPHA/,'2.2 MOBILE ALPHA');
let code=js.replace(/\bfetch\(/g,'apiFetch(');
const old="const url=URL.createObjectURL(blob),a=node('a');a.href=url;a.download='DB-Analytics-'+analyticsRange.from+'-'+analyticsRange.to+'.'+format;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);notice('Reporte generado.');";
const replacement="await saveReport(blob,'DB-Analytics-'+analyticsRange.from+'-'+analyticsRange.to+'.'+format);notice('Reporte generado.');";
if(!code.includes(old))throw Error('Report download changed; review mobile adapter');
code=code.replace(old,replacement);
const hooks=[
 ["function clearSession(){","function clearSession(){clearNotificationSession();"],
 ["user=await api('/me');","user=await api('/me');setNotificationSession(token,user);"],
 ["try{await api('/auth/logout');","try{await disableNotifications();await api('/auth/logout');"],
 ["const data=await api('/connect'),role=user.role,p=panel('DB Connect'),wrap=node('div');","const data=await api('/connect'),role=user.role,p=panel('DB Connect'),wrap=node('div');if(notificationStatus().android){const n=panel('Notificaciones del teléfono');n.append(node('p','Activa los avisos Android y las alarmas de citas. Funcionan con la aplicación cerrada según permisos del dispositivo. Si la cita cambia, sincroniza de nuevo.'));actions(n,action('Activar notificaciones y alarmas',async()=>notice(await enableNotifications()),true),action('Actualizar alarmas',async()=>{await syncReminders();notice('Sincronización completada.');}),action('Desactivar avisos',async()=>{await disableNotifications();notice('Avisos desactivados.');}));wrap.append(n);}"]
];
for(const [a,b] of hooks){if(!code.includes(a))throw Error('Notification adapter anchor changed');code=code.replace(a,b);}

if(/\bfetch\(/.test(code)||!code.includes("apiFetch('/api'+path"))throw Error('API migration incomplete');
await mkdir(out,{recursive:true});
await Promise.all([writeFile(resolve(out,'markup.html'),markup),writeFile(resolve(out,'legacy-app.js'),"import {apiFetch,saveReport} from '../bridge.js';\nimport {setNotificationSession,clearNotificationSession,enableNotifications,disableNotifications,syncReminders,notificationStatus} from '../notifications.js';\n"+code),writeFile(resolve(out,'legacy.css'),css)]);
console.log('Mobile compatibility assets generated from backend/public.');
