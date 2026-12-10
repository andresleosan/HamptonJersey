// BUS-28: the fixed rule (no AI) that reads a housing category out of an advert's text, to fill the cases that are clear.
// Only explicit labels count: "Residential status: Qualified", "Qualified property" (also accommodation, dwelling, unit) and
// "(Qualified)". Registered, the label that widens who is offered the home, only as "Residential status: Registered" or
// "(Registered)" after a property noun: "registered property" in free text is too often something else ("a registered
// property owner"). Every hit is collected: exactly one category gives it with the phrase it stands in; two categories,
// none, or any cue of negation, exclusion or another trade in a hit's sentence or the line before it ("Not suitable for
// ...", "Previously tourism registered accommodation") give null for the whole text, so the doubtful ones stay for a
// person (or Hermes's proposal). A bare word on a line, or "Registered status" alone, is not a label: it is too often an
// exclusion. "qualified electrician", "VAT registered", "registered office" and "registered charity" match no pattern.
// Pure ESM.
const WORD = '(qualified|registered)';
const PATTERNS = [
  new RegExp(`\\b(?:residential|housing)\\s+(?:status|category)\\s*[:\\-\\u2013\\u2014]\\s*${WORD}\\b`, 'gi'),
  /\b(qualified)\s+(?:accommodation|property|dwelling|unit)\b/gi,
];
// "(Qualified)" alone says too little ("engineer (qualified)"): it counts only after a property noun on its line.
const PAREN = new RegExp(`\\(\\s*${WORD}\\s*\\)`, 'gi');
const NOUN = /\b(?:flat|apartment|house|cottage|bungalow|maisonette|studio|penthouse|duplex|property|home|unit|dwelling|accommodation|bed|bedroom|bedroomed)s?\b/i;
// The app's own lines in a listing's text (server/listing-csv-batch.js): an agency's name is no label.
const TEMPLATE = /^(?:Internal market reference\.|Original listing[: \t]|Source[: \t]).*$/gmi;
// Anywhere the word stands, whether a hit or not: a cue in the 6 words before it or 3 after it vetoes the whole text.
const ANY = /\b(?:qualified|registered)\b/gi;
const BEFORE = /\b(?:not|no|non|never|unsuitable|ineligible|except|excluding|exclude|previously|formerly|former|rent safe|visit jersey|tourism|tourist|hotel|guest ?house|lodging|holiday|advertised by|marketed by|courtesy of)\b/i;
const AFTER = /\b(?:not|cannot|can't|unable|unavailable|excluded|unsuitable|ineligible|lettings|ltd|limited|estates|agents|agency|management)\b/i; // also an agency's name
// A text that says Entitled or Licensed "only" (or "only to Entitled ...") contradicts a Registered label.
const ONLY = /\b(?:entitled|licensed)\b[^.\n]{0,40}\bonly\b|\bonly\b[^.\n]{0,20}\b(?:entitled|licensed)\b/i;
// "Qualified or Registered ...": the advert names both, so it is doubtful whichever label follows.
const BOTH = /\b(?:qualified|registered)\s*(?:\/|,|&|or|and)\s*(?:qualified|registered)\b/gi;
const NEGATED = /(?:^|[^a-z])(?:non|not|un|vat)[\s-]*$/i; // "Non-qualified", "not registered", "VAT registered property"
// What turns a sentence from a label into something else: negation, exclusion, past use, or tourist lodging.
const CUE = /\b(?:not|no|non|never|unsuitable|unavailable|unable|ineligible|unless|unqualified|unregistered|except|excluding|exclude|excluded|previously|formerly|former|tourism|tourist|tourists|hotel|guest ?house|lodging|holiday)\b/i;
const MAX = 200;

export function housingCategoryFromText(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  const text = raw.replace(TEMPLATE, '');
  for (const m of text.matchAll(ANY)) {
    const start = text.lastIndexOf('\n', m.index - 1) + 1, end = text.indexOf('\n', m.index), stop = end < 0 ? text.length : end;
    const before = (text.slice(start, m.index).match(/[A-Za-z']+/g) ?? []).slice(-6).join(' ');
    const after = (text.slice(m.index + m[0].length, stop).match(/[A-Za-z']+/g) ?? []).slice(0, 3).join(' ');
    if (BEFORE.test(before) || AFTER.test(after)) return null;
  }
  if (/\bqualified\b/i.test(text) && /\bregistered\b/i.test(text)) return null;
  const hits = [];
  for (const m of text.matchAll(PAREN)) {
    const start = text.lastIndexOf('\n', m.index - 1) + 1;
    if (NOUN.test(text.slice(start, m.index)) && !NEGATED.test(text.slice(Math.max(0, m.index - 8), m.index)))
      hits.push({ category: m[1].toLowerCase(), at: m.index + 1, to: m.index + m[0].length });
  }
  for (const re of PATTERNS) for (const m of text.matchAll(re)) {
    const at = m.index + m[0].toLowerCase().indexOf(m[1].toLowerCase());
    if (!NEGATED.test(text.slice(Math.max(0, at - 8), at))) hits.push({ category: m[1].toLowerCase(), at, to: m.index + m[0].length });
  }
  for (const m of text.matchAll(BOTH)) hits.push({ category: 'qualified', at: m.index, to: m.index }, { category: 'registered', at: m.index, to: m.index });
  if (new Set(hits.map(h => h.category)).size !== 1) return null;
  if (hits[0].category === 'registered' && ONLY.test(text)) return null;
  for (const { at, to: hitEnd } of hits) {
    const start = text.lastIndexOf('\n', at - 1) + 1, end = text.indexOf('\n', at), stop = end < 0 ? text.length : end;
    let from = at, to = at;
    while (from > start && !'.!?;'.includes(text[from - 1])) from--;
    while (to < hitEnd && to < stop && !'.!?;'.includes(text[to])) to++; // up to the hit: what follows it is the 3-word check above
    const before = start > 0 ? text.slice(text.lastIndexOf('\n', start - 2) + 1, start - 1) : '';
    if (CUE.test(text.slice(from, to)) || CUE.test(before)) return null; // the hit's sentence, or the line before it
  }
  const { category, at } = hits.reduce((a, b) => (b.at < a.at ? b : a));
  const start = text.lastIndexOf('\n', at - 1) + 1, end = text.indexOf('\n', at), line = text.slice(start, end < 0 ? undefined : end);
  const from = Math.max(start, at - 80);
  const phrase = (line.trim().length <= MAX ? line : text.slice(from, Math.min(from + MAX, end < 0 ? text.length : end))).trim();
  return { category, phrase };
}
