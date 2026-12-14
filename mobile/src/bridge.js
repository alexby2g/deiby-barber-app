import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Browser } from '@capacitor/browser';
const API='https://deiby-barber-app.onrender.com';
export const native=Capacitor.isNativePlatform();
export function apiFetch(path,options={}){
 if(typeof path!=='string'||!/^\/api(?:\/|$)|^\/health$/.test(path))throw Error('Ruta de API no permitida');
 const target=new URL(path,API);if(target.origin!==API)throw Error('Origen no permitido');
 return fetch(import.meta.env.DEV&&!native?target.pathname+target.search:target.href,{...options,credentials:'omit',redirect:'error',cache:'no-store'});
}
function base64(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(blob);});}
export async function saveReport(blob,name){
 if(!/^DB-Analytics-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.(pdf|xlsx)$/.test(name))throw Error('Nombre de reporte inválido');
 if(!native){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);return;}
 const result=await Filesystem.writeFile({path:name,data:await base64(blob),directory:Directory.Cache});
 await Share.share({title:'DB Analytics',files:[result.uri],dialogTitle:'Guardar o compartir reporte'});
}
export async function cleanupReports(){
 if(!native)return;
 try{const {files}=await Filesystem.readdir({path:'',directory:Directory.Cache});for(const f of files){if(/^DB-Analytics-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.(pdf|xlsx)$/.test(f.name))await Filesystem.deleteFile({path:f.name,directory:Directory.Cache});}}catch{}
}
export function installExternalLinks(){
 if(!native)return;
 document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(!a)return;let u;try{u=new URL(a.href);}catch{return;}if(u.protocol!=='https:'||u.hostname!=='wa.me')return;e.preventDefault();void Browser.open({url:u.href}).catch(()=>{const notice=document.getElementById('notice');if(notice)notice.textContent='No se pudo abrir WhatsApp.';});});
}
