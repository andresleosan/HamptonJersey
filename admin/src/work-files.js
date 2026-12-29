import { unzipSync, strFromU8, zipSync } from "fflate";
import { fullScale } from "./image.js";
export const b64 = blob => new Promise((ok,no)=>{
  const r=new FileReader();r.onload=()=>ok(r.result.split(",")[1]);r.onerror=()=>no(new Error("File could not be read."));r.readAsDataURL(blob);
});
export function download(blob,name) {
  const a=document.createElement("a");
  a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
const jpeg = (canvas,q=.92)=>new Promise((ok,no)=>canvas.toBlob(b=>b?ok(b):no(new Error("This image is too large.")),"image/jpeg",q));
const newCanvas=(w,h)=>{
  const c=document.createElement("canvas"); c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c;
};
export async function renderPhoto(file,{mode="original",degrees=0,enlarge=false,limit=6000,quality=.93}={}) {
  const img=await createImageBitmap(file);
  try {
    const w=img.width,h=img.height, angle=degrees*Math.PI/180;
    const factor=Math.min(enlarge?2:1,limit/Math.max(w,h),fullScale(w,h));
    const c=newCanvas(w*factor,h*factor),ctx=c.getContext("2d",{willReadFrequently:true});
    ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);
    ctx.translate(c.width/2,c.height/2);ctx.rotate(angle);
    const crop=Math.cos(angle)+Math.abs(Math.sin(angle))*Math.max(w/h,h/w);
    ctx.imageSmoothingQuality="high";
    ctx.drawImage(img,-crop*c.width/2,-crop*c.height/2,crop*c.width,crop*c.height);
    if(mode!=="original"){
      const pixels=ctx.getImageData(0,0,c.width,c.height),d=pixels.data;
      let avg=0,n=0;
      for(let i=0;i<d.length;i+=128){avg+=(d[i]*.2126+d[i+1]*.7152+d[i+2]*.0722);n++;}
      const lift=Math.max(-.08,Math.min(mode==="bright"?.48:.28,(148-avg/n)/180))+(mode==="bright"?.12:.03);
      const lut=Array.from({length:256},(_,v)=>{const x=v/255;return 255*(x+lift*2.2*x*(1-x)+.11*(x-.5)*4*x*(1-x));});
      for(let i=0;i<d.length;i+=4){
        const lum=(lut[d[i]]+2*lut[d[i+1]]+lut[d[i+2]])/4;
        for(let k=0;k<3;k++) d[i+k]=lum+(lut[d[i+k]]-lum)*1.055;
      }
      ctx.putImageData(pixels,0,0);
    }
    return {file:new File([await jpeg(c,quality)],file.name.replace(/\.[^.]+$/,"")+".jpg",{type:"image/jpeg"}),width:c.width,height:c.height};
  } finally {img.close();}
}
async function photoFromPdf(obj,name) {
  const {width:w,height:h}=obj;
  if(w*h>16000000 || Math.min(w,h)<96) return;
  const c=newCanvas(w,h),ctx=c.getContext("2d");
  if(obj.bitmap) ctx.drawImage(obj.bitmap,0,0);
  else {
    const data=obj.data;
    if(!data || (data.length!==w*h*3 && data.length!==w*h*4))return;
    const image=ctx.createImageData(w,h),step=data.length/(w*h);
    for(let i=0,j=0;i<data.length;i+=step,j+=4){
      image.data[j]=data[i];image.data[j+1]=data[i+1];image.data[j+2]=data[i+2];image.data[j+3]=255;
    }
    ctx.putImageData(image,0,0);
  }
  return new File([await jpeg(c)],name+".jpg",{type:"image/jpeg"});
}
async function pdf(file,extract){
  const lib=await import("pdfjs-dist");
  lib.GlobalWorkerOptions.workerSrc=(await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  const load=lib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,disableFontFace:true,useSystemFonts:true,maxImageSize:16000000});
  const images=[],seen=new Set();
  try {
    const doc=await load.promise;
    if(doc.numPages>(extract?60:12)) throw new Error("Please split the PDF into shorter files first.");
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i),view=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:1650/Math.max(view.width,view.height)});
      const canvas=newCanvas(viewport.width,viewport.height);
      await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
      if(!extract) images.push(new File([await jpeg(canvas,.84)],"Page "+i+".jpg",{type:"image/jpeg"}));
      else {
        const ops=await page.getOperatorList();
        for(const [k,op] of ops.fnArray.entries()){
          if(![lib.OPS.paintImageXObject,lib.OPS.paintInlineImageXObject].includes(op))continue;
          const arg=ops.argsArray[k][0];
          if(seen.has(arg))continue;
          seen.add(arg);
          const obj=typeof arg==="string"?(arg.startsWith("g_")?page.commonObjs:page.objs).get(arg):arg;
          const shot=await photoFromPdf(obj,"Page "+i+" image "+(images.length+1));
          if(shot)images.push(shot);
          if(images.length>60)throw new Error("Extract up to 60 images at a time.");
        }
      }
      page.cleanup();
    }
  } finally {await load.destroy();}
  return images;
}
export async function readFiles(files,extract=false) {
  const images=[],text=[];
  if(files.length>60 || files.reduce((n,f)=>n+f.size,0)>350000000)throw new Error("Choose up to 60 files and 350 MB at a time.");
  for(const file of files) {
    if(file.size>40000000)throw new Error("Each file must be under 40 MB.");
    if(/\.(png|webp|jpe?g)$/i.test(file.name))images.push(file);
    else if(/\.txt$/i.test(file.name) && !extract)text.push(await file.text());
    else if(/\.pdf$/i.test(file.name)) images.push(...await pdf(file,extract));
    else if(/\.(docx|zip)$/i.test(file.name)){
      let bytes=0;
      const zip=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:f=>{
        if(!/(\.(png|jpe?g|webp)$|^word\/document.xml$)/i.test(f.name))return false;
        bytes+=f.originalSize;
        if(bytes>150000000||f.originalSize>40000000)throw new Error("The archive is too large.");
        return true;
      }});
      for(const [name,buf] of Object.entries(zip)){
        if(name==="word/document.xml"){
          if(!extract){
            const dom=new DOMParser().parseFromString(strFromU8(buf),"application/xml");
            text.push([...dom.getElementsByTagNameNS("*","p")].map(p=>p.textContent).join("\n"));
          }
        } else if(!name.includes("__MACOSX")) images.push(new File([buf],name.split("/").pop(),{type:/png$/i.test(name)?"image/png":/webp$/i.test(name)?"image/webp":"image/jpeg"}));
      }
    } else throw new Error("Use a JPG, PNG, WebP, PDF, DOCX, ZIP or text file.");
    if(images.length>60)throw new Error("Choose up to 60 photos.");
  }
  if(!images.length&&!text.join("").trim())throw new Error("No supported text or images were found.");
  return {images,text:text.join("\n\n")};
}
export async function photoZip(photos,files={},prefix="") {
  for (const [i,p] of photos.entries())files[prefix+String(i+1).padStart(2,"0")+".jpg"]=new Uint8Array(await p.file.arrayBuffer());
  return new Blob([zipSync(files,{level:0})],{type:"application/zip"});
}
