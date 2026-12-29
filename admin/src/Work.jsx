import React, {useEffect,useRef,useState} from "react";
import {ArrowLeft,ArrowRight,Check,Copy,Download,FileUp,Mic,Square,LoaderCircle} from "lucide-react";
import {api} from "./api.js";
import {createDraft} from "./createDraft.js";
import {setUnsaved} from "./unsaved.js";
import {Home,tasks} from "./WorkHome.jsx";
import {Gallery,PropertyFields,Invoice,initialBill,Thumb} from "./WorkFields.jsx";
import {propertyBody,billText,requestWork,defaults} from "./work-model.js";
import {b64,readFiles,renderPhoto,photoZip,download} from "./work-files.js";
import {priceText} from "./format.js";
import "./work.css";

const labels={title:"Headline",summary:"Search summary",description:"Catalogue description",social:"Social post",brochure:"Window copy",text:"Text"};
const prompts={
 ocr:"Transcribe everything, list handwritten changes or extract an email address…",
 email:"Who is this for? What should they know or do?",
 reply:"Ask a question or describe the reply you need…",
 inventory:"List each room, condition and the relevant photo numbers…",
 lease:"Add the source agreement above. Specify what should remain in the template…",
 valuation:"Add the property, client, date and the valuer’s figures…",
 requirements:"Attach the sources and describe the question to check…",
 letter:"Enter your wording or describe the document you need…",
 notice:"What do people need to know? Add the date, opening times or contact details…"
};
function useOnline(){
 const [online,set]=useState(null);
 useEffect(()=>{let on=true;const check=()=>api("/admin/work").then(s=>on&&set(s.online)).catch(()=>on&&set(false));
 check();const id=setInterval(check,45000);return()=>{on=false;clearInterval(id);};},[]);
 return online;
}
export default function Work({task}){
 const online=useOnline();
 if(!Object.hasOwn(tasks,task))return <Home online={online}/>;
 return <Desk task={task} online={online}/>;
}
function Desk({task,online}){
 const marketing=["property","brochure","catalogue","social"].includes(task),pack=task==="property",invoice=task==="invoice";
 const local=["photos","evidence","extract"].includes(task),adjust=marketing||task==="photos";
 const {title,hint}=tasks[task];
 const [form,setForm]=useState(defaults),[bill,setBill]=useState(initialBill),[notes,setNotes]=useState(""),[photos,setPhotos]=useState([]);
 const [mode,setMode]=useState(adjust?"natural":"original"),[enlarge,setEnlarge]=useState(false),[pages,setPages]=useState("1");
 const [choices,setChoices]=useState({catalogue:pack||task==="catalogue",social:pack||task==="social",brochure:pack||task==="brochure",photos:pack||task==="photos"||task==="extract"});
 const [plain,setPlain]=useState(false),[size,setSize]=useState("12"),[busy,setBusy]=useState(""),[error,setError]=useState(""),[info,setInfo]=useState("");
 const [result,setResult]=useState(null),[shots,setShots]=useState([]),[done,setDone]=useState(null),[preview,setPreview]=useState(null);
 const [recording,setRecording]=useState(false),[dirty,setDirty]=useState(false);
 const controller=useRef(null),recorder=useRef(null),timer=useRef(null),top=useRef(null),operation=useRef(null),upload=useRef(null);
 useEffect(()=>{controller.current=new AbortController();return()=>{controller.current.abort();clearTimeout(timer.current);recorder.current?.stream.getTracks().forEach(t=>t.stop());setUnsaved(false);};},[]);
 useEffect(()=>{setUnsaved((dirty||!!busy||recording)&&!done);},[dirty,busy,recording,done]);
 const reset=()=>{setDirty(true);setInfo("");setError("");setResult(null);setShots([]);setPreview(null);};
 const change=fn=>v=>{reset();fn(v);};
 const run=async(message,fn)=>{
   if(busy)return;
   setError("");setInfo("");setBusy(message);
   try{await fn(controller.current.signal);}
   catch(e){if(e.name!=="AbortError")setError(e.data?.fields?Object.entries(e.data.fields).map(([k,v])=>k+" · "+v).join(" "):e.message||"Could not finish this task.");}
   finally{setBusy("");}
 };
 const take=files=>run("Reading files…",async()=>{
   const {images,text}=await readFiles(files,task==="extract");
   if(photos.length+images.length>60)throw new Error("Choose up to 60 images.");
   reset();
   setPhotos(p=>[...p,...images.map(file=>({file,degrees:0}))]);
   if(text)setNotes(n=>[n,text].filter(Boolean).join("\n\n"));
 });
 async function transcribe(blob,format,signal){
   if(!blob.size||blob.size>4400000)throw new Error("Please record a shorter voice note (up to 4.4 MB).");
   const {text}=await requestWork({kind:"voice",format,audio:await b64(blob)},setBusy,signal);
   reset();setNotes(n=>[n,text].filter(Boolean).join("\n"));
 }
 const audioFile=e=>{
   const file=e.target.files[0];e.target.value="";
   if(!file)return;
   const ext=file.name.split(".").pop().toLowerCase();
   run("Transcribing…",signal=>transcribe(file,ext==="m4a"?"mp4":ext,signal));
 };
 async function dictate(){
   if(recording){recorder.current.stop();return;}
   await run("Opening your microphone…",async signal=>{
     if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw new Error("Microphone unavailable. Type your notes here.");
     const stream=await navigator.mediaDevices.getUserMedia({audio:true});
     if(signal.aborted){stream.getTracks().forEach(t=>t.stop());return;}
     const chunks=[];
     try{
       const mic=recorder.current=new MediaRecorder(stream);
       mic.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
       mic.onstop=async()=>{
         clearTimeout(timer.current);stream.getTracks().forEach(t=>t.stop());
         if(signal.aborted)return;
         setRecording(false);setBusy("Transcribing…");
         try{
           await transcribe(new Blob(chunks),mic.mimeType.includes("mp4")?"mp4":mic.mimeType.includes("ogg")?"ogg":"webm",signal);
         }catch(e){setError(e.message);}finally{setBusy("");}
       };
       mic.start();setRecording(true);timer.current=setTimeout(()=>{if(mic.state==="recording")mic.stop();},90000);
     }catch(e){stream.getTracks().forEach(t=>t.stop());throw e;}
   });
 }
 async function views(){
   if(!marketing&&photos.length>12)throw new Error("Use up to 12 pages or images for each reading.");
   const images=[];
   for(const p of photos.slice(0,marketing?6:12)){
     const shot=await renderPhoto(p.file,{limit:marketing?960:1700,quality:.81});
     images.push(await b64(shot.file));
   }
   if(images.join("").length>7600000)throw new Error("Please read fewer pages at a time.");
   return images;
 }
 function readBill(){
   run("Reading invoice…",async signal=>{
     if(!photos.length&&!notes.trim())throw new Error("Choose a source image, PDF or Word document.");
     const data=await requestWork({kind:"invoice",prompt:notes.trim()||"Read this invoice",images:await views()},setBusy,signal);
     const raw=JSON.parse(data.text),next=initialBill();
     for(const k of ["customer","number","date","reference"])next[k]=String(raw[k]??"");
     if(Array.isArray(raw.lines)&&raw.lines.length)next.lines=raw.lines.slice(0,100).map(l=>Object.fromEntries(["description","quantity","rate"].map(k=>[k,String(l[k]??"")])));
     reset();setBill(next);setInfo("Verify all fields before downloading. "+String(raw.review||""));
   });
 }
 const price=marketing?priceText(propertyBody(form,{})):"";
 const prepare=(direct=false)=>run("Preparing your files…",async signal=>{
   if(local&&!photos.length)throw new Error("Add at least one file.");
   if(marketing&&!Object.values(choices).some(Boolean))throw new Error("Select at least one output.");
   if(marketing&&(choices.brochure||choices.photos)&&!photos.length)throw new Error("Choose photos or deselect the brochure and photo outputs.");
   if(marketing&&choices.brochure&&Number(pages)>photos.length)throw new Error("Choose at least one different image per brochure page.");
   if(!invoice&&!marketing&&!local&&!notes.trim()&&!photos.length)throw new Error("Add a file or some notes first.");
   const processed=[];
   if(local||marketing||task==="inventory"){
     for(const [i,p] of photos.entries()){
       signal.throwIfAborted();
       setBusy("Preparing photo "+(i+1)+" of "+photos.length+"…");
       processed.push(await renderPhoto(p.file,{mode,degrees:p.degrees,enlarge}));
     }
   }
   let out={};
   if(invoice)out={text:billText(bill)};
   else if(direct)out={text:notes};
   else if(!local&&(!marketing||choices.social||choices.catalogue||choices.brochure)){
     const facts=marketing?JSON.stringify(propertyBody(form,{})):"";
     const prompt=[facts,notes].filter(Boolean).join("\n\n")||"Use the attached source pages.";
     const images=await views();
     setBusy("Sending to Hermes…");
     out=await requestWork({kind:task,images,prompt},setBusy,signal);
   }
   setShots(processed);setResult(out);setPreview(null);setDirty(true);
   requestAnimationFrame(()=>top.current?.scrollIntoView({block:"start",behavior:"smooth"}));
 });
 const seo=()=>run("Checking the catalogue…",async()=>{
   setPreview(await api("/admin/work/preview",{method:"POST",body:propertyBody(form,result)}));
 });
 const draft=()=>run("Saving a private draft…",async signal=>{
   if(done)return;
   const body=propertyBody(form,result);
   operation.current??=crypto.randomUUID();
   const saved=await createDraft({...body,operation_id:operation.current},shots.map(({file},i)=>({file,name:"Photo "+(i+1)+".jpg",kind:"photo",label:null})),{
     alive:()=>!signal.aborted,onProgress:(i,n)=>setBusy("Saving photo "+(i+1)+" of "+n+"…")
   });
   setDone(saved);setUnsaved(false);
 });
 const exportDoc=(format,brochure=false)=>run("Creating "+format+"…",async()=>{
   const {makePdf,makeWord}=await import("./work-documents.js");
   const kind=brochure?"brochure":task;
   const data={title:brochure?result.title:title,kind,price,pages,text:brochure?result.brochure:result.text,
     photos:brochure||["evidence","inventory"].includes(task)?shots:[],plain,fontSize:size};
   download(await (format==="PDF"?makePdf:makeWord)(data),"Hampton-"+kind+"."+format.toLowerCase());
 });
 const zip=()=>run("Packing photos…",async()=>download(await photoZip(shots),"Hampton-photos.zip"));
 const bundle=()=>run("Packing your files…",async()=>{
   const enc=new TextEncoder(),files={};
   if(choices.catalogue){
     const data=propertyBody(form,result);
     files["catalogue.txt"]=enc.encode([result.title,price,form.location,result.summary,result.description].join("\n\n"));
     files["catalogue.json"]=enc.encode(JSON.stringify(data,null,2));
   }
   if(choices.social)files["social.txt"]=enc.encode(result.social);
   if(choices.brochure){
     const {makePdf}=await import("./work-documents.js");
     const pdf=await makePdf({kind:"brochure",title:result.title,text:result.brochure,price,pages,photos:shots});
     files["window-brochure.pdf"]=new Uint8Array(await pdf.arrayBuffer());
   }
   download(await photoZip(choices.photos?shots:[],files,"photos/"),"Hampton-property-pack.zip");
 });
 const copy=k=>run("Copying…",async()=>{await navigator.clipboard.writeText(result[k]);setInfo("Copied to clipboard.");});
 const output=(k,rows)=><div className="wk-output" key={k}>
  <div className="wk-between"><label htmlFor={"out-"+k}>{labels[k]}</label><button type="button" onClick={()=>copy(k)}><Copy size={14}/> Copy</button></div>
  <textarea id={"out-"+k} rows={rows} value={result[k]??""} readOnly={invoice||!!done} onChange={e=>{setResult({...result,[k]:e.target.value});setPreview(null);}}/>
 </div>;
 const editable=!done&&!recording&&!busy;
 const documentOptions=!marketing&&!["extract","photos","evidence"].includes(task);
 return <section className="wk">
  <a className="wk-back" href="#/work"><ArrowLeft size={16}/> Work</a>
  <div className="wk-title"><h1>{title}</h1>{online===false&&<span>Hermes offline</span>}</div>
  <div className="wk-desk">
   <form onSubmit={e=>{e.preventDefault();prepare();}}>
    <fieldset disabled={!editable} className="wk-panel">
     {marketing&&<><h2>Property details</h2><PropertyFields form={form} change={change(setForm)}/></>}
     {task==="reply"&&<label>Your instructions<textarea rows={4} value={notes} placeholder={prompts.reply} onChange={e=>change(setNotes)(e.target.value)}/></label>}
     <details open={task!=="reply"&&task!=="email"}><summary>{adjust||local?"Photos":"Source files"}{!local&&!choices.brochure&&<small> · optional</small>}</summary>
     <label className="wk-drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(editable)take([...e.dataTransfer.files]);}}>
      <FileUp size={23}/><strong>Choose files or drop them here</strong>
      <small>JPG, PNG, WebP, ZIP, PDF or Word (.docx)</small>
      <input aria-label="Choose files" type="file" multiple accept=".jpeg,.jpg,.png,.webp,.txt,.zip,.pdf,.docx" onChange={e=>{const files=[...e.target.files];e.target.value="";if(files.length)take(files);}}/>
     </label>
     {(adjust||local)&&<><input type="file" hidden ref={upload} multiple webkitdirectory="" onChange={e=>{const files=[...e.target.files].filter(f=>/\.(png|jpe?g|webp)$/i.test(f.name)&&f.webkitRelativePath.split("/").length===2);e.target.value="";take(files);}}/><button type="button" onClick={()=>upload.current.click()}>Choose a photo folder</button></>}
     {photos.length>0&&<><div className="wk-between"><strong>{photos.length} files</strong><button type="button" onClick={()=>change(setPhotos)([])}>Clear files</button></div>
      <Gallery photos={photos} adjust={adjust} change={change(setPhotos)}/></>}
     {adjust&&<div className="wk-form"><label>Photo finish<select value={mode} onChange={e=>change(setMode)(e.target.value)}><option value="natural">Natural light</option><option value="bright">Bright interiors</option><option value="original">Keep colours</option></select></label>
      <label className="wk-check"><input type="checkbox" checked={enlarge} onChange={e=>change(setEnlarge)(e.target.checked)}/>Enlarge up to 2×</label></div>}
     {marketing&&photos.length>0&&<p>Only the first six previews go to Hermes. All selected images go into the listing. Use property photos only.</p>}
     </details>
     {!local&&task!=="reply"&&<label>{marketing?"Confirmed features and notes":invoice?"Source text":"Your instructions"}<textarea rows={marketing?4:6} value={notes} placeholder={prompts[task]|| (invoice?"Paste invoice text here or attach a scan.":"Parking, outdoor space, verified nearby places, availability…")} onChange={e=>change(setNotes)(e.target.value)}/></label>}
    </fieldset>
    {!local&&<div className="wk-voice"><button type="button" className="wk-mic" disabled={!!busy||!!done} onClick={dictate}>{recording?<><Square size={15}/>Stop and transcribe</>:<><Mic size={16}/>Dictate notes</>}</button>
     {editable&&<label>Upload voice note<input type="file" accept=".m4a,.mp4,.webm,.ogg,.wav" onChange={audioFile}/></label>}</div>}
    <fieldset className="wk-panel" disabled={!editable}>
     {invoice&&<>
       <h2>Invoice details</h2>
       <button type="button" onClick={readBill} disabled={!photos.length&&!notes}>Fill from source with Hermes</button>
       <Invoice bill={bill} change={change(setBill)}/>
     </>}
     {pack&&<><h2>Include in the pack</h2><div className="wk-form">
      {Object.entries({catalogue:"Catalogue draft",social:"Social post",brochure:"Window brochure",photos:"Edited photo ZIP"}).map(([k,label])=>
       <label className="wk-check" key={k}><input type="checkbox" checked={choices[k]} onChange={e=>change(setChoices)({...choices,[k]:e.target.checked})}/>{label}</label>)}
     </div></>}
     {choices.brochure&&<label>Brochure length<select value={pages} onChange={e=>change(setPages)(e.target.value)}>{[1,2,4,6].map(n=><option value={n} key={n}>{n} {n===1?"page":"pages"} · up to {4*n} photos</option>)}</select></label>}
     {documentOptions&&task!=="notice"&&<details open={!["reply","email","ocr"].includes(task)}><summary>Document options</summary><div className="wk-form">
       <label>Paper<select aria-label="Paper" value={plain?"plain":"headed"} onChange={e=>setPlain(e.target.value==="plain")}><option value="headed">Hampton letterhead</option><option value="plain">Plain</option></select></label>
       <label>Body type<select value={size} onChange={e=>setSize(e.target.value)}><option value="12">12 pt</option><option value="14">14 pt</option><option value="16">16 pt</option></select></label>
     </div></details>}
     {!local&&<p className="wk-note">Hermes processes submitted notes and previews. Check personal details first. No email or advert is sent.</p>}
     <div className="wk-buttons">
      <button className="wk-primary" type="submit">{pack?"Prepare property pack":local?"Prepare photos":invoice?"Preview invoice":task==="ocr"?"Extract text":task==="reply"?"Get answer":"Prepare draft"}<ArrowRight size={16}/></button>
      {documentOptions&&!invoice&&notes.trim()&&<button type="button" onClick={()=>prepare(true)}>Use my exact text</button>}
     </div>
    </fieldset>
   </form>
   <aside ref={top}>
    {busy&&<p className="wk-busy" role="status"><LoaderCircle size={18}/>{busy}</p>}
    {error&&<p className="wk-error" role="alert">{error}</p>}
    {info&&<p role="status">{info}</p>}
    <fieldset className="wk-panel" disabled={!!busy||recording}>
     {!result?<><h2>{pack?"Your property pack":hint}</h2>
       {photos.length>0&&<div className="wk-cover"><Thumb file={photos[0].file}/></div>}
       {marketing&&<><strong>{[...new Set([form.property_type,form.location.trim(),form.parish].filter(Boolean))].join(" · ")}</strong><p>{price}</p></>}
       <p>{pack?"Review each part here before creating the private listing.":invoice?"The source photo stays off your invoice. Check the amounts before downloading.":local?"Review the images here before downloading. Your original files stay unchanged.":"Review the result here. You can copy it or download a document."}</p>
       {["lease","requirements","valuation"].includes(task)&&<p>Use supplied terms, sources and figures. A professional should check the draft.</p>}
      </>:<>
       <h2>{local?"Prepared photos":task==="reply"?"Answer":"Review"}</h2>
       {pack&&<button type="button" className="wk-primary" onClick={bundle}><Download size={16}/>Download property pack</button>}
       {result.review&&<p className="wk-warning">{result.review}</p>}
       {!!shots.length&&<div className="wk-gallery wk-processed">{shots.map((p,i)=><div key={i}><Thumb file={p.file}/><button type="button" onClick={()=>download(p.file,p.file.name)}><Download size={14}/>{p.width} × {p.height}</button></div>)}</div>}
       {(choices.photos||local)&&shots.length>0&&<button type="button" onClick={zip}><Download size={16}/>Photo ZIP</button>}
       {marketing?<>
        {(choices.brochure||choices.catalogue)&&output("title",2)}
        {choices.brochure&&<>{output("brochure",6)}<button type="button" onClick={()=>exportDoc("PDF",true)}><Download size={16}/>Window brochure PDF</button>{shots.length>pages*4&&<p>The first {pages*4} photos appear in the brochure.</p>}</>}
        {choices.social&&output("social",6)}
        {choices.catalogue&&<>
         {output("summary",3)}{output("description",10)}
         <button type="button" onClick={seo}>Preview Google listing</button>
         {preview&&<div className="wk-seo"><small>hamptonestatesjersey.com</small><strong>{preview.title}</strong><p>{preview.description}</p><details><summary>Structured data preview</summary><pre>{JSON.stringify(preview.structured,null,2)}</pre></details><p>The final address and image links are assigned by Listings. Only published properties enter the sitemap.</p></div>}
         {!done?<><p>Creates an unpublished listing with matching off. Check photos, facts and permissions in Listings before publishing.</p>
          <button type="button" className="wk-primary" onClick={draft}>Save private listing <ArrowRight size={16}/></button></>:<div role="status">
           <p><Check size={17}/> Saved {done.id} · {done.uploaded} of {done.total} photos</p>
           {[...done.failed,...done.qualityWarnings.map(w=>w.text),...(done.coverFailed?["Choose a cover in Listings."]:[])].map((t,i)=><p key={i} className="wk-warning">{t}</p>)}
           <a className="wk-primary" href={"#/p/"+done.id+"?guide=1"}>Review in Listings <ArrowRight size={16}/></a>
           <p>After publication, inspect <strong>/p/{done.id}</strong> in <a href="https://search.google.com/search-console" target="_blank" rel="noreferrer">Search Console</a>.</p>
          </div>}
        </>}
       </>:<>
        {!local&&output("text",invoice?14:task==="reply"?6:15)}
        {(documentOptions||task==="evidence")&&<div className="wk-buttons">{["PDF","DOCX"].map(format=><button type="button" key={format} onClick={()=>exportDoc(format)}><Download size={15}/>{format}</button>)}</div>}
       </>}
      </>}
    </fieldset>
   </aside>
  </div>
 </section>;
}
