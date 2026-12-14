'use strict';
const ACCENTS=['red','gold','violet','blue','green'];
function validate(d,uuid){
 if(!d||typeof d!=='object')return null;
 const fields={brandName:[2,60],tagline:[2,100],welcomeText:[2,240],phone:[0,30],address:[0,160]};
 const out={};
 for(const [key,[min,max]] of Object.entries(fields)){
  const v=d[key];if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)return null;
  out[key]=v.trim();
 }
 if(!ACCENTS.includes(d.accent))return null;
 if(d.bannerMediaId!==null&&!uuid(d.bannerMediaId))return null;
 return {...out,accent:d.accent,bannerMediaId:d.bannerMediaId};
}
function register(app,{pool,tx,auth,allow,fail,uuid}){
 const signed=[auth,allow('admin','barber','client')],admin=[auth,allow('admin')];
 const query="SELECT b.brand_name,b.tagline,b.welcome_text,b.accent,b.phone,b.address,CASE WHEN m.active AND m.mime_type IN ('image/jpeg','image/png','image/webp') THEN m.id ELSE NULL END AS banner_media_id,b.updated_at FROM business_settings b LEFT JOIN media_assets m ON m.id=b.banner_media_id WHERE b.singleton";
 app.get('/api/settings',...signed,async(req,res)=>{
  const {rows:[r]}=await pool.query(query);if(!r)throw fail(503,'Configuración no disponible');res.json(r);
 });
 app.patch('/api/admin/settings',...admin,async(req,res)=>{
  const d=validate(req.body,uuid);if(!d)throw fail(400,'Configuración inválida');
  await tx(async db=>{
   if(d.bannerMediaId){const {rowCount}=await db.query("SELECT id FROM media_assets WHERE id=$1 AND active AND mime_type IN ('image/jpeg','image/png','image/webp') FOR SHARE",[d.bannerMediaId]);if(!rowCount)throw fail(400,'Selecciona una imagen activa de la biblioteca');}
   await db.query('UPDATE business_settings SET brand_name=$1,tagline=$2,welcome_text=$3,accent=$4,phone=$5,address=$6,banner_media_id=$7,updated_by=$8,updated_at=now() WHERE singleton',[d.brandName,d.tagline,d.welcomeText,d.accent,d.phone,d.address,d.bannerMediaId,req.user.id]);
  });res.json({ok:true});
 });
}
module.exports={register,validate,ACCENTS};
