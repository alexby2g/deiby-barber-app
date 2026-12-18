import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const schema=readFileSync(new URL('./schema.sql', import.meta.url),'utf8');
export async function openDb({url=process.env.DATABASE_URL, filename=process.env.DB_FILE || fileURLToPath(new URL('./rindeya.sqlite',import.meta.url))}={}) {
 if(url){
  const {Pool}=await import('pg');
  const pool=new Pool({connectionString:url,max:5});
  const q=(client)=>async(sql,...params)=>(await client.query(sql.replace(/\?/g,(_,i)=>'$'+(sql.slice(0,i).split('?').length)),params)).rows;
  await pool.query(schema);
  return {query:q(pool), lock:' FOR UPDATE', async transaction(fn){const c=await pool.connect();try{await c.query('BEGIN');const res=await fn(q(c));await c.query('COMMIT');return res;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release()}},close:()=>pool.end()};
 }
 const db=new DatabaseSync(filename);db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');db.exec(schema);
 // Serialize every operation locally so no asynchronous request can enter an open transaction.
 let tail=Promise.resolve();
 const serial=(f)=>{const result=tail.then(f);tail=result.catch(()=>{});return result};
 const query=async(sql,...params)=>{const st=db.prepare(sql);return /^\s*(SELECT|WITH)/i.test(sql)?st.all(...params):(st.run(...params),[])};
 return {query:(...args)=>serial(()=>query(...args)),lock:'',transaction:(fn)=>serial(async()=>{db.exec('BEGIN IMMEDIATE');try{const res=await fn(query);db.exec('COMMIT');return res}catch(e){db.exec('ROLLBACK');throw e}}),close:()=>db.close()};
}
