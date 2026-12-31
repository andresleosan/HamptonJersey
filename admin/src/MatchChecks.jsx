import { useCallback, useRef, useState } from "react";
import { api } from "./api.js";
import { usePoll } from "./poll.js";
import { fmtDate, priceText } from "./format.js";
import "./match-checks.css";

const terms = {
  type:"property type", near:"nearby amenities", housing:"housing eligibility", bedrooms:"bedrooms",
  bathrooms:"bathrooms", area:"area", move_in_date:"move date", parking:"parking", requirements:"other requirements",
  pets:"pet policy", children:"household suitability", budget:"budget", furnished:"furnishing",
  lease_term_months:"lease length", garden:"garden", terrace:"terrace", balcony:"balcony",
};
const labels = keys => keys.map(key=>terms[key] ?? key.replaceAll("_"," ")).join(", ");
const holds = {
  stage:"Review the search stage before proposing any homes.",
  move_date:"The requested move date has passed. Check the new date with the team.",
  contact:"Review contact and privacy restrictions with the team.",
};
const availability = { confirmed:"Availability confirmed", unconfirmed:"Availability unconfirmed",
  stale:"Confirmation over 14 days old", conflict:"Conflicting confirmations", withdrawn:"Withdrawn or outside the current stock" };
const source = { listed:"Advert seen", old:"Advert last seen", hampton:"Published by Hampton",
  closed:"Advert marked closed", unreadable:"Advert needs checking", unknown:"No verified advert" };
const fit = {match:"Meets known requirements",preferences:"Preference differences",clarify:"Needs clarification",excluded:"Excluded"};
const operation = {rent:"Rental",buy:"Purchase",transfer:"Business transfer"};
const count=(n,unit)=>`${n} ${unit}${n===1?"":"s"}`;

function summary(c) {
  if (c.hold) return holds[c.hold];
  if (c.picks.length) return `${count(c.picks.length,"home")} in the internal selection`;
  if (c.homes.some(h=>h.fit==="match")) return "Check the latest advert, confirmations and any earlier presentations.";
  const alternative=c.homes.find(h=>h.fit==="preferences");
  if (alternative) return `Compare preferences first · ${labels(alternative.conflicts)}`;
  const needs=c.homes.find(h=>h.fit==="clarify");
  if (needs) return needs.questions.length ? `Check ${labels(needs.questions)}` : "Check the search requirements.";
  return c.homes.length ? "Check exclusions and previous presentations." : "No outstanding homes. Recheck the search before closing this notice.";
}

function Home({home:h}) {
  return <li className="check-home">
    <div><a href={`#/p/${encodeURIComponent(h.id)}`}>{h.id} · {h.title}</a>
      <div className="check-facts">{[priceText(h,{exact:true}),h.parish,h.bedrooms==null?null:count(h.bedrooms,"bedroom")].filter(Boolean).join(" · ")}</div>
      <div className="muted">{fit[h.fit]}</div>
      {h.questions.length>0 && <div>Check {labels(h.questions)}</div>}
      {h.conflicts.length>0 && <div>Does not meet {labels(h.conflicts)}</div>}
      {h.details.length>0 && <div className="muted">Not specified · {labels(h.details)}</div>}
    </div>
    <div>
      <span className={`badge ${h.availability==="confirmed"?"positive":"attention"}`}>{availability[h.availability]}</span>
      {h.confirmed_at && <div className="muted">Evidence dated {fmtDate(h.confirmed_at)}</div>}
      <div>{source[h.source]}{h.checked_at && ` · ${fmtDate(h.checked_at)}`}</div>
      <div className="muted">{h.photos ? "Check approved photos at review" : "Private photos need checking"}</div>
      {h.enquiry && <p className="check-note">{h.enquiry==="sent"?"Enquiry already sent. Check the reply for availability and photo permission before following up.":"An enquiry is in progress. Check it before opening another."}</p>}
      {h.agency_contacted && !h.enquiry && <p className="check-note">An agency email is already linked to this home. Review the thread before taking action.</p>}
      {h.draft && <details><summary>Availability enquiry draft</summary>
        <div className="muted">For staff review only. Hermes can contact the agency automatically. Check the property record before following up.</div>
        <p className="check-draft">{h.draft}</p>
      </details>}
      {h.previously_shared && <p className="check-note">This home has already been included in a presentation or email.</p>}
    </div>
  </li>;
}
function Case({item:c}){
  const picked=c.homes.filter(h=>c.picks.includes(h.id));
  return <>
    <div className="check-links">
      <a href="#/triage/matches">All match checks</a>
      <a href={`#/inbox/notice/${c.notice}`}>Original notice</a>
      <a href={`#/applicants/${c.id}/matches`}>Review search and matches</a>
    </div>
    <p className="muted">{operation[c.operation] ?? "Search"} · {count(c.homes.length,"home")} checked</p>
    {c.hold && <p className="warn">{holds[c.hold]}</p>}
    {picked.length>0 ? <section className="card check-card">
      <h2>Internal selection</h2>
      <p>Hermes can ask a verified agency about availability and photo permissions. Check the reply and the price before approving a presentation. An advert alone does not confirm availability.</p>
      <ul>{picked.map(h=><Home key={h.id} home={h}/>)}</ul>
    </section> : !c.hold && <p className="card check-card">{summary(c)}</p>}
    {Object.keys(fit).map(k=>{
      const rows=c.homes.filter(h=>h.fit===k&&!c.picks.includes(h.id));
      return rows.length>0 && <details key={k} className="card check-card">
        <summary>{fit[k]} · {rows.length}</summary>
        <ul>{rows.map(h=><Home key={h.id} home={h}/>)}</ul>
      </details>;
    })}
    <p className="muted">This review does not accept homes or issue a client link. Check the email notices on the Matches tab before accepting a home.</p>
  </>;
}

export default function MatchChecks({notice,paused}){
  const [data,setData]=useState(null),[error,setError]=useState(null),seq=useRef(0);
  const load=useCallback(async()=>{
    const n=++seq.current;
    if(notice && (!/^[1-9]\d*$/.test(notice)||!Number.isSafeInteger(Number(notice)))){setError("Invalid notice number.");return;}
    try{
      const r=await api("/admin/triage/matches"+(notice?"/"+notice:""));
      if(n===seq.current){setData(r);setError(null);}
    } catch(e){if(n===seq.current){setError(e.message);setData(null);}}
  },[notice]);
  usePoll(load,paused?null:60000);
  return <section className="match-checks" aria-labelledby="match-checks-title">
    <div className="head"><h1 id="match-checks-title">{notice?`Match check · ${notice}`:"Match checks"}</h1>
      <a href="#/triage" className="btn sm ghost">Priorities</a></div>
    {error?<p role="alert" className="err">{error} <a href="#/triage/matches">All match checks</a></p>
      : !data?<p role="status">Checking the latest property records…</p>
      : notice?<Case item={data.cases[0]}/> : <>
        <p>Hermes compares open matches with the current search and property records. The team reviews each selection before sharing it.</p>
        <div className="check-links"><a href="#/inbox/matched">Match notices</a><a href="#/triage/proposals">Private proposals</a></div>
        {data.cases.length===0?<p className="empty card">There are no open match notices.</p>:<ul className="card check-list">
          {data.cases.map(c=><li key={c.notice}>
            <div><a href={`#/triage/matches/${c.notice}`}>{operation[c.operation]??"Search"} · Notice {c.notice}</a>
              <div className="muted">{count(c.homes.length,"home")} checked</div></div>
            <div>{summary(c)}</div>
            <span className={`badge ${c.picks.length?"attention":"neutral"}`}>{c.hold?"On hold":c.picks.length?"Review selection":"Check details"}</span>
          </li>)}
        </ul>}
      </>}
  </section>;
}
