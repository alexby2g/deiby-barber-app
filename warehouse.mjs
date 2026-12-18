import {randomUUID} from 'node:crypto';
import {Problem} from './market.mjs';
const fail=(m,s=400)=>{throw new Problem(m,s)};
const one=async(q,sql,...args)=>(await q(sql,...args))[0];
const text=(v,min,max)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail('Completa los datos de la ficha.');return v.trim()};
const qtyOf=v=>{if(!Number.isSafeInteger(v)||v<1||v>1000)fail('Indica una cantidad entera entre 1 y 1000.');return v};
const labels=['consignment','rental','donation'];
const balances=['available_qty','reserved_qty','loan_qty','quarantine_qty','exited_qty'];
// Each transition moves units between buckets. It never creates orders, real stock, cash or custody.
const moves={
 reserve:['available_qty','reserved_qty'],
 release:['reserved_qty','available_qty'],
 sale_delivery:['reserved_qty','exited_qty','consignment'],
 donation_delivery:['reserved_qty','exited_qty','donation'],
 loan_out:['reserved_qty','loan_qty','rental'],
 loan_return:['loan_qty','available_qty','rental'],
 loan_return_quarantine:['loan_qty','quarantine_qty','rental'],
 quarantine:['available_qty','quarantine_qty'],
 release_quarantine:['quarantine_qty','available_qty'],
 return_owner:['available_qty','exited_qty'],
 return_quarantine:['quarantine_qty','exited_qty']
};
const record=async(q,actor,id,action,qty,note,b,now)=>{const last=await one(q,'SELECT COALESCE(MAX(seq),0) AS n FROM ry_warehouse_sim_moves WHERE lot_id=?',id);await q('INSERT INTO ry_warehouse_sim_moves(id,lot_id,seq,action,qty,note,actor_id,available_after,reserved_after,loan_after,quarantine_after,exited_after,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',randomUUID(),id,Number(last.n)+1,action,qty,note,actor.id,...balances.map(k=>b[k]),now)};
export function warehouseService(db,admin){
 const q=db.query;
 const check=async(u,q)=>{if(!await admin.isAdmin(u.id,q))fail('Solo administración.',403)};
 return {
  async overview(u){
   await check(u,q);
   const [plans,eligible,lots,totals,planCount]=await Promise.all([
    q("SELECT w.id,w.proposal_id,w.planned_qty,w.planned_zone,w.notes,w.status,w.created_at,w.updated_at,w.cancel_reason,p.mode,p.title,p.qty AS proposed_qty,p.status AS proposal_status,p.city,u.name AS proposer FROM ry_warehouse_plans w JOIN ry_hub_requests p ON p.id=w.proposal_id JOIN ry_users u ON u.id=p.user_id ORDER BY CASE WHEN w.status='draft' THEN 0 ELSE 1 END,w.updated_at DESC LIMIT 100"),
    q("SELECT p.id,p.mode,p.title,p.qty,p.city,u.name AS proposer FROM ry_hub_requests p JOIN ry_users u ON u.id=p.user_id WHERE p.status='viable' AND NOT EXISTS(SELECT 1 FROM ry_warehouse_plans w WHERE w.proposal_id=p.id AND w.status='draft') ORDER BY p.created_at DESC LIMIT 150"),
    q('SELECT id,code,mode,title,zone,condition_note,total_qty,available_qty,reserved_qty,loan_qty,quarantine_qty,exited_qty,created_at,updated_at FROM ry_warehouse_sim_lots ORDER BY CASE WHEN exited_qty=total_qty THEN 1 ELSE 0 END,updated_at DESC LIMIT 150'),
    q('SELECT mode,COUNT(*) AS lots,SUM(total_qty) AS total,SUM(available_qty) AS available,SUM(reserved_qty) AS reserved,SUM(loan_qty) AS loan,SUM(quarantine_qty) AS quarantine,SUM(exited_qty) AS exited FROM ry_warehouse_sim_lots GROUP BY mode'),
    one(q,"SELECT COUNT(*) AS n FROM ry_warehouse_plans w JOIN ry_hub_requests p ON p.id=w.proposal_id WHERE w.status='draft' AND p.status='viable'")
   ]);
   return {phase:'preopening',physicalOperationsEnabled:false,plans,eligible,lots,totals,planCount:Number(planCount.n)};
  },
  async plan(u,b){return db.transaction(async q=>{
   await check(u,q);
   if(b.confirmed!==true)fail('Confirma que no es un acta de recepción.');
   if(typeof b.proposalId!=='string'||b.proposalId.length>80)fail('Selecciona una propuesta válida.');
   const p=await one(q,'SELECT id,qty,status FROM ry_hub_requests WHERE id=?'+db.lock,b.proposalId);
   if(!p||p.status!=='viable')fail('La propuesta debe tener evaluación favorable vigente.',409);
   const qty=qtyOf(b.qty);if(qty>Number(p.qty))fail('La cantidad no puede superar la propuesta.');
   if(await one(q,"SELECT id FROM ry_warehouse_plans WHERE proposal_id=? AND status='draft'",p.id))fail('Esa propuesta ya tiene una ficha preliminar.',409);
   const id=randomUUID(),now=Date.now();
   await q("INSERT INTO ry_warehouse_plans(id,proposal_id,planned_qty,planned_zone,notes,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,'draft',?,?,?)",id,p.id,qty,text(b.zone,1,80),text(b.notes,5,1000),u.id,now,now);
   return {id,status:'draft',phase:'preopening'};
  })},
  async cancelPlan(u,id,b){return db.transaction(async q=>{
   await check(u,q);
   const p=await one(q,'SELECT id,status FROM ry_warehouse_plans WHERE id=?'+db.lock,id);
   if(!p)fail('Ficha no encontrada.',404);if(p.status!=='draft')fail('La ficha ya fue cancelada.',409);
   await q("UPDATE ry_warehouse_plans SET status='cancelled',cancel_reason=?,updated_at=? WHERE id=?",text(b.reason,5,500),Date.now(),id);
   return {status:'cancelled'};
  })},
  async createSimulation(u,b){return db.transaction(async q=>{
   await check(u,q);
   if(b.simulation!==true||b.confirmed!==true)fail('Solo se permiten lotes ficticios de práctica.');
   if(!labels.includes(b.mode))fail('Selecciona una modalidad.');
   const qty=qtyOf(b.qty),title=text(b.title,3,100),zone=text(b.zone,1,80),condition=text(b.condition,5,500);
   await one(q,'SELECT id FROM ry_users WHERE id=?'+db.lock,u.id);
   const count=await one(q,'SELECT COUNT(*) AS n FROM ry_warehouse_sim_lots WHERE exited_qty<total_qty');
   if(Number(count.n)>=100)fail('Límite de 100 lotes simulados abiertos. Finaliza alguno para continuar.',409);
   const id=randomUUID(),code='SIM-'+id.replace(/-/g,'').slice(0,16).toUpperCase(),now=Date.now();
   const balancesNow={available_qty:qty,reserved_qty:0,loan_qty:0,quarantine_qty:0,exited_qty:0};
   await q('INSERT INTO ry_warehouse_sim_lots(id,code,mode,title,zone,condition_note,total_qty,available_qty,reserved_qty,loan_qty,quarantine_qty,exited_qty,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,code,b.mode,title,zone,condition,qty,qty,0,0,0,0,u.id,now,now);
   await record(q,u,id,'receive',qty,'Recepción ficticia de entrenamiento. '+condition,balancesNow,now);
   return {id,code,simulation:true};
  })},
  async simulationDetail(u,id){
   await check(u,q);
   const lot=await one(q,'SELECT id,code,mode,title,zone,condition_note,total_qty,available_qty,reserved_qty,loan_qty,quarantine_qty,exited_qty,created_at,updated_at FROM ry_warehouse_sim_lots WHERE id=?',id);
   if(!lot)fail('Lote de práctica no encontrado.',404);
   const history=await q('SELECT id,seq,action,qty,note,available_after,reserved_after,loan_after,quarantine_after,exited_after,created_at FROM ry_warehouse_sim_moves WHERE lot_id=? ORDER BY seq DESC LIMIT 150',id);
   return {simulation:true,lot,history};
  },
  async simulationMove(u,id,b){return db.transaction(async q=>{
   await check(u,q);
   if(b.simulation!==true||b.confirmed!==true)fail('Confirma que es un movimiento ficticio.');
   if(typeof b.action!=='string'||!Object.hasOwn(moves,b.action))fail('Movimiento de práctica inválido.');
   const lot=await one(q,'SELECT * FROM ry_warehouse_sim_lots WHERE id=?'+db.lock,id);
   if(!lot)fail('Lote de práctica no encontrado.',404);
   const [from,to,mode]=moves[b.action],qty=qtyOf(b.qty),note=text(b.note,5,500);
   if(mode&&lot.mode!==mode)fail('La modalidad de este lote no admite ese movimiento.',409);
   if(Number(lot[from])<qty)fail('No hay unidades suficientes en ese estado.',409);
   const next=Object.fromEntries(balances.map(k=>[k,Number(lot[k])]));
   next[from]-=qty;next[to]+=qty;
   if(Object.values(next).reduce((a,v)=>a+v,0)!==Number(lot.total_qty))fail('Inconsistencia en cantidades.',409);
   const now=Date.now();
   await q('UPDATE ry_warehouse_sim_lots SET available_qty=?,reserved_qty=?,loan_qty=?,quarantine_qty=?,exited_qty=?,updated_at=? WHERE id=?',...balances.map(k=>next[k]),now,id);
   await record(q,u,id,b.action,qty,note,next,now);
   return {id,simulation:true,balances:next};
  })}
 };
}
