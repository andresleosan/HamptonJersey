import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const sourceReferences = `
SELECT 'research' AS source, property_id AS listing_id, url, source_id AS ref
FROM research_sources WHERE url IS NOT NULL
UNION ALL
SELECT 'market', link.listing_id,
  COALESCE(json_extract(observation.normalized_json, '$.url'), json_extract(observation.normalized_json, '$.listing_url')),
  NULL
FROM listing_market_links link
JOIN market_observations observation ON observation.id = link.evidence_observation_id
WHERE link.action = 'link' AND NOT EXISTS (
  SELECT 1 FROM listing_market_links undo WHERE undo.undoes = link.id
)
UNION ALL
SELECT 'media', listing_id, source_url, id FROM media WHERE source_url LIKE 'http%'
UNION ALL
SELECT 'capture', capture.listing_id, assets.source_url, assets.media_id
FROM property_captures capture
JOIN property_capture_assets assets ON assets.capture_id = capture.id
WHERE assets.source_url LIKE 'http%'`;
const referencePartition = "coalesce(substr(listing_id, -1, 1), '') IN ('0', '1', '2', '3', '4')";

const query = `
SELECT count(*) AS total, sum(archived_at IS NOT NULL) AS archived,
  sum(archived_at IS NULL AND published = 0) AS drafts,
  sum(archived_at IS NULL AND published = 1) AS published, max(updated_at) AS version
FROM listings;

SELECT l.id, l.title, l.use, l.operation, l.availability, l.archived_at, l.published,
  l.property_type, l.sale_price, l.rent, l.bedrooms, l.bathrooms, l.parish, l.location,
  l.road_name, d.building_name_or_number, d.postcode, l.interior_area_sqft, l.floor_level,
  (SELECT group_concat(json_extract(x.value, '$.value'), ' | ')
   FROM json_each(CASE WHEN json_valid(l.specs) THEN l.specs ELSE '[]' END) x
   WHERE lower(json_extract(x.value, '$.label')) IN (
     'agency reference', 'source reference', 'listing reference', 'advertised reference'
   )) AS agency_reference
FROM listings l LEFT JOIN listing_details d ON d.listing_id = l.id ORDER BY l.id;

SELECT kind, identity, listing_id FROM listing_csv_import_keys ORDER BY kind, identity;
WITH source_refs AS (${sourceReferences}) SELECT * FROM source_refs WHERE ${referencePartition};
WITH source_refs AS (${sourceReferences}) SELECT * FROM source_refs WHERE NOT (${referencePartition});
WITH source_refs AS (${sourceReferences}) SELECT count(*) AS expected FROM source_refs;

SELECT id AS listing_id, 'description' AS source, description AS value FROM listings WHERE description LIKE '%http%'
UNION ALL
SELECT note.listing_id, 'note', note.body FROM property_notes note
WHERE note.body LIKE '%http%' AND NOT EXISTS (
  SELECT 1 FROM property_notes newer WHERE newer.replaces = note.id
);

SELECT id FROM deleted_listings ORDER BY id;
`;

function readListings(outputPath) {
  const repo = realpathSync(fileURLToPath(new URL('../../../../', import.meta.url)));
  const out = join(realpathSync(dirname(resolve(outputPath))), basename(outputPath));
  const fromRepo = relative(repo, out);
  if (!isAbsolute(fromRepo) && fromRepo !== '..' && !fromRepo.startsWith('..' + sep)) {
    throw new Error('Usa una ruta privada de salida fuera del repositorio.');
  }
  if (existsSync(out)) throw new Error('Usa un nombre nuevo para conservar las lecturas anteriores.');
  const wrangler = join(repo, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  if (!existsSync(wrangler)) throw new Error('Instala las dependencias del repositorio con npm ci.');

  const raw = execFileSync(process.execPath, [
    wrangler, 'd1', 'execute', 'hampton', '--remote', '--json', '--command', query,
  ], {
    cwd: repo,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 150_000,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const result = JSON.parse(raw);
  if (!Array.isArray(result) || result.length !== 8 || result.some(row =>
    !row.success || !Array.isArray(row.results) || !row.meta || row.meta.changed_db || row.meta.changes
  )) throw new Error('Listings no devolvió una lectura completa y sin cambios.');

  const [inventoryResult, listingResult, claimsResult, refsA, refsB, refCount, urlsResult, deletedResult] = result;
  const [inventory] = inventoryResult.results;
  const listings = listingResult.results;
  const references = [...refsA.results, ...refsB.results];
  if (inventory?.total !== listings.length ||
      new Set(listings.map(row => row.id)).size !== listings.length ||
      references.length !== refCount.results[0]?.expected) {
    throw new Error('Los recuentos de la lectura de Listings no coinciden.');
  }

  const textUrls = urlsResult.results.flatMap(({ listing_id, source, value }) =>
    (value.match(/https?:\/\/[^\s"<>]+/gi) ?? []).map(url => ({
      listing_id, source, url: url.replace(/[.,)\]}:;]+$/, ''),
    }))
  );
  const snapshot = {
    checked_at_utc: new Date().toISOString(),
    inventory,
    listings,
    claims: claimsResult.results,
    references,
    text_urls: textUrls,
    deleted: deletedResult.results,
    read_metadata: result.map(row => row.meta),
  };
  writeFileSync(out, JSON.stringify(snapshot) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ inventory, references: references.length, no_writes: true }));
}

try {
  if (process.argv.length !== 3) throw new Error('Indica una ruta privada nueva para el JSON de Listings.');
  readListings(process.argv[2]);
} catch (error) {
  console.error(error.status ? 'Falló la lectura D1. Comprueba la conexión y la autorización de Wrangler.' : error.message);
  process.exitCode = 1;
}
