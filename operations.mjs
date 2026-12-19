import QRCode from './vendor/qr/index.js';
import QRLevel from './vendor/qr/QRErrorCorrectLevel.js';
import {Problem} from './market.mjs';
const fail=(m,s=400)=>{throw new Problem(m,s)};
const one=async(q,s,...args)=>(await q(s,...args))[0];
const modeLabels={consignment:'Venta por consignación',rental:'Alquiler gestionado',donation:'Donación solidaria'};
const moveLabels={receive:'Recepción ficticia',reserve:'Reserva de práctica',release:'Liberación de reserva',sale_delivery:'Salida de venta ficticia',donation_delivery:'Entrega solidaria ficticia',loan_out:'Entrega de alquiler ficticia',loan_return:'Devolución de alquiler ficticia',loan_return_quarantine:'Devolución con incidencia ficticia',quarantine:'Separación por revisión',release_quarantine:'Liberación tras revisión',return_owner:'Retorno al propietario ficticio',return_quarantine:'Retorno con incidencia ficticia'};
const proposalLabels={pending:'Pendiente de evaluación',viable:'Interés validado',not_now:'No viable por ahora',withdrawn:'Retirada'};
const money=n=>'Bs '+(Number(n)/100).toLocaleString('es-BO',{minimumFractionDigits:2,maximumFractionDigits:2});
const date=n=>new Intl.DateTimeFormat('es-BO',{timeZone:'America/La_Paz',dateStyle:'long',timeStyle:'short'}).format(Number(n));
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const balances=m=>[['Disponible',m.available_after],['Reservado',m.reserved_after],['En alquiler',m.loan_after],['En revisión',m.quarantine_after],['Salida final',m.exited_after]];
const fields=rows=>'<dl>'+rows.map(([k,v])=>'<div><dt>'+safe(k)+'</dt><dd>'+safe(v)+'</dd></div>').join('')+'</dl>';
const section=(title,body)=>'<section><h2>'+safe(title)+'</h2>'+body+'</section>';
const checklist=items=>'<ul class="checklist">'+items.map(t=>'<li>'+safe(t)+'</li>').join('')+'</ul>';
const bannerPre='BORRADOR · PREAPERTURA · NO ACREDITA RECEPCIÓN NI CONTRATO';
const bannerSim='SIMULACIÓN · SIN VALOR COMERCIAL · SIN ENTREGA NI PAGO REAL';
const html=(title,ref,banner,body)=>'<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>'+safe(title)+' | RindeYa</title><link rel="stylesheet" href="/document.css"><script src="/document.js" defer></script></head><body><div class="toolbar"><a href="/" rel="noopener">Volver a RindeYa</a><button id="print" type="button">Imprimir / guardar PDF</button></div><main><header><img src="/logo.svg" alt="RindeYa" width="44" height="44"><div><strong>RindeYa</strong><p>Gestión operativa de preapertura</p></div></header><div class="watermark">'+safe(banner)+'</div><h1>'+safe(title)+'</h1><p class="ref">'+safe(ref)+'</p>'+body+'<footer>Documento de consulta generado a partir del registro identificado. No es factura, certificado, recibo bancario, contrato ni autorización de entrega. El estado vigente debe consultarse en RindeYa.</footer></main></body></html>';
const planState=(p,status)=>!p?'none':p.status==='cancelled'?'cancelled':status==='viable'?'prepared':'invalidated';
const planLabels={none:'Sin ficha preliminar',prepared:'Ficha preliminar preparada',cancelled:'Ficha preliminar cancelada',invalidated:'Ficha sin vigencia'};
export function makeQr(code){
 if(typeof code!=='string'||!/^SIM-[A-F0-9]{16}$/.test(code))fail('Código de entrenamiento inválido.');
 const qr=new QRCode(-1,QRLevel.M);qr.addData(code);qr.make();const n=qr.getModuleCount(),size=n+8;let path='';
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z';
 return '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 '+size+' '+size+'" shape-rendering="crispEdges"><rect width="'+size+'" height="'+size+'" fill="#fff"/><path d="'+path+'" fill="#000"/></svg>';
}
export function operationsService(db,admin){
 const q=db.query,check=async u=>{if(!await admin.isAdmin(u.id))fail('Solo administración.',403)};
 async function lot(id){const l=await one(q,'SELECT id,code,mode,title,zone,total_qty,available_qty,reserved_qty,loan_qty,quarantine_qty,exited_qty,created_at FROM ry_warehouse_sim_lots WHERE id=?',id);if(!l)fail('Lote de práctica no encontrado.',404);return l}
 async function plan(id){const p=await one(q,'SELECT w.id,w.planned_qty,w.planned_zone,w.status,w.notes,w.created_at,w.updated_at,p.status AS proposal_status,p.title,p.mode,p.category,p.qty,p.city,p.indicative_price FROM ry_warehouse_plans w JOIN ry_hub_requests p ON p.id=w.proposal_id WHERE w.id=?',id);if(!p)fail('Ficha no encontrada.',404);return p}
 async function tracking(u,id){return db.transaction(async q=>{
  const p=await one(q,'SELECT id,title,mode,city,qty,status,created_at,reviewed_at,updated_at,reason FROM ry_hub_requests WHERE id=? AND user_id=?',id,u.id);if(!p)fail('Propuesta no encontrada.',404);
  const w=await one(q,"SELECT id,planned_qty,status,created_at,updated_at FROM ry_warehouse_plans WHERE proposal_id=? ORDER BY CASE WHEN status='draft' THEN 0 ELSE 1 END,created_at DESC,id DESC LIMIT 1",p.id);
  return {phase:'preopening',physicalOperationsEnabled:false,proposal:p,planning:{state:planState(w,p.status),...(w?{qty:Number(w.planned_qty),updatedAt:Number(w.updated_at)}:{})}};
 })}
 return {
  tracking,
  async overview(u){await check(u);
   const [plans,lots,moves,settlements,solidarity]=await Promise.all([
    q('SELECT w.id,w.planned_qty,w.status,w.updated_at,p.title,p.mode,p.status AS proposal_status FROM ry_warehouse_plans w JOIN ry_hub_requests p ON p.id=w.proposal_id ORDER BY w.updated_at DESC,w.id DESC LIMIT 100'),
    q('SELECT id,code,title,mode,zone,total_qty,exited_qty FROM ry_warehouse_sim_lots ORDER BY created_at DESC,id DESC LIMIT 100'),
    q('SELECT m.id,m.seq,m.action,m.qty,m.created_at,l.code,l.title FROM ry_warehouse_sim_moves m JOIN ry_warehouse_sim_lots l ON l.id=m.lot_id ORDER BY m.created_at DESC,m.seq DESC,m.id DESC LIMIT 150'),
    q("SELECT o.id,o.owner_cents,o.gross_cents,l.code,l.title,e.created_at FROM ry_finance_sim_operations o JOIN ry_finance_sim_events e ON e.operation_id=o.id AND e.status='settled' JOIN ry_warehouse_sim_moves m ON m.id=o.move_id JOIN ry_warehouse_sim_lots l ON l.id=m.lot_id WHERE o.status='settled' ORDER BY e.created_at DESC,o.id DESC LIMIT 100"),
    q("SELECT m.id,m.seq,m.qty,m.created_at,l.code,l.title FROM ry_warehouse_sim_moves m JOIN ry_warehouse_sim_lots l ON l.id=m.lot_id WHERE m.action='donation_delivery' AND l.mode='donation' ORDER BY m.created_at DESC,m.seq DESC,m.id DESC LIMIT 100")
   ]);
   return {phase:'preopening',physicalOperationsEnabled:false,plans,lots,moves,settlements,solidarity};
  },
  async lookup(u,code){await check(u);if(typeof code!=='string'||!/^SIM-[A-F0-9]{16}$/.test(code.trim().toUpperCase()))fail('Introduce el código SIM completo de la etiqueta.');const r=await one(q,'SELECT id,code,title,mode,zone,total_qty,available_qty,reserved_qty,loan_qty,quarantine_qty,exited_qty FROM ry_warehouse_sim_lots WHERE code=?',code.trim().toUpperCase());if(!r)fail('Código de práctica no encontrado.',404);return {simulation:true,lot:r}},
  async qr(u,id){await check(u);return makeQr((await lot(id)).code)},
  async ownerDocument(u,id){const {proposal:p,planning:w}=await tracking(u,id);return html('Resumen privado de propuesta','Propuesta '+p.id,bannerPre,section('Datos de la propuesta',fields([['Producto',p.title],['Modalidad',modeLabels[p.mode]],['Ciudad',p.city],['Cantidad propuesta',p.qty],['Estado',proposalLabels[p.status]],['Fecha de registro',date(p.created_at)]]))+(p.reason?section('Evaluación', '<p>'+safe(p.reason)+'</p>'):'')+section('Planificación',fields([['Estado',planLabels[w.state]],...(w.qty!=null?[['Cantidad prevista',w.qty]]:[])])+'<p>No hay productos recibidos ni espacio reservado. Conserva tus bienes hasta que exista una apertura formal.</p>'))},
  async document(u,kind,id){await check(u);
   if(kind==='plan'||kind==='agreement'){const p=await plan(id),status=planState(p,p.proposal_status),draft=kind==='agreement';return html(draft?'Hoja de preparación de acuerdo':'Ficha preliminar de recepción','Ficha '+p.id,bannerPre,section('Estado de planificación',fields([['Vigencia',planLabels[status]],['Producto',p.title],['Modalidad',modeLabels[p.mode]],['Ciudad',p.city],['Cantidad prevista',p.planned_qty+' de '+p.qty],['Zona prevista',p.planned_zone],['Actualizada',date(p.updated_at)]]))+(draft?section('Puntos que deberán definirse antes de contratar',checklist(['Identificación y facultades de las partes, propiedad y descripción del bien.', 'Lugar habilitado, acta de entrega real, estado, fotos y responsables.', ...(p.mode==='donation'?['Destino solidario, condiciones de entrega y tratamiento de productos no aptos. No se comercializa la donación.']:['Precio, tarifas, plazo y condiciones de liquidación y devolución.']),...(p.mode==='rental'?['Plazo de alquiler, garantía si corresponde, responsabilidad por daños, retraso y devolución.']:[]),'Permisos, seguridad, seguros, protección de datos y revisión jurídica antes de operar.'])+'<p>Esta hoja no contiene cláusulas acordadas ni admite firma o aceptación contractual.</p>'):section('Requisitos internos pendientes','<p>'+safe(p.notes)+'</p>')))}
   if(kind==='label'){const l=await lot(id);return html('Etiqueta de lote de práctica',l.code,bannerSim,'<div class="label"><img alt="QR de identificación del lote ficticio" src="/api/admin/operations/qr/'+safe(l.id)+'" width="240" height="240"><h2>'+safe(l.code)+'</h2><strong>'+safe(l.title)+'</strong><p>'+safe(modeLabels[l.mode])+' · '+safe(l.zone)+' · '+Number(l.total_qty)+' unidades iniciales</p><p>Escanea o copia el código y búscalo en Administración → Documentos. Este QR no es bancario, no abre un pago y no acredita custodia real.</p></div>')}
   if(kind==='move'){const m=await one(q,'SELECT m.*,l.code,l.title,l.mode FROM ry_warehouse_sim_moves m JOIN ry_warehouse_sim_lots l ON l.id=m.lot_id WHERE m.id=?',id);if(!m)fail('Movimiento no encontrado.',404);return html('Acta de práctica · '+moveLabels[m.action],m.code+' / MOV-'+m.seq,bannerSim,section('Movimiento',fields([['Producto ficticio',m.title],['Modalidad',modeLabels[m.mode]],['Fecha',date(m.created_at)],['Cantidad',m.qty],['Nota',m.note]]))+section('Saldo después del movimiento',fields(balances(m)))+(m.action==='donation_delivery'?'<p>Salida solidaria de práctica. Sin precio, comisión ni identificación de beneficiarios.</p>':''))}
   if(kind==='settlement'){const o=await one(q,"SELECT o.*,m.seq,l.code,l.title,e.created_at AS settled_at,e.note AS settlement_note FROM ry_finance_sim_operations o JOIN ry_warehouse_sim_moves m ON m.id=o.move_id JOIN ry_warehouse_sim_lots l ON l.id=m.lot_id JOIN ry_finance_sim_events e ON e.operation_id=o.id AND e.status='settled' WHERE o.id=? AND o.status='settled'",id);if(!o)fail('No existe una liquidación de práctica finalizada.',404);return html('Constancia de liquidación de práctica','LIQ-'+o.id,bannerSim,section('Operación de entrenamiento',fields([['Producto ficticio',o.title],['Lote y movimiento',o.code+' / MOV-'+o.seq],['Concepto',o.kind==='sale'?'Venta simulada':'Alquiler simulado'],['Cantidad',o.qty],['Fecha de liquidación ficticia',date(o.settled_at)]]))+section('Reparto del importe simulado',fields([['Importe total',money(o.gross_cents)],['Comisión',money(o.commission_cents)],['Almacenamiento',money(o.storage_cents)],['Corresponde al propietario',money(o.owner_cents)],['Nota de entrenamiento',o.settlement_note]])+'<p>No se transfirió dinero ni se acreditó un destinatario real.</p>'))}
   fail('Tipo de documento inválido.',404)
  }
 };
}
