'use strict';
const {randomUUID}=require('node:crypto');
const {pipeline}=require('node:stream/promises');
const TYPES={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4'};
const LIMIT=8*1024*1024;
function signature(b,t){
 if(!Buffer.isBuffer(b)||b.length<12)return false;
 if(t==='image/jpeg')return b[0]===255&&b[1]===216&&b[2]===255;
 if(t==='image/png')return b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 if(t==='image/webp')return b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP';
 if(t==='video/mp4')return b.toString('ascii',4,8)==='ftyp';
 return false;
}
function register(app,{pool,auth,allow,fail,uuid,express,env=process.env,s3Factory}){
 const admin=[auth,allow('admin')],signed=[auth,allow('client','barber','admin')];
 const configured=()=>Boolean(/^[a-f0-9]{32}$/i.test(env.R2_ACCOUNT_ID||'')&&env.R2_ACCESS_KEY_ID&&env.R2_SECRET_ACCESS_KEY&&/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(env.R2_BUCKET||''));
 let sdk,s3,inflight=0;
 function storage(){if(!configured())throw fail(503,'Almacenamiento R2 pendiente de configuración');if(!s3){sdk=require('@aws-sdk/client-s3');s3=s3Factory?s3Factory():new sdk.S3Client({region:'auto',endpoint:'https://'+env.R2_ACCOUNT_ID+'.r2.cloudflarestorage.com',credentials:{accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY},forcePathStyle:true,requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED',maxAttempts:2});}return s3;}
 async function probe(){if(!configured())return {status:'not_configured'};try{await storage().send(new sdk.ListObjectsV2Command({Bucket:env.R2_BUCKET,MaxKeys:1,Prefix:'deiby/media/'}),{abortSignal:AbortSignal.timeout(12000)});return {status:'connected'};}catch(e){console.warn('R2 read check failed:',e.name||'Error');return {status:'unavailable'};}}
 app.get('/api/admin/media/status',...admin,async(req,res)=>res.json(await probe()));
 function reserve(req,res,next){if(inflight>=2)return next(fail(429,'Hay cargas en curso. Intenta nuevamente.'));inflight++;let done=false;const release=()=>{if(!done){done=true;inflight--;}};res.once('finish',release);res.once('close',release);next();}
 app.get('/api/media',...signed,async(req,res)=>{
  const {rows}=await pool.query("SELECT id,title,mime_type,byte_size,active,created_at FROM media_assets "+(req.user.role==='admin'?'':'WHERE active')+" ORDER BY created_at DESC LIMIT 100");
  res.json({configured:configured(),items:rows,maxBytes:LIMIT});
 });
 app.post('/api/admin/media',...admin,(req,res,next)=>{if(!configured())return next(fail(503,'Configura R2 antes de subir archivos'));next();},reserve,express.raw({type:'application/octet-stream',limit:LIMIT}),async(req,res)=>{
  const t=req.query.type,title=req.query.title;
  if(typeof t!=='string'||!Object.hasOwn(TYPES,t)||typeof title!=='string'||!title.trim()||title.trim().length>120||!Buffer.isBuffer(req.body)||req.body.length>LIMIT||!signature(req.body,t))throw fail(400,'Archivo o título inválido. Formatos JPG, PNG, WEBP y MP4; máximo 8 MB.');
  const store=storage(),key='deiby/media/'+randomUUID()+'.'+TYPES[t];
  await store.send(new sdk.PutObjectCommand({Bucket:env.R2_BUCKET,Key:key,Body:req.body,ContentType:t,ContentLength:req.body.length}),{abortSignal:AbortSignal.timeout(25000)});
  try{
   const {rows:[r]}=await pool.query('INSERT INTO media_assets(object_key,title,mime_type,byte_size,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id,title,mime_type,byte_size,active',[key,title.trim(),t,req.body.length,req.user.id]);res.status(201).json(r);
  }catch(e){await store.send(new sdk.DeleteObjectCommand({Bucket:env.R2_BUCKET,Key:key}),{abortSignal:AbortSignal.timeout(10000)}).catch(()=>console.error('R2 upload compensation failed'));throw e;}
 });
 app.get('/api/media/:id/content',...signed,async(req,res)=>{
  if(!uuid(req.params.id))throw fail(400,'Archivo inválido');
  const {rows:[r]}=await pool.query('SELECT object_key,mime_type,byte_size,active FROM media_assets WHERE id=$1',[req.params.id]);
  if(!r||(!r.active&&req.user.role!=='admin'))throw fail(404,'Archivo no disponible');
  const store=storage(),o=await store.send(new sdk.GetObjectCommand({Bucket:env.R2_BUCKET,Key:r.object_key}),{abortSignal:AbortSignal.timeout(25000)});
  if(o.ContentLength!==r.byte_size||o.ContentType!==r.mime_type){o.Body?.destroy();throw fail(502,'Archivo inconsistente');}
  res.set({'Content-Type':r.mime_type,'Content-Length':String(r.byte_size),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
  await pipeline(o.Body,res);
 });
 app.patch('/api/admin/media/:id',...admin,async(req,res)=>{
  const {active,title}=req.body||{};
  if(!uuid(req.params.id)||typeof active!=='boolean'||typeof title!=='string'||!title.trim()||title.trim().length>120)throw fail(400,'Datos inválidos');
  const {rowCount}=await pool.query('UPDATE media_assets SET active=$2,title=$3 WHERE id=$1',[req.params.id,active,title.trim()]);if(!rowCount)throw fail(404,'Archivo inexistente');res.json({ok:true});
 });
 return {probe};
}
module.exports={register,signature,LIMIT};
