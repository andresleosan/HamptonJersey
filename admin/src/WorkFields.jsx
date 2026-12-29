import React, {useEffect,useState} from "react";
import {ChevronLeft,ChevronRight,Star,X,Plus} from "lucide-react";
import {CATEGORY,OPERATIONS,categoryOf,chooseCategory,chooseOperation,fieldsFor} from "../../server/listing-category.js";
import {OPTIONS} from "../../server/applicants.js";
import {money} from "./work-model.js";

export function PropertyFields({form:f,change}){
 const cat=categoryOf(f),fields=fieldsFor(f);
 const input=(k,title,props)=><label>{title}<input value={f[k]} onChange={e=>change({...f,[k]:e.target.value})} {...props}/></label>;
 return <div className="wk-form">
  <label>Category<select value={cat} onChange={e=>change({...chooseCategory(f,e.target.value),property_type:e.target.value==="commercial"?"Commercial property":"House",currency:"GBP",housing_category:"",bedrooms:"",bathrooms:"",parish:""})}>{Object.entries(CATEGORY).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
  <label>Market<select value={f.operation} onChange={e=>change(chooseOperation(f,e.target.value))}>{OPERATIONS[cat].map(k=><option key={k} value={k}>{k==="rent"?"To let":"For sale"}</option>)}</select></label>
  {input("property_type","Property type",{required:true,list:"wk-types",maxLength:100})}
  <datalist id="wk-types">{(cat==="commercial"?["Restaurant","Office","Shop","Café","Warehouse","Business"]:["Apartment","House","Studio","Cottage","Bungalow","Villa","Flat"]).map(t=><option key={t}>{t}</option>)}</datalist>
  {cat==="international"?input("country","Country",{required:true,placeholder:"Portugal",maxLength:100}):<label>Country<select value={f.country} onChange={e=>change({...f,country:e.target.value,parish:"",housing_category:""})}><option>Jersey</option><option>United Kingdom</option></select></label>}
  {f.country==="Jersey"&&<label>Parish<select value={f.parish} onChange={e=>change({...f,parish:e.target.value})}><option value="">Not confirmed</option>{OPTIONS.parishes.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
  {input("location","Public location",{required:true,placeholder:"Area or neighbourhood",maxLength:200})}
  {cat==="international"&&<label>Currency<select value={f.currency} onChange={e=>change({...f,currency:e.target.value})}><option>GBP</option><option>EUR</option></select></label>}
  {input("price",(f.operation==="rent"?"Monthly rent":"Price")+" ("+f.currency+")",{type:"number",min:1,max:9999999999,step:".01",required:true,placeholder:f.operation==="rent"?"1,850":"495,000"})}
  {fields.rooms&&<>{input("bedrooms","Bedrooms",{type:"number",min:0,max:100,placeholder:"Unknown"})}{input("bathrooms","Bathrooms",{type:"number",min:0,max:100,placeholder:"Unknown"})}</>}
  {fields.housing&&<label>Housing category<select value={f.housing_category} onChange={e=>change({...f,housing_category:e.target.value})}><option value="">Not confirmed</option><option value="qualified">Qualified</option><option value="registered">Registered</option></select></label>}
 </div>;
}
export const blankItem=()=>({description:"",quantity:1,rate:""});
export const initialBill=()=>({customer:"",number:"",date:new Date().toISOString().slice(0,10),reference:"",notes:"",lines:[blankItem()]});
export function Invoice({bill,change}){
 const field=(k,label,type="text")=><label>{label}<input type={type} value={bill[k]} onChange={e=>change({...bill,[k]:e.target.value})}/></label>;
 const lines=bill.lines;
 return <><div className="wk-form">{field("number","Invoice number")}{field("date","Date","date")}{field("customer","Bill to")}{field("reference","Property or reference")}</div>
 {lines.map((item,i)=><div key={i} className="wk-item">{[["description","Service"],["quantity","Qty"],["rate","Rate (£)"]].map(([k,title])=><label key={k}>{title}<input value={item[k]} type={k==="description"?"text":"number"} min={k==="quantity"?"1":"0"} step={k==="rate"?".01":"1"} onChange={e=>change({...bill,lines:lines.map((l,j)=>i===j?{...l,[k]:e.target.value}:l)})}/></label>)}<button type="button" disabled={lines.length===1} aria-label="Remove item" onClick={()=>change({...bill,lines:lines.filter((_,j)=>i!==j)})}><X size={16}/></button></div>)}
 <div className="wk-between"><button type="button" onClick={()=>change({...bill,lines:[...lines,blankItem()]})}><Plus size={15}/> Add item</button><strong>Total {money(lines.reduce((n,l)=>n+Math.round(Number(l.rate)*100)*Number(l.quantity),0)/100)}</strong></div>
 <label>Payment terms or notes<textarea rows={2} value={bill.notes} onChange={e=>change({...bill,notes:e.target.value})}/></label></>;
}
export function Thumb({file}){
 const [url,set]=useState("");
 useEffect(()=>{const u=URL.createObjectURL(file);set(u);return()=>URL.revokeObjectURL(u);},[file]);
 return url?<img src={url} alt={file.name} loading="lazy"/>:null;
}
export function Gallery({photos,change,adjust}){
 const move=(i,j)=>{const next=photos.slice();next.splice(j,0,...next.splice(i,1));change(next);};
 return <div className="wk-gallery">{photos.map(({file,degrees},i)=><div key={i}>
  <Thumb file={file}/><div className="wk-caption">{adjust&&!i?"Cover · ":""}{i+1}. {file.name}</div>
  <div className="wk-tools">
   {adjust&&<button type="button" title="Make cover" aria-label="Make cover" onClick={()=>move(i,0)}><Star size={15} fill={!i?"currentColor":"none"}/></button>}
   <button type="button" disabled={!i} aria-label="Move earlier" onClick={()=>move(i,i-1)}><ChevronLeft size={16}/></button>
   <button type="button" disabled={i===photos.length-1} aria-label="Move later" onClick={()=>move(i,i+1)}><ChevronRight size={16}/></button>
   <button type="button" aria-label="Remove file" onClick={()=>change(photos.filter((_,j)=>i!==j))}><X size={16}/></button>
  </div>
  {adjust&&<label>Level {degrees}°<input type="range" min="-10" max="10" step=".5" value={degrees} onChange={e=>change(photos.map((p,j)=>i===j?{...p,degrees:+e.target.value}:p))}/></label>}
 </div>)}</div>;
}
