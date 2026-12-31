import { useEffect, useMemo, useState } from "react";
import { api } from "./api.js";
import { fmtDate, fmtDayMonth } from "./format.js";
import { OPTIONS, SEARCH_STATES, offeredStages } from "../../server/applicants.js";
import SearchRun from "./SearchRun.jsx";
import { WORK_LABEL_TEXT } from "../../server/search-work-labels.js";

const OPERATIONS = [["", "All"], ...OPTIONS.operation, ["transfer", "Business transfer"]];
const OPERATION_LABEL = Object.fromEntries(OPERATIONS);
const STAGE_LABEL = Object.fromEntries(OPTIONS.stages);
// DESIGN.md "Badges de estado": the tone of each stage.
const TONE = { new: "attention", searching: "active", viewing: "active", offer: "active", agreed: "positive", completed: "positive",
  paused: "neutral", lost: "neutral" };
const StageBadge = ({ stage }) => <span className={`badge ${TONE[stage]}`}>{STAGE_LABEL[stage]}</span>;
// These labels describe only saved Hampton matches, independently; shortlist is not confirmation of availability.
const WORK_LABELS = [["new", "New properties found"], ["review", "Waiting for review"], ["shortlisted", "Shortlisted"]];
// EST-04: one of the search's homes waits for the agency (an open enquiry) or for the client (AGE-12's link, unanswered);
// in_process is absent while both are off.
const IN_PROCESS = ["in_process", "In process"];
const NO_PENDING = ["no_pending", "No matches awaiting review or shortlisted"];
// EST-10: switched on, the server sends each search's labels (work_labels: null outside the work queue).
const workLabels = a => a.work_labels !== undefined ? a.work_labels?.map(k => [k, WORK_LABEL_TEXT[k]]) ?? null : a.queue == null ? null : [
  ...(a.queue === "New properties found" ? [WORK_LABELS[0]] : []),
  ...(a.found > 0 ? [WORK_LABELS[1]] : []),
  ...(a.shortlisted > 0 ? [WORK_LABELS[2]] : []),
  ...(a.in_process ? [IN_PROCESS] : []),
];
const TONE_OF = { shortlisted: "active", in_process: "active", viewing_pending: "active", viewing_booked: "positive" };
// E8: Expiring holds the searches of the contacts deleted within a month, archived ones too.
const LISTS = [["current", "Current"], ["archived", "Archived"], ["retention_review", "Review retention"], ["expiring", "Expiring"]];
const SEARCH_LABEL = Object.fromEntries(SEARCH_STATES);
// SAP-02: with confirmed counts (a.confirmed), found is every match not rejected; confirmed, those a person confirmed
// as available; available, the confirmed ones still proposable. Shortlisted stays a work label.
const matchCounts = a => (!(a.found || a.shortlisted) ? null : a.confirmed === undefined ? `${a.found} found · ${a.shortlisted} shortlisted`
  : `${a.found + a.shortlisted} found · ${a.confirmed} confirmed · ${a.available} available`);

export default function Applicants({ initialFilter }) {
  const [rows, setRows] = useState(null), [error, setError] = useState(null), [users, setUsers] = useState([]);
  const [list, setList] = useState(["ready", "expiring"].includes(initialFilter) ? initialFilter : "current"), [op, setOp] = useState(""), [sort, setSort] = useState("newest");
  const [q, setQ] = useState(""), [stage, setStage] = useState(""), [assigned, setAssigned] = useState(""), [queue, setQueue] = useState("");
  const [budget, setBudget] = useState(""), [parish, setParish] = useState(""), [source, setSource] = useState("");
  const [contact, setContact] = useState(initialFilter === "quiet" ? "quiet" : "");
  const [searchState, setSearchState] = useState("");
  // What the server counts: match_counts (SAP-02), in_process (EST-04), work_labels (EST-10: the labels it can read).
  const [shows, setShows] = useState({});
  // A half-typed or invalid amount filters nothing until it is a number.
  const amount = Number(budget) > 0 ? String(Number(budget)) : "";
  useEffect(() => { api("/admin/users").then(d => setUsers(d.users), () => {}); }, []);
  // The server filters and sorts; To Let / To Buy is split here so each tab can show its count.
  useEffect(() => {
    let stale = false;
    const p = new URLSearchParams({ sort, ...(stage && { stage }), ...(assigned && { assigned }), ...(queue && { work_label: queue }),
      ...(q.trim() && { q: q.trim() }), ...(list !== "current" && { [list]: "1" }), ...(amount && { budget: amount }),
      ...(parish && { parish }), ...(source && { source }), ...(contact && { contact }), ...(searchState && { search_state: searchState }) });
    const t = setTimeout(() => api(`/admin/applicants?${p}`).then(d => { if (!stale) { setRows(d.applicants); setShows({ match_counts: d.match_counts, in_process: d.in_process, work_labels: d.work_labels }); setError(null); } },
      e => { if (!stale) setError(e.message); }), 200);
    return () => { stale = true; clearTimeout(t); };
  }, [list, sort, stage, assigned, queue, q, amount, parish, source, contact, searchState]);
  const counts = useMemo(() => Object.fromEntries(OPERATIONS.map(([k]) =>
    [k, (rows || []).filter(a => !k || a.operation === k).length])), [rows]);

  const lists = initialFilter === "ready" ? [...LISTS, ["ready", "Ready for the team"]] : LISTS;
  const head = <div className="head"><h1 id="t-applicants">Applicants</h1><a className="btn" href="#/applicants/new">New applicant</a></div>;
  if (!rows) return <section aria-labelledby="t-applicants">{head}
    {error ? <p role="alert" className="err">{error}</p> : <p>Loading applicants…</p>}</section>;
  const shown = rows.filter(a => !op || a.operation === op);
  const filtered = !!(q.trim() || stage || assigned || queue || amount || parish || source || contact || searchState);
  const clear = () => { setQ(""); setStage(""); setAssigned(""); setQueue(""); setBudget(""); setParish(""); setSource(""); setContact(""); setSearchState(""); };
  const toggleSort = () => setSort(s => (s === "newest" ? "oldest" : "newest"));

  return <section aria-labelledby="t-applicants">{head}
    {contact === "quiet" && <p><a href="#/triage/followups">Review follow-up drafts</a></p>}
    <div className="seg-row">
      <div className="seg" role="group" aria-label="Operation">{OPERATIONS.map(([k, t]) =>
        <button key={k} type="button" aria-pressed={op === k} onClick={() => setOp(k)}>{t}<span className="count">{counts[k]}</span></button>)}</div>
      <div className="seg" role="group" aria-label="List">{lists.map(([k, t]) =>
        <button key={k} type="button" aria-pressed={list === k} onClick={() => setList(k)}>{t}</button>)}</div>
    </div>
    <div className="filters">
      <label>Search<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Name, email or phone" /></label>
      <label>Search status<select value={searchState} onChange={e => setSearchState(e.target.value)}><option value="">All</option>
        {SEARCH_STATES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Stage<select value={stage} onChange={e => setStage(e.target.value)}><option value="">All</option>
        {offeredStages().map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Work label<select value={queue} onChange={e => setQueue(e.target.value)}><option value="">All</option>
        {[...WORK_LABELS, ...(shows.in_process ? [IN_PROCESS] : []),
          ...(shows.work_labels ?? []).map(k => [k, WORK_LABEL_TEXT[k]]), NO_PENDING].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Assigned to<select value={assigned} onChange={e => setAssigned(e.target.value)}><option value="">Anyone</option>
        {users.map(u => <option key={u.email} value={u.email}>{u.name || u.email}</option>)}</select></label>
      <label>{op === "rent" ? "Home rent (£ pcm)" : op === "buy" ? "Home price (£)" : "Home budget (£)"}<input type="number" min="1" step="1"
        inputMode="numeric" value={budget} onChange={e => setBudget(e.target.value)} placeholder="e.g. 2500" /></label>
      <label>Parish<select value={parish} onChange={e => setParish(e.target.value)}><option value="">Any</option>
        {OPTIONS.parishes.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Source<select value={source} onChange={e => setSource(e.target.value)}><option value="">All</option>
        {OPTIONS.sources.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Last contact<select value={contact} onChange={e => setContact(e.target.value)}><option value="">Any</option>
        <option value="quiet">Gone quiet (over 14 days)</option></select></label>
      <label>Order<select value={sort} onChange={e => setSort(e.target.value)}>
        <option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label>
    </div>
    {amount && <p className="muted">Budget filtering covers home searches only.</p>}
    {list === "retention_review" && <p className="muted">Contacts with an open search and at least 11 months without recorded activity.
      Review whether they still need the search. They are protected from automatic deletion.</p>}
    <p className="muted">Work labels describe saved Hampton matches; shortlisted does not mean availability is confirmed.{shows.in_process
      && " In process: one of the homes is waiting for the agency (an open enquiry) or for the client (a private link sent, not answered)."}{shows.work_labels
      && " Requirement to confirm: a match where the property does not answer a must-have, pets, housing or area yet, or where"
      + " how much a requirement matters is not stated."}{shows.work_labels?.includes("viewing_booked")
      && " Viewing pending or booked: a viewing still to come that a person linked to this search; pending until everyone has accepted the time."}{shows.work_labels?.includes("search_review")
      && " Search review due: the internal review after 21 days without a complete option, open in the Inbox."}</p>
    {shows.match_counts && <p className="muted">Matches: found counts every match not rejected; confirmed, the homes a person confirmed as
      available; available, the confirmed ones shortlisted on today's details and still offered.</p>}
    <p className="muted" aria-live="polite">{shown.length} {shown.length === 1 ? "applicant" : "applicants"}</p>
    {error && <p role="alert" className="err">{error}</p>}
    {shown.length ? <table className="list applicants">
      <thead><tr><th scope="col">Name</th><th scope="col">Phone</th>
        <th scope="col" aria-sort={sort === "newest" ? "descending" : "ascending"}>
          <button type="button" className="sort" onClick={toggleSort}>Applied<span aria-hidden="true">{sort === "newest" ? " ↓" : " ↑"}</span></button></th>
        <th scope="col">Stage</th><th scope="col">Work labels</th><th scope="col">Matches</th><th scope="col">Last contact</th><th scope="col">Assigned to</th></tr></thead>
      <tbody>{shown.map(a => <tr key={a.id}>
        <td><a href={`#/applicants/${a.id}`}>{a.name}</a> <span className={`badge ${a.search_state === "active" ? "active" : a.search_state === "resolved" ? "positive" : "attention"}`}>{SEARCH_LABEL[a.search_state]}</span>{a.criteria_proposal
          && <> <span className="badge attention">Changes to confirm</span></>}{a.retention_review
          ? <> <span className="badge attention">Review retention</span></> : null}{a.expires_on
          && <> <span className="badge attention">Kept until {fmtDayMonth(a.expires_on, false)}</span></>}{list === "expiring"
          && a.archived_at && <> <span className="badge neutral">Archived</span></>}<div className="muted">{OPERATION_LABEL[a.operation]} · {a.search_category === "commercial" ? "Commercial or business" : "Home"}{a.email && ` · ${a.email}`}</div></td>
        <td className="num" data-label="Phone">{a.phone || "—"}</td>
        <td className="muted" data-label="Applied"><time dateTime={a.created_at}>{fmtDate(a.created_at)}</time></td>
        {/* On phones a lost reason takes its own row, so it never squeezes the name. */}
        <td className={a.stage === "lost" && a.lost_reason ? "stage lost" : "stage"}><StageBadge stage={a.stage} />{a.stage === "lost"
          && a.lost_reason && <span className="muted"> {a.lost_reason}</span>}</td>
        <td data-label="Work labels">{workLabels(a) === null ? <span className="muted">{a.search_category === "commercial" && a.search_state === "active" && !a.archived_at ? "Manual review" : "History only"}</span>
          : workLabels(a).length ? <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>{workLabels(a).map(([key, label]) => <span key={key} className={`badge ${TONE_OF[key] ?? "attention"}`}>{label}</span>)}</div>
          : <span className="muted">No matches awaiting review or shortlisted</span>}</td>
        <td className="num" data-label="Matches">{matchCounts(a)
          ? <><a href={`#/applicants/${a.id}/matches`}>{matchCounts(a)}<span className="sr"> for {a.name}</span></a>
            {a.unavailable > 0 && <div className="muted">{a.unavailable} confirmed not available</div>}</>
          : a.search_run ? <SearchRun run={a.search_run} none /> : <span className="muted">—</span>}</td>
        <td data-label="Last contact"><time dateTime={a.last_contact_at}>{fmtDate(a.last_contact_at)}</time>{a.gone_quiet
          ? <> <span className="badge attention">Gone quiet</span></> : null}</td>
        <td data-label="Assigned to">{a.assigned_to ? a.assigned_name || a.assigned_to : <span className="muted">Unassigned</span>}</td>
      </tr>)}</tbody>
    </table> : <div className="empty card">{filtered
      ? <><p>No applicants match these filters.</p><button type="button" className="btn ghost sm" onClick={clear}>Clear filters</button></>
      : list === "ready" ? <p>No {op ? `${OPERATION_LABEL[op]} ` : ""}searches are marked ready for the team.</p>
      : list === "archived" ? <p>No archived {op ? `${OPERATION_LABEL[op]} ` : ""}applicants.</p>
      : list === "expiring" ? <p>No {op ? `${OPERATION_LABEL[op]} ` : ""}applicants are due for deletion in the next month.</p>
      : list === "retention_review" ? <p>No {op ? `${OPERATION_LABEL[op]} ` : ""}applicants need a retention review.</p>
      : <><p>{rows.length ? `No ${OPERATION_LABEL[op]} applicants yet.` : "No applicants yet. Add the first one when someone calls, writes or comes in."}</p>
        <a className="btn sm" href="#/applicants/new">New applicant</a></>}</div>}
  </section>;
}
