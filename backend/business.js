'use strict';
module.exports=function(app,{pool,tx,auth,allow,fail,uuid,nameOK}){
const admin=[auth,allow('admin')],client=[auth,allow('client')],staff=[auth,allow('barber','admin')],signed=[auth,allow('client','barber','admin')];
const okMoney=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100000&&Math.abs(v*100-Math.round(v*100))<1e-5;
const short=(s,n=120)=>typeof s==='string'&&s.trim().length>0&&s.trim().length<=n;
const dayOK=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const availabilitySQL="WITH svc AS (SELECT duration_minutes FROM services WHERE id=$2 AND active), candidates AS (SELECT DISTINCT t AS start_at, t+make_interval(mins=>svc.duration_minutes) AS end_at FROM barber_hours h JOIN barbers b ON b.id=h.barber_id AND b.active CROSS JOIN svc CROSS JOIN LATERAL generate_series(($3::date+h.opens_at) AT TIME ZONE 'America/La_Paz',(($3::date+h.closes_at) AT TIME ZONE 'America/La_Paz')-make_interval(mins=>svc.duration_minutes),interval '15 minutes') t WHERE h.barber_id=$1 AND h.weekday=extract(dow FROM $3::date)) SELECT start_at FROM candidates c WHERE start_at>now() AND start_at<=now()+interval '90 days' AND NOT EXISTS(SELECT 1 FROM appointment_slots a WHERE a.barber_id=$1 AND a.slot_start>=c.start_at AND a.slot_start<c.end_at) ORDER BY start_at";
app.get('/api/availability',...signed,async(req,res)=>{
 const {barberId,serviceId,date}=req.query;
 if(!uuid(barberId)||!uuid(serviceId)||!dayOK(date))throw fail(400,'Selecciona barbero, servicio y fecha válidos');
 const {rows}=await pool.query(availabilitySQL,[barberId,serviceId,date]);res.json({slots:rows.map(r=>r.start_at),timezone:'America/La_Paz'});
});
app.get('/api/admin/accounts',...admin,async(req,res)=>{
 const {rows}=await pool.query("SELECT p.id,p.display_name,p.role,p.active,a.email,b.id AS barber_id,b.active AS barber_active,b.commission_rate FROM profiles p LEFT JOIN auth_accounts a ON a.profile_id=p.id LEFT JOIN barbers b ON b.profile_id=p.id ORDER BY p.role,p.display_name LIMIT 200");res.json(rows);
});
app.patch('/api/admin/accounts/:id',...admin,async(req,res)=>{
 const id=req.params.id,{active}=req.body||{};
 if(!uuid(id)||typeof active!=='boolean'||id===req.user.id)throw fail(400,'Cuenta inválida');
 await tx(async db=>{
  const {rows:[p]}=await db.query("SELECT id,role FROM profiles WHERE id=$1 FOR UPDATE",[id]);
  if(!p||p.role==='admin')throw fail(403,'No se puede modificar esta cuenta');
  if(!active&&p.role==='barber'){
   const {rowCount}=await db.query("SELECT 1 FROM appointments a JOIN barbers b ON b.id=a.barber_id WHERE b.profile_id=$1 AND a.status IN ('pending','confirmed') LIMIT 1",[id]);
   if(rowCount)throw fail(409,'Resuelve las reservas pendientes antes de desactivar al barbero');
  }
  await db.query('UPDATE profiles SET active=$2 WHERE id=$1',[id,active]);
  if(p.role==='barber')await db.query('UPDATE barbers SET active=$2 WHERE profile_id=$1',[id,active]);
  if(!active)await db.query('UPDATE auth_sessions SET expires_at=now() WHERE profile_id=$1',[id]);
 });res.json({ok:true});
});
app.patch('/api/admin/barbers/:id/commission',...admin,async(req,res)=>{
 const {rate}=req.body||{};if(!uuid(req.params.id)||!okMoney(rate)||rate>100)throw fail(400,'Comisión inválida');
 const r=await pool.query('UPDATE barbers SET commission_rate=$2 WHERE id=$1 RETURNING id,commission_rate',[req.params.id,rate]);if(!r.rowCount)throw fail(404,'Barbero inexistente');res.json(r.rows[0]);
});
app.get('/api/admin/services',...admin,async(req,res)=>{const {rows}=await pool.query('SELECT id,name,price,duration_minutes,active FROM services ORDER BY name');res.json(rows);});
app.patch('/api/admin/services/:id',...admin,async(req,res)=>{
 const {name,price,durationMinutes,active}=req.body||{};if(!uuid(req.params.id)||!nameOK(name)||!okMoney(price)||!Number.isInteger(durationMinutes)||durationMinutes<15||durationMinutes>480||durationMinutes%15||typeof active!=='boolean')throw fail(400,'Servicio inválido');
 const r=await pool.query('UPDATE services SET name=$2,price=$3,duration_minutes=$4,active=$5 WHERE id=$1 RETURNING id',[req.params.id,name.trim(),price,durationMinutes,active]);if(!r.rowCount)throw fail(404,'Servicio inexistente');res.json({ok:true});
});
app.get('/api/admin/barber-hours',...admin,async(req,res)=>{
 const {rows}=await pool.query('SELECT h.barber_id,b.name,h.weekday,h.opens_at,h.closes_at FROM barber_hours h JOIN barbers b ON b.id=h.barber_id ORDER BY b.name,h.weekday,h.opens_at');res.json(rows);
});
app.get('/api/commissions',...staff,async(req,res)=>{
 const params=req.user.role==='barber'?[req.user.barber_id]:[];
 const {rows}=await pool.query("SELECT b.id,b.name,count(a.id)::integer AS completed,coalesce(sum(a.price),0) AS gross,coalesce(sum(a.commission_amount),0) AS commission FROM barbers b LEFT JOIN appointments a ON a.barber_id=b.id AND a.status='completed' "+(params.length?'WHERE b.id=$1 ':'')+"GROUP BY b.id,b.name ORDER BY b.name",params);res.json(rows);
});
app.get('/api/admin/cash/movements',...admin,async(req,res)=>{
 const {rows}=await pool.query('SELECT id,direction,amount,description,created_at FROM cash_movements ORDER BY created_at DESC LIMIT 200');res.json(rows);
});
app.post('/api/admin/cash/expenses',...admin,async(req,res)=>{
 const {amount,description}=req.body||{};if(!okMoney(amount)||amount<=0||!short(description,250))throw fail(400,'Egreso inválido');
 const {rows:[r]}=await pool.query("INSERT INTO cash_movements(direction,amount,description,created_by) VALUES('expense',$1,$2,$3) RETURNING id,amount,description,created_at",[amount,description.trim(),req.user.id]);res.status(201).json(r);
});
app.get('/api/products',...signed,async(req,res)=>{
 const {rows}=await pool.query("SELECT id,sku,name,price,stock,active FROM products "+(req.user.role==='admin'?'':'WHERE active')+" ORDER BY name LIMIT 200");res.json(rows);
});
app.post('/api/admin/products',...admin,async(req,res)=>{
 const {sku,name,price,stock}=req.body||{};if(!short(sku,64)||!nameOK(name)||!okMoney(price)||!Number.isInteger(stock)||stock<0||stock>100000)throw fail(400,'Producto inválido');
 const {rows:[r]}=await pool.query('INSERT INTO products(sku,name,price,stock) VALUES($1,$2,$3,$4) RETURNING id',[sku.trim(),name.trim(),price,stock]);res.status(201).json(r);
});
app.patch('/api/admin/products/:id',...admin,async(req,res)=>{
 const {name,price,stock,active}=req.body||{};if(!uuid(req.params.id)||!nameOK(name)||!okMoney(price)||!Number.isInteger(stock)||stock<0||stock>100000||typeof active!=='boolean')throw fail(400,'Producto inválido');
 const r=await pool.query('UPDATE products SET name=$2,price=$3,stock=$4,active=$5 WHERE id=$1 RETURNING id',[req.params.id,name.trim(),price,stock,active]);if(!r.rowCount)throw fail(404,'Producto inexistente');res.json({ok:true});
});
app.get('/api/orders',auth,allow('client','admin'),async(req,res)=>{
 const params=req.user.role==='client'?[req.user.client_id]:[];
 const {rows}=await pool.query("SELECT o.id,o.status,o.created_at,c.name AS client,coalesce(sum(i.quantity*i.unit_price),0) AS total,string_agg(p.name||' × '||i.quantity,', ' ORDER BY p.name) AS items FROM orders o JOIN clients c ON c.id=o.client_id JOIN order_items i ON i.order_id=o.id JOIN products p ON p.id=i.product_id "+(params.length?'WHERE o.client_id=$1 ':'')+"GROUP BY o.id,c.name ORDER BY o.created_at DESC LIMIT 100",params);res.json(rows);
});
app.post('/api/orders',...client,async(req,res)=>{
 const items=req.body?.items;if(!req.user.client_id||!Array.isArray(items)||items.length<1||items.length>20||items.some(i=>!uuid(i?.productId)||!Number.isInteger(i.quantity)||i.quantity<1||i.quantity>20)||new Set(items.map(i=>i.productId)).size!==items.length)throw fail(400,'Pedido inválido');
 const result=await tx(async db=>{
  const {rows:[o]}=await db.query('INSERT INTO orders(client_id) VALUES($1) RETURNING id,status',[req.user.client_id]);
  for(const i of [...items].sort((a,b)=>a.productId.localeCompare(b.productId))){
   const {rows:[p]}=await db.query('UPDATE products SET stock=stock-$2 WHERE id=$1 AND active AND stock >= $2 RETURNING price',[i.productId,i.quantity]);
   if(!p)throw fail(409,'Producto agotado o no disponible');
   await db.query('INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES($1,$2,$3,$4)',[o.id,i.productId,i.quantity,p.price]);
  }return o;
 });res.status(201).json(result);
});
app.patch('/api/orders/:id/status',...admin,async(req,res)=>{
 const id=req.params.id,status=req.body?.status;if(!uuid(id)||!['confirmed','delivered','cancelled'].includes(status))throw fail(400,'Estado inválido');
 await tx(async db=>{
  const {rows:[o]}=await db.query('SELECT status FROM orders WHERE id=$1 FOR UPDATE',[id]);if(!o)throw fail(404,'Pedido inexistente');if(o.status===status)return;
  if(!({pending:['confirmed','cancelled'],confirmed:['delivered','cancelled']}[o.status]||[]).includes(status))throw fail(409,'Transición no permitida');
  if(status==='cancelled'){const {rows}=await db.query('SELECT product_id,quantity FROM order_items WHERE order_id=$1 ORDER BY product_id',[id]);for(const i of rows)await db.query('UPDATE products SET stock=stock+$2 WHERE id=$1',[i.product_id,i.quantity]);}
  if(status==='delivered'){const {rows:[t]}=await db.query('SELECT sum(quantity*unit_price) AS total FROM order_items WHERE order_id=$1',[id]);if(Number(t.total)>0)await db.query("INSERT INTO cash_movements(direction,amount,description,order_id,created_by) VALUES('income',$1,'Pedido entregado',$2,$3)",[t.total,id,req.user.id]);}
  await db.query('UPDATE orders SET status=$2 WHERE id=$1',[id,status]);
 });res.json({ok:true});
});
app.get('/api/gaming/stations',auth,allow('client','admin'),async(req,res)=>{
 const {rows}=await pool.query('SELECT id,name,hourly_price,active FROM gaming_stations WHERE active ORDER BY name');res.json(rows);
});
app.post('/api/admin/gaming/stations',...admin,async(req,res)=>{
 const {name,hourlyPrice}=req.body||{};if(!nameOK(name)||!okMoney(hourlyPrice))throw fail(400,'Estación inválida');
 const {rows:[r]}=await pool.query('INSERT INTO gaming_stations(name,hourly_price) VALUES($1,$2) RETURNING id',[name.trim(),hourlyPrice]);res.status(201).json(r);
});
app.get('/api/gaming/reservations',auth,allow('client','admin'),async(req,res)=>{
 const params=req.user.role==='client'?[req.user.client_id]:[];const {rows}=await pool.query("SELECT g.id,g.starts_at,g.ends_at,g.price,g.status,s.name AS station,c.name AS client FROM gaming_reservations g JOIN gaming_stations s ON s.id=g.station_id JOIN clients c ON c.id=g.client_id "+(params.length?'WHERE g.client_id=$1 ':'')+"ORDER BY g.starts_at DESC LIMIT 100",params);res.json(rows);
});
app.post('/api/gaming/reservations',...client,async(req,res)=>{
 const {stationId,startsAt}=req.body||{};if(!req.user.client_id||!uuid(stationId)||typeof startsAt!=='string'||!/T.*(?:Z|[+-]\d\d:\d\d)$/.test(startsAt))throw fail(400,'Turno inválido');
 const start=new Date(startsAt),ms=start.getTime();if(!Number.isFinite(ms)||ms%900000||ms<=Date.now()||ms>Date.now()+90*86400000)throw fail(400,'Fecha inválida');const end=new Date(ms+3600000);
 const result=await tx(async db=>{
  const {rows:[s]}=await db.query('SELECT hourly_price FROM gaming_stations WHERE id=$1 AND active FOR SHARE',[stationId]);if(!s)throw fail(404,'Estación no disponible');
  const {rows:[g]}=await db.query('INSERT INTO gaming_reservations(client_id,station_id,starts_at,ends_at,price) VALUES($1,$2,$3,$4,$5) RETURNING id,status',[req.user.client_id,stationId,start,end,s.hourly_price]);
  await db.query("INSERT INTO gaming_slots(station_id,slot_start,reservation_id) SELECT $1,t,$2 FROM generate_series($3::timestamptz,$4::timestamptz-interval '15 minutes',interval '15 minutes') t",[stationId,g.id,start,end]);return g;
 });res.status(201).json(result);
});
app.patch('/api/gaming/reservations/:id/status',...admin,async(req,res)=>{
 const id=req.params.id,status=req.body?.status;if(!uuid(id)||!['confirmed','completed','cancelled'].includes(status))throw fail(400,'Estado inválido');
 await tx(async db=>{
 const {rows:[g]}=await db.query('SELECT * FROM gaming_reservations WHERE id=$1 FOR UPDATE',[id]);if(!g)throw fail(404,'Turno inexistente');if(g.status===status)return;
 if(!({pending:['confirmed','cancelled'],confirmed:['completed','cancelled']}[g.status]||[]).includes(status))throw fail(409,'Transición no permitida');
 if(status==='completed'){if(new Date(g.starts_at)>new Date())throw fail(409,'El turno todavía no comenzó');if(Number(g.price)>0)await db.query("INSERT INTO cash_movements(direction,amount,description,gaming_reservation_id,created_by) VALUES('income',$1,'Turno gamer completado',$2,$3)",[g.price,id,req.user.id]);}
 if(status==='cancelled')await db.query('DELETE FROM gaming_slots WHERE reservation_id=$1',[id]);
 await db.query('UPDATE gaming_reservations SET status=$2 WHERE id=$1',[id,status]);
 });res.json({ok:true});
});
};
