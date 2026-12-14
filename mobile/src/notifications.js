import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { LocalNotifications } from '@capacitor/local-notifications';
import { App } from '@capacitor/app';
import { Preferences } from '@capacitor/preferences';
import { apiFetch } from './bridge.js';
const android=Capacitor.isNativePlatform()&&Capacitor.getPlatform()==='android';
const channelId='db-appointments';
let session=null,registeredToken=null,initialized=false,enabled=false,generation=0,serial=Promise.resolve();
const queue=fn=>{const p=serial.then(fn,fn);serial=p.catch(()=>{});return p;};
async function call(s,path,method='GET',body){
 const r=await apiFetch('/api/push/'+path,{method,headers:{Authorization:'Bearer '+s.token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 if(!r.ok)throw Error('No se pudo sincronizar los recordatorios');return r.json();
}
function message(text){const p=document.getElementById('notice');if(p)p.textContent=text;}
export function reminderPlan(rows,now=Date.now()){
 const result=[];let id=710000;
 for(const row of rows){const start=Date.parse(row.starts_at);if(!Number.isFinite(start))continue;
 for(const minutes of [1440,120,30]){const at=start-minutes*60000;if(at<=now)continue;
 result.push({id:id++,title:'Deiby Barber · Recordatorio',body:'Tienes una cita programada. Consulta tu agenda para verificar el horario vigente.',schedule:{at:new Date(at),allowWhileIdle:true},channelId,extra:{dbReminder:true,key:'appointment:'+row.id+':'+Math.round(start/1000)+':'+minutes}});}
 }return result;
}
async function cancelLocal(){
 const pending=await LocalNotifications.getPending();
 const owned=pending.notifications.filter(n=>n.id>=710000&&n.id<711000);
 if(owned.length)await LocalNotifications.cancel({notifications:owned.map(n=>({id:n.id}))});
}
async function syncInternal(s,g){
 if(!android||!enabled||!s||s.user.role!=='client'||g!==generation)return;
 const permission=await LocalNotifications.checkPermissions();if(permission.display!=='granted')return;
 const rows=await call(s,'reminders');
 if(g!==generation)return;
 const notifications=reminderPlan(rows);
 await cancelLocal();
 if(g!==generation)return;
 if(notifications.length)await LocalNotifications.schedule({notifications});
 if(g===generation&&registeredToken){const exact=await LocalNotifications.checkExactNotificationSetting().catch(()=>({exact_alarm:'denied'}));const pending=await LocalNotifications.getPending();const ids=new Set(pending.notifications.map(x=>x.id));await call(s,'local-plan','POST',{token:registeredToken,keys:exact.exact_alarm==='granted'?notifications.filter(n=>ids.has(n.id)).map(n=>n.extra.key):[]});}
}
export function syncReminders(){const s=session,g=generation;return queue(()=>syncInternal(s,g));}
async function init(){
 if(initialized)return;initialized=true;
 await LocalNotifications.createChannel({id:channelId,name:'Recordatorios de citas',description:'Avisos de citas de Deiby Barber',importance:4,vibration:true,visibility:0});
 await PushNotifications.addListener('registration',async ({value})=>{
  const s=session,g=generation;if(!s||!enabled)return;
  try{await call(s,'device','POST',{token:value});if(g!==generation){await call(s,'disable','POST',{token:value}).catch(()=>{});return;}registeredToken=value;void syncReminders().catch(()=>{});message('Notificaciones push registradas en este dispositivo.');}catch{message('No se pudo registrar el dispositivo en el servidor.');}
 });
 await PushNotifications.addListener('registrationError',()=>message('Firebase no pudo registrar este dispositivo.'));
 await PushNotifications.addListener('pushNotificationReceived',()=>{void syncReminders().catch(()=>{});});
 await App.addListener('appStateChange',({isActive})=>{if(isActive&&session&&enabled)void syncReminders().catch(()=>{});});
}
export async function enableNotifications(){
 if(!android)throw Error('Disponible en el APK Android');
 if(!session)throw Error('Inicia sesión primero');
 await init();
 let permission=await PushNotifications.checkPermissions();if(permission.receive!=='granted')permission=await PushNotifications.requestPermissions();
 if(permission.receive!=='granted')throw Error('Activa las notificaciones en los ajustes de Android');
 let local=await LocalNotifications.checkPermissions();if(local.display!=='granted')local=await LocalNotifications.requestPermissions();
 enabled=true;
 await Preferences.set({key:'db_notifications_profile',value:session.user.id});
 await PushNotifications.register();
 if(local.display==='granted')await syncReminders();
 return local.display==='granted'?'Permisos concedidos. Registro Firebase iniciado; alarmas sincronizadas.':'Push solicitado; faltan permisos para alarmas locales.';
}
export function setNotificationSession(token,user){
 if(!android)return;generation++;session={token,user};enabled=false;registeredToken=null;
 const g=generation,s=session;
 void (async()=>{const pref=await Preferences.get({key:'db_notifications_profile'});if(g!==generation)return;
 if(pref.value!==user.id){await queue(()=>cancelLocal());return;}
 await init();const perm=await PushNotifications.checkPermissions();if(g!==generation)return;
 if(perm.receive!=='granted'){await queue(()=>cancelLocal());return;}
 enabled=true;await PushNotifications.register();await syncReminders();
 })().catch(()=>message('No se pudieron recuperar los avisos; actívalos desde Notificaciones.'));
}
export async function disableNotifications(){
 if(!android)return;
 const s=session,t=registeredToken;enabled=false;generation++;
 if(s&&t)await call(s,'disable','POST',{token:t}).catch(()=>{});
 registeredToken=null;
 await Preferences.remove({key:'db_notifications_profile'});
 await queue(async()=>{await cancelLocal();await LocalNotifications.cancel({notifications:[{id:711010}]}).catch(()=>{});await PushNotifications.unregister().catch(()=>{});});
}
export function clearNotificationSession(){if(!android)return;void disableNotifications().catch(()=>{});session=null;}
export function notificationStatus(){return {android,enabled,registered:!!registeredToken};}

export async function notificationPermissions(){
 if(!android)return {receive:'unavailable',exact:'unavailable',registered:false};
 const [p,e]=await Promise.all([PushNotifications.checkPermissions(),LocalNotifications.checkExactNotificationSetting().catch(()=>({exact_alarm:'denied'}))]);
 return {receive:p.receive,exact:e.exact_alarm||'denied',registered:!!registeredToken};
}
export async function configureExactAlarms(){
 if(!android)throw Error('Disponible solo en Android');
 await LocalNotifications.changeExactNotificationSetting();
 return 'Activa Alarmas y recordatorios si Android lo ofrece; vuelve a la app para sincronizar.';
}
export async function localTest(){
 if(!android)throw Error('Disponible solo en Android');
 const permission=await LocalNotifications.checkPermissions();if(permission.display!=='granted')throw Error('Primero concede permiso de notificaciones.');
 await LocalNotifications.schedule({notifications:[{id:711010,title:'Deiby Barber · Prueba local',body:'Tu teléfono puede mostrar recordatorios de citas.',schedule:{at:new Date(Date.now()+20000),allowWhileIdle:true},channelId}]});
 return 'Prueba programada para dentro de 20 segundos. Puedes cerrar la app o bloquear la pantalla.';
}
