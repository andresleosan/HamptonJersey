import {BlobReader, BlobWriter, ZipReader} from '@zip.js/zip.js';
import {MiB, PART, validateTour, assets} from '../../shared/listing-tour.js';

const reader = blob => new ZipReader(new BlobReader(blob), {useWebWorkers:false});
const read = entry => entry.getData(new BlobWriter(), {checkSignature:true});
const literal = (text,re) => {
  try { return JSON.parse(text.match(re)?.[1]); } catch { return undefined; }
};

export async function importTour(files, send, progress) {
  const zip = files.length===1 && /\.zip$/i.test(files[0].name) ? reader(files[0]) : null;
  try {
    const source = new Map();
    const entries = zip ? await zip.getEntries() : files;
    if (entries.length>2000) throw Error('Too many files in this package.');
    for (const e of entries) {
      const name = zip ? e.filename : e.webkitRelativePath || e.name;
      if (e.directory || name.startsWith('__MACOSX/')) continue;
      if (name.startsWith('/') || name.includes('\\') || name.split('/').includes('..') || source.has(name))
        throw Error('Duplicate or invalid file path.');
      source.set(name,e);
    }
    const roots = [...source.keys()].filter(n=>/(^|\/)tour\.json$/.test(n));
    if (roots.length!==1) throw Error('Select one tour containing tour.json.');
    const root=roots[0].slice(0,-9);
    const models=[...source.keys()].filter(n=>n.startsWith(root) && /^[^/]+\.sog$/i.test(n.slice(root.length)));
    if (models.length!==1) throw Error('Expected one .sog model next to tour.json.');
    const model=models[0].slice(root.length);
    const size = name => {
      const e=source.get(root+name);
      return zip ? e?.uncompressedSize : e?.size;
    };
    async function get(name,max) {
      const e=source.get(root+name);
      if (!size(name) || size(name)>max || e.encrypted) throw Error('Missing, encrypted or oversized file: '+name);
      return zip ? read(e) : e;
    }
    const rows=JSON.parse(await (await get('tour.json',MiB)).text());
    // Read JSON literals from legacy exports without evaluating their JavaScript.
    const js=size('tour.js') ? await (await get('tour.js',MiB)).text() : '';
    const info=validateTour({rows,modelSize:size(model),
      outlines:literal(js,/const outlines\s*=\s*(\[.*\])/), stops:literal(js,/const stops\s*=\s*(\[.*\])/),
      start:literal(js,/const start=lookup\.has\(\+id\)\?\+id:(\d+)/)});
    const list=assets(info);
    let total=info.modelSize, done=0;
    for (const [key,exact] of list) {
      if (key.startsWith('part-')) continue;
      const name=key.replace('-','/'), bytes=size(name);
      if (!bytes || bytes>PART || (exact && bytes!==exact)) throw Error('Missing or invalid file: '+name);
      total+=bytes;
    }
    if (total>768*MiB) throw Error('Tour too large (768 MB maximum).');
    progress('Checking model…',0);
    const blob=await get(model,512*MiB);
    const sog=reader(blob);
    try {
      const contents=await sog.getEntries();
      const meta=contents.find(e=>e.filename==='meta.json');
      if (!meta || meta.uncompressedSize>MiB || !contents.some(e=>e.filename==='means_l.webp') ||
          !JSON.parse(await (await read(meta)).text()).count) throw Error('Invalid .sog model.');
    } finally { await sog.close(); }
    const queue=[...list.keys()];
    const worker=async()=>{
      while(queue.length) {
        const key=queue.shift(), offset=Number(key.slice(5))*PART;
        const file=key.startsWith('part-') ? blob.slice(offset,offset+PART) : await get(key.replace('-','/'),PART);
        await send(key,file);
        done+=file.size;
        progress('Uploading '+rows.length+' views and 3D model',Math.floor(100*done/total));
      }
    };
    let error;
    await Promise.all(Array.from({length:3},()=>worker().catch(e=>{queue.length=0;error=e;})));
    if(error) throw error;
    return info;
  } finally { await zip?.close(); }
}
