'use strict';
const $=id=>document.getElementById(id);
let token=null,user=null;
const roles={client:'DB CLIENT',barber:'DB PRO',admin:'DB BUSINESS'};
const states={pending:'Pendiente',confirmed:'Confirmada',completed:'Completada',cancelled:'Cancelada',no_show:'No asistió'};
const money=v=>'Bs '+Number(v||0).toFixed(2);
function node(tag,content,cls){const el=document.createElement(tag);if(content!==undefined)el.textContent=content;if(cls)el.className=cls;return el;}
function notice(s){$('notice').textContent=s||'';}
async function api(path,method='GET',body){
 const headers={};if(token)headers.Authorization='Bearer '+token;if(body!==undefined)headers['Content-Type']='application/json';
 const r=await fetch('/api'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
 if(r.status===204)return null;
 const data=await r.json().catch(()=>({}));if(!r.ok){if(r.status===401&&token)clearSession();throw new Error(data.error||'No se pudo completar la operación.');}return data;
}
function clearSession(){token=null;user=null;$('workspace').replaceChildren();$('dashboard').hidden=true;$('login').hidden=false;}
function field(name,label,type='text',extra={}){const l=node('label',label);const i=node('input');i.name=name;i.type=type;i.required=true;Object.assign(i,extra);l.append(i);return l;}
function select(name,label,options){const l=node('label',label);const s=node('select');s.name=name;s.required=true;for(const [v,t] of options){const o=node('option',t);o.value=v;s.append(o);}l.append(s);return l;}
function panel(title){const p=node('section',undefined,'panel');p.append(node('h2',title));return p;}
function action(label,fn){const b=node('button',label);b.type='button';b.addEventListener('click',async()=>{b.disabled=true;try{notice('');await fn();}catch(e){notice(e.message);}finally{b.disabled=false;}});return b;}
function form(p,fields,label,fn){const f=node('form');f.append(...fields);const b=node('button',label,'primary');f.append(b);f.addEventListener('submit',async e=>{e.preventDefault();b.disabled=true;try{notice('');await fn(Object.fromEntries(new FormData(f)));f.reset();await refresh();notice('Operación registrada.');}catch(err){notice(err.message);}finally{b.disabled=false;}});p.append(f);}
async function refresh(){
 const current=token;if(!current||!user)return;
 const [catalog,appointments]=await Promise.all([api('/catalog'),api('/appointments')]);
 if(current!==token)return;
 const grid=node('div',undefined,'grid');
 const a=panel(user.role==='client'?'Mis reservas':'Agenda');
 a.append(action('Actualizar',refresh));
 if(!appointments.length)a.append(node('p','Todavía no hay reservas.'));
 for(const ap of appointments){
  const row=node('div',undefined,'appointment');row.append(node('strong',ap.service+' · '+(user.role==='client'?ap.barber:ap.client)),node('p',new Date(ap.starts_at).toLocaleString('es-BO',{timeZone:'America/La_Paz'})+' · '+money(ap.price)),node('span',states[ap.status]||ap.status,'status'));
  const acts=node('div',undefined,'actions');let available=[];
  if(user.role==='client'&&['pending','confirmed'].includes(ap.status))available=['cancelled'];
  else if(user.role!=='client')available=ap.status==='pending'?['confirmed','cancelled']:ap.status==='confirmed'?['completed','cancelled','no_show']:[];
  for(const state of available)acts.append(action({confirmed:'Confirmar',cancelled:'Cancelar',completed:'Completar',no_show:'No asistió'}[state],async()=>{if(state==='cancelled'&&!confirm('¿Cancelar esta reserva?'))return;await api('/appointments/'+ap.id+'/status','PATCH',{status:state});await refresh();notice('Reserva actualizada.');}));
  row.append(acts);a.append(row);
 }grid.append(a);
 if(user.role==='client'){
  const booking=panel('Reservar corte');
  if(!catalog.services.length||!catalog.barbers.length)booking.append(node('p','Aún no hay servicios o barberos configurados.'));
  else form(booking,[select('serviceId','Servicio',catalog.services.map(s=>[s.id,s.name+' · '+money(s.price)])),select('barberId','Barbero',catalog.barbers.map(b=>[b.id,b.name])),field('date','Fecha (Bolivia)','date'),field('time','Hora (Bolivia, intervalos de 15 min)','time',{step:900})],'Solicitar reserva',d=>api('/appointments','POST',{barberId:d.barberId,serviceId:d.serviceId,startsAt:d.date+'T'+d.time+':00-04:00'}));
  grid.append(booking);
  const points=await api('/loyalty');const loyalty=panel('Club DB');loyalty.append(node('h1',String(points.points)+' puntos'));grid.append(loyalty);
 }
 if(user.role==='admin'){
  const cash=await api('/admin/cash');const c=panel('Caja acumulada');for(const direction of ['income','expense'])c.append(node('p',(direction==='income'?'Ingresos: ':'Egresos: ')+money(cash.totals.find(x=>x.direction===direction)?.total)));grid.append(c);
  const account=panel('Crear cuenta autorizada');
  form(account,[field('name','Nombre'),field('email','Correo','email'),field('password','Contraseña inicial','password',{minLength:14,maxLength:128,autocomplete:'new-password'}),select('role','Perfil',[['client','Cliente'],['barber','Barbero']])],'Crear cuenta',d=>api('/admin/accounts','POST',d));grid.append(account);
  const services=panel('Servicios');for(const s of catalog.services)services.append(node('p',s.name+' · '+money(s.price)+' · '+s.duration_minutes+' min'));
  form(services,[field('name','Nombre'),field('price','Precio en Bs','number',{min:0,max:100000,step:.01}),field('durationMinutes','Duración (min)','number',{min:15,max:480,step:15})],'Añadir servicio',d=>api('/admin/services','POST',{name:d.name,price:Number(d.price),durationMinutes:Number(d.durationMinutes)}));grid.append(services);
  const hours=panel('Horarios de barberos');
  if(!catalog.barbers.length)hours.append(node('p','Crea una cuenta de barbero primero.'));
  else form(hours,[select('barberId','Barbero',catalog.barbers.map(b=>[b.id,b.name])),select('weekday','Día',['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'].map((d,i)=>[i,d])),field('opensAt','Apertura','time',{step:900}),field('closesAt','Cierre','time',{step:900})],'Guardar horario',d=>api('/admin/barber-hours','POST',{...d,weekday:Number(d.weekday)}));grid.append(hours);
 }
 if(current===token)$('workspace').replaceChildren(grid);
}
$('loginForm').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget,b=form.querySelector('button');b.disabled=true;notice('Conectando...');try{const d=await api('/auth/login','POST',Object.fromEntries(new FormData(form)));token=d.token;form.reset();user=await api('/me');$('login').hidden=true;$('dashboard').hidden=false;$('role').textContent=roles[user.role];$('welcome').textContent='Hola, '+user.name;notice('');await refresh();}catch(err){notice(err.message);}finally{b.disabled=false;}});
$('logout').addEventListener('click',async()=>{try{await api('/auth/logout');notice('Sesión cerrada.');}catch(e){notice('Sesión local cerrada. No se pudo confirmar revocación en el servidor.');}finally{clearSession();}});
