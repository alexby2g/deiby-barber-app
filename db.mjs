import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const schema=readFileSync(new URL('./schema.sql', import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/003.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/004.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/005.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/006.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/007.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/008.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/009.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/010.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/011.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/012.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/013.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/014.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/015.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/016.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/017.sql',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./migrations/018.sql',import.meta.url),'utf8');
export async function openDb({url=process.env.DATABASE_URL, filename=process.env.DB_FILE || fileURLToPath(new URL('./rindeya.sqlite',import.meta.url))}={}) {
 if(url){
  const {Pool}=await import('pg');
  const pool=new Pool({connectionString:url,max:5,connectionTimeoutMillis:15000,idleTimeoutMillis:15000});
  pool.on('error',()=>console.error('Conexión Postgres interrumpida; se volverá a conectar.'));
  const q=(client)=>async(sql,...params)=>{let i=0;return (await client.query(sql.replace(/\?/g,()=>'$'+(++i)),params)).rows};
  // The deployed application uses a restricted read/write role, not a schema owner.
  // Apply schema.sql separately using a database owner's connection.
  for(const table of ['ry_users','ry_sessions','ry_listings','ry_orders','ry_messages','ry_notifications','ry_listing_locations','ry_reviews','ry_admin_claim','ry_moderation','ry_reports','ry_admin_audit','ry_recovery_codes','ry_push_subscriptions','ry_listing_photos','ry_rental_blocks','ry_order_details','ry_business_profiles','ry_listing_schedule','ry_disputes','ry_dispute_messages','ry_deposit_ack','ry_account_reviews','ry_favorites','ry_follows','ry_promotions','ry_chat_reads','ry_commercial_config','ry_memberships','ry_terms_acceptances','ry_order_payments','ry_hub_requests','ry_warehouse_plans','ry_warehouse_sim_lots','ry_warehouse_sim_moves','ry_finance_sim_rates','ry_finance_sim_operations','ry_finance_sim_events','ry_finance_sim_cash','ry_launch_events','ry_pilot_invites','ry_pilot_participants','ry_inquiry_threads','ry_inquiry_messages','ry_inquiry_blocks','ry_inquiry_reports'])await pool.query('SELECT 1 FROM '+table+' LIMIT 1');
  return {query:q(pool), lock:' FOR UPDATE', async transaction(fn){const c=await pool.connect();try{await c.query('BEGIN');const res=await fn(q(c));await c.query('COMMIT');return res;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release()}},close:()=>pool.end()};
 }
 const db=new DatabaseSync(filename);db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');db.exec(schema);
 // Serialize every operation locally so no asynchronous request can enter an open transaction.
 let tail=Promise.resolve();
 const serial=(f)=>{const result=tail.then(f);tail=result.catch(()=>{});return result};
 const query=async(sql,...params)=>{const st=db.prepare(sql);return /^\s*(SELECT|WITH)/i.test(sql)?st.all(...params):(st.run(...params),[])};
 return {query:(...args)=>serial(()=>query(...args)),lock:'',transaction:(fn)=>serial(async()=>{db.exec('BEGIN IMMEDIATE');try{const res=await fn(query);db.exec('COMMIT');return res}catch(e){db.exec('ROLLBACK');throw e}}),close:()=>db.close()};
}
