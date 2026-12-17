// BUS-27: the parish a listing's title or address names, for readers whose cards have no parish of their own: the last of
// Jersey's 12 named as a whole word ("…, St. Lawrence, Jersey"). "St. Saviours hill" is a road and "St Aubin" a village,
// so neither counts; none named stays unknown, never guessed.
export const PARISHES = ['Grouville', 'St Brelade', 'St Clement', 'St Helier', 'St John', 'St Lawrence', 'St Martin', 'St Mary',
  'St Ouen', 'St Peter', 'St Saviour', 'Trinity'];

export function parishInText(text) {
  const t = String(text ?? '').toLowerCase().replace(/\bst\.?\s+|\bsaint\s+/g, 'st ');
  return PARISHES.map(p => [p, Math.max(-1, ...[...t.matchAll(new RegExp(`\\b${p.toLowerCase()}\\b`, 'g'))].map(m => m.index))])
    .filter(([, i]) => i >= 0).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
