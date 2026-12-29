import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import regular from "./work-fonts/open-sans.ttf?url";
import condensed from "./work-fonts/open-sans-condensed.ttf?url";
const blue=rgb(43/255,108/255,163/255),ink=rgb(.12,.16,.2),muted=rgb(.31,.38,.45);
const footer="42 Bath Street, St Helier   •   01534 727582   •   www.hamptonestatesjersey.com";
const contact="francopropertiesjersey@gmail.com";
const dimensions=(p,w,h)=>{const s=Math.min(w/p.width,h/p.height);return [p.width*s,p.height*s];};
function lines(text,font,size,width){
  const result=[];
  for(const paragraph of text.replace(/\r/g,"").split("\n")){
    let row="";
    for(const word of paragraph.split(/\s+/)){
      const s=row?row+" "+word:word;
      if(font.widthOfTextAtSize(s,size)<=width){row=s;continue;}
      if(row)result.push(row);
      row="";
      for(const letter of word){
        if(font.widthOfTextAtSize(row+letter,size)>width){result.push(row);row="";}
        row+=letter;
      }
    }
    result.push(row);
  }
  return result;
}
export async function makePdf({title,text,photos=[],kind="letter",pages=1,plain=false,fontSize=12,price=""}){
  const pdf=await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const [body,bold]=await Promise.all([regular,condensed].map(async url=>pdf.embedFont(await (await fetch(url)).arrayBuffer(),{subset:true})));
  pdf.setTitle(title);
  let page,W,H;
  const draw=(s,x,top,size,font=body,color=ink)=>page.drawText(s,{x,y:H-top-size,size,font,color});
  const line=y=>page.drawLine({start:{x:36,y:H-y},end:{x:W-36,y:H-y},thickness:1.1,color:blue});
  function add(wide=false) {
    [W,H]=wide?[842,595]:[595,842];page=pdf.addPage([W,H]);
    if(!plain){
      draw("HAMPTON ESTATES",36,21,23,bold,blue);
      draw("JERSEY",W-77,32,10,bold,blue);line(56);
      line(H-54);draw(footer,36,H-47,9,body,muted);draw(contact,36,H-33,9,body,muted);
    }
    if(kind!=="notice")draw(String(pdf.getPageCount()),W-50,H-41,10,bold,muted);
  }
  const picture=async(p,x,y,w,h)=>{
    const img=await pdf.embedJpg(await p.file.arrayBuffer()),[width,height]=dimensions(p,w,h);
    page.drawImage(img,{x:x+(w-width)/2,y:H-y-(h+height)/2,width,height});
  };
  if(kind==="brochure"){
    if(!photos.length)throw new Error("Choose at least one property photo.");
    const n=Math.min(Number(pages),photos.length);
    const selected=photos.slice(0,4*n);
    for(let i=0;i<n;i++){
      add();
      let y=71;
      let size=27;
      while(lines(title,bold,size,W-72).length>2&&size>15)size--;
      for(const row of lines(title,bold,size,W-72)){draw(row,36,y,size,bold,ink);y+=size+4;}
      draw(price,36,y,22,bold,blue);y+=39;
      const subset=selected.slice(Math.ceil(i*selected.length/n),Math.ceil((i+1)*selected.length/n));
      let copySize=13;
      const copy=i?[]:lines(text,body,copySize,W-72);
      if(copy.length>13)throw new Error("Shorten the window copy to fit the first page.");
      const h=H-85-y-copy.length*19;
      if(h<185)throw new Error("Shorten the heading or copy for the brochure.");
      const rows=subset.length>2?2:subset.length, gap=8;
      for(const [j,p] of subset.entries()){
        const cols=subset.length===4||subset.length===3&&j>0?2:1;
        const row=subset.length===3?(j===0?0:1):Math.floor(j/cols);
        const col=subset.length===3?(j===2?1:0):j%cols;
        const w=(W-72-gap*(cols-1))/cols,slot=(h-gap*(rows-1))/rows;
        await picture(p,36+col*(w+gap),y+row*(slot+gap),w,slot);
      }
      y+=h+10;
      for(const row of copy){draw(row,36,y,copySize);y+=19;}
    }
  }else{
    if(kind!=="evidence"){
      add();let y=plain?44:72;
      const notice=kind==="notice",size=notice?26:Number(fontSize);
      const next=h=>{if(y+h>H-68){add();y=plain?44:72;}};
      if(!plain||notice){
        for(const row of lines(title,bold,notice?35:24,W-82)){next(42);draw(row,41,y,notice?35:24,bold,blue);y+=notice?44:32;}
        y+=16;
      }
      for(const row of lines(text,body,size,W-82)){
        next(size*1.55);
        draw(row,notice?(W-body.widthOfTextAtSize(row,size))/2:41,y,size);
        y+=row?size*1.5:size;
      }
    }
    for(let i=0;i<photos.length;i+=4){
      add(true);
      for(const [k,p] of photos.slice(i,i+4).entries()){
        const x=36+390*(k%2),y=65+235*Math.floor(k/2);
        await picture(p,x,y,380,206);draw("Photo "+(i+k+1),x,y+207,10,bold,muted);
      }
    }
  }
  return new Blob([await pdf.save()],{type:"application/pdf"});
}

export async function makeWord({title,text,kind,photos=[],plain=false,fontSize=12}){
  const {Document,Packer,Paragraph,TextRun,ImageRun,Table,TableRow,TableCell,WidthType,BorderStyle,PageOrientation,AlignmentType}=await import("docx");
  const sections=[];
  const para=(s,size,bold=false)=>new Paragraph({spacing:{after:100},children:[new TextRun({text:s,font:bold?"Open Sans Condensed":"Open Sans",size:size*2,bold,color:bold?"2B6CA3":"18232D"})]});
  const margins={top:650,bottom:650,left:720,right:720};
  if(kind!=="evidence")sections.push({properties:{page:{margin:margins}},children:[
    ...(!plain?[para("HAMPTON ESTATES",21,true),para(footer,9),para(contact,9),para("",8),para(title,18,true)]:[]),
    ...text.split("\n").map(s=>para(s,kind==="notice"?24:Number(fontSize)))
  ]});
  const no={style:BorderStyle.NONE,size:0,color:"FFFFFF"};
  if(photos.length){
    const tables=[];
    for(let i=0;i<photos.length;i+=4){
      const rows=[];
      for(let j=0;j<4&&i+j<photos.length;j+=2){
        const cells=[];
        for(let k=j;k<j+2;k++){
          const p=photos[i+k],children=[];
          if(p){
            const [width,height]=dimensions(p,455,284);
            const image=new ImageRun({type:"jpg",data:new Uint8Array(await p.file.arrayBuffer()),transformation:{width,height}});
            children.push(new Paragraph({alignment:AlignmentType.CENTER,children:[image]}),para("Photo "+(i+k+1),10));
          }
          cells.push(new TableCell({width:{size:50,type:WidthType.PERCENTAGE},children:children.length?children:[para("",9)]}));
        }
        rows.push(new TableRow({cantSplit:true,children:cells}));
      }
      if(i)tables.push(new Paragraph({pageBreakBefore:true,children:[]}));
      tables.push(new Table({rows,width:{size:100,type:WidthType.PERCENTAGE},borders:{top:no,bottom:no,left:no,right:no,insideHorizontal:no,insideVertical:no}}));
    }
    sections.push({properties:{page:{margin:margins,size:{orientation:PageOrientation.LANDSCAPE,width:11906,height:16838}}},children:tables});
  }
  return Packer.toBlob(new Document({sections}));
}
