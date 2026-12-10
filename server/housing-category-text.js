// BUS-28: the fixed rule (no AI) that reads a housing category out of an advert's text, to fill the cases that are clear.
// Only explicit labels count: "Residential status: Qualified", "Registered property" (also accommodation, dwelling, unit) and
// "(Qualified)". Every hit is collected: exactly one category gives it with the phrase it stands in; two categories, none,
// or any cue of negation, exclusion or another trade in a hit's sentence or the line before it ("Not suitable for ...",
// "Previously tourism registered accommodation") give null for the whole text, so the doubtful ones stay for a person (or
// Hermes's proposal). A bare word on a line, or "Registered status" alone, is not a label: it is too often an exclusion.
// "qualified electrician", "VAT registered", "registered office" and "registered charity" match no pattern. Pure ESM.
const WORD = '(qualified|registered)';
const PATTERNS = [
  new RegExp(`\\b(?:residential|housing)\\s+(?:status|category)\\s*[:\\-\\u2013\\u2014]\\s*${WORD}\\b`, 'gi'),
  new RegExp(`\\b${WORD}\\s+(?:accommodation|property|dwelling|unit)\\b`, 'gi'),
  new RegExp(`\\(\\s*${WORD}\\s*\\)`, 'gi'),
];
// "Qualified or Registered ...": the advert names both, so it is doubtful whichever label follows.
const BOTH = /\b(?:qualified|registered)\s*(?:\/|,|&|or|and)\s*(?:qualified|registered)\b/gi;
const NEGATED = /(?:^|[^a-z])(?:non|not|un|vat)[\s-]*$/i; // "Non-qualified", "not registered", "VAT registered property"
// What turns a sentence from a label into something else: negation, exclusion, past use, or tourist lodging.
const CUE = /\b(?:not|no|non|never|unsuitable|unavailable|unable|ineligible|unless|unqualified|unregistered|except|excluding|exclude|excluded|previously|formerly|former|tourism|tourist|tourists|hotel|guest ?house|lodging|holiday)\b/i;
const MAX = 200;

export function housingCategoryFromText(text) {
  if (typeof text !== 'string' || !text) return null;
  const hits = [];
  for (const re of PATTERNS) for (const m of text.matchAll(re)) {
    const at = m.index + m[0].toLowerCase().indexOf(m[1].toLowerCase());
    if (!NEGATED.test(text.slice(Math.max(0, at - 8), at))) hits.push({ category: m[1].toLowerCase(), at });
  }
  for (const m of text.matchAll(BOTH)) hits.push({ category: 'qualified', at: m.index }, { category: 'registered', at: m.index });
  if (new Set(hits.map(h => h.category)).size !== 1) return null;
  for (const { at } of hits) {
    const start = text.lastIndexOf('\n', at - 1) + 1, end = text.indexOf('\n', at), stop = end < 0 ? text.length : end;
    let from = at, to = at;
    while (from > start && !'.!?;'.includes(text[from - 1])) from--;
    while (to < stop && !'.!?;'.includes(text[to])) to++;
    const before = start > 0 ? text.slice(text.lastIndexOf('\n', start - 2) + 1, start - 1) : '';
    if (CUE.test(text.slice(from, to)) || CUE.test(before)) return null; // the hit's sentence, or the line before it
  }
  const { category, at } = hits.reduce((a, b) => (b.at < a.at ? b : a));
  const start = text.lastIndexOf('\n', at - 1) + 1, end = text.indexOf('\n', at), line = text.slice(start, end < 0 ? undefined : end);
  const from = Math.max(start, at - 80);
  const phrase = (line.trim().length <= MAX ? line : text.slice(from, Math.min(from + MAX, end < 0 ? text.length : end))).trim();
  return { category, phrase };
}
