// Column names are fixed here. Do not interpret research URLs, blank keys or staff documents as photos.
const trimmed = column => `trim(${column}, ' ' || char(9,10,11,12,13,160))`;
const keySql = column => `(${column} <> '' AND ${column} = ${trimmed(column)}
  AND instr(${column}, ':') = 0 AND ${column} NOT LIKE '//%' AND ${column} NOT LIKE 'private-docs/%')`;
export const photoSql = alias => `${alias}.kind = 'photo' AND ${keySql(alias + '.r2_key')}
  AND coalesce(${trimmed(alias + '.thumb_key')}, '') NOT LIKE 'private-docs/%'`;
export const photoPairSql = alias => `${photoSql(alias)} AND ${keySql(alias + '.thumb_key')}
  AND ${alias}.r2_key <> ${alias}.thumb_key`;
