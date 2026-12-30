import {tourKey} from '../shared/listing-tour.js';
import { ECONOMIC_FIELDS, economicValue, checkEconomicTerms } from './listing-economics.js';
import { isValidInteriorArea } from './listing-price-area.js';
import { priceOperation } from "./listing-pricing.js";
import { isPublicMedia } from "./visibility.js";
import { OPTIONS } from "./applicants.js";
import { validWeeklyWindows, realDate } from "./viewings.js";
import { PHYSICAL_FIELDS, physicalValue, normalizeFeatureOverrides } from './listing-physical.js';
import { CONTENT_TAGS, validateListingContent } from './listing-content.js';
import { parseParish } from './listing-features.js';

export const ENUMS = {
  use: ["residential", "commercial"],
  operation: ["sale", "rent", "business"],
  availability: ["for_sale", "under_offer", "sold", "to_let", "lease", "not_stated", "withdrawn", "let_agreed", "let"],
  rent_period: ["month", "year"],
  currency: ["GBP", "EUR"],
  parish: OPTIONS.parishes.map(([p]) => p), // blank = unknown
  // J1 (migrations/0015_jersey_fields.sql): blank = unknown; for restriction, blank = none.
  tenure_type: ["freehold", "flying_freehold", "share_transfer", "leasehold"],
  housing_category: ["qualified", "registered"],
  restriction: ["first_time_buyer", "over_55"],
};
// ADM-04 (spec T1, T3): a listing on the website and still on the market whose last confirmation (confirmed_at) is 3
// months old, 1 for a rental, is To confirm. The months are added to confirmed_at, so its due moment never moves; NULL
// is never due (T10), and the IS NOT NULL keeps the answer 0 or 1. For a query on listings l; bind the ISO time now.
export const ON_MARKET = ["for_sale", "to_let", "lease", "not_stated"];
export const TO_CONFIRM = `l.published = 1 AND l.archived_at IS NULL AND l.availability IN (${ON_MARKET.map(a => `'${a}'`).join(", ")})
  AND l.confirmed_at IS NOT NULL AND strftime('%Y-%m-%dT%H:%M:%fZ', l.confirmed_at, CASE l.operation WHEN 'rent' THEN '+1 month' ELSE '+3 months' END) <= ?`;
const TEXT = { title: 200, property_type: 100, country: 100, location: 200, road_name: 200, tenure: 100,
  price_text: 200, price_per_sqft: 200, rental_deposit: 200, parish_rates: 200, service_charge: 200, utilities_included: 300, summary: 5000, description: 20000, tour_url: 500 };
const INTS = ["bedrooms", "bathrooms"];
const MONEY = ["sale_price", "rent", "premium"];
const REQUIRED = ["title", "use", "operation", "availability"];
// matchable: whether the listing is offered to applicants (B9).
export const EDITABLE = [...Object.keys(ENUMS), ...Object.keys(TEXT), ...INTS, ...MONEY, "available_on", "featured_rank", "specs", "matchable",
  "viewings_enabled", "viewing_hours", ...PHYSICAL_FIELDS, "interior_area_sqft", "feature_overrides"];

// PUB-07 (migration 0061): staff-only compliance, validated only with PUB07_COMPLIANCE_READY=1 and never part of
// EDITABLE, so imports, new listings and internal writers cannot set it. 'unknown' is a stored value, not a blank.
const EVIDENCE = ["unknown", "provided", "verified", "not_applicable"];
export const COMPLIANCE = { occupancy: ["unknown", "vacant", "tenanted"], rental_licence: EVIDENCE, energy_certificate: EVIDENCE };
export const COMPLIANCE_FIELDS = ["occupancy", ...["rental_licence", "energy_certificate"].flatMap(k => [k, `${k}_ref`, `${k}_valid_until`])];

const blank = v => v === null || v === undefined || (typeof v === "string" && v.trim() === "");
const bad = msg => { throw new Error(msg); };

function checkSpecs(v) {
  if (!Array.isArray(v) || v.length > 60) bad("At most 60 rows");
  return v.map(s => {
    const [group, label, value] = ["group", "label", "value"].map(k => (typeof s?.[k] === "string" ? s[k].trim() : ""));
    if (!label || !value) bad("Each row needs a label and a value");
    if (group.length > 60 || label.length > 100 || value.length > 300) bad("Row too long");
    return { group, label, value };
  });
}

function check(k, v) {
  if (ECONOMIC_FIELDS.includes(k)) return economicValue(k, v);
  if (k === 'feature_overrides') return JSON.stringify(normalizeFeatureOverrides(v));
  if (PHYSICAL_FIELDS.includes(k)) {
    const value = physicalValue(k, v);
    return ['heating_types', 'amenities'].includes(k) && value !== null ? JSON.stringify(value) : value;
  }
  if (k === 'interior_area_sqft') {
    if (blank(v)) return null;
    if (typeof v !== 'number' || !isValidInteriorArea(v))
      bad('Enter an area above 0 with up to 2 decimal places, or leave blank');
    return v;
  }
  if (k === "matchable" || k === "viewings_enabled") return v === 0 || v === 1 ? v : bad("0 or 1");
  if (k === "viewing_hours") {
    if (v === null) return null;
    if (!validWeeklyWindows(v)) bad("Choose 1 to 21 valid, non-overlapping times with an end after the start, or use general hours");
    return JSON.stringify(v.map(({ day, start, end }) => ({ day, start, end })));
  }
  if (k in COMPLIANCE) return blank(v) ? "unknown" : COMPLIANCE[k].includes(v) ? v : bad(`Invalid value (${COMPLIANCE[k].join(", ")})`);
  if (blank(v)) return REQUIRED.includes(k) ? bad("Required") : k === "specs" ? "[]" : null;
  if (k === "available_on" || k.endsWith("_valid_until")) return realDate(v) && v.slice(0, 4) !== "0000" ? v : bad("Enter a valid date as YYYY-MM-DD");
  if (k in ENUMS) return ENUMS[k].includes(v) ? v : bad(`Invalid value (${ENUMS[k].join(", ")})`);
  if (k in TEXT || k.endsWith("_ref")) {
    if (typeof v !== "string") bad("Must be text");
    const s = v.trim(), max = TEXT[k] ?? 100;
    if (s.length > max) bad(`At most ${max} characters`);
    if (k === "tour_url" && !/^https:\/\/\S+$/i.test(s)) bad("Must start with https://");
    return s;
  }
  if (k === "featured_rank") return Number.isInteger(v) && v >= 1 && v <= 99 ? v : bad("Whole number from 1 to 99, or blank");
  if (INTS.includes(k)) return Number.isInteger(v) && v >= 0 && v <= 100 ? v : bad("Whole number from 0 to 100");
  if (MONEY.includes(k)) {
    return typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1e10 ? v
      : bad("Amount above 0, or leave blank if unknown");
  }
  return JSON.stringify(checkSpecs(v)); // specs
}

// Whitelist validation: unknown or locked keys (id, published, archived_at…) are ignored.
export function validateListing(input, { partial = false, structuredEconomics = false, compliance = false } = {}) {
  const src = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const value = {}, errors = {};
  for (const k of [...EDITABLE, ...(structuredEconomics ? ECONOMIC_FIELDS : []), ...(compliance ? COMPLIANCE_FIELDS : [])]) {
    if (!(k in src)) { if (!partial && REQUIRED.includes(k)) errors[k] = "Required"; continue; }
    try { value[k] = check(k, src[k]); } catch (e) { errors[k] = e.message; }
  }
  return Object.keys(errors).length ? { errors } : { value };
}

// Cross-field rules, checked on the full row (create, or stored row merged with an update).
export function checkPrice(row) {
  const errors = {};
  if (["sale_price", "rent", "premium"].some(k => row[k] != null) && !row.currency) errors.currency = "Choose the price currency";
  if (row.rent != null && !row.rent_period) errors.rent_period = "Say whether the rent is per month or per year";
  Object.assign(errors, checkEconomicTerms(row));
  return errors;
}

// PUB-07: a status follows its evidence. Without a reference it stays unknown; verified also needs the expiry date.
export function checkCompliance(row) {
  const errors = {};
  for (const k of ["rental_licence", "energy_certificate"]) {
    const held = ["provided", "verified"].includes(row[k]), ref = `${k}_ref`, until = `${k}_valid_until`;
    if (held && !row[ref]) errors[ref] = "Enter the reference of the document, or choose Unknown";
    if (row[k] === "verified" && !row[until]) errors[until] = "Enter the expiry date to mark it as verified";
    if (!held && row[ref]) errors[ref] = "Clear the reference, or choose Provided or Verified";
    if (!held && row[until]) errors[until] = "Clear the date, or choose Provided or Verified";
  }
  return errors;
}

export const regionOf = country => (country === "Jersey" ? "jersey" : country === "United Kingdom" ? "uk" : "international");
export const idPrefix = (use, country) =>
  regionOf(country) === "international" ? "HE-I" : use === "commercial" ? "HE-C" : "HE-R";
export function nextId(ids, prefix) {
  const n = ids.filter(id => id.startsWith(prefix)).map(id => parseInt(id.slice(prefix.length), 10)).filter(Number.isFinite);
  return prefix + String(Math.max(0, ...n) + 1).padStart(3, "0");
}

const STATUS = { for_sale: "For Sale", under_offer: "Under Offer", sold: "Sold", to_let: "To Let", lease: "Lease",
  not_stated: "Enquire", withdrawn: "Withdrawn", let_agreed: "Let agreed", let: "Let" };
const lines = s => (s || "").split("\n").map(x => x.trim()).filter(Boolean);
const src = (m, thumb) => `/media/${m.id}${thumb ? "?thumb" : ""}`;
const alt = (m, fallback) => (m.label || "").replace(/\.(png|jpe?g|webp)$/i, "").trim() || fallback;

// Public shape read by site/index.html. Media must be ordered by position.
export function toPublic(l, media) {
  const pub = media.filter(m => isPublicMedia(m, l));
  const photos = pub.filter(m => m.kind === "photo");
  const cover = photos.find(m => m.id === l.cover_media_id) || photos[0];
  const aerial = pub.find(m => m.kind === "aerial");
  const content = l._pub08_content ? validateListingContent(l._pub08_content).value : null;
  const financial = [["Price per sq ft", l.price_per_sqft], ["Rental deposit", l.rental_deposit],
    ["Parish rates", l.parish_rates], ["Service charge", l.service_charge], ["Utilities included", l.utilities_included],
    ["Available from", l.available_on],
    ...(l.operation === "business" && l.rent != null && ["month", "year"].includes(l.rent_period) ? [["Rent", `${l.currency === "GBP" ? "£" : l.currency === "EUR" ? "€" : ""}${l.rent.toLocaleString("en-GB")} ${l.rent_period === "month" ? "per month" : "per year"}`]] : [])]
    .filter(([, value]) => value).map(([label, value]) => ({ group: "Financial details", label, value }));
  return {
    id: l.id, title: l.title, status: STATUS[l.availability], region: regionOf(l.country),
    viewingsEnabled: l.viewings_enabled === 1,
    place: l.location || l.country || "", parish: l.country === "Jersey" ? l.parish ?? parseParish(l.location) : null, type: l.property_type, use: l.use, operation: l.operation,
    currency: l.currency, salePrice: priceOperation(l) === "sale" ? l.sale_price : null, rent: (priceOperation(l) === "rent" || l.operation === "business") ? l.rent : null, rentPeriod: (priceOperation(l) === "rent" || l.operation === "business") ? l.rent_period : null,
    priceText: l.price_text, beds: l.bedrooms, baths: l.bathrooms, tenure: l.tenure,
    tenureType: l.tenure_type ?? null, housingCategory: l.housing_category ?? null, restriction: l.restriction ?? null,
    summary: lines(l.summary), description: lines(l.description),
    image: cover ? src(cover) : null, thumb: cover ? src(cover, true) : null,
    photos: photos.map(m => ({ src: src(m), thumb: src(m, true), alt: alt(m, l.title) })),
    floorplans: pub.filter(m => m.kind === "floorplan").map(m => ({ src: src(m), alt: alt(m, "Floor plan") })),
    aerial: aerial ? { src: src(aerial), alt: alt(aerial, "Aerial view") } : null,
    tourUrl: tourKey(l.tour_url) && (!ON_MARKET.includes(l.availability) || tourKey(l.tour_url).split('/')[0] !== l.id) ? null : l.tour_url, ...(content?.tags?.length ? {tags:content.tags.map(tag=>CONTENT_TAGS[tag])} : {}),
    ...(content?.video_url ? {videoUrl:content.video_url} : {}),
    specs: [...JSON.parse(l.specs || "[]"), ...financial], featured: l.featured_rank ?? null, publishedAt: l.published_at ?? null,
    // §5.9: the website shows interest from 2 people, so 0 and 1 are never sent (P6).
    interest: l.active_interest >= 2 ? l.active_interest : null,
    ...(typeof l.public_address_snapshot === "string" && l.public_address_snapshot
      ? { exactAddress: l.public_address_snapshot } : {}),
  };
}
