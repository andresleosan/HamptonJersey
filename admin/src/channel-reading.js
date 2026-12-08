// BUS-26: how the Channels page names, words and filters each channel of GET /admin/market/channels.

// The directory names an agency src-<its name in lower case, words joined by hyphens>; its channels by the site
// reviewed for them or, before any is, by their id (as the market inventory does).
export const agencyName = ref => ref.replace(/^src-/, "").split("-").filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(" ");
export const channelName = c => c.hosts.length ? c.hosts[0] + (c.paths.includes("/") ? "" : c.paths[0] ?? "") : `Channel ${c.channel_id}`;

const count = n => `${n} ${n === 1 ? "listing" : "listings"}`;
// The sweep's failed attempts (migration 0095), in words.
const FAILED = { access_denied: "the site refused access or asked to sign in", unavailable: "the site did not answer",
  invalid_response: "its page could not be read", rate_limited: "the site asked to wait" };
// The last failure, while it is newer than the channel's last full read and the channel is still read by itself.
export const failure = c => (c.method === "http" && c.last_attempt?.at > (c.last_full_pass_at ?? "") && FAILED[c.last_attempt.outcome]) || null;

// What a channel has given, in the market inventory's words (reading() in MarketInventory.jsx, there for one batch,
// here for the channel's whole history). A channel that was not read says so: it is never shown as empty. sub: a
// sub-page of a site that the agency's main channel reads whole, so its own full read holds no listings.
export const reading = c => c.listings ? `Fully read, ${count(c.listings)}`
  : c.last_full_pass_at ? (c.sub ? "Covered by the agency's main channel" : "Fully read, no listings found")
  : c.recorded ? `${count(c.recorded)} recorded, not a full pass`
  : c.status === "denied" ? "Not permitted, not read"
  : c.status === "paused" ? "Paused, not read"
  : c.method === "manual" ? "Waiting for a manual upload, not read"
  : c.method === "http" ? "Waiting for its reader, not read"
  : "Waiting for access review, not read";

// The reading states of the filter. Each channel is in the one its sentence says; "failed", the note under it, comes
// on top: a channel read in full whose last attempt failed is found by both.
export const STATES = [["read", "Fully read"], ["failed", "Last attempt failed"], ["covered", "Covered by the main channel"],
  ["recorded", "Listings recorded, not a full pass"], ["reader", "Waiting for its reader"], ["manual", "Waiting for a manual upload"],
  ["review", "Waiting for access review"], ["closed", "Not permitted or paused"]];
export const stateOf = c => c.listings ? "read" : c.last_full_pass_at ? (c.sub ? "covered" : "read")
  : c.recorded ? "recorded" : c.status === "denied" || c.status === "paused" ? "closed"
  : c.method === "manual" ? "manual" : c.method === "http" ? "reader" : "review";
export const inState = (c, key) => key === "failed" ? !!failure(c) : stateOf(c) === key;

// The agencies to list, each with its name: those whose name, reference or a channel's site or id holds the text, with
// their channels in the chosen state. The agencies read last come first, then by name.
export function agenciesShown(agencies, q = "", state = "") {
  const text = q.trim().toLowerCase(), last = a => a.channels.reduce((at, c) => c.last_full_pass_at > at ? c.last_full_pass_at : at, "");
  return agencies.map(a => ({ ...a, name: agencyName(a.source_ref) }))
    .filter(a => [a.name, a.source_ref, ...a.channels.flatMap(c => [channelName(c), c.channel_id])].some(v => v.toLowerCase().includes(text)))
    .map(a => state ? { ...a, channels: a.channels.filter(c => inState(c, state)) } : a)
    .filter(a => a.channels.length)
    .sort((a, b) => last(b).localeCompare(last(a)) || a.name.localeCompare(b.name));
}
