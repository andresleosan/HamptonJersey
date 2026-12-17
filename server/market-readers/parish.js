// BUS-27: the parish a listing's title names, for readers whose cards have no parish of their own: only when it is the
// title's own last part ("…, St. Lawrence" or "…, St Martin, Jersey"). A road or a village named after one ("La Grande
// Route de St Martin", "St. Saviours hill", "St Aubin") is not the parish; none named stays unknown, never guessed.
export const PARISHES = ['Grouville', 'St Brelade', 'St Clement', 'St Helier', 'St John', 'St Lawrence', 'St Martin', 'St Mary',
  'St Ouen', 'St Peter', 'St Saviour', 'Trinity'];
const key = s => s.toLowerCase().replace(/\bsaint\s+|\bst\.?\s+/g, 'st ').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();

export function parishInText(text) {
  const parts = String(text ?? '').split(',').map(s => s.trim().toLowerCase()).filter(s => s && !/^(jersey|channel islands|je\d)/.test(s)).map(key);
  return PARISHES.find(p => key(p) === parts.at(-1)) ?? null;
}
