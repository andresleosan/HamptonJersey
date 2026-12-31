import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";
import { fmtDate, priceText } from "./format.js";
import { adminMediaUrl } from "./admin-media-url.js";
import PrivateMediaReview from "./PrivateMediaReview.jsx";
import { NewLink } from "./PresentationLinks.jsx";
import "./agency-proposal.css";

const reasons = {
  changed: "The selection or the evidence changed. Check the original notice before taking any action.",
  closed: "This review has already been handled.",
  sender: "The sender or the agency record needs checking.",
  history: "The dates or the recorded answer need checking.",
  format: "Check the original email. This message cannot confirm a proposal.",
  negative: "The reply contains a refusal or indicates the property is unavailable.",
  partial: "The reply does not clearly confirm both availability and private photo use.",
  conditional: "The reply includes conditions that need checking.",
  future: "Check when the property will be available.",
  conflict: "The answers disagree. Check with the agency before continuing.",
};
export default function AgencyProposal({notice}) {
  const [proposal,setProposal]=useState(null),[result,setResult]=useState(null);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[consent,setConsent]=useState(false);
  const route="/admin/triage/agency/"+notice;
  const load=useCallback(async()=>{
    setError("");setConsent(false);
    if(!/^[1-9]\d*$/.test(notice??"")){setError("Invalid proposal number.");return;}
    try{setProposal(await api(route));}
    catch(e){setProposal(null);setError(e.message);}
  },[route,notice]);
  useEffect(()=>{load();},[load]);
  const act=async action=>{
    if(busy||!proposal||!consent)return;
    setBusy(true);setError("");
    try {
      const r=await api(route+"/"+action,{method:"POST",body:{hash:proposal.hash}});
      if(action==="approve")setResult(r);else await load();
    }catch(e){setError(e.message);setConsent(false);setProposal(null);}
    finally{setBusy(false);}
  };
  const p=proposal,h=p?.home;
  return <section className="agency-review" aria-labelledby="agency-title">
    <div className="head"><h1 id="agency-title">Private proposal · {notice}</h1>
      <a className="btn sm ghost" href="#/triage/proposals">Private proposals</a></div>
    {error&&<p role="alert" className="err">{error} <button className="linkish" onClick={load}>Reload review</button></p>}
    {result?<div className="card">
      <h2>Proposal approved</h2>
      <p role="status">No email has been sent. Save the private link securely. Wait for the owner’s approval before contacting the client.</p>
      <NewLink link={result.link} fromAgency />
      <a className="btn ghost" href={`#/applicants/${result.applicant}/presentation`}>Open the record to log delivery</a>
    </div>:!p?(!error&&<p role="status">Checking the reply and the property…</p>):<>
      <nav className="inline" aria-label="Related records">
        {p.listing&&<a href={`#/p/${encodeURIComponent(p.listing)}`}>Property {p.listing}</a>}
        {p.notice&&<a href={`#/triage/matches/${p.notice}`}>Original selection</a>}
        <a href="#/email">Email</a>
      </nav>
      {!p.ready?<section className="card"><h2>Review required</h2>
        <p>{reasons[p.reason]??"Check the agency reply in Email. The property cannot be approved here."}</p>
      </section>:<>
        <div className="agency-columns">
          <section className="card">
            <span className="badge attention">Internal draft</span>
            <h2>{h.title}</h2>
            <p><strong>{priceText(h,{exact:true})}</strong> · {h.location} {h.bedrooms!=null&&` · ${h.bedrooms} bed`} {h.bathrooms!=null&&` · ${h.bathrooms} bath`}</p>
            {h.summary&&<p>{h.summary}</p>}
            <div className="inline">{p.photos.map(photo=><a key={photo.id} href={adminMediaUrl(photo.id)} target="_blank" rel="noopener noreferrer">
              <img className="thumb" src={adminMediaUrl(photo.id)} alt={photo.label||"View full photo"}/></a>)}</div>
            <h3>Proposed message for {p.name}</h3>
            <div className="agency-copy">{p.draft}</div>
          </section>
          <section className="card">
            <span className={`badge ${p.confirmed?"positive":"neutral"}`}>{p.confirmed?"Evidence checked":"Check the original wording"}</span>
            <h2>{p.agency}</h2>
            <p>Hermes identified availability and permission to use the photos in private. Check both statements for <strong>{p.listing}</strong>.</p>
            {p.messages.map(m=><details key={m.id} open><summary>Email {m.id} · {fmtDate(m.at)}</summary><blockquote className="agency-copy">{m.text}</blockquote></details>)}
            {!p.can_review?<p className="muted">Administrator access required.</p>:!p.confirmed?<>
              <label className="agency-choice"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)} />
                I verified the sender, availability and permission for private photo use for {p.listing}.</label>
              <button type="button" className="btn" disabled={busy||!consent} onClick={()=>act("confirm")}>Record reply and check files</button>
            </>:<p className="muted">Review each original photograph below. Only authorised files without branding can be shown.</p>}
          </section>
        </div>
        {p.confirmed&&p.can_review&&<>
          <PrivateMediaReview listingId={p.listing} evidence={p.evidence} onReviewed={load}/>
          <section className="card">
            <h2>Approve the private proposal</h2>
            {!p.can_approve?<p>Approval needs at least one suitable photo in storage. Check the property record if files are missing.</p>:<>
              <label className="agency-choice"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)} />
                I approve {p.listing}, the price and the {p.photos.length===1?"photo":`${p.photos.length} photos`} shown above for {p.name}.</label>
              <button type="button" className="btn" disabled={busy||!consent} onClick={()=>act("approve")}>Approve proposal and create link</button>
              <p className="muted">This records your shortlist decision and shows the private link once. Delivery requires separate approval from the owner.</p>
            </>}
          </section>
        </>}
      </>}
    </>}
  </section>;
}
