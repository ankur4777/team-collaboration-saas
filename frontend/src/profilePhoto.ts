// Gallery photos can be large or backed by a temporary Android content URI.
// Copy and resize while the file picker still owns the selected file.
export const isAndroidPhotoClient=()=>/Android|TeamWorkspaceAndroid\//i.test(navigator.userAgent);
const maxInput=20*1024*1024;
const maxOutput=700*1024;
export async function prepareAndroidProfilePhoto(file:File):Promise<File>{
  if(!file.size||file.size>maxInput)throw new Error('Choose a nonempty photo up to 20 MB.');
  const type=file.type.toLowerCase();
  if(type&&!['image/jpeg','image/png','image/webp','application/octet-stream'].includes(type)&&! /\.(jpe?g|png|webp)$/i.test(file.name))throw new Error('Choose a JPEG, PNG or WebP photo.');
  let bytes:ArrayBuffer;
  try{bytes=await file.arrayBuffer();}catch{throw new Error('Could not read the selected photo. Choose it again from your gallery.');}
  const blob=new Blob([bytes],{type:type.startsWith('image/')?type:''});
  const url=URL.createObjectURL(blob);
  try{
    const image=new Image();
    await new Promise<void>((resolve,reject)=>{
      image.onload=()=>resolve();
      image.onerror=()=>reject(new Error('Could not open this image. Choose a JPEG, PNG or WebP photo.'));
      image.src=url;
    });
    if(!image.naturalWidth||!image.naturalHeight)throw new Error('This photo has invalid dimensions.');
    const scale=Math.min(1,768/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('Photo processing is unavailable on this device.');
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    for(const quality of [.88,.72,.55,.4]){
      const jpeg=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
      if(jpeg&&jpeg.size>0&&jpeg.size<=maxOutput&&jpeg.type==='image/jpeg')return new File([jpeg],'profile-photo.jpg',{type:'image/jpeg'});
    }
    throw new Error('Could not compress this photo. Choose a smaller image.');
  }finally{URL.revokeObjectURL(url);}
}
