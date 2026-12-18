import {Problem,today} from './market.mjs';
const fail=(m,s=400)=>{throw new Problem(m,s)};
const one=async(q,s,...p)=>(await q(s,...p))[0];
const responsibilities=['owner','legal','operations','technical','finance','support'];
export const TASKS=Object.freeze([
 {key:'operator',group:'digital',title:'Titular y atención',detail:'Definir quién opera RindeYa, los datos comerciales y un canal de atención que puedan usar los clientes.',responsible:'owner'},
 {key:'terms',group:'digital',title:'Condiciones y privacidad',detail:'Revisar los textos, consentimientos, tratamiento de datos y condiciones de uso con asesoría local antes de publicar una versión comercial.',responsible:'legal'},
 {key:'moderation',group:'digital',title:'Moderación y reclamos',detail:'Definir el procedimiento para reportes, publicaciones no permitidas, disputas y tiempos de respuesta.',responsible:'support'},
 {key:'direct-pay',group:'digital',title:'Pagos directos de vendedores',detail:'Validar advertencias y el procedimiento para declarar pagos, verificar fuera de RindeYa y resolver discrepancias. No procesar fondos.',responsible:'finance'},
 {key:'account-security',group:'digital',title:'Acceso y recuperación',detail:'Probar registro, acceso, recuperación, cierre de sesión y permisos con cuentas de ensayo, y definir cómo atender casos de pérdida de acceso.',responsible:'technical'},
 {key:'backup',group:'digital',title:'Respaldo y recuperación',detail:'Documentar la estrategia de copia y ensayar una recuperación aislada sin modificar datos de producción.',responsible:'technical'},
 {key:'pilot-test',group:'digital',title:'Prueba piloto y soporte',detail:'Completar pruebas de publicación, reserva, venta, alquiler y cierre con participantes autorizados, y documentar incidencias.',responsible:'operations'},
 {key:'location',group:'physical',title:'Local físico y verificación de requisitos',detail:'Definir ubicación, disponibilidad, titular y revisar con autoridades y asesoría los requisitos aplicables al local y actividad.',responsible:'owner'},
 {key:'custody',group:'physical',title:'Custodia y cobertura',detail:'Definir responsabilidades, medidas de seguridad, inspección de artículos, pérdidas, daños y cobertura con profesionales competentes.',responsible:'operations'},
 {key:'agreements',group:'physical',title:'Acuerdos de consignación y alquiler',detail:'Formalizar condiciones y tarifas, devolución, garantías, plazos, liquidaciones y revisión jurídica. Aún no se firman contratos en RindeYa.',responsible:'legal'},
 {key:'storage',group:'physical',title:'Capacidad y zonas de almacén',detail:'Planificar espacios, separación de productos, recepción, identificación, salida, devoluciones e incidencias. Validar las condiciones del local.',responsible:'operations'},
 {key:'food',group:'physical',title:'Productos alimentarios',detail:'Verificar con personal competente qué productos serían admisibles, conservación, trazabilidad, rechazo y requisitos sanitarios. No recibir alimentos durante la preapertura.',responsible:'operations'},
 {key:'solidarity',group:'physical',title:'Protocolo solidario',detail:'Definir selección, destino, entrega y registro respetuoso de donaciones. Mantener los productos donados separados de la venta.',responsible:'operations'},
 {key:'settlement',group:'physical',title:'Caja y liquidación',detail:'Definir con asesoría el registro, conciliación, devoluciones, comprobantes y liquidación a propietarios antes de cobrar o custodiar fondos.',responsible:'finance'},
 {key:'opening-pilot',group:'physical',title:'Ensayo operativo y decisión de apertura',detail:'Ensayar recepción, etiqueta, inventario, devolución y cierre; confirmar personalmente los pendientes con el equipo antes de una decisión separada de apertura.',responsible:'owner'}
]);
const byKey=new Map(TASKS.map(t=>[t.key,t]));
const dateValid=v=>{
 if(v==null||v==='')return null;
 if(typeof v!=='string'||!/^20\d\d-\d\d-\d\d$/.test(v))fail('Indica una fecha válida.');
 const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)fail('Indica una fecha válida.');
 return v;
};
const eventFields='task_key,seq,status,responsible,due_date,note,created_at';
const recentQuery='SELECT '+eventFields+' FROM ry_launch_events WHERE task_key=? ORDER BY seq DESC LIMIT 1';
const asTask=(t,r)=>({...t,status:r?.status||'pending',responsible:r?.responsible||t.responsible,revision:Number(r?.seq||0),dueDate:r?.due_date??null,note:r?.note??null,updatedAt:r?Number(r.created_at):null});
const checkKey=key=>{const t=byKey.get(key);if(!t)fail('Requisito no encontrado.',404);return t};
export function launchService(db,admin){
 const q=db.query,check=async(u,q)=>{if(!await admin.isAdmin(u.id,q))fail('Solo administración.',403)};
 return {
  async overview(u){await check(u,q);
   const now=Date.now(),since=now-30*86400000;
   const [stats,physical,sim,latest]=await Promise.all([
    one(q,`SELECT
     (SELECT COUNT(*) FROM ry_users WHERE created_at>=?) AS new_users,
     (SELECT COUNT(*) FROM ry_listings WHERE created_at>=?) AS new_listings,
     (SELECT COUNT(*) FROM ry_orders WHERE created_at>=?) AS new_requests,
     (SELECT COUNT(*) FROM ry_orders WHERE status='pending') AS order_pending,
     (SELECT COUNT(*) FROM ry_orders WHERE status='accepted') AS order_accepted,
     (SELECT COUNT(*) FROM ry_orders WHERE status='picked_up') AS loan_active,
     (SELECT COUNT(*) FROM ry_orders WHERE status='return_requested') AS order_returns,
     (SELECT COUNT(*) FROM ry_reports WHERE status='open') AS reports,
     (SELECT COUNT(*) FROM ry_disputes WHERE status IN ('open','review')) AS disputes,
     (SELECT COUNT(*) FROM ry_account_reviews WHERE status='pending') AS reviews,
     (SELECT COUNT(*) FROM ry_promotions WHERE status='pending') AS promotions,
     (SELECT COUNT(*) FROM ry_memberships WHERE status='pending') AS memberships,
     (SELECT COUNT(*) FROM ry_order_payments p JOIN ry_orders o ON o.id=p.order_id WHERE p.status='reported' AND o.status='accepted') AS qr_reported`,since,since,since),
    one(q,`SELECT
     (SELECT COUNT(*) FROM ry_hub_requests WHERE status='pending') AS pending,
     (SELECT COUNT(*) FROM ry_hub_requests WHERE status='viable') AS viable,
     (SELECT COUNT(*) FROM ry_hub_requests p WHERE p.status='viable' AND NOT EXISTS(SELECT 1 FROM ry_warehouse_plans w WHERE w.proposal_id=p.id AND w.status='draft')) AS plans_pending,
     (SELECT COUNT(*) FROM ry_warehouse_plans w JOIN ry_hub_requests p ON p.id=w.proposal_id WHERE w.status='draft' AND p.status='viable') AS plans_prepared,
     (SELECT COUNT(*) FROM ry_hub_requests WHERE mode='donation' AND status IN ('pending','viable')) AS donations_proposed`),
    one(q,`SELECT
     (SELECT COUNT(*) FROM ry_warehouse_sim_lots WHERE exited_qty<total_qty) AS open_lots,
     (SELECT COUNT(*) FROM ry_finance_sim_operations WHERE status='quoted') AS calculations,
     (SELECT COUNT(*) FROM ry_finance_sim_operations WHERE status='received') AS awaiting_settlement,
     (SELECT COALESCE(SUM(qty),0) FROM ry_warehouse_sim_moves WHERE action='donation_delivery') AS donated_units`),
    q('SELECT '+eventFields+' FROM ry_launch_events e WHERE seq=(SELECT MAX(f.seq) FROM ry_launch_events f WHERE f.task_key=e.task_key)')
   ]);
   const map=new Map(latest.map(r=>[r.task_key,r])),tasks=TASKS.map(t=>asTask(t,map.get(t.key))),asNums=r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,Number(v||0)]));
   return {phase:'preopening',physicalOperationsEnabled:false,platformPaymentsEnabled:false,generatedAt:now,today:today(),periodDays:30,marketplace:asNums(stats),preopening:asNums(physical),simulation:asNums(sim),tasks};
  },
  async update(u,key,b){return db.transaction(async q=>{
   await check(u,q);const task=checkKey(key);
   if(!['pending','working','documented'].includes(b.status)||!responsibilities.includes(b.responsible))fail('Selecciona estado y responsable válidos.');
   if(!Number.isSafeInteger(b.revision)||b.revision<0)fail('Versión de requisito inválida.');
   const note=typeof b.note==='string'?b.note.trim():'';if(note.length<5||note.length>600)fail('Registra el motivo o la referencia de trabajo (5 a 600 caracteres).');
   if(b.status==='documented'&&(b.confirmed!==true||note.length<15))fail('Confirma la revisión interna y describe el respaldo sin adjuntar datos privados.');
   const dueDate=dateValid(b.dueDate);
   await one(q,'SELECT id FROM ry_users WHERE id=?'+db.lock,u.id);
   const prior=await one(q,recentQuery,key),rev=Number(prior?.seq||0);if(b.revision!==rev)fail('El requisito cambió. Actualiza y revisa el estado antes de guardar.',409);
   const created=Date.now();
   await q('INSERT INTO ry_launch_events(task_key,seq,status,responsible,due_date,note,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?)',key,rev+1,b.status,b.responsible,dueDate,note,u.id,created);
   return {task:asTask(task,{seq:rev+1,status:b.status,responsible:b.responsible,due_date:dueDate,note,created_at:created}),physicalOperationsEnabled:false,platformPaymentsEnabled:false};
  })},
  async history(u,key){await check(u,q);const task=checkKey(key);const rows=await q('SELECT '+eventFields+' FROM ry_launch_events WHERE task_key=? ORDER BY seq DESC LIMIT 100',key);return {task,history:rows.map(r=>asTask(task,r))}}
 };
}
