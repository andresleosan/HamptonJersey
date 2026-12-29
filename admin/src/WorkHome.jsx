import React from "react";
import {ArrowRight,ArrowUpRight,FileText,BookOpen,Camera,Images,FileOutput,ScanText,FilePenLine,ReceiptText,Mail,ClipboardList,MessageSquareText,House,MessagesSquare,FileCheck2,Scale,PanelTop,ChartNoAxesCombined} from "lucide-react";
export const areas=[
  ["Property marketing",[
    ["photos","Edit photos","Light, colour, alignment and HD export",Camera],
    ["brochure","Window brochure","A4 layouts for one to six pages",BookOpen],
    ["social","Social post","Short, original copy for Facebook",MessagesSquare],
    ["catalogue","Catalogue listing","Website copy, search preview and draft",House]]],
  ["Office tasks",[
    ["ocr","Extract text","Photos, PDFs and handwriting",ScanText],
    ["reply","Quick answer","Type or dictate a question",MessageSquareText],
    ["invoice","Invoice","Enter items or read a photo",ReceiptText],
    ["email","Email or message","Write a reply or arrange a viewing",Mail],
    ["letter","Letter or document","Word and PDF, plain or headed",FileText],
    ["notice","Door notice","Large type for A4 printing",PanelTop]]],
  ["Photos and reports",[
    ["extract","Extract photos","Take images from Word, PDF or ZIP",FileOutput],
    ["evidence","Photo appendix","Four photos per landscape page",Images],
    ["inventory","Condition report","Room notes and numbered evidence",ClipboardList],
    ["valuation","Valuation letter","Use a valuer’s confirmed figures",ChartNoAxesCombined],
    ["lease","Lease template","Make a reusable copy of an agreement",FilePenLine],
    ["requirements","Check requirements","Review supplied rules and sources",Scale]]]
];
export const tasks=Object.fromEntries([...areas.flatMap(a=>a[1]),["property","New property","Prepare a marketing pack",FileCheck2]].map(([id,title,hint,Icon])=>[id,{title,hint,Icon}]));
function Elevation(){
 return <svg viewBox="0 0 420 225" className="wk-house" fill="none" stroke="currentColor" strokeWidth="1.15" aria-hidden="true">
  <circle cx="262" cy="119" r="102" fill="#e5d3b8" stroke="none"/>
  <path d="M4 211H416M58 216H388M12 195Q8 155 26 146Q18 107 45 113Q64 87 74 117Q98 111 103 148L89 198M36 209L45 145L56 171M396 208V165M378 191Q355 178 374 166Q368 139 392 144Q414 124 411 158Q433 194 400 191M32 46q12 -6 21 3q4 -12 20 -13M70 61q7 -4 14 1q5 -8 11 -6"/>
  {[0,1,2].map((i)=><g key={i} transform={"translate("+(61+i*103)+",0)"}>
    <path fill="#f8f5ee" d="M0 209V85H103V209Z"/>
    <path fill="#b99f80" d="M-4 85L10 47H93L107 85Z"/>
    <path d="M-4 85H107V90H-4ZM0 152H103M0 155H103M0 201H103M9 47H93M9 76H94"/>
    <path d="M16 48V30H27V48M14 30H29V26H14Z" fill="#f8f5ee"/>
    {[12,43,74].map(x=><g key={x}>{[101,161].map(y=>y===161&&x===43?
      <g key={y}><path d="M41 209V174a10 10 0 1 1 20 0V209Z" fill="#635343"/><path d="M44 206V177H58V206ZM39 207H63V211H39Z" fill="#e3d3bf"/></g>:
      <g key={y} transform={"translate("+x+","+y+")"}><path fill="#ede2d5" d="M0 0H17V28H0Z"/><path d="M8.5 0V28M0 8H17M0 14H17M0 21H17M-2 30H19M-2 -2H19"/></g>)}</g>)}
    <path d="M32 86V54L51 39L71 54V86Z" fill="#f9f5ed"/><path d="M28 55L51 35L75 55M44 80V58H58V80ZM44 68H58M51 58V80"/>
  </g>)}
 </svg>;
}
export function Home({online}){
 return <section className="wk"><div className="wk-title"><h1>Work</h1><span className={"wk-state "+(online?"is-on":"")} role="status">{online==null?"Checking Hermes…":online?"Hermes connected":"Hermes offline"}</span></div>
  <a className="wk-hero" href="#/work/property"><div><small>Property marketing</small><h2>New property</h2><p>Add the photos and key details once. Prepare a window brochure, a social post and a catalogue draft together.</p><span>Start a property <ArrowRight size={18}/></span></div><Elevation/></a>
  {[areas[1],areas[0],areas[2]].map(([heading,items])=><section key={heading}><h2>{heading}</h2><div className="wk-grid">{items.map(([id,title,hint,Icon])=><a key={id} href={"#/work/"+id}><Icon size={23} strokeWidth={1.55}/><div><strong>{title}</strong><p>{hint}</p></div><ArrowRight size={16}/></a>)}</div></section>)}
  <h2>Other staff tools</h2><div className="wk-links">{[["channels","Market sources"],["listings","Listings"],["queue","Drive imports"],["applicants","Applicants"],["viewings","Viewings"],["availability","Availability"],["tours","360° tours"],["rentals/accounting","Accounts"],["rentals/statements","Statements"],["email","Inbox & email"]].map(([url,title])=><a key={url} href={"#/"+url}>{title}<ArrowUpRight size={14}/></a>)}</div>
 </section>;
}
