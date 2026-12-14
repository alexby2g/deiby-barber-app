import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
// Android Photo Picker and camera activity grant only the selected picture.
export async function chooseNativePhoto(input,source){
 if(!Capacitor.isNativePlatform()){
  const old=input.getAttribute('accept');input.setAttribute('accept','image/*');if(source==='camera')input.setAttribute('capture','environment');else input.removeAttribute('capture');input.click();
  input.addEventListener('change',()=>{if(old)input.setAttribute('accept',old);input.removeAttribute('capture');},{once:true});return;
 }
 try{
  const photo=await Camera.getPhoto({source:source==='camera'?CameraSource.Camera:CameraSource.Photos,resultType:CameraResultType.Base64,quality:94,width:2000,height:2000,allowEditing:false,saveToGallery:false,correctOrientation:true});
  if(!photo.base64String)throw Error('No se recibió una fotografía.');
  const binary=atob(photo.base64String),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  const format=String(photo.format||'jpeg').toLowerCase(),mime=format==='png'?'image/png':format==='webp'?'image/webp':'image/jpeg';
  const transfer=new DataTransfer();transfer.items.add(new File([bytes],'Deiby-foto.'+(mime==='image/jpeg'?'jpg':format),{type:mime}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
 }catch(e){if(/cancel/i.test(e?.message||''))return;throw Error('No se pudo abrir cámara o galería. Revisa los permisos de Android o elige un archivo.');}
}
