import { useCallback, useRef, useState } from "react";
import { api } from "./api.js";
import { fmtDate } from "./format.js";
import { usePoll } from "./poll.js";
import "./triage.css";

const tabs = { notices: "Priorities", followups: "Follow-ups", proposals: "Private proposals" };
const empty = { notices: "There are no open tasks to review.", followups: "All active searches have had contact within 14 days.",
  proposals: "No private proposals are waiting for review." };
const action = {
  check_identity: "Verify the identity across two contacts", second_search: "Check whether this contact needs a second search",
  duplicate: "Compare the registration with the contact and search", registration: "Check the search and assign it",
  matches: "Review the suggested properties", market: "Check market options", search_review: "Review alternatives and requirements",
  price: "Review the changed price", rental: "Check the rental record", compliance: "Check the evidence and due date",
  viewing: "Review the viewing request", agency_reply: "Check the agency response", message: "Review the message",
  sweep: "Check the market report", housing: "Check the housing category",
};
const operations = { buy: "Purchase", rent: "Rental", transfer: "Business transfer" };
const priority = { urgent: "Urgent", overdue: "Overdue", review: "Review", routine: "Routine" };
const path = key => key === "notices" ? "#/triage" : `#/triage/${key}`;

function Draft({ text }) {
  if (!text) return <span className="muted">Check the search stage and contact permissions with the team.</span>;
  return <details><summary>View draft</summary><p className="triage-draft">{text}</p></details>;
}

function Item({ tab, row }) {
  if (tab === "notices") return <>
    <span className={`badge ${["urgent", "overdue"].includes(row.priority) ? "attention" : "neutral"}`}>{priority[row.priority]}</span>
    <div><a href={`#/inbox/notice/${row.id}`}>{row.title}</a>
      {row.estimated && <div className="muted">Estimated · not validated by a lawyer</div>}
      <div className="muted">{action[row.kind] ?? "Check the case and decide the next step"}</div></div>
    <time className="muted" dateTime={row.date}>{row.due ? "Due" : "Opened"} {fmtDate(row.date)}</time>
  </>;
  if (tab === "proposals") return <>
    <span className="badge attention">Review</span>
    <div>{row.agency?.map(a=><div key={a.notice}><a href={`#/triage/agency/${a.notice}`}>Review agency proposal · {a.listing}</a></div>)}
      <a href={`#/applicants/${row.id}/presentation`}>{row.name} · {operations[row.operation]}</a>
      <div className="muted">Check availability, photos and the private link.</div></div>
    {row.agency?<span className="muted">Open the agency reply to review the exact selection.</span>:<Draft text={row.draft} />}
  </>;
  return <>
    <span className="badge neutral">{row.draft ? "Draft" : "Check stage"}</span>
    <div><strong>{row.name}</strong>
      <div className="muted">Last contact or registration <time dateTime={row.since}>{fmtDate(row.since)}</time></div>
      <div className="triage-searches">{row.searches.map(s => <a href={`#/applicants/${s.id}`} key={s.id}>
        {operations[s.operation]} · {s.stage}</a>)}</div></div>
    <Draft text={row.draft} />
  </>;
}

export default function Triage({ section, paused }) {
  const tab = Object.hasOwn(tabs, section) ? section : "notices";
  const [queue, setQueue] = useState(null), [error, setError] = useState(null), [limit, setLimit] = useState(25);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const n = ++seq.current;
    try {
      const result = await api("/admin/triage");
      if (seq.current === n) { setQueue(result); setError(null); }
    } catch (e) {
      if (seq.current === n) { setQueue(null); setError(e.message); }
    }
  }, []);
  usePoll(load, paused ? null : 30000);
  const rows = queue?.[tab] ?? [];
  return <section className="triage" aria-labelledby="t-triage">
    <div className="head"><h1 id="t-triage">{tabs[tab]}</h1><a className="btn sm ghost" href="#/">Open Inbox</a></div>
    <div className="seg" role="group" aria-label="Team review">
      {Object.entries(tabs).map(([key, label]) => <button type="button" key={key} aria-pressed={key === tab}
        onClick={() => { location.hash = path(key); }}>{label}{queue && <span className="count">{queue[key].length}</span>}</button>)}
    </div>
    <p><a href="#/triage/matches">Review match checks</a> · <a href="#/shortlisted">Check shortlisted homes</a></p>
    {error ? <p className="err" role="alert">{error} <button className="linkish" type="button" onClick={load}>Try again</button></p>
      : !queue ? <p role="status">Loading cases…</p> : <>
        <p className="muted">{!queue.running ? "Automatic review is paused." : queue.lastRun ? `Last Hermes review ${fmtDate(queue.lastRun)}.` : "Waiting for the first Hermes review."}
          {" "}{tab === "notices" ? "Urgent and overdue tasks come first. Open a case to review the evidence."
            : tab === "followups" ? "One draft per contact after 14 days. Check the conversation and contact preferences before using it. Nothing is sent here."
            : "Approve the selection in the applicant record before sharing a private link. Nothing is sent here."}</p>
        {queue.running && queue.lastRun && Date.now() - Date.parse(queue.lastRun) > 15*60000 &&
          <p className="warn">Hermes has not checked in recently. The list below uses the latest panel records.</p>}
        {rows.length ? <ul className="triage-list card">{rows.slice(0, limit).map(r => <li key={r.id ?? r.searches[0].id}>
          <Item row={r} tab={tab} /></li>)}</ul> : <p className="empty card">{empty[tab]}</p>}
        {rows.length > limit && <button className="btn ghost sm" type="button" onClick={() => setLimit(n => n + 25)}>Show more</button>}
      </>}
  </section>;
}
