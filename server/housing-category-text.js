// BUS-28: the fixed rule (no AI) that reads a housing category out of an advert's text, to fill the cases that are clear.
// Only explicit labels count: "Residential status: Qualified", "Registered property", "(Qualified)", or a line that is just
// the word. Every hit is collected: exactly one category gives it with the phrase it stands in; two categories, none, or a
// negation in front ("Non-qualified accommodation") give null, so the doubtful ones stay for a person (or Hermes's proposal).
// "qualified electrician", "VAT registered", "registered office" and "registered charity" match no pattern. Pure ESM.
const WORD = '(qualified|registered)';
const PATTERNS = [
  new RegExp(`\\b(?:residential|housing)\\s+(?:status|category)\\s*[:\\-\\u2013\\u2014]\\s*${WORD}\\b`, 'gi'),
  new RegExp(`\\b${WORD}\\s+(?:accommodation|property|dwelling|unit|status)\\b`, 'gi'),
  new RegExp(`\\(\\s*${WORD}\\s*\\)`, 'gi'),
  new RegExp(`^[ \\t\\-*\\u2022]*${WORD}[ \\t.]*$`, 'gim'),
];
// "Qualified or Registered ...": the advert names both, so it is doubtful whichever label follows.
const BOTH = /\b(?:qualified|registered)\s*(?:\/|,|&|or|and)\s*(?:qualified|registered)\b/gi;
const NEGATED = /(?:^|[^a-z])(?:non|not|un|vat)[\s-]*$/i; // "Non-qualified", "not registered", "VAT registered property"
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
  const { category, at } = hits.reduce((a, b) => (b.at < a.at ? b : a));
  const start = text.lastIndexOf('\n', at - 1) + 1, end = text.indexOf('\n', at), line = text.slice(start, end < 0 ? undefined : end);
  const from = Math.max(start, at - 80);
  const phrase = (line.trim().length <= MAX ? line : text.slice(from, Math.min(from + MAX, end < 0 ? text.length : end))).trim();
  return { category, phrase };
}
