import { Browser } from '@capacitor/browser';
import { createApp, h, onMounted, ref } from 'vue';
import { Quasar, QBanner, QBtn, QSpinner } from 'quasar';
import 'quasar/dist/quasar.css';
import './generated/legacy.css';
import './mobile.css';
import markup from './generated/markup.html?raw';
import { apiFetch,native,cleanupReports,installExternalLinks } from './bridge.js';
const App={setup(){
 const connection=ref('checking'),bootError=ref('');
 async function check(){connection.value='checking';try{const r=await apiFetch('/health',{signal:AbortSignal.timeout(65000)});const x=await r.json();connection.value=r.ok&&x.status==='ok'&&x.database==='connected'?'ready':'unavailable';}catch{connection.value='unavailable';}}
 onMounted(async()=>{installExternalLinks();void cleanupReports();try{await import('./generated/legacy-app.js');}catch{bootError.value='No se pudo iniciar la interfaz. Cierra y vuelve a abrir la aplicación.';}void check();window.addEventListener('online',check);window.addEventListener('offline',()=>{connection.value='unavailable';});});
 return ()=>h('div',{class:'mobile-root'},[
 h('div',{class:'mobile-status'},[h('span',{class:'mobile-edition'},native?'DB MOBILE · 2.7 ALPHA':'DB MOBILE · WEB PREVIEW'),h('span',{class:'mobile-connection '+connection.value},connection.value==='ready'?'Conectado':connection.value==='checking'?'Conectando…':'Sin conexión')]),
 connection.value!=='ready'?h(QBanner,{dense:true,class:'mobile-banner'}, {default:()=>connection.value==='checking'?[h(QSpinner,{size:'18px'}),' Verificando el servidor…']:'No se pudo conectar. Comprueba internet o vuelve a intentar.',action:()=>h(QBtn,{flat:true,noCaps:true,label:'Reintentar',disable:connection.value==='checking',onClick:check})}):null,
 bootError.value?h(QBanner,{class:'mobile-banner'},()=>bootError.value):null,
 native?h(QBtn,{flat:true,noCaps:true,label:'Versión web actualizada',onClick:()=>Browser.open({url:'https://deiby-barber-app.onrender.com/alpha/'}).catch(()=>{bootError.value='No se pudo abrir la versión web.';})}):null,
 h('div',{class:'legacy-host',innerHTML:markup})
 ]);
}};
createApp(App).use(Quasar,{config:{dark:true}}).mount('#app');
