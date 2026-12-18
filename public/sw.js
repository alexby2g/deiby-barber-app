// A network-only app: never cache credentials, API responses or private pages.
const CACHE='rindeya-offline-v0170';
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.add('/offline.html')).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('rindeya-offline-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(async()=>await caches.match('/offline.html')||Response.error()));
});
self.addEventListener('push',e=>{
 // Deliberately generic: no account information appears on a locked device.
 e.waitUntil(self.registration.showNotification('RindeYa',{body:'Tienes actividad nueva. Abre RindeYa para revisarla.',icon:'/icon-192.png',badge:'/icon-192.png',tag:'rindeya-activity'}));
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{const url=new URL('/?view=activity',self.location.origin).href;const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const c of clients){if(new URL(c.url).origin===self.location.origin){await c.navigate(url);return c.focus()}}return self.clients.openWindow(url)})())});
