import ApplicantMatches from "./ApplicantMatches.jsx";
import PresentationLinks from "./PresentationLinks.jsx";
import { bookViewingHref } from "./quick-actions.js";
import SearchRun, { searchScope } from "./SearchRun.jsx";
import { useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { fmtAgo, fmtDate, fmtDay, fmtDayMonth, firstSentence, blank, show, AVAILABILITY, VIEWING_STATUS, OUTCOME } from "./format.js";
import { setUnsaved } from "./unsaved.js";
import { OPTIONS, normalizePhone, isActive, offeredStages } from "../../server/applicants.js";
import ApplicantFields, { toForm, toBody } from "./ApplicantFields.jsx";
import { REASON_LABEL } from "./MatchCard.jsx";
import { CALL, REASON as CALL_REASON } from "./MatchCall.jsx";
import { OfferBadge, REASON, Received, money } from "./Sales.jsx";
import { SALE_STATUS } from "./SaleDetail.jsx";
import { milestoneLabel } from "../../server/sales.js";
import SearchLifecycle from "./SearchLifecycle.jsx";
import { heardLabel } from "../../site/requirements.js";
import { areaCopy } from "./area-copy.js";
import { marketingHistory } from "./marketing-history.js";
import RegistrationEssentials from "./RegistrationEssentials.jsx";
import { ApplicantMessages, ApplicantViewings } from "./ApplicantTabs.jsx";
import MarketingPreferences from "./MarketingPreferences.jsx";
import RetentionNoticeReview from "./RetentionNoticeReview.jsx";
import { isLooking, NINETY_DAYS } from "../../server/ninety-days-check.js";
import { jerseyToday } from "../../server/viewings.js";
import "./ninety-days.css";

const CONTACT = ["name", "email", "phone", "preferred_channel", "best_time"];
// Every form field that belongs to the search (the rest of the form is the contact).
const SEARCH = Object.keys(toForm()).filter(k => !CONTACT.includes(k));
// §3.3 Copy fields: the search's requirements (never its operation: that is a second search) and, from the contact,
// only these two.
const COPY = [...SEARCH.filter(k => !["operation", "search_category"].includes(k)), "preferred_channel", "best_time"];
// Offers only on To Buy searches (V1).
const TABS = [["requirements", "Requirements"], ["matches", "Matches"], ["offers", "Offers"], ["timeline", "Timeline"], ["messages", "Messages"], ["viewings", "Viewings"]];

const LABEL = { requirement_priorities:"Requirement priorities", household_children_ages:"Children’s ages", household_ages_at:"Ages declared",  viewing_availability: "Usual viewing availability", operation: "To Let or To Buy", stage: "Stage", lost_reason: "Why it was lost", assigned_to: "Assigned to",
  source: "Source", budget_max: "Maximum budget", budget_min: "Minimum budget", budget_stretch: "Can stretch to",
  property_types: "Type", bedrooms_min: "Bedrooms, at least", bedrooms_ideal: "Bedrooms, ideally", bathrooms_min: "Bathrooms, at least",
  parking_spaces: "Parking", furnished: "Furnished", outdoor: "Outdoor space", pets: "Pets", area_answer: "Area answer", preferred_parish: "Preferred parish", parishes_wanted: "Parishes they want",
  parishes_excluded: "Parishes they don't want", near: "Near", move_in_date: "Move-in date", lease_term_months: "Lease length (months)",
  buyer_position: "Buying position", mortgage_aip: "Mortgage agreed in principle", housing_status: "Housing status",
  household_adults: "Adults", household_children: "Children", requirements: "Anything else that matters?", name: "Name",
  email: "Email", phone: "Phone", preferred_channel: "Preferred channel", best_time: "Best time to contact",
  privacy_ack_at: "Privacy notice accepted", marketing_opt_in_at: "Agreed to marketing",
  // V11: offers, sales and their steps (any other key reads as itself: "seller_email" is "Seller email").
  counter_amount: "Seller's counter", planned_on: "Planned for", target_date: "Completion target", fee: "Hampton's fee", shared_agency: "Other agency",
  shared_fee: "Other agency's share" };
export const label = k => LABEL[k] ?? k[0].toUpperCase() + k.slice(1).replaceAll("_", " ");
const ROUTE = { freehold: "Freehold or flying freehold", share_transfer: "Share transfer" };
// A value in a change: an applicant's as show() gives it; an offer's or sale's pounds, days, route and listing availability.
export const value = (k, v, nameOf) => (v == null ? show(k, v, nameOf)
  : ["amount", "counter_amount", "price", "fee", "shared_fee"].includes(k) ? money(v)
  : ["planned_on", "done_on", "target_date"].includes(k) ? fmtDay(v) : k === "not_needed" ? (v ? "Yes" : "No")
  : k === "availability" ? AVAILABILITY[v] ?? v : k === "route" ? ROUTE[v] ?? v : show(k, v, nameOf));
const EVENT = { "applicant.created": "Search added", "applicant.updated": "Requirements changed", "applicant.stage_changed": "Stage changed",
  "applicant.archived": "Archived", "applicant.restored": "Restored", "contact.updated": "Contact details changed",
  "contact.consent_changed": "Consent changed", "contact.conversation": "Conversation logged", "applicant.duplicate_submitted": "Registered again on the website",
  "applicant.matched": "New matches found", "applicant.market_matched": "New market homes proposed", "offer.updated": "Offer changed", "offer.countered": "Seller countered",
  "offer.accepted": "Offer accepted", "offer.rejected": "Offer rejected", "offer.withdrawn": "Offer withdrawn",
  "sale.updated": "Sale file changed", "sale.completed": "Sale completed", "sale.fallen_through": "Sale fell through",
  "applicant.search_retried": "Automatic search retry started", "hermes.followup_prepared": "Follow-up drafted for review",
  "hermes.proposal_prepared": "Private selection prepared for review",
  "applicant.search_resolved": "Search resolved", "applicant.search_reopened": "Search made active",
  // SAP-12: the 90-day check. Its steps say what was recorded, not what the client did.
  "applicant.ninety_days_notice": "90-day email queued", "applicant.search_confirmed": "Client confirmed still searching",
  "applicant.ninety_days_no_answer": "90-day check: no confirmation recorded, call task opened",
  "applicant.ninety_days_no_email": "90-day check: no usable email address, call task opened",
  "applicant.ninety_days_not_sent": "90-day check: the email was not sent, call task opened",
  "applicant.criteria_proposed": "Criteria changes proposed", "applicant.criteria_proposal_discarded": "Proposed criteria changes discarded",
  "applicant.presentation_answered": "Client answered on their private presentation",
  "applicant.presentation_approved": "Private presentation approved for sending",
  "applicant.presentation_receipt": "Client's receipt of a presented home recorded",
  "match.interest_changed": "Client's interest in a home recorded",
  "contact.chat_linked": "Website chat linked", "contact.chat_unlinked": "Website chat unlinked",
  "contact.marketing_preference": "Marketing objection recorded", "contact.retention_notice_review": "Retention notice needs review",
  "contact.retention_notice_reviewed": "Retention notice reviewed",
  "applicant.team_ready": "Marked ready for the team", "applicant.team_ready_done": "Ready for the team: done",
  "applicant.team_ready_cleared": "Ready for the team removed", "task.approve": "Approved from the Inbox",
  // AGE-16: what became of an accepted home's email to the client.
  "match.client_email_queued": "Accepted home queued to email to the client", "match.client_email_cancelled": "Email of an accepted home cancelled: Accept undone",
  "match.client_email_withdrawn": "Accepted home left out of the client's email", "match.client_email_sent": "Accepted homes emailed to the client",
  "match.client_email_held": "Accepted home not emailed: task for the team", "match.client_email_failed": "Email of accepted homes not sent",
  "match.client_email_unknown": "Email of accepted homes: not known whether it was sent",
  "match.agency_enquiry_sent": "Accepted home: availability enquiry emailed to the agency", "match.agency_enquiry_joined": "Accepted home: joined the open enquiry to the agency",
  "match.agency_enquiry_held": "Accepted home: enquiry not sent by itself, task for the team", "match.agency_link_queued": "Accepted home confirmed available: private link queued to email to the client",
  "match.agency_link_sent": "Private link of an accepted home emailed to the client", "match.agency_link_held": "Private link not emailed: task for the team",
  "match.agency_link_failed": "Email with the private link not sent", "match.agency_link_unknown": "Email with the private link: not known whether it was sent",
  "match.agency_link_withdrawn": "Private link taken back: Accept undone or no longer valid" };
// AUT-18: why a Ready for the team mark came off (applicant.team_ready_cleared's reason).
const CLEARED = { stage_changed: "stage changed", search_resolved: "search resolved", search_reopened: "search made active",
  archived: "archived", restored: "restored" };
const OPERATION_LABEL = { ...Object.fromEntries(OPTIONS.operation), transfer: "Business transfer" }, SOURCE_LABEL = Object.fromEntries(OPTIONS.sources);

const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k]]));
// What the duplicate strip compares: an email or phone written another way is the same one.
const same = (k, a, b) => {
  const norm = v => (k === "email" && typeof v === "string" ? v.trim().toLowerCase()
    : k === "phone" && typeof v === "string" ? normalizePhone(v) ?? v : show(k, v, String));
  return norm(a) === norm(b);
};

// The record of one search (#/applicants/<id>, #/applicants/<id>/matches, #/applicants/<id>/timeline): its contact,
// stage and owner, the requirements form, its matches and the history. tab: the part of the hash after the id.
export default function ApplicantDetail({ id, tab, onChange }) {
  const [data, setData] = useState(null), [loadErr, setLoadErr] = useState(null), [users, setUsers] = useState([]);
  const detailGeneration=useRef(0);
  const [form, setForm] = useState(null), [errors, setErrors] = useState({}), [busy, setBusy] = useState(false);
  // msg: Save, Copy fields, archive and delete (in the action bar). note: stage, owner and Dismiss (next to them).
  const [msg, setMsg] = useState(null), [note, setNote] = useState(null);
  const [lost, setLost] = useState(null), [confirmDel, setConfirmDel] = useState(""); // lost: the reason being typed
  const [decisionDirty, setDecisionDirty] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [origin, setOrigin] = useState(""); // AUT-19: where a proposed change came from, as typed
  // Stage and Assigned to as chosen but not yet applied (null = as stored): a select saves only on Apply or Enter,
  // so moving through its options with the arrow keys saves nothing.
  const [choice, setChoice] = useState({ stage: null, assigned_to: null });
  const tabs = useRef({}), formRef = useRef(null), lostRef = useRef(null), focusError = useRef(false);
  const stageRef = useRef(null), ownerRef = useRef(null);
  const [reviewing,setReviewing]=useState(false);
  // SAP-09: Send shortlist shows once the private presentation card is on; each press opens it on Matches.
  const [presenting, setPresenting] = useState(false), [shortlistAsked, setShortlistAsked] = useState(0);
  const [marketing,setMarketing]=useState({phase:"idle"}), [marketingHistoryReady,setMarketingHistoryReady]=useState(true);
  const marketingGeneration=useRef(0), marketingInFlight=useRef(false), marketingHeading=useRef(null), marketingConfirm=useRef(null);
  useEffect(() => {
    const expired = () => { marketingGeneration.current++; detailGeneration.current++; marketingInFlight.current=false; setMarketing({phase:"idle"}); setMarketingHistoryReady(false); setBusy(false); };
    addEventListener("hs:signed-out",expired);
    return () => { marketingGeneration.current++; removeEventListener("hs:signed-out",expired); };
  }, []);
  // The search's offers and sales ({offers, sales}), for the Offers tab and the listing titles in the timeline. The tab
  // shows for a To Buy search, or one that has offers or sales from when it was one.
  const [offers, setOffers] = useState(null), [offersErr, setOffersErr] = useState(null);
  useEffect(() => { api(`/admin/applicants/${id}/offers`).then(setOffers, e => setOffersErr(e.message)); }, []);
  const buyer = data?.applicant.operation === "buy" && data?.applicant.search_category === "residential",
    hasOffers = buyer || offers?.offers.length > 0 || offers?.sales.length > 0;
  const tabList = hasOffers ? TABS : TABS.filter(([k]) => k !== "offers");
  const cur = tab === "presentation" ? "matches" : tabList.some(([k]) => k === tab) ? tab : "requirements";

  // Every detail reader shares this generation. A recovery started before Save must never replace its result.
  const fetchDetail=async()=>{
    const generation=++detailGeneration.current,d=await api(`/admin/applicants/${id}`);
    if(generation!==detailGeneration.current)return null;
    setData(d);setMarketingHistoryReady(true);return d;
  };
  const reloadSearch = async () => {
    setConfirmation(null);
    const baseline = toForm(data.applicant, data.contact);
    const d = await fetchDetail();if(!d)return;const fresh=toForm(d.applicant,d.contact);
    // Reconcile untouched fields with the new version; preserve anything typed locally during the request.
    setForm(current => Object.fromEntries(Object.keys(fresh).map(k => [k,
      JSON.stringify(current[k]) === JSON.stringify(baseline[k]) ? fresh[k] : current[k]])));
  };
  const load = () => { setConfirmation(null); return fetchDetail().then(d => {
    if(!d)return;
    setForm(toForm(d.applicant, d.contact)); setErrors({}); setMsg(null); setNote(null); setLost(null); setLoadErr(null);
  }, e => { setLoadErr(e.message); setNote({ text: e.message }); }); }; // a failed Reload keeps the page and says why
  useEffect(() => { load(); api("/admin/users").then(d => setUsers(d.users), () => {}); return()=>{detailGeneration.current++;}; }, []);

  const baseline = data && toForm(data.applicant, data.contact);
  const body = form && toBody(form), saved = baseline && toBody(baseline);
  if (body && saved) {
    if (body.household_children !== saved.household_children && body.household_children != null && body.household_children_status == null)
      body.household_children_status = "known";
    if (body.operation !== saved.operation) {
      const inactive = body.operation === "buy" ? ["furnished", "lease_term_months"] : ["buyer_position", "mortgage_aip"];
      for (const key of inactive) body[key] = null;
    }
    const raw = data.applicant.requirement_priorities;
    const prioritiesChanged = JSON.stringify(form.requirement_priorities) !== JSON.stringify(baseline.requirement_priorities)
      || JSON.stringify(body.requirement_priorities) !== JSON.stringify(saved.requirement_priorities)
      || JSON.stringify(body.pets) !== JSON.stringify(saved.pets);
    if (!prioritiesChanged) body.requirement_priorities = raw;
    saved.requirement_priorities = raw;
  }
  const changed = keys => (data && form ? keys.filter(k => JSON.stringify(body[k]) !== JSON.stringify(saved[k])) : []);
  const searchChanged = changed(SEARCH), contactChanged = changed(CONTACT);
  const criteriaChanged = searchChanged.filter(k => !["preferred_language", "viewing_availability"].includes(k));
  if (body && saved && ["household_adults", "household_children"].some(k => searchChanged.includes(k))) {
    saved.household_total = data.applicant.household_total;
    body.household_total = body.household_adults != null && body.household_children != null ? body.household_adults + body.household_children : null;
    if (body.household_total !== saved.household_total) criteriaChanged.push("household_total");
  }
  const confirmationKey = JSON.stringify([data?.applicant.updated_at, criteriaChanged.map(k => [k, saved[k], body[k]])]);
  const confirmed = confirmation === confirmationKey;
  const dirty = searchChanged.length + contactChanged.length > 0;
  useEffect(() => { setUnsaved(dirty || decisionDirty); return () => setUnsaved(false); }, [dirty, decisionDirty]);
  // After a refused save, the first highlighted field gets the focus (once its tab is showing).
  useEffect(() => {
    const el = focusError.current && cur === "requirements" && formRef.current?.querySelector("[aria-invalid=true]:not(:disabled)");
    if (el) { el.focus(); focusError.current = false; }
  }, [errors, cur]);
  useEffect(() => { if (lost === "") lostRef.current?.focus(); }, [lost]);
  // After "Use this" (Widen criteria): the changed field, once Requirements is showing.
  const widenFocus = useRef(null);
  useEffect(() => {
    if (widenFocus.current && cur === "requirements") { document.querySelector(widenFocus.current)?.focus(); widenFocus.current = null; }
  }, [cur]);

  if (loadErr && !data) return <p role="alert" className="err">{loadErr}<br /><a href="#/applicants">Back to applicants</a></p>;
  if (!data || !form) return <p>Loading applicant…</p>;
  const a = data.applicant, c = data.contact, archived = !!a.archived_at;
  const nameOf = email => users.find(u => u.email === email)?.name || email;
  const by = actor => (actor === "public" ? "Website" : actor === "system" ? "System" : actor === "hermes:work" ? "Hermes" : nameOf(actor));
  const stale = e => e.status === 409 && !e.data?.contact_id;
  const go = (k, focus) => {
    location.hash = `#/applicants/${id}${k === "requirements" ? "" : `/${k}`}`;
    if (focus) tabs.current[k].focus();
  };
  const onTabKey = e => {
    const n = tabList.length, i = tabList.findIndex(([k]) => k === cur), j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: n - 1 }[e.key];
    if (j == null) return;
    e.preventDefault(); go(tabList[(j + n) % n][0], true);
  };

  // Requirements and contact are saved apart (two records); whatever is still unsaved stays in the form.
  const save = async () => {
    if (criteriaChanged.length && !confirmed) {
      setErrors(e => ({ ...e, criteria_confirmation: "Confirm the applicant agreed to these changes" }));
      if (cur !== "requirements") go("requirements");
      focusError.current = true;
      return;
    }
    detailGeneration.current++;
    setBusy(true); setMsg(null);
    try {
      if (searchChanged.length) {
        const { applicant } = await api(`/admin/applicants/${id}`, { method: "PUT",
          body: { ...pick(body, searchChanged), updated_at: a.updated_at, ...(criteriaChanged.length ? { criteria_confirmation: { confirmed: true } } : {}) } });
        setData(d => ({ ...d, applicant })); setForm(f => ({ ...f, ...pick(toForm(applicant), SEARCH) }));
      }
      if (contactChanged.length) {
        const { contact } = await api(`/admin/contacts/${c.id}`, { method: "PUT",
          body: { ...pick(body, contactChanged), updated_at: c.updated_at } });
        setData(d => ({ ...d, contact })); setForm(f => ({ ...f, ...pick(toForm({}, contact), CONTACT) }));
      }
      const d = await fetchDetail();if(!d)return;
      setForm(toForm(d.applicant, d.contact)); setErrors({}); setMsg({ ok: true, text: "Changes saved." });
    } catch (e) {
      const fields = e.data?.fields || {};
      setErrors(fields); setMsg({ text: e.message, stale: stale(e) });
      if (Object.keys(fields).length) { focusError.current = true; if (cur !== "requirements") go("requirements"); }
    } finally { setBusy(false); }
  };
  const discard = () => { setConfirmation(null); setForm(toForm(a, c)); setErrors({}); setMsg(null); };

  // AUT-19: the criteria changed in the form can wait as a proposal instead of being saved: the search and its matches
  // stay as they are until someone confirms it. proposal: the one waiting (null: none; undefined: switched off).
  const proposal = data.criteria_proposal;
  const onlyCriteria = !contactChanged.length && searchChanged.every(k => criteriaChanged.includes(k));
  const proposalStep = async (request, done) => {
    if (busy) return;
    detailGeneration.current++;
    setBusy(true); setMsg(null);
    try {
      await request();
      const d = await fetchDetail(); if (!d) return;
      setForm(toForm(d.applicant, d.contact)); setErrors({}); setConfirmation(null); setOrigin(""); setMsg({ ok: true, text: done });
      onChange?.(); // its Inbox task opened or closed
      requestAnimationFrame(() => (document.getElementById("proposal-h") ?? tabs.current[cur])?.focus());
    } catch (e) {
      const fields = e.data?.fields || {};
      setErrors(fields); setMsg({ text: e.message, stale: stale(e) });
      if (Object.keys(fields).length) { focusError.current = true; if (cur !== "requirements") go("requirements"); }
    } finally { setBusy(false); }
  };
  const proposals = `/admin/applicants/${id}/criteria-proposals`;
  const proposeChanges = () => onlyCriteria && proposalStep(() => api(proposals, { method: "POST",
    body: { changes: pick(body, criteriaChanged.filter(k => k !== "household_total")), note: origin } }),
    "Proposal saved. Nothing changes until it is confirmed.");
  const confirmProposal = () => proposalStep(() => api(`${proposals}/${proposal.id}/confirm`, { method: "POST", body: { updated_at: a.updated_at } }),
    "Changes confirmed and saved. Matches recalculated.");
  const discardProposal = () => proposalStep(() => api(`${proposals}/${proposal.id}/discard`, { method: "POST" }), "Proposal discarded. Nothing was changed.");
  // To correct it: its values go into the form, unsaved; proposing them again replaces it.
  const editProposal = () => {
    setConfirmation(null); setErrors({}); setMsg(null);
    setForm(f => ({ ...f, ...pick(toForm({ ...a, ...proposal.changes, ...(proposal.changes.operation && { search_operation: null }) }, c), SEARCH) }));
    go("requirements", true);
  };
  // W9: fills the one field in Requirements, unsaved; the team saves it after talking to the applicant.
  const applyWiden = w => {
    setConfirmation(null);
    setForm(f => ({ ...f, [w.field]: w.key === "parish" ? w.to : String(w.to) }));
    widenFocus.current = w.key === "parish" ? `input[name="a-parishes_wanted"][value="${CSS.escape(w.parish)}"]` : `#a-${w.field}`;
    go("requirements");
  };

  // After Apply or Confirm: the record just saved ({applicant} or {contact}) and the fresh history. The other record
  // keeps the version the form started from, so an edit someone else made there never shows up as this user's
  // unsaved change (and a later Save cannot revert it); Save or Reload brings it in.
  const refresh = async saved => {
    const generation=++detailGeneration.current;
    setData(x => ({ ...x, ...saved }));
    const d = await api(`/admin/applicants/${id}`);
    if(generation!==detailGeneration.current)return;
    // A new stage can close or reopen the search, which recomputes its matches.
    setData(x => ({ ...x, events: d.events, viewings: d.viewings, duplicates: d.duplicates, matchCounts: d.matchCounts,
      retention: d.retention, widen: d.widen, search_run: d.search_run, marketing_confirmable: d.marketing_confirmable,
      team_ready: d.team_ready })); // AUT-18: a new stage takes the mark off
    onChange?.(); // the save restarted the contact's 12 months: the bar's expiring count may drop
  };
  // Stage and Assigned to save on their own; unsaved requirements stay in the form. Input while saving is ignored,
  // never disabled, so the focus stays where it is.
  const putApplicant = async (key, patch, done, focus) => {
    if (busy) return;
    setBusy(true); setNote(null);
    try {
      const { applicant } = await api(`/admin/applicants/${id}`, { method: "PUT", body: { ...patch, updated_at: a.updated_at } });
      await refresh({ applicant });
      focus?.current?.focus(); setChoice(x => ({ ...x, [key]: null })); setLost(null); setNote({ ok: true, text: done });
    } catch (e) {
      setNote({ text: Object.values(e.data?.fields || {}).join(" ") || e.message, stale: stale(e) });
    } finally { setBusy(false); }
  };
  const stage = choice.stage ?? a.stage, owner = choice.assigned_to ?? a.assigned_to ?? "";
  const applyStage = () => {
    if (busy || stage === a.stage) return;
    if (stage === "lost") setLost("");
    else putApplicant("stage", { stage }, `Stage changed to ${show("stage", stage)}.`, stageRef);
  };
  const applyOwner = () => {
    if (busy || owner === (a.assigned_to ?? "")) return;
    putApplicant("assigned_to", { assigned_to: owner || null }, owner ? `Assigned to ${nameOf(owner)}.` : "Now unassigned.", ownerRef);
  };
  const onEnter = apply => e => { if (e.key === "Enter") { e.preventDefault(); apply(); } };
  const cancelLost = () => { setLost(null); setChoice(x => ({ ...x, stage: null })); stageRef.current?.focus(); };

  const copy = sent => {
    setConfirmation(null);
    const result = areaCopy(form, sent, message => window.confirm(message));
    if (result.cancelled) return;
    if (result.error) { setMsg({ text: result.error }); return; }
    const from = toForm(sent, sent), keys = COPY.filter(k => !["area_answer", "parishes_wanted", "preferred_parish", "parishes_excluded"].includes(k) && !blank(sent[k]));
    setForm(f => ({ ...f, ...pick(from, keys), ...result.patch,
      ...(["unknown", "not_applicable"].includes(sent.household_children_status) ? { household_children: "" } : {}) })); setErrors({});
    setMsg({ ok: true, text: "What they sent is in the form. Check it, then save." });
    if (cur !== "requirements") go("requirements");
  };
  // §3.3: a marketing opt-in sent again from the website waits for the team to confirm it. Its button goes away, so
  // the focus goes to the heading of the strip it was in.
  const confirmMarketing = async dup => {
    if (busy) return;
    setBusy(true); setNote(null);
    try {
      const { contact } = await api(`/admin/contacts/${c.id}`, { method: "PUT", body: { marketing: true, updated_at: c.updated_at } });
      await refresh({ contact });
      document.getElementById(`dup-${dup.id}`)?.focus(); setNote({ ok: true, text: "Marketing opt-in confirmed." });
    } catch (e) { setNote({ text: e.message, stale: stale(e) }); }
    finally { setBusy(false); }
  };
  // A contact preference is shared by all searches. Only the saved contact
  // version is sent; pending search edits stay in the form.
  const recordObjection = async () => {
    if (busy || marketingInFlight.current || contactChanged.length || archived || !c.marketing_opt_in_at) return;
    const generation=++marketingGeneration.current, contactId=c.id;
    const current=()=>generation===marketingGeneration.current;
    marketingInFlight.current=true; detailGeneration.current++; setBusy(true); setMarketing({phase:"pending"});
    try {
      const {contact}=await api(`/admin/contacts/${contactId}`,{method:"PUT",body:{updated_at:c.updated_at,marketing:false}});
      if(!current())return;
      if(contact.id!==contactId || contact.marketing_opt_in_at!==null) {
        setMarketingHistoryReady(false);
        setMarketing({phase:"stale",error:"Contact changed. Reload the contact before continuing."}); return;
      }
      setData(d=>d && d.contact.id===contactId ? {...d,contact} : d);
      setMarketingHistoryReady(false);
      setMarketing({phase:"idle",status:"Marketing objection recorded."});
      requestAnimationFrame(()=>{if(current())marketingHeading.current?.focus();});
      onChange?.();
      // The PUT already committed. A failed history read must never invite a
      // second write or claim that the recorded objection failed.
      const detail=++detailGeneration.current;
      try {
        const d=await api(`/admin/applicants/${id}`);
        if(current() && detail===detailGeneration.current) {
          setData(x=>x && x.contact.id===contactId ? {...x,events:d.events,duplicates:d.duplicates,retention:d.retention} : x);
          setMarketingHistoryReady(true);
        }
      } catch (error) {
        if(current())setMarketing({phase:"idle",status:"Marketing objection recorded. History could not be refreshed."});
      }
    } catch (error) {
      if(current()) {
        if(error.status===409)setMarketingHistoryReady(false);
        setMarketing(error.status===409 ? {phase:"stale",error:"Contact changed. Reload the contact before continuing."}
          : {phase:"confirm",error:error.message});
      }
    } finally {
      if(current()){marketingInFlight.current=false;setBusy(false);}
    }
  };
  const reloadMarketingContact = async () => {
    if(busy || marketingInFlight.current)return;
    const generation=++marketingGeneration.current, contactId=c.id, previous=toForm({},c);
    const current=()=>generation===marketingGeneration.current;
    marketingInFlight.current=true;detailGeneration.current++;setBusy(true);
    try {
      const {contact,marketing_preferences}=await api(`/admin/contacts/${contactId}`);
      if(!current() || contact.id!==contactId)return;
      const fresh=toForm({},contact);
      setData(d=>d && d.contact.id===contactId ? {...d,contact,...(marketing_preferences && {marketing_preferences})} : d);
      setForm(f=>({...f,...Object.fromEntries(CONTACT.filter(k=>JSON.stringify(f[k])===JSON.stringify(previous[k])).map(k=>[k,fresh[k]]))}));
      setMarketing({phase:"idle",status:"Contact reloaded. Review the preference before continuing."});
      requestAnimationFrame(()=>{if(current())marketingHeading.current?.focus();});
    } catch(error) { if(current())setMarketing({phase:"stale",error:error.message}); }
    finally {if(current()){marketingInFlight.current=false;setBusy(false);}}
  };
  const refreshMarketingHistory = async () => {
    if(busy || marketingInFlight.current)return;
    const generation=++marketingGeneration.current;
    try { await reloadSearch(); }
    catch(error) { if(generation===marketingGeneration.current)setMarketing({phase:"idle",error:error.message}); }
  };
  // PRE-10: an objection by purpose and channel was saved. Same history refresh as the objection above.
  const preferencesRecorded = async ({contact, marketing_preferences, already_recorded}) => {
    const generation=++marketingGeneration.current, contactId=contact.id;
    const current=()=>generation===marketingGeneration.current;
    setData(d=>d && d.contact.id===contactId ? {...d,contact,marketing_preferences} : d);
    requestAnimationFrame(()=>{if(current())marketingHeading.current?.focus();});
    if(already_recorded) { setMarketing({phase:"idle",status:"This objection was already recorded. Nothing changed."}); return; }
    setMarketingHistoryReady(false);
    setMarketing({phase:"idle",status:"Marketing objection recorded."});
    onChange?.();
    const detail=++detailGeneration.current;
    try {
      const d=await api(`/admin/applicants/${id}`);
      if(current() && detail===detailGeneration.current) {
        setData(x=>x && x.contact.id===contactId ? {...x,events:d.events,duplicates:d.duplicates,retention:d.retention,
          ...("marketing_confirmable" in d && {marketing_confirmable:d.marketing_confirmable})} : x);
        setMarketingHistoryReady(true);
      }
    } catch { if(current())setMarketing({phase:"idle",status:"Marketing objection recorded. History could not be refreshed."}); }
  };
  const preferencesStale = () => {
    setMarketingHistoryReady(false);
    setMarketing({phase:"stale",error:"Contact changed. Reload the contact before continuing."});
  };
  const openObjection = () => {
    setMarketing({phase:"confirm"}); requestAnimationFrame(()=>marketingConfirm.current?.focus());
  };
  const cancelObjection = () => {
    setMarketing({phase:"idle"}); requestAnimationFrame(()=>marketingHeading.current?.focus());
  };

  // The strip goes away: the focus goes to the next strip's heading (the one before when it was the last), or the
  // record's current tab when none is left. Those elements stay mounted, so they can take the focus at once.
  const dismiss = async dup => {
    setNote(null);
    try {
      await api(`/admin/notifications/${dup.id}`, { method: "PUT", body: { resolved: true } });
      const list = data.duplicates, i = list.findIndex(x => x.id === dup.id), next = list[i + 1] ?? list[i - 1];
      (next ? document.getElementById(`dup-${next.id}`) : tabs.current[cur])?.focus();
      setData(d => ({ ...d, duplicates: d.duplicates.filter(x => x.id !== dup.id) }));
      setNote({ ok: true, text: "Dismissed. The notice is in the Inbox Feed." });
    } catch (e) { setNote({ text: e.message }); }
  };

  const refreshMatches=async()=>{
    const generation=++detailGeneration.current,d=await api(`/admin/applicants/${id}`);
    if(generation!==detailGeneration.current)return null;
    setData(x=>({...x,applicant:d.applicant,events:d.events,matchCounts:d.matchCounts,widen:d.widen,search_run:d.search_run,
      team_ready:d.team_ready})); // AUT-18: a review after the mark leaves it out of date
    return d;
  };

  // E9: a talk with the contact restarts their 12 months; the new date, the history and the nav counts follow.
  const logConversation = async () => {
    if (busy) return;
    const generation=++detailGeneration.current;
    setBusy(true); setNote(null);
    try {
      const { kept_until } = await api(`/admin/contacts/${c.id}/conversation`, { method: "POST" });
      onChange?.();
      setNote({ ok: true, text: `Conversation logged.${kept_until ? ` Kept until ${fmtDayMonth(kept_until)}.` : ""}` });
      const d = await api(`/admin/applicants/${id}`);
      if(generation===detailGeneration.current)setData(x => ({ ...x, events: d.events, retention: d.retention }));
    } catch (e) { setNote({ text: e.message }); }
    finally { setBusy(false); }
  };

  const act = async action => {
    if (action === "archive" && !confirm(`Archive this search for ${c.name}? You can restore it from Archived.`)) return;
    setBusy(true); setMsg(null);
    try {
      await api(`/admin/applicants/${id}/${action}`, { method: "POST" });
      const d = await fetchDetail();if(!d)return;setForm(toForm(d.applicant, d.contact));
      setMsg({ ok: true, text: action === "archive" ? "Archived. You can restore it from Archived." : "Restored." });
    } catch (e) { setMsg({ text: e.message }); }
    finally { setBusy(false); }
  };
  const destroy = async e => {
    e.preventDefault(); setBusy(true);
    try { await api(`/admin/applicants/${id}`, { method: "DELETE", body: { confirm: confirmDel } }); setUnsaved(false); location.hash = "#/applicants"; }
    catch (x) { setMsg({ text: x.message }); setBusy(false); }
  };

  const tel = /^\+\d{8,15}$/.test(c.phone ?? "") ? c.phone : null;
  const owners = users.some(u => u.email === a.assigned_to) || !a.assigned_to ? users : [...users, { email: a.assigned_to }];
  const history=marketingHistory(data.events,c.id), lastWithdrawalId=history.lastWithdrawalId;
  const marketingHistoryUsable=marketingHistoryReady && history.known;

  // A div, not a section: the entrance animation of `.page>section` would make it the box the fixed action bar sits in.
  return <div className="record">
    <div className="head">
      <div><h1 id="t-applicant">{c.name}</h1>
        <p className="meta"><span>{OPERATION_LABEL[a.search_operation ?? a.operation]}</span><span>{SOURCE_LABEL[a.source]}</span><span>Applied {fmtDate(a.created_at)}</span></p>
        <p className="muted">{data.retention.privacy ? "Kept while a privacy request is open"
          : data.retention.tenancy ? "Kept while a tenancy is running"
          : data.retention.search ? "Kept while a search is active or awaiting review"
          : data.retention.exempt ? "Kept for 5 years: it has a sale"
          : data.retention.offer ? "Kept while an offer is open" : `Kept until ${fmtDayMonth(data.retention.kept_until)}`}</p></div>
      <div className="inline">
        {tel && <a className="btn ghost sm" href={`tel:${tel}`}>Call</a>}
        {tel && <a className="btn ghost sm" href={`https://wa.me/${tel.slice(1)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
        {c.email && <a className="btn ghost sm" href={`mailto:${c.email}`}>Email</a>}
        <button type="button" className="btn ghost sm" onClick={logConversation}>Log conversation</button>
        {presenting && <button type="button" className="btn ghost sm quick" onClick={() => { go("matches"); setShortlistAsked(n => n + 1); }}>Send shortlist</button>}
        {!archived && <a className="btn ghost sm quick" href={bookViewingHref(id)}>Book viewing</a>}
        <a href="#/applicants">Back to applicants</a>
      </div>
    </div>
    {archived && <p className="warn" role="note">Archived {fmtDate(a.archived_at)}. Restore it to work on it again, or delete it permanently from the bar below.</p>}

    {data.retention.review && <p className="warn" role="note">Review retention: this contact has had no recorded activity for at least 11 months.
      Check whether they still need their searches. Their record is protected from automatic deletion while a search is active or awaiting review.
      Log a conversation only after speaking with them.</p>}
    {data.retention_notice && <RetentionNoticeReview notice={data.retention_notice} contactId={c.id} nameOf={nameOf}
      onSaved={rn => { setData(x => ({ ...x, retention_notice: rn })); fetchDetail().catch(() => {}); }}
      onReload={() => fetchDetail().catch(() => {})} />}
    <SearchLifecycle applicant={a} dirty={dirty} busy={busy || reviewing} nameOf={nameOf} onReload={reloadSearch} onEditing={setDecisionDirty}
      onChanged={async applicant => { setData(d => ({ ...d, applicant })); onChange?.(); await fetchDetail(); }} />
    {data.team_ready !== undefined && <TeamReady applicant={a} ready={data.team_ready} shortlisted={data.matchCounts.shortlisted} dirty={dirty} busy={busy || reviewing} nameOf={nameOf}
      onReload={reloadSearch} onChanged={async d => { setData(x => ({ ...x, ...d })); onChange?.(); await fetchDetail(); }} />}
    {data.ninety_days && isLooking(a) && <NinetyDays applicant={a} dirty={dirty} busy={busy || reviewing} onReload={reloadSearch}
      onChanged={async d => { setData(x => ({ ...x, ...d })); onChange?.(); await fetchDetail(); }} />}

    <div className="filters">
      {/* SAP-11: Viewing is offered only to a search stored in it, until the move to another stage is applied. */}
      <div className="apply"><label>Stage<select ref={stageRef} value={stage} disabled={archived} onKeyDown={onEnter(applyStage)}
        onChange={e => { setChoice(x => ({ ...x, stage: e.target.value })); if (e.target.value !== "lost") setLost(null); }}>
        {offeredStages(a.stage).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        {!archived && <button type="button" className="btn ghost sm" disabled={stage === a.stage} onClick={applyStage}>
          Apply<span className="sr"> stage</span></button>}</div>
      <div className="apply"><label>Assigned to<select ref={ownerRef} value={owner} disabled={archived} onKeyDown={onEnter(applyOwner)}
        onChange={e => setChoice(x => ({ ...x, assigned_to: e.target.value }))}>
        <option value="">Unassigned</option>{owners.map(u => <option key={u.email} value={u.email}>{u.name || u.email}</option>)}</select></label>
        {!archived && <button type="button" className="btn ghost sm" disabled={owner === (a.assigned_to ?? "")} onClick={applyOwner}>
          Apply<span className="sr"> assigned to</span></button>}</div>
      {a.stage === "lost" && lost === null && a.lost_reason && <p className="muted lost-reason">Lost: {a.lost_reason}</p>}
    </div>
    {lost !== null && <form className="inline" onSubmit={e => { e.preventDefault(); if (lost.trim()) putApplicant("stage", { stage: "lost", lost_reason: lost.trim() }, "Marked as lost.", stageRef); }}>
      <label htmlFor="lost-reason">Why was it lost?</label>
      <input id="lost-reason" ref={lostRef} value={lost} maxLength={200} onChange={e => setLost(e.target.value)} placeholder="Bought privately, stopped answering…" />
      <button className="btn sm" disabled={!lost.trim()}>Save as lost</button>
      <button type="button" className="btn ghost sm" onClick={cancelLost}>Cancel</button>
    </form>}
    <Message m={note} onReload={load} />

    {data.duplicates.map(d => <Duplicate key={d.id} dup={d} stored={{ ...a, ...c }} contactId={c.id} nameOf={nameOf}
      archived={archived} lastWithdrawalId={lastWithdrawalId} marketingHistoryReady={marketingHistoryUsable} confirmable={data.marketing_confirmable}
      onCopy={copy} onConfirmMarketing={confirmMarketing} onDismiss={dismiss} />)}

    {proposal && <section className="warn dup" aria-labelledby="proposal-h">
      <h2 id="proposal-h" tabIndex={-1}>Proposed changes waiting for confirmation</h2>
      <p className="muted">Proposed by {proposal.source === "hermes" ? "Hermes" : nameOf(proposal.proposed_by)} · {fmtAgo(proposal.proposed_at)}{proposal.note && ` · ${proposal.note}`}</p>
      <dl className="changes">{Object.keys(proposal.after).map(k => <div key={k}><dt>{label(k)}</dt>
        <dd><span className="sr">from </span>{value(k, proposal.before[k], nameOf)} <span aria-hidden="true">→</span><span className="sr"> to</span> {value(k, proposal.after[k], nameOf)}</dd></div>)}</dl>
      <p>{proposal.stale ? "The search changed after this proposal was made, so it can no longer be confirmed. Edit the proposal to make it again, or discard it."
        : "Nothing is saved until you confirm. Everything not listed here stays as it is."}</p>
      {archived ? <p className="muted">Restore this search to confirm or edit the proposal.</p>
        : dirty && <p className="muted">Save or discard your unsaved changes first.</p>}
      <div className="inline">
        {!proposal.stale && <button type="button" className="btn sm" disabled={busy || dirty || archived} onClick={confirmProposal}>Confirm changes</button>}
        <button type="button" className="btn ghost sm" disabled={busy || dirty || archived} onClick={editProposal}>Edit proposal</button>
        <button type="button" className="btn ghost sm" disabled={busy || dirty} onClick={discardProposal}>Discard proposal</button>
      </div>
    </section>}

    <div className="seg" role="tablist" aria-label="Applicant record" onKeyDown={onTabKey}>{tabList.map(([k, t]) =>
      <button key={k} ref={el => { tabs.current[k] = el; }} type="button" role="tab" id={`tab-${k}`} aria-selected={cur === k}
        aria-controls={`panel-${k}`} tabIndex={cur === k ? 0 : -1} onClick={() => go(k)}>{t}</button>)}</div>

    <div role="tabpanel" id="panel-requirements" aria-labelledby="tab-requirements" hidden={cur !== "requirements"}>
      <RegistrationEssentials applicant={a} formRef={formRef} />
      <section className="card" aria-labelledby="marketing-heading">
        <h2 id="marketing-heading" ref={marketingHeading} tabIndex={-1}>Marketing preference</h2>
        {!data.marketing_preferences && <p>{c.marketing_opt_in_at ? "Marketing consent recorded" : "Marketing consent not recorded"}</p>}
        <p className="muted">This preference applies to all searches for this contact.</p>
        {contactChanged.length>0 && <p>Save or discard contact changes first.</p>}
        {archived && <p>Restore this search to change its contact preference.</p>}
        {marketing.error && <p role="alert" className="err">{marketing.error}</p>}
        {marketing.status && <p role="status" className="ok">{marketing.status}</p>}
        {!marketingHistoryUsable && <p>Marketing history needs a refresh before an earlier opt-in can be reviewed.{' '}
          <button type="button" className="btn ghost sm" disabled={busy} onClick={refreshMarketingHistory}>Refresh marketing history</button></p>}
        {marketing.phase==="stale" ? <button type="button" className="btn ghost sm" disabled={busy} onClick={reloadMarketingContact}>Reload contact</button>
          : data.marketing_preferences ? <MarketingPreferences contact={c} preferences={data.marketing_preferences}
            blocked={contactChanged.length>0 || archived} busy={busy} onRecorded={preferencesRecorded} onStale={preferencesStale} />
          : c.marketing_opt_in_at && (marketing.phase==="confirm" || marketing.phase==="pending" ? <div>
            <p>Record that this contact objects to marketing?</p>
            <div className="inline"><button ref={marketingConfirm} type="button" className="btn sm" disabled={busy || !!contactChanged.length || archived} onClick={recordObjection}>Confirm objection</button>
              <button type="button" className="btn ghost sm" disabled={busy} onClick={cancelObjection}>Cancel</button></div>
          </div> : <button type="button" className="btn ghost sm" disabled={busy || !!contactChanged.length || archived}
            onClick={openObjection}>Record marketing objection</button>)}
      </section>
      <form ref={formRef} noValidate onSubmit={e => { e.preventDefault(); if (dirty && !busy) save(); }}>
        {/* Archived: read only until restored. */}
        <fieldset className="sections plain" disabled={archived}>
          <ApplicantFields value={form} onChange={change => { setConfirmation(null); setForm(change); }} errors={errors} operation={form.operation} lockedCategory />
        </fieldset>
        {criteriaChanged.length > 0 && !archived && <section className="card" aria-labelledby="criteria-confirm-heading">
          <h2 id="criteria-confirm-heading">Confirm changes to search criteria</h2>
          <p>Review the saved and proposed values after speaking with the applicant.</p>
          <dl>{criteriaChanged.map(k => <div key={k}><dt>{label(k)}</dt><dd>{value(k, saved[k], nameOf)} → {value(k, body[k], nameOf)}</dd></div>)}</dl>
          <label><input type="checkbox" checked={confirmed} onChange={e => { setConfirmation(e.target.checked ? confirmationKey : null); setErrors(x => ({ ...x, criteria_confirmation: undefined })); }}
            aria-invalid={!!errors.criteria_confirmation} aria-describedby={errors.criteria_confirmation ? "criteria-confirm-error" : undefined} />
            I confirm the applicant agreed to these changes.</label>
          {errors.criteria_confirmation && <p id="criteria-confirm-error" className="err">{errors.criteria_confirmation}</p>}
          {proposal !== undefined && <>
            <p>Or leave them as a proposal for someone to confirm. Nothing is saved until then, and everything not listed here stays as it is.
              {proposal && " It replaces the proposal already waiting."}</p>
            <div className="inline">
              <label>Where this came from (optional)<input value={origin} maxLength={200} placeholder="Call with client, 14 Nov"
                onChange={e => { setOrigin(e.target.value); setErrors(x => ({ ...x, note: undefined })); }}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); proposeChanges(); } }}
                aria-invalid={!!errors.note} aria-describedby={errors.note ? "proposal-note-error" : undefined} /></label>
              <button type="button" className="btn ghost" disabled={busy || !onlyCriteria} onClick={proposeChanges}>Propose changes</button>
            </div>
            {errors.note && <p id="proposal-note-error" className="err">{errors.note}</p>}
            {!onlyCriteria && <p className="muted">Save or discard your other changes before proposing these.</p>}
          </>}
        </section>}
      </form>
    </div>
    <div role="tabpanel" id="panel-matches" aria-labelledby="tab-matches" hidden={cur !== "matches"} tabIndex={0}>
      {data.search_run && <p className="search-run"><SearchRun run={data.search_run} none={!Object.values(data.matchCounts).some(Boolean)} />
        <span className="muted"> · {searchScope(data.search_run)}</span></p>}
      {data.search_review && <SearchReview review={data.search_review} />}
      {data.widen && <Widen alternatives={data.widen} applicant={a} dirty={dirty} onUse={applyWiden} />}
      <ApplicantMatches applicantId={id} applicant={a} tenant={{ tenant_name: c.name, tenant_email: c.email, tenant_phone: c.phone,
        start_on: /^\d{4}-\d{2}-\d{2}$/.test(a.move_in_date ?? "") ? a.move_in_date : null }} counts={data.matchCounts} onChange={refreshMatches} onBusy={setReviewing} />
      <PresentationLinks applicantId={id} start={shortlistAsked} proposal={tab === "presentation"} stage={a.stage} visible={cur === "matches"} onEnabled={setPresenting} />
    </div>
    {hasOffers && <div role="tabpanel" id="panel-offers" aria-labelledby="tab-offers" hidden={cur !== "offers"} tabIndex={0}>
      <Offers id={id} data={offers} err={offersErr} canRecord={buyer && !archived} />
    </div>}
    <div role="tabpanel" id="panel-timeline" aria-labelledby="tab-timeline" hidden={cur !== "timeline"} tabIndex={0}>
      <Timeline events={data.events} viewings={data.viewings} matches={[]} offers={offers?.offers} by={by} nameOf={nameOf} />
    </div>
    <div role="tabpanel" id="panel-messages" aria-labelledby="tab-messages" hidden={cur !== "messages"} tabIndex={0}>
      <ApplicantMessages id={id} active={cur === "messages"} />
    </div>
    <div role="tabpanel" id="panel-viewings" aria-labelledby="tab-viewings" hidden={cur !== "viewings"} tabIndex={0}>
      <ApplicantViewings id={id} active={cur === "viewings"} />
    </div>

    <div className="actionbar" role="region" aria-label="Actions">
      <Message m={msg} onReload={() => reloadSearch().then(() => { setMsg(null); setErrors({}); }, e => setMsg({ text: e.message, stale: true }))} />
      {dirty && <span className="unsaved">Unsaved changes</span>}
      <button type="button" className="btn" onClick={save} disabled={!dirty || busy}>{busy ? "Saving…" : "Save"}</button>
      {dirty && <button type="button" className="btn ghost" onClick={discard} disabled={busy}>Discard</button>}
      {!archived && a.search_state === "resolved" && <button type="button" className="btn ghost" disabled={dirty || busy} title={dirty ? "Save first" : undefined}
        onClick={() => act("archive")}>Archive</button>}
      {archived && <button type="button" className="btn ghost" disabled={dirty || busy} title={dirty ? "Save first" : undefined}
        onClick={() => act("restore")}>Restore</button>}
      {archived && <form className="inline" onSubmit={destroy}>
        <label htmlFor="del-confirm">To delete permanently, type {c.name}</label>
        <input id="del-confirm" value={confirmDel} onChange={e => setConfirmDel(e.target.value)} autoComplete="off" />
        <button className="btn ghost danger" disabled={confirmDel !== c.name || busy}>Delete permanently</button></form>}
    </div>
  </div>;
}

// A save refused because someone else saved first (409) offers to load their version.
const Message = ({ m, onReload }) => m && <p role={m.ok ? "status" : "alert"} className={m.ok ? "ok" : "err"}>{m.text}
  {m.stale && <> <button type="button" className="btn ghost sm" onClick={onReload}>Reload</button></>}</p>;

// §3.3: a pending "registered again" from the website. Shows what they sent that differs from what is saved.
// confirmable: the server's answer (PRE-10, switched on); undefined when off.
export function Duplicate({ dup, stored, contactId, nameOf, archived, lastWithdrawalId=0, marketingHistoryReady=true, confirmable, onCopy, onConfirmMarketing, onDismiss }) {
  const original = dup.data ?? {};
  const sent = { ...original, operation: original.search_operation ?? original.operation };
  stored = { ...stored, operation: stored.search_operation ?? stored.operation };
  const explicitArea = ["selected", "any", "unknown"].includes(sent.area_answer);
  const differs = k => k === "parishes_excluded" ? (sent[k] ?? []).some(p => !(stored[k] ?? []).includes(p))
    : explicitArea && ["area_answer", "parishes_wanted", "preferred_parish"].includes(k) ? !same(k, sent[k], stored[k])
    : !blank(sent[k]) && !same(k, sent[k], stored[k]);
  // Sent for the other operation: that is a second search, not changes to this one.
  const keys = [...CONTACT, ...SEARCH].filter(differs);
  const copyable = (sent.operation == null || (sent.search_operation ?? sent.operation) === (stored.search_operation ?? stored.operation))
    && (sent.search_category ?? "residential") === stored.search_category && COPY.some(differs);
  const pendingOptIn = sent.marketing === true && stored.marketing_opt_in_at == null;
  const staleOptIn = pendingOptIn && (!Number.isSafeInteger(dup.event_id) || dup.event_id <= lastWithdrawalId);
  const reviewable = pendingOptIn && marketingHistoryReady && !staleOptIn, optIn = reviewable && confirmable !== false;
  return <section className="warn dup" aria-labelledby={`dup-${dup.id}`}>
    <h2 id={`dup-${dup.id}`} tabIndex={-1}>{dup.title}</h2>
    <p className="muted">{fmtAgo(dup.created_at)} · {keys.length ? "What they sent that differs from what is saved:" : "What they sent matches what is saved."}</p>
    {sent.other_contact_id != null && <p>Their email and their phone number belong to two different contacts.</p>}
    {keys.length > 0 && <dl className="changes">{keys.map(k => <div key={k}><dt>{label(k)}</dt>
      <dd><span className="muted">Saved:</span> {show(k, stored[k], nameOf)} <span className="muted">· Sent:</span> {show(k, sent[k], nameOf)}</dd></div>)}</dl>}
    {optIn && <p>They agreed to marketing this time. The website doesn't check who sent this. Confirm with them before you record it.</p>}
    {staleOptIn && marketingHistoryReady && <p>This marketing response was received before the last withdrawal.</p>}
    {reviewable && !optIn && <p>This marketing response can't be confirmed from the panel.</p>}
    {pendingOptIn && !marketingHistoryReady && <p>Refresh marketing history before reviewing this response.</p>}
    <div className="inline">
      {copyable && <button type="button" className="btn sm" disabled={archived} onClick={() => onCopy(sent)}>Copy fields</button>}
      {optIn && <button type="button" className="btn ghost sm" disabled={archived} onClick={() => onConfirmMarketing(dup)}>Confirm marketing opt-in</button>}
      {dup.active_search_id == null && <a className="btn ghost sm" href={`#/applicants/new?contact=${contactId}`}>Create second search</a>}
      <button type="button" className="btn ghost sm" onClick={() => onDismiss(dup)}>Dismiss</button>
    </div>
  </section>;
}

// BUS-17 (spec 2026-11-06): with fewer than 3 matches, what one change to the saved search would add. "Use this" waits
// while the form has unsaved changes: each new value comes from the saved search.
function Widen({ alternatives, applicant: a, dirty, onUse }) {
  if(alternatives.unavailable)return <section className="card widen" aria-labelledby="widen-h"><h2 id="widen-h">Widen criteria</h2><p role="alert">Unable to compare changes. Check the search and property details, then try again.</p></section>;
  if(alternatives.confirmation_required)return <section className="card widen" aria-labelledby="widen-h"><h2 id="widen-h">Widen criteria</h2><p>Confirm the requirement priorities before comparing changes.</p></section>;
  const rent = a.operation === "rent";
  const what = w => (w.key === "budget" ? `Budget up 10%: ${money(w.from)} to ${money(w.to)}${rent ? " a month" : ""}`
    : w.key === "parish" ? (w.parish ? `Add ${w.parish}` : "Add any other parish")
    : `Minimum bedrooms down 1: ${w.from} to ${w.to}`);
  // With nothing to widen, why: each of the three changes is out (spec W7).
  const [budget, parish, beds] = [(a.budget_stretch ?? a.budget_max) == null ? "has no budget limit" : "is at the highest budget the form accepts",
    a.parishes_wanted?.length ? "has no parish left to add" : a.area_answer === "any" ? "accepts any parish" : "has an area answer to confirm",
    a.bedrooms_min > 0 ? "asks for at least 1 bedroom" : "sets no minimum bedrooms"];
  return <section className="card widen" aria-labelledby="widen-h">
    <h2 id="widen-h">Widen criteria</h2>
    {alternatives.length ? <>
      <p className="muted">Fewer than 3 offered listings meet the stated must-haves. Each change could improve:</p>
      {dirty && <p className="muted">You have unsaved changes in Requirements. Save or discard them to use these.</p>}
      <ul>{alternatives.map(w => <li key={w.key}>
        <span>{what(w)}</span>
        <span className="added">{w.added ? `${w.fresh} new, ${w.improved} already found` : w.key === "budget" && w.unknownPrices > 0 ? "No confirmed improvement" : "No improvement"}</span>
        {w.key === "budget" && w.unknownPrices > 0 && <span className="muted">{w.unknownPrices} {w.unknownPrices === 1 ? "property has" : "properties have"} a price to confirm before comparing the budget.</span>}
        {w.added > 0 && <button type="button" className="btn ghost sm" disabled={dirty} onClick={() => onUse(w)}>
          Use this<span className="sr"> ({what(w)})</span></button>}
      </li>)}</ul>
    </> : <p className="muted">Nothing to widen: this search {budget}, {parish} and {beds}.</p>}
  </section>;
}

// AUT-18: Ready for the team. The team marks a search once its proposals are reviewed; the 08:00 summary on Telegram
// counts the marked searches, a number only. Done, or a stage change, takes the mark off; Done does not resolve the search.
function TeamReady({ applicant: a, ready, shortlisted, dirty, busy, nameOf, onChanged, onReload }) {
  const [working, setWorking] = useState(false), [message, setMessage] = useState(null);
  const heading = useRef(null), refocus = useRef(false);
  useEffect(() => { if (refocus.current) { heading.current?.focus(); refocus.current = false; } }, [message]);
  const disabled = dirty || busy || working, active = isActive(a), unreviewed = !shortlisted;
  const send = async value => {
    setWorking(true); setMessage(null);
    let saved = false;
    const text = value ? "Marked ready for the team." : "Done. The search stays as it is.";
    try {
      const d = await api(`/admin/applicants/${a.id}/team-ready`, { method: "POST", body: { ready: value, updated_at: a.updated_at } });
      saved = true; await onChanged(d);
      refocus.current = true; setMessage({ ok: true, text });
    } catch (err) {
      refocus.current = saved;
      setMessage({ text: saved ? `${text} Couldn't refresh the record. Reload to see it.` : err.message, reload: saved || err.status === 409 });
    } finally { setWorking(false); }
  };
  const reload = async () => {
    setWorking(true);
    try { await onReload(); setMessage(null); } catch (err) { setMessage({ text: err.message, reload: true }); }
    finally { setWorking(false); }
  };
  return <section className="search-lifecycle team-ready" aria-labelledby="team-ready-h">
    <div className="inline"><h2 id="team-ready-h" ref={heading} tabIndex={-1}>Ready for the team</h2>
      {ready && <span className={`badge ${ready.current ? "positive" : "attention"}`}>{ready.current ? "Ready" : "Out of date"}</span>}</div>
    {ready ? <p className="muted">Marked by {nameOf(ready.by)} · {fmtAgo(ready.at)}. {ready.current
      ? "The 08:00 team summary counts it, without names. Mark it Done once the team has taken it up."
      : "The criteria or the reviewed proposals changed after it was marked, so the summary leaves it out. Review them and mark it again, or mark it Done."}</p>
      : <p className="muted">{active ? "Mark this search once its proposals are reviewed. The 08:00 team summary counts marked searches, without names."
        : "Only an active search can be marked ready for the team."}</p>}
    {dirty && <p className="muted">Save or discard your changes first.</p>}
    {active && !ready?.current && unreviewed && <p id="team-ready-needs">Shortlist at least one proposed home in Matches before marking it ready for the team.</p>}
    <div className="inline">
      {active && !ready?.current && <button type="button" className="btn ghost sm" disabled={disabled || unreviewed}
        aria-describedby={unreviewed ? "team-ready-needs" : undefined} onClick={() => send(true)}>
        {ready ? "Mark ready again" : "Ready for the team"}</button>}
      {ready && <button type="button" className="btn ghost sm" disabled={disabled} onClick={() => send(false)}>Done</button>}
    </div>
    {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "ok" : "err"}>{message.text}
      {message.reload && <> <button type="button" className="btn ghost sm" disabled={working} onClick={reload}>Reload search</button></>}</p>}
  </section>;
}

// SAP-12: where the search's 90-day check is, in one line, and the action that records the client's confirmation.
// Rendered only while the switch is on (the detail's ninety_days) and the clock checks this search (isLooking).
// The dates are what the app recorded: when the email was written to the queue, not whether it arrived.
function NinetyDays({ applicant: a, dirty, busy, onChanged, onReload }) {
  const [working, setWorking] = useState(false), [message, setMessage] = useState(null);
  const day = (iso, plus = 0) => fmtDayMonth(jerseyToday(new Date(Date.parse(iso) + plus * 864e5)));
  const queued = a.ninety_notice_at && `90-day email queued on ${day(a.ninety_notice_at)}.`;
  const line = a.ninety_task_at ? `${queued ? `${queued} No confirmation recorded` : "No usable email address for the 90-day email"}: `
      + `the task to call the client opened on ${day(a.ninety_task_at)}.`
    : queued ? `${queued} No confirmation recorded yet.`
    : a.ninety_confirmed_at ? `Client confirmed still searching on ${day(a.ninety_confirmed_at)}. Next check due on ${day(a.ninety_confirmed_at, NINETY_DAYS)}.`
    : `Next check due on ${day(a.created_at, NINETY_DAYS)}. The client is then asked by email to confirm they are still searching.`;
  // A click while it works is ignored, never disabled, so the focus stays on the button.
  const run = async (task, done) => {
    if (working) return;
    setWorking(true); setMessage(null);
    try { await task(); setMessage(done); } catch (err) { setMessage({ text: err.message }); }
    finally { setWorking(false); }
  };
  const confirm = () => run(async () => onChanged(await api(`/admin/applicants/${a.id}/still-searching`, { method: "POST", body: { updated_at: a.updated_at } })),
    { ok: true, text: "Recorded. The 90 days start again from today." });
  return <section className="search-lifecycle ninety-days" aria-labelledby="ninety-days-h">
    <h2 id="ninety-days-h">90-day check</h2>
    <p>{line}</p>
    {dirty && <p className="muted">Save or discard your changes first.</p>}
    <div className="inline"><button type="button" className="btn ghost sm" disabled={dirty || busy} onClick={confirm}>Client confirmed still searching</button></div>
    {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "ok" : "err"}>{message.text}
      {!message.ok && <> <button type="button" className="btn ghost sm" onClick={() => run(onReload, null)}>Reload search</button></>}</p>}
  </section>;
}

// BUS-17: the open internal review of a search with no complete option, as the clock wrote it when it opened. Read only:
// the team chooses what to take up with the client, and marks the Inbox task Done once reviewed.
function SearchReview({ review }) {
  const items = review.alternatives;
  const gap = u => `${u.label}${u.must ? " (must-have)" : ""}${u.detail ? `: ${u.detail}` : ""}`;
  return <section className="card search-review" aria-labelledby="search-review-h">
    <h2 id="search-review-h">{review.cycle === 1 ? "21-day search review" : "Search review"}</h2>
    <p className="muted">No home has met every must-have with availability confirmed by a person{review.since ? ` since ${fmtDate(review.since)}` : ""}.
      Choose what to take up with the client. Nothing has been sent and the criteria have not changed. Mark the Inbox task Done once reviewed.</p>
    {review.coverage_pending.includes("market_inventory") && <p className="muted">The market inventory could not be read in full for this review.</p>}
    {items.length ? <ol>{items.map(i => <li key={`${i.kind}:${i.id}`}>
      <p><strong>{i.title}</strong> <span className="muted">{i.kind === "market" ? "Market inventory" : i.id}</span></p>
      {i.satisfied.length > 0 && <p>Meets: {i.satisfied.join(", ")}</p>}
      {i.unmet.length > 0 && <p>Does not meet: {i.unmet.map(gap).join("; ")}</p>}
      {i.verify.length > 0 && <p>To confirm: {i.verify.map(gap).join("; ")}</p>}
    </li>)}</ol> : <p>No alternative was found among the saved listings and the market inventory.</p>}
  </section>;
}

// What a match.reviewed event did, with the listing's title when its match is still stored.
function reviewed(e, matches) {
  const d = e.data ?? {}, title = e.listing_title ?? d.listing_id;
  if (d.to === "shortlisted") return [`Shortlisted ${title}`];
  if (d.to === "rejected") return [`Rejected ${title} · ${REASON_LABEL[d.reason] ?? d.reason}`];
  return ["Moved back to Found", title];
}
// The event doesn't say the sale's route, so these two steps are named for either (the sale file names them exactly).
const NEUTRAL_STEP = { passing: "Passing contract or completion", settled: "Seller paid and duties settled" };
// V11: an event of an offer or sale (its data carries offer_id) names its listing, then any conditions, reason or note.
function ofOffer(e, offers) {
  const d = e.data, title = offers?.find(o => o.listing_id === d.listing_id)?.listing_title ?? e.listing_title ?? d.listing_id;
  const h = e.type === "offer.recorded" ? `Offer recorded: ${money(d.amount)} on ${title}`
    : e.type === "listing.availability_changed" ? `Listing marked ${AVAILABILITY[d.after.availability] ?? d.after.availability}`
    : e.type === "sale.milestone" ? `Step updated: ${NEUTRAL_STEP[d.key] ?? milestoneLabel(d.key)}` : EVENT[e.type] ?? e.type;
  return [h, [e.type !== "offer.recorded" && title, d.conditions, REASON[d.reason], d.note].filter(Boolean)];
}
const headline = (e, matches, offers) => (e.type === "match.reviewed" ? reviewed(e, matches)
  // EST-13: a clarification enquiry approved or withdrawn; it shortlists nothing.
  : e.type === "match.clarification" ? [`Clarification ${e.data?.approved ? "approved" : "withdrawn"}`, e.listing_title ?? e.data?.listing_id]
  // AGE-19: where an accepted match stands after the agency call, with the home and the reason given.
  : e.type === "match.call_status_changed" ? [`Agency call: ${CALL[e.data?.to] ?? e.data?.to}`,
    [e.listing_title ?? e.data?.listing_id, CALL_REASON[e.data?.reason]].filter(Boolean)]
  // AGE-19: a let agreed from a match moves the listing with no offer behind it.
  : e.data?.offer_id != null || e.type === "listing.availability_changed" ? ofOffer(e, offers)
  : e.type === "applicant.matched" && e.data?.new != null ? [`${e.data.new} new ${e.data.new === 1 ? "match" : "matches"} found`]
  : e.type === "applicant.team_ready_cleared" && CLEARED[e.data?.reason] ? [`${EVENT[e.type]}: ${CLEARED[e.data.reason]}`]
  : [EVENT[e.type] ?? e.type]);

// The history, newest first: events with who and what changed, and the viewings (website requests and the team's
// bookings) from the same email or phone (G4).
function Timeline({ events, viewings, matches, offers, by, nameOf }) {
  const items = [...events.map(e => ({ at: e.at, e, h: headline(e, matches, offers) })), ...viewings.map(v => ({ at: v.created_at, v }))]
    .sort((x, y) => y.at.localeCompare(x.at));
  if (!items.length) return <p className="empty card">Nothing has happened yet.</p>;
  const when = at => <time dateTime={at} title={fmtDate(at)}>{fmtAgo(at)}</time>;
  return <ol className="timeline card">{items.map(({ e, h, v }) => e ? <li key={`e${e.id}`}>
    <p><strong>{h[0]}</strong> <span className="meta"><span>{by(e.actor)}</span><span>{when(e.at)}</span></span></p>
    {h[1]?.length > 0 && <p className="meta">{(Array.isArray(h[1]) ? h[1] : [h[1]]).map((fact, i) => <span key={i}>{fact}</span>)}</p>}
    {["applicant.search_resolved", "applicant.search_reopened"].includes(e.type) && e.data?.reason && <p>{e.data.reason}</p>}
    {e.type === "applicant.created" && e.data && <p className="muted">{show("operation", e.data.operation)} · {show("source", e.data.source)}</p>}
    {e.data?.heard && <p className="muted">How they heard about us: {heardLabel(e.data.heard)}</p>}
    {/* AUT-19: a proposal's events name its fields; the confirmed change says who proposed it. */}
    {e.type.startsWith("applicant.criteria_propos") && e.data?.fields && <p className="meta">{e.data.fields.map(k => <span key={k}>{label(k)}</span>)}</p>}
    {e.data?.proposal && <p className="muted">Proposed by {e.data.proposal.source === "hermes" ? "Hermes" : nameOf(e.data.proposal.proposed_by)}, confirmed by {by(e.actor)}</p>}
    {e.data?.after && <dl className="changes">{Object.keys(e.data.after).map(k => <div key={k}><dt>{label(k)}</dt>
      <dd><span className="sr">from </span>{value(k, e.data.before?.[k], nameOf)} <span aria-hidden="true">→</span><span className="sr"> to</span> {value(k, e.data.after[k], nameOf)}</dd></div>)}</dl>}
  </li> : <li key={`v${v.id}`}>
    <p><strong>Viewing</strong> <span className="muted">{when(v.created_at)}</span></p>
    <p className="meta"><span>{v.listing_title || v.listing_ref || "General enquiry / valuation"}</span><span>{fmtDay(v.date, true)} at {v.time}</span><span>{VIEWING_STATUS[v.status]?.[0] ?? v.status}</span>{v.status === "completed" && <span>{OUTCOME[v.outcome] ?? "No answer yet"}</span>}{v.feedback_at && <span>Feedback {fmtDate(v.feedback_at)} · recorded by {by(v.feedback_by)}</span>}<span><a href={v.listing_id ? `#/viewings?listing=${v.listing_id}` : "#/viewings"}>Open viewings</a></span></p>
  </li>)}</ol>;
}

// Spec §4: this buyer's sales and offers, newest first. Offers are answered in Sales; each sale opens its file.
function Offers({ id, data, err, canRecord }) {
  if (err) return <p role="alert" className="err">{err}</p>;
  if (!data) return <p>Loading offers…</p>;
  const open = data.offers.some(o => o.status === "pending" || o.status === "countered");
  return <div className="buyer-offers">
    {canRecord && <p><a className="btn" href={`#/sales?applicant=${id}`}>Record offer</a></p>}
    {data.sales.length > 0 && <section aria-labelledby="h-a-sales"><h2 id="h-a-sales">Sales</h2>
      <div className="table-scroll" role="region" aria-labelledby="h-a-sales" tabIndex={0}><table className="list">
        <thead><tr><th scope="col">Listing</th><th scope="col">Price</th><th scope="col">Status</th><th scope="col">Agreed</th></tr></thead>
        <tbody>{data.sales.map(s => { const [t, tone] = SALE_STATUS[s.status]; return <tr key={s.id}>
          <td><a href={`#/sales/${s.id}`}>{s.listing_title}</a></td>
          <td className="num">{money(s.price)}</td>
          <td><span className={`badge ${tone}`}>{t}</span>{s.fell_through_reason && <span className="muted cell-note">{REASON[s.fell_through_reason]}</span>}</td>
          <td><Received at={s.created_at} /></td>
        </tr>; })}</tbody>
      </table></div></section>}
    <section aria-labelledby="h-a-offers"><h2 id="h-a-offers">Offers</h2>
      {data.offers.length ? <div className="table-scroll" role="region" aria-labelledby="h-a-offers" tabIndex={0}><table className="list">
        <thead><tr><th scope="col">Listing</th><th scope="col">Offer</th><th scope="col">Status</th><th scope="col">Received</th></tr></thead>
        <tbody>{data.offers.map(o => <tr key={o.id}>
          <td><a href={`#/p/${encodeURIComponent(o.listing_id)}`}>{o.listing_title}</a></td>
          <td className="num">{money(o.amount)}{o.counter_amount != null && <span className="muted cell-note">Countered {money(o.counter_amount)}</span>}</td>
          <td><OfferBadge status={o.status} />{o.note && <span className="muted cell-note">{o.note}</span>}</td>
          <td><Received at={o.created_at} /></td>
        </tr>)}</tbody>
      </table></div> : <p className="empty card">No offers yet. Use Record offer when this buyer makes one.</p>}
      {open && <p><a href="#/sales">Answer open offers in Sales</a></p>}
    </section>
  </div>;
}
