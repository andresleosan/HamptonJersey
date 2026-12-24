import lib from "../site/lib.js";
import pages from "../site/pages.js";
import { agencyId } from "./ld.js";

const { amount, liveSummary, jerseyToday } = lib;
const BRAND = "Hampton Estates Jersey";
const COUNTRY = { jersey: "JE", uk: "GB" };

// At most n characters, cut at a word boundary.
function clip(s, n = 160) {
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  return cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : cut.length).replace(/[\s,.;:·-]+$/, "") + "…";
}

// p: the public shape (server/listing.js toPublic). This metadata is part of what staff review when they authorize an exact
// address (server/public-address.js hashes it): changing what it returns voids the authorizations given before.
export function listingMeta(p, siteUrl) {
  const site = siteUrl.replace(/\/+$/, "");
  const lines = liveSummary(p.summary, jerseyToday());
  const text = lines.length ? lines.map(l => l.replace(/^[-•]\s*/, "").replace(/[.;:,]$/, "").replace(/[^!?]$/, "$&.")).join(" ") : p.description.join(" ");
  const canonical = `${site}/p/${p.id}`;
  // The light copy of each photo, at the address the page itself shows: one address per photo for a search engine.
  const web = src => `${site}${src}?web`, photos = p.photos.map(x => web(x.src)), cover = p.photos.findIndex(x => x.src === p.image);
  const { width, height } = p.photos[cover] ?? {}, price = pages.titlePrice(p);
  const address = { addressLocality: p.parish || undefined, addressCountry: COUNTRY[p.region], ...(p.exactAddress ? { streetAddress: p.exactAddress } : {}) };
  const ld = {
    "@context": "https://schema.org", "@type": "RealEstateListing", "@id": `${canonical}#listing`, name: p.title, url: canonical, provider: { "@id": agencyId(site) },
    description: text || undefined, image: photos.length ? photos : undefined,
    contentLocation: Object.values(address).some(Boolean) ? { "@type": "Place", address: { "@type": "PostalAddress", ...address } } : undefined,
    mainEntity: p.use !== "commercial" && (p.beds || p.baths) ? { "@type": "Accommodation", name: p.title,
      accommodationCategory: p.type || undefined, numberOfBedrooms: p.beds || undefined, numberOfBathroomsTotal: p.baths || undefined } : undefined,
    offers: amount(p) != null && !(p.operation === "business" && p.rent != null) ? { "@type": "Offer", price: amount(p), priceCurrency: p.currency,
      ...(p.operation === "rent" && { priceSpecification: { "@type": "UnitPriceSpecification", price: amount(p),
        priceCurrency: p.currency, unitCode: { month: "MON", year: "ANN" }[p.rentPeriod] } }) } : undefined,
  };
  return {
    title: pages.listingTitle(p),
    description: clip(`${pages.headline(p)}${price ? `, ${price}` : ""}. ${text || `${p.title}. ${BRAND}.`}`),
    canonical,
    image: p.image ? web(p.image) : null,
    imageSize: width > 0 && height > 0 ? pages.copySize([width, height], 1600) : undefined,
    imageAlt: cover < 0 ? p.title : pages.photoAlt(p.title, p.photos[cover].alt, cover),
    jsonLd: JSON.stringify(ld).replace(/</g, "\\u003c"),
  };
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Escaped for an attribute; the Function appends it to <head> (HTMLRewriter has no way to build new elements).
export function headTags(m) {
  const meta = (k, v, attr = "property") => `<meta ${attr}="${k}" content="${esc(v)}">`;
  return [
    meta("description", m.description, "name"),
    `<link rel="canonical" href="${esc(m.canonical)}">`,
    meta("og:type", "website"), meta("og:site_name", BRAND), meta("og:title", m.title),
    meta("og:description", m.description), meta("og:url", m.canonical),
    ...(m.image ? [meta("og:image", m.image), ...(m.imageSize ? [meta("og:image:width", m.imageSize[0]), meta("og:image:height", m.imageSize[1])] : []),
      meta("og:image:alt", m.imageAlt)] : []),
    meta("twitter:card", m.image ? "summary_large_image" : "summary", "name"),
    `<script type="application/ld+json">${m.jsonLd}</script>`,
  ].join("\n");
}
