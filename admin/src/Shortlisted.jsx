import { useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { fmtDate } from "./format.js";
import MatchCard, { CONFIRMED, OFFERED, REASON_LABEL } from "./MatchCard.jsx";
import { Contacts } from "./MatchCall.jsx";
import { ENQUIRY } from "./Enquiries.jsx";
import { bookViewingHref } from "./quick-actions.js";

// AGE-20 (docs/roadmap/work/AGE-20/plan.md): Clients › Shortlisted. The accepted matches of every active search, in the two
// groups AGE-19's call leaves them in, the one accepted longest ago first, 25 a page. Each row says who it is for, how the
// availability enquiry stands and what comes next, with the advertiser's phones and email to call or write from here;
// Details opens the card of the search's Matches tab (Prepare enquiry gives the email to copy). Nothing here sends anything.
const GROUPS = [["contact_agency", "Need to contact the agency"], ["awaiting_viewing", "Waiting for viewing arrangement"]];
const nextStep = (status, m) => status === "awaiting_viewing" ? "Next: book the viewing."
  : m.states.availability === "confirmed" ? "Next: tell the client, then set Waiting for viewing arrangement."
    : `Next: ask the ${m.own ? "owner" : "agency"} whether it is still available.`; // AGE-21: a Hampton home asks its owner
const enquiryState = e => e === undefined ? null : !e ? "Enquiry not sent"
  : `Enquiry: ${ENQUIRY[e.status]?.[1] ?? e.status}${e.sent_at ? `, ${fmtDate(e.sent_at)}` : ""}`;

export default function Shortlisted() {
  const [pages, setPages] = useState({}), [msg, setMsg] = useState(null), [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(() => new Set()), [off, setOff] = useState(false);
  const working = useRef(false), generations = useRef({});
  // One group's page from the cursor at the top of its stack (null: the first page); the latest call wins.
  const load = async (status, stack = [null]) => {
    const generation = (generations.current[status] ?? 0) + 1; generations.current[status] = generation;
    setPages(p => ({ ...p, [status]: { ...p[status], loading: true, error: null } }));
    try {
      const after = stack.at(-1), d = await api(`/admin/shortlisted?status=${status}${after ? `&after=${encodeURIComponent(after)}` : ""}`);
      if (generations.current[status] === generation) setPages(p => ({ ...p, [status]: { ...d, stack, loading: false } }));
    } catch (e) {
      if (e.status === 404) setOff(true);
      if (generations.current[status] === generation) setPages(p => ({ ...p, [status]: { ...p[status], stack, loading: false, error: e.message } }));
    }
  };
  useEffect(() => { for (const [status] of GROUPS) load(status); }, []);
  // A saved action can move a match between the groups or out of the page: both reload where they were.
  const reload = () => Promise.all(GROUPS.map(([status]) => load(status, pages[status]?.stack)));
  const run = async action => {
    if (working.current) return;
    working.current = true; setBusy(true); setMsg(null);
    try { await action(); } catch (e) { setMsg({ text: e.message }); await reload(); } finally { working.current = false; setBusy(false); }
  };
  // Undo or Review again, as on the search's own tab, from that search's revision.
  const review = (m, choice) => run(async () => {
    const { match } = await api(`/admin/matches/${m.id}`, { method: "PUT", body: { ...choice, from: m.status, matches_revision: m.applicant.matches_revision } });
    setMsg({ ok: true, text: match ? `${m.listing.title} is back in Found for ${m.applicant.name}.`
      : `${m.listing.title} no longer fits ${m.applicant.name}'s search, so it has left the list.` });
    await reload();
  });
  const clarify = (m, approved) => run(async () => {
    await api(`/admin/matches/${m.id}/clarification`, { method: "PUT", body: { approved } });
    setMsg({ ok: true, text: approved ? `Clarification approved for ${m.listing.title}. Nothing has been sent.` : `Clarification withdrawn for ${m.listing.title}.` });
    await reload();
  });
  const journey = (m, body) => run(async () => {
    await api(`/admin/matches/${m.id}/journey`, { method: "POST", body: { ...body, listing_id: m.listing.id, expected_revision: m.journey.revision } });
    setMsg({ ok: true, text: body.action === "interested" ? `Recorded: ${m.applicant.name} is interested in ${m.listing.title}.`
      : `Recorded: ${m.applicant.name} is not interested in ${m.listing.title} · ${REASON_LABEL[body.reason_code]}.` });
    await reload();
  });
  const called = (m, text) => run(async () => { setMsg({ ok: true, text }); await reload(); });
  const toggle = id => setOpened(s => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  return <section aria-labelledby="t-shortlisted">
    <div className="head"><h1 id="t-shortlisted">Shortlisted</h1></div>
    <p className="muted">Every accepted match of the active searches, by where it stands after calling the agency, the one accepted
      longest ago first. Details opens its card: Prepare enquiry gives the email to copy, and the call status records what the
      agency said. Nothing here sends anything.</p>
    <p role="status" className="ok">{msg?.ok && msg.text}</p>
    {msg && !msg.ok && <p role="alert" className="err">{msg.text}</p>}
    {off ? <p className="empty card">This page needs the call status of matches, which is switched off.</p>
      : GROUPS.map(([status, title]) => {
        const p = pages[status], stack = p?.stack ?? [null], rows = p?.matches ?? [], total = p?.counts?.[status] ?? 0;
        const move = to => load(status, to);
        return <section key={status} className="match-group" aria-labelledby={`group-${status}`} aria-busy={p?.loading ?? true}>
          <h2 id={`group-${status}`} tabIndex={-1}>{title} <span className="count">{total}</span></h2>
          {(!p || p.loading) && <p role="status">Loading…</p>}
          {p?.error ? <div role="alert"><p className="err">{p.error}</p>
            <button type="button" className="btn ghost" onClick={() => load(status, stack)}>Retry</button></div>
            : rows.length ? <ul className="match-list">{rows.map(m => <li key={m.id}>
              <p className="muted">For <a href={`#/applicants/${m.applicant.id}/matches`}>{m.applicant.name}</a>
                {m.reviewed_at && ` · accepted ${fmtDate(m.reviewed_at)}${m.reviewed_by ? ` by ${m.reviewed_by}` : ""}`}
                {" · "}Availability {CONFIRMED[m.states.availability]?.[1].toLowerCase() ?? m.states.availability}
                {enquiryState(m.enquiry) && ` · ${enquiryState(m.enquiry)}`}</p>
              {m.contacts && !opened.has(m.id) && <Contacts list={m.contacts} own={m.own} listingId={m.listing.id} />}
              <p className="muted">{nextStep(status, m)}</p>
              <MatchCard match={m} busy={busy || p.loading} onReview={r => review(m, r)} onClarify={approved => clarify(m, approved)}
                onEnquiry={() => load(status, stack)} onJourney={body => journey(m, body)} onCall={text => called(m, text)}
                tenant={{ tenant_name: m.applicant.name, tenant_email: m.applicant.email, tenant_phone: m.applicant.phone,
                  start_on: /^\d{4}-\d{2}-\d{2}$/.test(m.applicant.move_in_date ?? "") ? m.applicant.move_in_date : null }}
                bookViewing={m.states.decision === "approved" && OFFERED.includes(m.listing.availability) && !m.listing.archived_at
                  ? bookViewingHref(m.applicant.id, m.listing.id) : undefined}
                open={opened.has(m.id)} onToggle={() => toggle(m.id)} />
            </li>)}</ul>
              : p && !p.loading && <p className="empty card">Nothing here.</p>}
          {p && (stack.length > 1 || p.next) && <nav className="match-pagination" aria-label={`${title} pages`}>
            <button type="button" className="btn ghost" disabled={busy || p.loading || stack.length === 1} onClick={() => move(stack.slice(0, -1))}>Previous</button>
            <span>Page {stack.length}</span>
            <button type="button" className="btn ghost" disabled={busy || p.loading || !p.next} onClick={() => move([...stack, p.next])}>Next</button>
          </nav>}
        </section>;
      })}
  </section>;
}
