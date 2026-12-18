import {randomUUID} from 'node:crypto';
import {Problem} from './market.mjs';
const fail=(m,s=400)=>{throw new Problem(m,s)};
const one=async(q,s,...args)=>(await q(s,...args))[0];
const integer=(n,min,max,label)=>{if(!Number.isSafeInteger(n)||n<min||n>max)fail('Revisa '+label+'.');return n};
const note=(s,min=5,max=300)=>{if(typeof s!=='string'||s.trim().length<min||s.trim().length>max)fail('Escribe un concepto o motivo válido.');return s.trim()};
const confirm=b=>{if(b.simulation!==true||b.confirmed!==true)fail('Confirma que es una operación exclusivamente ficticia.')};
const num=(r,k)=>Number(r[k]||0);
export function financeService(db,admin){
 const q=db.query;
 const check=async(u,q)=>{if(!await admin.isAdmin(u.id,q))fail('Solo administración.',403)};
 const latest=q=>one(q,'SELECT id,sale_bps,rental_bps,storage_cents,created_at FROM ry_finance_sim_rates ORDER BY created_at DESC,id DESC LIMIT 1');
 const event=(q,u,id,status,description)=>q('INSERT INTO ry_finance_sim_events(id,operation_id,status,note,actor_id,created_at) VALUES(?,?,?,?,?,?)',randomUUID(),id,status,description,u.id,Date.now());
 return {
  async overview(u){return db.transaction(async q=>{
   await check(u,q);
   const rates=await latest(q),commercial=await one(q,'SELECT ref_day1,ref_day3,ref_day7,ref_plus FROM ry_commercial_config WHERE id=1');
   const eligible=await q("SELECT m.id,m.seq,m.qty,m.action,m.created_at,l.code,l.title FROM ry_warehouse_sim_moves m JOIN ry_warehouse_sim_lots l ON l.id=m.lot_id WHERE ((m.action='sale_delivery' AND l.mode='consignment') OR (m.action='loan_out' AND l.mode='rental')) AND NOT EXISTS(SELECT 1 FROM ry_finance_sim_operations o WHERE o.move_id=m.id) ORDER BY m.created_at DESC,m.seq DESC LIMIT 150");
   const operations=await q('SELECT o.*,l.code,l.title,m.seq,r.sale_bps,r.rental_bps,r.storage_cents AS rate_storage FROM ry_finance_sim_operations o JOIN ry_warehouse_sim_moves m ON m.id=o.move_id JOIN ry_warehouse_sim_lots l ON l.id=m.lot_id JOIN ry_finance_sim_rates r ON r.id=o.rate_id ORDER BY o.created_at DESC,o.id DESC LIMIT 150');
   const cash=await q('SELECT id,kind,label,amount_cents,status,created_at,void_at,void_reason FROM ry_finance_sim_cash ORDER BY created_at DESC,id DESC LIMIT 150');
   const a=await one(q,"SELECT SUM(CASE WHEN status='quoted' THEN gross_cents ELSE 0 END) AS quoted,SUM(CASE WHEN status IN ('received','settled') THEN gross_cents ELSE 0 END) AS collected,SUM(CASE WHEN status IN ('received','settled') THEN commission_cents ELSE 0 END) AS commission,SUM(CASE WHEN status IN ('received','settled') THEN storage_cents ELSE 0 END) AS storage,SUM(CASE WHEN status='received' THEN owner_cents ELSE 0 END) AS pending,SUM(CASE WHEN status='settled' THEN owner_cents ELSE 0 END) AS paid FROM ry_finance_sim_operations");
   const c=await one(q,"SELECT SUM(CASE WHEN kind='expense' THEN amount_cents ELSE 0 END) AS expenses,SUM(CASE WHEN kind='plus' THEN amount_cents ELSE 0 END) AS plus,SUM(CASE WHEN kind='featured' THEN amount_cents ELSE 0 END) AS featured FROM ry_finance_sim_cash WHERE status='recorded'");
   const d=await one(q,"SELECT SUM(qty) AS units,COUNT(*) AS deliveries FROM ry_warehouse_sim_moves WHERE action='donation_delivery'");
   const stats={...Object.fromEntries(['quoted','collected','commission','storage','pending','paid'].map(k=>[k,num(a,k)])),...Object.fromEntries(['expenses','plus','featured'].map(k=>[k,num(c,k)])),donationUnits:num(d,'units'),donationDeliveries:num(d,'deliveries')};
   stats.revenue=stats.commission+stats.storage+stats.plus+stats.featured;stats.result=stats.revenue-stats.expenses;stats.cash=stats.collected+stats.plus+stats.featured-stats.paid-stats.expenses;
   return {simulation:true,paymentsEnabled:false,rates:rates??null,commercial,eligible,operations,cash,stats};
  })},
  async rates(u,b){return db.transaction(async q=>{
   await check(u,q);confirm(b);
   const sale=integer(b.saleBps,0,10000,'la comisión de venta'),rent=integer(b.rentalBps,0,10000,'la comisión de alquiler'),storage=integer(b.storageCents,0,1000000,'la tarifa de almacenamiento');
   await one(q,'SELECT id FROM ry_users WHERE id=?'+db.lock,u.id);
   const id=randomUUID(),prior=await latest(q);
   await q('INSERT INTO ry_finance_sim_rates(id,sale_bps,rental_bps,storage_cents,created_by,created_at) VALUES(?,?,?,?,?,?)',id,sale,rent,storage,u.id,Math.max(Date.now(),Number(prior?.created_at||0)+1));
   return {id,simulation:true};
  })},
  async quote(u,b){return db.transaction(async q=>{
   await check(u,q);confirm(b);if(typeof b.moveId!=='string'||b.moveId.length>80)fail('Selecciona un movimiento de práctica.');
   const m=await one(q,'SELECT id,lot_id,action,qty FROM ry_warehouse_sim_moves WHERE id=?',b.moveId);
   if(!m)fail('Movimiento no encontrado.',404);
   const lot=await one(q,'SELECT mode FROM ry_warehouse_sim_lots WHERE id=?'+db.lock,m.lot_id);
   const kind=m.action==='sale_delivery'&&lot.mode==='consignment'?'sale':m.action==='loan_out'&&lot.mode==='rental'?'rental':null;
   if(!kind)fail('Solo una salida comercial simulada admite liquidación. Las donaciones no tienen importe.',409);
   if(await one(q,'SELECT id FROM ry_finance_sim_operations WHERE move_id=?',m.id))fail('Este movimiento ya tiene cálculo registrado.',409);
   const r=await latest(q);if(!r||r.id!==b.rateId)fail('Configura o actualiza las tarifas antes de calcular.',409);
   const qty=Number(m.qty),price=integer(b.priceCents,1,10000000,'el precio'),days=kind==='rental'?integer(b.rentalDays,1,365,'los días de alquiler'):1,storageDays=integer(b.storageDays,0,365,'los días de almacenamiento');
   const gross=price*qty*days,commission=Number((BigInt(gross)*BigInt(kind==='sale'?r.sale_bps:r.rental_bps)+5000n)/10000n),storage=qty*storageDays*Number(r.storage_cents),owner=gross-commission-storage;
   if(owner<0)fail('Comisión y almacenamiento superan el importe. Ajusta los valores.');
   const id=randomUUID(),now=Date.now();
   await q("INSERT INTO ry_finance_sim_operations(id,move_id,rate_id,kind,qty,price_cents,rental_days,storage_days,gross_cents,commission_cents,storage_cents,owner_cents,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'quoted',?,?)",id,m.id,r.id,kind,qty,price,days,storageDays,gross,commission,storage,owner,u.id,now);
   await event(q,u,id,'quoted','Cálculo inicial de práctica; sin cobro.');
   return {id,simulation:true,gross,commission,storage,owner};
  })},
  async transition(u,id,b){return db.transaction(async q=>{
   await check(u,q);confirm(b);const op=await one(q,'SELECT id,status FROM ry_finance_sim_operations WHERE id=?'+db.lock,id);if(!op)fail('Cálculo no encontrado.',404);
   const allowed={quoted:['received','void'],received:['settled']};
   if(!allowed[op.status]?.includes(b.status))fail('Transición no disponible.',409);
   const reason=note(b.note);await q('UPDATE ry_finance_sim_operations SET status=? WHERE id=?',b.status,id);await event(q,u,id,b.status,reason);
   return {id,status:b.status,simulation:true};
  })},
  async history(u,id){await check(u,q);const op=await one(q,'SELECT id FROM ry_finance_sim_operations WHERE id=?',id);if(!op)fail('Cálculo no encontrado.',404);return {simulation:true,events:await q("SELECT status,note,created_at FROM ry_finance_sim_events WHERE operation_id=? ORDER BY CASE status WHEN 'quoted' THEN 1 WHEN 'received' THEN 2 ELSE 3 END",id)}},
  async addCash(u,b){return db.transaction(async q=>{
   await check(u,q);confirm(b);let amount,label;
   if(b.kind==='expense'){amount=integer(b.amountCents,1,100000000,'el gasto');label=note(b.label)}
   else if(b.kind==='featured'||b.kind==='plus'){
    const c=await one(q,'SELECT ref_day1,ref_day3,ref_day7,ref_plus FROM ry_commercial_config WHERE id=1');
    if(b.kind==='featured'&&![1,3,7].includes(b.days))fail('Selecciona un periodo de destacado.');
    amount=Number(b.kind==='plus'?c.ref_plus:c['ref_day'+b.days]);if(!amount)fail('Configura primero una tarifa de referencia mayor a cero en Modelo comercial.',409);
    label=b.kind==='plus'?'Negocio Plus ficticio · 1 mes':'Destacado ficticio · '+b.days+' día(s)';
   }else fail('Concepto no válido.');
   const id=randomUUID();await q("INSERT INTO ry_finance_sim_cash(id,kind,label,amount_cents,status,created_by,created_at) VALUES(?,?,?,?,'recorded',?,?)",id,b.kind,label,amount,u.id,Date.now());
   return {id,simulation:true,amount};
  })},
  async voidCash(u,id,b){return db.transaction(async q=>{
   await check(u,q);confirm(b);const x=await one(q,'SELECT status FROM ry_finance_sim_cash WHERE id=?'+db.lock,id);if(!x)fail('Registro no encontrado.',404);if(x.status!=='recorded')fail('Registro ya anulado.',409);
   await q("UPDATE ry_finance_sim_cash SET status='void',void_by=?,void_at=?,void_reason=? WHERE id=?",u.id,Date.now(),note(b.note),id);return {id,simulation:true};
  })}
 };
}
