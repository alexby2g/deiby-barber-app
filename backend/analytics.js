'use strict';
const DAY=86400000;
function parseRange(q){
 const valid=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v&&v>='2000-01-01'&&v<='2100-12-31';
 if(!valid(q?.from)||!valid(q?.to))return null;
 const days=(Date.parse(q.to)-Date.parse(q.from))/DAY+1;
 return days>=1&&days<=366?{from:q.from,to:q.to,days}:null;
}
const bounds="WITH bounds AS (SELECT ($1::date::timestamp AT TIME ZONE 'America/La_Paz') AS lo,(($2::date+1)::timestamp AT TIME ZONE 'America/La_Paz') AS hi) ";
const range=(col)=>col+">=lo AND "+col+"<hi";
const sql={
 cash:bounds+"SELECT coalesce(sum(amount) FILTER(WHERE direction='income'),0) AS income,coalesce(sum(amount) FILTER(WHERE direction='expense'),0) AS expense FROM cash_movements,bounds WHERE "+range('created_at'),
 daily:bounds+", days AS (SELECT d::date AS day FROM generate_series($1::date,$2::date,interval '1 day') d), movements AS (SELECT (created_at AT TIME ZONE 'America/La_Paz')::date AS day,sum(amount) FILTER(WHERE direction='income') AS income,sum(amount) FILTER(WHERE direction='expense') AS expense FROM cash_movements,bounds WHERE "+range('created_at')+" GROUP BY 1) SELECT to_char(days.day,'YYYY-MM-DD') AS day,coalesce(m.income,0) AS income,coalesce(m.expense,0) AS expense FROM days LEFT JOIN movements m ON m.day=days.day ORDER BY days.day",
 appointments:bounds+"SELECT count(*)::int AS total,count(*) FILTER(WHERE status='completed')::int AS completed,count(*) FILTER(WHERE status='cancelled')::int AS cancelled,count(*) FILTER(WHERE status='no_show')::int AS no_show,count(*) FILTER(WHERE status='confirmed')::int AS confirmed,count(*) FILTER(WHERE status='pending')::int AS pending FROM appointments,bounds WHERE "+range('starts_at'),
 sources:bounds+"SELECT CASE WHEN appointment_id IS NOT NULL THEN 'Servicios' WHEN order_id IS NOT NULL THEN 'Tienda' WHEN gaming_reservation_id IS NOT NULL THEN 'Gaming' ELSE 'Otros ingresos' END AS source,sum(amount) AS total FROM cash_movements,bounds WHERE direction='income' AND "+range('created_at')+" GROUP BY 1 ORDER BY 2 DESC",
 staff:bounds+"SELECT b.name,count(*)::int AS completed,sum(a.price) AS gross,sum(a.commission_amount) AS commission FROM appointments a JOIN barbers b ON b.id=a.barber_id CROSS JOIN bounds WHERE a.status='completed' AND "+range('a.completed_at')+" GROUP BY b.id,b.name ORDER BY gross DESC,b.name LIMIT 100",
 services:bounds+"SELECT s.name,count(*)::int AS completed,sum(a.price) AS gross FROM appointments a JOIN services s ON s.id=a.service_id CROSS JOIN bounds WHERE a.status='completed' AND "+range('a.completed_at')+" GROUP BY s.id,s.name ORDER BY completed DESC,s.name LIMIT 100",
 commissions:bounds+"SELECT coalesce(sum(commission_amount),0) AS total FROM appointments,bounds WHERE status='completed' AND "+range('completed_at'),
 movements:bounds+"SELECT to_char(created_at AT TIME ZONE 'America/La_Paz','YYYY-MM-DD HH24:MI') AS moment,direction,description,amount FROM cash_movements,bounds WHERE "+range('created_at')+" ORDER BY created_at DESC,id LIMIT 2001"
};
const num=x=>Number(x||0);
async function report(pool,r){
 const db=await pool.connect();try{
 await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 const result={};for(const [key,query] of Object.entries(sql)){result[key]=(await db.query(query,[r.from,r.to])).rows;}
 await db.query('COMMIT');
 const c=result.cash[0],a=result.appointments[0],income=num(c.income),expense=num(c.expense);
 return {period:r,currency:'BOB',timezone:'America/La_Paz',generatedAt:new Date().toISOString(),summary:{income,expense,balance:Math.round((income-expense)*100)/100,commission:num(result.commissions[0].total),...a},daily:result.daily,sources:result.sources,staff:result.staff,services:result.services,movements:result.movements.slice(0,2000),movementsTruncated:result.movements.length>2000};
 }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}finally{db.release();}
}
const definitions='Caja: fecha de registro del movimiento. Citas: fecha programada y estado actual. Servicios y comisiones: fecha de finalización. El saldo no es utilidad ni cierre contable. Las membresías sin cobro registrado no se incluyen.';
function summaryRows(r){const s=r.summary;return [['Ingresos (Bs)',s.income],['Egresos (Bs)',s.expense],['Saldo de movimientos (Bs)',s.balance],['Comisiones devengadas (Bs)',s.commission],['Citas programadas',s.total],['Completadas',s.completed],['Confirmadas',s.confirmed],['Pendientes',s.pending],['Canceladas',s.cancelled],['No asistieron',s.no_show]];}
async function xlsx(r){
 const ExcelJS=require('exceljs'),w=new ExcelJS.Workbook();w.creator='AGR Studio';w.created=new Date();
 function sheet(name,headers,widths,rows,moneyCols=[]){
  const s=w.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});s.columns=headers.map((header,i)=>({header,width:widths[i]}));
  s.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};s.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF20202A'}};
  s.addRows(rows);for(const i of moneyCols)s.getColumn(i).numFmt='#,##0.00;[Red](#,##0.00)';
  if(rows.length)s.autoFilter={from:{row:1,column:1},to:{row:rows.length+1,column:headers.length}};
  return s;
 }
 sheet('Resumen',['Indicador','Valor'],[42,90],[['Desde',r.period.from],['Hasta',r.period.to],['Moneda','BOB'],...summaryRows(r),['Nota',definitions],['Detalle',r.movementsTruncated?'Solo los 2000 movimientos más recientes':'Todos los movimientos del periodo']]);
 sheet('Caja diaria',['Fecha','Ingresos Bs','Egresos Bs'],[15,20,20],r.daily.map(x=>[x.day,num(x.income),num(x.expense)]),[2,3]);
 sheet('Origen ingresos',['Origen','Total Bs'],[30,20],r.sources.map(x=>[x.source,num(x.total)]),[2]);
 sheet('Barberos',['Nombre','Cortes','Bruto Bs','Comisión Bs'],[35,14,20,20],r.staff.map(x=>[x.name,x.completed,num(x.gross),num(x.commission)]),[3,4]);
 sheet('Servicios',['Servicio','Completados','Bruto Bs'],[45,16,20],r.services.map(x=>[x.name,x.completed,num(x.gross)]),[3]);
 sheet('Movimientos',['Fecha Bolivia','Tipo','Concepto','Monto Bs'],[24,16,65,20],r.movements.map(x=>[x.moment,x.direction==='income'?'Ingreso':'Egreso',String(x.description),num(x.amount)]),[4]);
 return Buffer.from(await w.xlsx.writeBuffer());
}
async function pdf(r){
 const PDF=require('pdfkit');const doc=new PDF({size:'A4',margin:44,info:{Title:'DB Analytics - Reporte de gestión',Author:'AGR Studio'}});const parts=[];
 const ready=new Promise((resolve,reject)=>{doc.on('data',b=>parts.push(b));doc.on('end',()=>resolve(Buffer.concat(parts)));doc.on('error',reject);});
 const amount=x=>'Bs '+num(x).toFixed(2);
 doc.fillColor('#D53848').font('Helvetica-Bold').fontSize(12).text('DEIBY BARBER  /  AGR STUDIO');
 doc.moveDown(.5).fillColor('#19191F').fontSize(25).text('Reporte empresarial');
 doc.font('Helvetica').fontSize(10).fillColor('#555555').text(r.period.from+' al '+r.period.to+' | Bolivia | BOB');
 function section(title,rows){doc.moveDown(.8).font('Helvetica-Bold').fontSize(14).fillColor('#19191F').text(title);doc.moveDown(.3);if(!rows.length)doc.font('Helvetica').fontSize(10).text('Sin registros.');for(const line of rows){if(doc.y>doc.page.height-85)doc.addPage();doc.font('Helvetica').fontSize(10).fillColor('#333333').text(line,{lineGap:3});}}
 section('Indicadores',summaryRows(r).map(([k,v])=>k+': '+(k.includes('(Bs)')?amount(v):v)));
 section('Origen de ingresos',r.sources.map(x=>x.source+' — '+amount(x.total)));
 section('Barberos (hasta 100)',r.staff.map(x=>x.name+' | '+x.completed+' cortes | Bruto '+amount(x.gross)+' | Comisión '+amount(x.commission)));
 section('Servicios (hasta 100)',r.services.map(x=>x.name+' | '+x.completed+' completados | '+amount(x.gross)));
 section('Criterios del reporte',[definitions,'El archivo Excel incluye caja diaria y hasta 2000 movimientos. Este PDF es un resumen de gestión.']);
 doc.end();return ready;
}
function register(app,{pool,auth,allow,fail}){
 const admin=[auth,allow('admin')];let exporting=0;
 const getRange=req=>{const r=parseRange(req.query);if(!r)throw fail(400,'Selecciona un intervalo válido de hasta 366 días');return r;};
 app.get('/api/admin/analytics',...admin,async(req,res)=>{const data=await report(pool,getRange(req));delete data.movements;res.json(data);});
 app.get('/api/admin/analytics/export',...admin,async(req,res)=>{
  const r=getRange(req),format=req.query.format;if(!['pdf','xlsx'].includes(format))throw fail(400,'Formato no válido');
  if(exporting>=2)throw fail(429,'Hay reportes en proceso');
  exporting++;try{const data=await report(pool,r);const file=await (format==='pdf'?pdf(data):xlsx(data));res.set({'Content-Type':format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="DB-Analytics-'+r.from+'-'+r.to+'.'+format+'"','Cache-Control':'private, no-store'});res.send(file);}finally{exporting--;}
 });
}
module.exports={register,parseRange,sql,report,pdf,xlsx};
