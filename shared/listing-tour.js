// One fixed player. Only data, never scripts or markup, are imported from a package.
export const MiB = 1024 ** 2, PART = 16 * MiB;
export const viewer = 'https://www.hamptonestatesjersey.com/viewer/?tour=';
export const tourUrl = (id, revision) => viewer + id + '/' + revision;
export const tourKey = value => /^https:\/\/www\.hamptonestatesjersey\.com\/viewer\/\?tour=([\w-]{1,80}\/[a-f0-9]{32})$/.exec(value)?.[1];
export const photoName = (type, id) => type + '-' + String(id).padStart(3, '0') + '.jpg';
const vector = (v,n=3) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
const positive = n => Number.isInteger(n) && n > 0;

export function validateTour(input) {
  const {rows, modelSize, outlines, stops, start} = input || {};
  if (!Array.isArray(rows) || !rows.length || rows.length > 200) throw Error('Expected 1–200 views in tour.json.');
  if (!positive(modelSize) || modelSize > 512 * MiB) throw Error('The .sog model must be at most 512 MB.');
  const ids = new Set(rows.map(r => r?.id));
  for (const r of rows) {
    if (!positive(r?.id) || r.id > rows.length || ids.size !== rows.length ||
        typeof r.name !== 'string' || !r.name.trim() || r.name.length > 150 ||
        !Number.isInteger(r.level) || r.level < 0 || r.level > 3 ||
        !vector(r.eye) || !vector(r.floorAnchor) || !vector(r.map,2) || !vector(r.matrix,9) ||
        !Number.isFinite(r.yaw) || !Number.isFinite(r.pitch) ||
        !Array.isArray(r.visible) || !r.visible.every(id => ids.has(id)) ||
        !Array.isArray(r.links) || !r.links.every(a => Array.isArray(a) && ids.has(a[0])) ||
        !Object.values(r.waypoints ?? {}).every(path => Array.isArray(path) && path.every(p => vector(p))) ||
        !Object.values(r.targets ?? {}).every(p => vector(p)) ||
        !Object.values(r.ringScales ?? {}).every(Number.isFinite))
      throw Error('Invalid view or connection in tour.json. Check view ' + (r?.id ?? '?') + '.');
  }
  const levels = new Set(rows.map(r=>r.level));
  if (Math.max(...levels) !== levels.size-1) throw Error('Floors must be numbered from zero.');
  const plans = Array.from({length:levels.size}, (_,i) => {
    const plan = outlines?.[i];
    if (Array.isArray(plan) && plan.length === 3 && typeof plan[0] === 'string' &&
        vector(plan[0].split(' ').map(Number),4) && plan[0].split(' ').slice(2).every(n=>+n>0) &&
        plan.slice(1).every(s=>typeof s==='string' && /^[MmLlHhVvCcSsQqTtAaZz0-9., +\-]*$/.test(s))) return plan;
    const points = rows.filter(r=>r.level===i).map(r=>r.map);
    const min = k => Math.min(...points.map(p=>p[k]));
    const span = k => Math.max(...points.map(p=>p[k])) - min(k);
    const side = Math.max(span(0),span(1),1)*1.3;
    return [[0,1].map(k=>min(k)+(span(k)-side)/2).concat(side,side).join(' '),'',''];
  });
  const order = Array.isArray(stops) && stops.length===ids.size && new Set(stops).size===ids.size &&
    stops.every(n=>ids.has(n)) ? stops : [...ids];
  return {rows,modelSize,outlines:plans,stops:order,start:ids.has(start)?start:order[0]};
}

export function assets({rows,modelSize}) {
  const files = new Map([['depth.bin',rows.length*176*88]]);
  for (const {id} of rows) for (const type of ['fotos','views']) files.set(photoName(type,id),null);
  for (let i=0;i*PART<modelSize;i++) files.set('part-'+i,Math.min(PART,modelSize-i*PART));
  return files;
}
