import { useEffect, useRef, useState } from "react";
import { adminMediaUrl } from "./admin-media-url.js";
import { AVAILABILITY, fmtDate, priceText } from "./format.js";
import { REJECT_REASONS } from "../../server/applicants.js";
import { CHECK_LABEL, unknownMusts } from "../../server/candidate-state.js";
import { matchReasons } from "../../server/match-reasons.js";
import { DISAGREE, provenance } from "./ConfirmedAvailability.jsx";
import { ENQUIRY, KIND, OUTCOME, VIA, MatchEnquiry } from "./Enquiries.jsx";
import MatchJourney, { JourneyStates } from "./MatchJourney.jsx";
import MatchCall from "./MatchCall.jsx";
import "./matches-list.css";

const RESULT = { meets: "Meets", fails: "Fails", unknown: "Unknown" };
export const REASON_LABEL = Object.fromEntries(REJECT_REASONS);
export const hasPetRefusal = match => match.pets_refused === true;
// BUS-15 (M04): what a Shortlist approves, said wherever one can be given. BUS-25: its button now reads Accept; the
// review it saves is still "shortlisted" and approves exactly this while AGE-16 is switched off.
export const APPROVAL_SCOPE = "Shortlisting approves a first availability enquiry about the property, nothing else: "
  + "no must-have is waived, no client details are shared and the search stays as it is.";
// AGE-16: what an Accept does, said beside it. minutes: how long it can be undone before a home on the website is
// emailed to the client, which the server gives only while that is switched on (accept_email_minutes).
// AGE-17: agency, given by the server only while one of its switches is on ({ enquiry, link, minutes }): a home that is not on the
// website is also asked about by email to its agency, and the client is emailed its private link once the agency confirms it.
export const approvalScope = (minutes, agency) => (minutes == null && !agency ? APPROVAL_SCOPE
  : "Accepting approves a first availability enquiry about the property: no must-have is waived, no client details are shared and "
    + `the search stays as it is.${minutes == null ? "" : ` A home on the website is also emailed to the client ${minutes} minutes later, unless the Accept is undone before then.`}`
    + `${agency?.enquiry ? " A home that is not on the website is also asked about by email to its agency straight away, in your name." : ""}`
    + `${agency?.link ? ` When such a home is recorded as still available, the client is emailed its private link ${agency.minutes} minutes later, unless the Accept is undone before then.` : ""}`);
export const OFFERED = ["for_sale", "to_let", "lease"];
// DESIGN.md "Badges de estado": a listing that is no longer offered.
const AVAILABILITY_TONE = { under_offer: "attention", sold: "closed" };
const many = (n, word) => (n == null ? null : `${n} ${word}${n === 1 ? "" : "s"}`);
// EST-13 (M06): the candidate's states (server/candidate-state.js), each on its own row with its own words and action.
const EVALUATION = { meets: "Stated must-haves met", pending: "Requirements to confirm", alternative: "Alternative · requirements not met",
  excluded: "Outside search criteria" };
// EST-16: confirmed only by a recorded confirmation, shown with its date and provenance (match.availability).
export const CONFIRMED = { not_confirmed: ["neutral", "Not confirmed"], confirmed: ["positive", "Confirmed"],
  confirmed_unavailable: ["neutral", "Confirmed not available"] };

// One match as spec §5 shows it: the listing, its score, each check with what the listing says, and the reviews its
// status allows. onReview({ status, reject_reason }) gets the review chosen. busy: input is ignored, never disabled,
// so the focus stays where it is. disabled: why the card is read only (a closed search), shown on its buttons; none =
// reviews allowed. The heading (id match-<id>) takes the focus.
// The Review queue also passes: shortcuts (shows each button's key, which the queue itself listens for), rejecting and
// onRejecting (it opens the reasons on R), and children (more actions, after Reject).
// onClarify(approved): approves or withdraws a clarification enquiry about the must-haves the property does not answer.
// onEnquiry(match): AGE-03, after the shared enquiry of this match was prepared, joined, changed or recorded as sent.
// bookViewing: SAP-09's Book viewing of this house for the search (a Viewings link), when the record offers it.
// onJourney(body): EST-14, records what the client said about this home (match.journey, absent while EST-14 is off).
// onCall(text): AGE-19, the call status or its deal was saved (match.call, absent while AGE-19 is off); tenant (the client as New tenancy's fields) prefills a let.
// BUS-25: the counts and the line of why come from the match's own checks (server/match-reasons.js). onToggle makes the
// card a row of the Matches list: while open is false it shows only the home, its price and bedrooms, the counts and
// the line, and Details opens the rest in place. select: that row's tick for the batch, shown open or closed.
export default function MatchCard({ match, onReview, onClarify, onEnquiry, onJourney, onCall, tenant, busy, disabled = null, shortcuts = false,
  rejecting: shown, onRejecting, children, legacy = false, bookViewing, open, onToggle, select }) {
  const l = match.listing, title = l.title;
  const states = match.states, asked = match.clarification, outdated = states.decision === "approved_outdated";
  // AGE-03: undefined while it is off; null: no enquiry covers this match now.
  const confirmation = match.availability, enquiry = match.enquiry;
  const [enquiring, setEnquiring] = useState(false);
  const labels = keys => keys.map(k => CHECK_LABEL[k] ?? k).join(", "), unknown = labels(unknownMusts(match.checks));
  const by = `${match.reviewed_by ? ` by ${match.reviewed_by}` : ""}${match.reviewed_at ? ` · ${fmtDate(match.reviewed_at)}` : ""}`;
  const [own, setOwn] = useState(false);
  const rejecting = shown ?? own, setRejecting = onRejecting ?? setOwn;
  const hint = k => shortcuts && <kbd aria-hidden="true">{k}</kbd>;
  const rejectRef = useRef(null), firstReason = useRef(null);
  useEffect(() => { if (rejecting) firstReason.current?.focus(); }, [rejecting]);
  const review = (status, reject_reason) => { if (!busy) onReview({ status, ...(reject_reason && { reject_reason }) }); };
  const cancel = () => { setRejecting(false); rejectRef.current?.focus(); };
  const beds = many(l.bedrooms, "bedroom"), sum = matchReasons(match), compact = !!onToggle && !open;
  const meta = [l.id, l.parish ?? "Parish unknown", beds, many(l.bathrooms, "bathroom")].filter(Boolean);
  const why = disabled || undefined, off = !!disabled, petsRefused = hasPetRefusal(match);
  // On the website only when published, not archived and with a photo it shows (as the Listings page says).
  const offSite = !l.published || l.archived_at || !l.has_public_photo;

  // One tree for the row and the card, so Details keeps the focus when it opens or closes.
  return <article className={`card match${compact ? " compact" : ""}`} aria-labelledby={`match-${match.id}`}>
    {!compact && <div className="match-photo">{l.cover_id ? <img src={adminMediaUrl(l.cover_id, { thumb: true })} alt="" loading="lazy" />
      : <span className="muted">No photo</span>}</div>}
    <div className="match-body">
      <div className="match-head">
        {select}
        <h3 id={`match-${match.id}`} tabIndex={-1}><a href={`#/p/${l.id}`}>{title}</a></h3>
        {!compact && <span className="score num">{match.status==='rejected'?'Historical score':legacy||match.ranking_version===0?'Previous score':'Score'} {match.score}</span>}
        {onToggle && <button type="button" className="btn ghost sm match-toggle" aria-expanded={!compact} onClick={onToggle}>
          Details<span className="sr"> of {title}</span><span aria-hidden="true">{compact ? "▸" : "▾"}</span></button>}
      </div>
      {!compact && <p className="meta">{meta.map((fact, i) => <span key={i}>{fact}</span>)}</p>}
      <p className="match-price"><span className="num">{priceText(l)}</span>
        {compact ? beds && <span className="match-beds">{beds}</span> : <>
          {offSite && <span className="badge neutral">Not on website</span>}
          {!OFFERED.includes(l.availability) && <span className={`badge ${AVAILABILITY_TONE[l.availability] ?? "neutral"}`}>{AVAILABILITY[l.availability] ?? l.availability}</span>}</>}</p>
      <div className="match-why">
        <p className="meta match-tally num">{[["meets", "Meets", sum.meets], ["confirm", "To confirm", sum.confirm], ["fails", "Fails", sum.fails]]
          .map(([tone, label, n]) => <span key={tone} className={n ? `result ${tone}` : undefined}>{label} {n}</span>)}</p>
        <p className="match-line">{sum.line}</p>
      </div>
      {!compact && <>
      <dl className="match-states">
        <div><dt>Evaluation</dt>
          <dd className="criteria-summary"><span className={`badge ${match.requirements_status==='meets'?'positive':'attention'}`}>{EVALUATION[match.requirements_status] ?? EVALUATION.pending}</span></dd></div>
        <div><dt>Decision</dt>
          <dd>{match.status === "found" ? <span className="badge neutral">Not decided</span>
            : match.status === "rejected" ? <><span className="badge neutral">Rejected</span>{` · ${REASON_LABEL[match.reject_reason] ?? match.reject_reason}${by}`}</>
            : <>{outdated && <><span className="badge attention">Approval out of date</span>{" "}</>}
              <span className={`badge ${outdated ? "neutral" : "active"}`}>Shortlisted</span>{by}</>}</dd></div>
        <div><dt>Availability</dt>
          <dd><span className={`badge ${CONFIRMED[states.availability][0]}`}>{CONFIRMED[states.availability][1]}</span>
            {confirmation?.needs_review ? <span className="muted"> · {DISAGREE}: record a new one on the property</span>
              : confirmation && ` · ${provenance(confirmation)}`}
            <span className="muted"> · {l.archived_at ? "Listing archived" : `Listed as ${AVAILABILITY[l.availability] ?? l.availability ?? "not stated"}`}</span></dd></div>
        <div><dt>Enquiry</dt>
          <dd>{enquiry ? <><span className={`badge ${ENQUIRY[enquiry.status]?.[0] ?? "neutral"}`}>{ENQUIRY[enquiry.status]?.[1] ?? enquiry.status}</span>
              {` · ${KIND[enquiry.kind] ?? enquiry.kind}`}{enquiry.sent_at ? ` · ${fmtDate(enquiry.sent_at)} by ${(VIA[enquiry.sent_via] ?? enquiry.sent_via).toLowerCase()}`
                : <span className="muted"> · Not sent yet: it waits for a person to send it</span>}
              {enquiry.response_outcome && ` · ${OUTCOME[enquiry.response_outcome] ?? enquiry.response_outcome}, ${fmtDate(enquiry.response_at)}`}
              {enquiry.response_note && <><br /><span className="muted">Said about this search only: </span>{enquiry.response_note}</>}</>
            : asked ? <><span className="badge attention">Clarification approved</span>{` · ${labels(asked.keys ?? [])} by ${asked.by} · ${fmtDate(asked.at)}`}
              <span className="muted"> · Not sent yet</span></>
            : <><span className="badge neutral">Not sent</span>
              {unknown && match.status !== "rejected" && <span className="muted"> · {unknown} to clarify: asking needs its own approval and shortlists nothing</span>}</>}</dd></div>
        {match.journey && <JourneyStates journey={match.journey} />}
      </dl>
      {outdated && <p id={`outdated-${match.id}`} className="req-note">This approval does not cover the search and the property as they are now, so it
        approves no enquiry. Review again moves the match back to Found, to decide on today's details.</p>}
      {match.requirements_status === "meets" && match.checks.some(c => c.key === "budget" && c.result === "unknown") &&
        <p className="muted">Budget needs confirmation.</p>}
      {match.requirements_refresh_needed && <p className="muted">Details have changed. Recalculate matches to refresh the list and its order.</p>}
      {petsRefused && match.status === "found" && <p id={`pets-refused-${match.id}`} className="req-note">Pets are not allowed at this property. Recalculate matches.</p>}
      <dl className="checks">{match.checks.map(c => <div key={c.key}>
        <dt>{CHECK_LABEL[c.key] ?? c.key}{c.priority && <small className="muted"> · {c.priority === "must" ? "Must-have" : c.priority === "preferred" ? "Preferred" : "Priority to confirm"}</small>}</dt>
        <dd><span className={`result ${c.result}`}>{RESULT[c.result] ?? c.result}</span>{c.reason && <span className="muted"> · {c.reason}</span>}{c.evidence && <span className="muted"> · {c.evidence}</span>}</dd>
      </div>)}</dl>
      <p className="muted">Found {fmtDate(match.created_at)} · Property updated {fmtDate(l.updated_at)}</p>
      <div className="inline match-actions">
        {match.status === "found" ? <>
          <button type="button" className="btn sm" disabled={off || petsRefused} title={petsRefused ? "Pets are not allowed at this property." : why}
            aria-describedby={petsRefused ? `pets-refused-${match.id}` : undefined} aria-keyshortcuts={shortcuts && !petsRefused ? "A" : undefined}
            onClick={() => review("shortlisted")}>Accept<span className="sr"> {title}</span>{!petsRefused && hint("A")}</button>
          <button type="button" ref={rejectRef} className="btn ghost sm" disabled={off} title={why} aria-expanded={rejecting}
            aria-keyshortcuts={shortcuts ? "R" : undefined}
            onClick={() => (rejecting ? cancel() : setRejecting(true))}>Reject<span className="sr"> {title}</span>{hint("R")}</button>
          {children}
        </> : <button type="button" className="btn ghost sm" disabled={off} title={why}
          aria-describedby={outdated ? `outdated-${match.id}` : undefined} onClick={() => review("found")}>
          {outdated ? "Review again" : "Undo"}<span className="sr">, move {title} back to Found</span></button>}
        {onClarify && match.status !== "rejected" && (asked || unknown) && <button type="button" className="btn ghost sm" disabled={off}
          title={why} onClick={() => { if (!busy) onClarify(!asked); }}>
          {asked ? "Withdraw clarification" : "Approve clarification"}<span className="sr"> for {title}</span></button>}
        {enquiry !== undefined && (enquiry || (!off && (states.decision === "approved" || asked))) && <button type="button" className="btn ghost sm"
          aria-expanded={enquiring} onClick={() => setEnquiring(v => !v)}>
          {enquiry && enquiry.status !== "answered" && (enquiry.kind === "general" || states.decision !== "approved") ? "View enquiry" : "Prepare enquiry"}<span className="sr"> for {title}</span></button>}
        {bookViewing && <a className="btn ghost sm quick" href={bookViewing}>Book viewing<span className="sr"> of {title}</span></a>}
      </div>
      {match.journey && <MatchJourney match={match} onRecord={onJourney} disabled={disabled} busy={busy} />}
      {match.call && onCall && <MatchCall match={match} onChanged={onCall} tenant={tenant} disabled={disabled} busy={busy} />}
      {enquiring && enquiry !== undefined && <MatchEnquiry match={match} onChange={onEnquiry} />}
      {rejecting && match.status === "found" && <div className="inline reasons" role="group" aria-label={`Why reject ${title}?`}
        onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); cancel(); } }}>
        <span className="muted" aria-hidden="true">Why?</span>
        {REJECT_REASONS.map(([k, t], i) => <button key={k} type="button" ref={i ? undefined : firstReason} className="btn ghost sm"
          aria-keyshortcuts={shortcuts ? String(i + 1) : undefined} onClick={() => review("rejected", k)}>{t}{hint(i + 1)}</button>)}
        <button type="button" className="linkish" aria-keyshortcuts={shortcuts ? "Escape" : undefined} onClick={cancel}>
          Cancel{hint("Esc")}</button>
      </div>}
      </>}
    </div>
  </article>;
}
