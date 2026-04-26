/**
 * UK Property Checker — backend proxy for the EPC Open Data API
 *
 * Holds the API credentials server-side and forwards searches to:
 *   https://epc.opendatacommunities.org/api/v1/domestic/search
 *
 * Required environment variables:
 *   EPC_EMAIL    — the email registered at epc.opendatacommunities.org
 *   EPC_API_KEY  — the API key shown in the footer of that site when logged in
 *
 * Optional:
 *   PORT         — defaults to 3000
 *   CACHE_TTL_MS — defaults to 24h
 *   RATE_PER_MIN — per-IP request budget per minute (default 30)
 */

import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const {
  EPC_EMAIL,
  EPC_API_KEY,
  PORT = 3000,
  CACHE_TTL_MS = 24 * 60 * 60 * 1000,
  RATE_PER_MIN = 30,
} = process.env;

if (!EPC_EMAIL || !EPC_API_KEY) {
  console.warn(
    "[warn] EPC_EMAIL or EPC_API_KEY is not set. " +
    "The /api/property endpoint will return 503 until both are provided."
  );
}

const EPC_AUTH = EPC_EMAIL && EPC_API_KEY
  ? "Basic " + Buffer.from(`${EPC_EMAIL}:${EPC_API_KEY}`).toString("base64")
  : null;

const app = express();
app.disable("x-powered-by");
app.use(express.static(path.join(__dirname, "..", "public")));

// ---------- Tiny in-memory cache & rate limiter ----------
const cache = new Map(); // key -> { expires, value }
function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expires) { cache.delete(key); return null; }
  return hit.value;
}
function cacheSet(key, value, ttl = Number(CACHE_TTL_MS)) {
  cache.set(key, { expires: Date.now() + ttl, value });
  // simple cap to avoid unbounded growth
  if (cache.size > 1000) cache.delete(cache.keys().next().value);
}

const ipBuckets = new Map(); // ip -> { count, resetAt }
function rateLimit(req, res, next) {
  const ip = req.ip || req.headers["x-forwarded-for"] || "unknown";
  const now = Date.now();
  const bucket = ipBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    ipBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  if (bucket.count >= Number(RATE_PER_MIN)) {
    return res.status(429).json({ error: "rate_limited", message: "Too many requests. Try again in a minute." });
  }
  bucket.count++;
  next();
}

// ---------- Validation ----------
const POSTCODE_RE = /^[A-Z]{1,2}\d{1,2}[A-Z]?\s*\d[A-Z]{2}$/i;

function normalisePostcode(raw) {
  const trimmed = String(raw || "").toUpperCase().replace(/\s+/g, "");
  return trimmed.replace(/^(.*)(\d[A-Z]{2})$/, "$1 $2");
}

// Try to detect whether a search token looks like a house number, name, or both.
function houseMatches(addressLine, query) {
  if (!addressLine) return false;
  const a = addressLine.toLowerCase();
  const q = String(query).toLowerCase().trim();
  if (!q) return true;

  // Pure number — match as a standalone token at the start of the address
  if (/^\d+[a-z]?$/.test(q)) {
    const re = new RegExp(`(^|[^0-9])${q}([^0-9a-z]|$)`, "i");
    return re.test(addressLine);
  }
  // Otherwise substring contains
  return a.includes(q);
}

// ---------- EPC field mapping ----------
function mapRow(r) {
  const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  const str = (v) => (v === null || v === undefined || v === "" ? null : String(v));
  const lmk = str(r["lmk-key"]);

  return {
    lmkKey: lmk,
    address: [r.address1, r.address2, r.address3].filter(Boolean).join(", ") || str(r.address) || "",
    postcode: str(r.postcode),
    propertyType: str(r["property-type"]),
    builtForm: str(r["built-form"]),
    ageBand: str(r["construction-age-band"]),
    floorArea: num(r["total-floor-area"]),
    rooms: num(r["number-habitable-rooms"]),
    epcCurrent: str(r["current-energy-rating"]),
    epcCurrentScore: num(r["current-energy-efficiency"]),
    epcPotential: str(r["potential-energy-rating"]),
    epcPotentialScore: num(r["potential-energy-efficiency"]),
    inspectionDate: str(r["inspection-date"]),
    lodgementDate: str(r["lodgement-date"]),
    tenure: str(r.tenure),
    transactionType: str(r["transaction-type"]),
    mainHeating: str(r["mainheat-description"]),
    mainFuel: str(r["main-fuel"]),
    mainsGas: str(r["mains-gas-flag"]),
    walls: str(r["walls-description"]),
    roof: str(r["roof-description"]),
    floor: str(r["floor-description"]),
    windows: str(r["windows-description"]),
    glazedType: str(r["glazed-type"]),
    hotWater: str(r["hotwater-description"]),
    lighting: str(r["lighting-description"]),
    co2PerYear: num(r["co2-emissions-current"]),
    energyPerYear: num(r["energy-consumption-current"]),
    heatingCostCurrent: num(r["heating-cost-current"]),
    hotWaterCostCurrent: num(r["hot-water-cost-current"]),
    lightingCostCurrent: num(r["lighting-cost-current"]),
    floorLevel: str(r["floor-level"]),
    flatStoreyCount: num(r["flat-storey-count"]),
    extensionCount: num(r["extension-count"]),
    localAuthority: str(r["local-authority-label"]),
    constituency: str(r["constituency-label"]),
    county: str(r.county),
    postTown: str(r.posttown),
    uprn: str(r.uprn),
    certificateUrl: r.postcode
      ? `https://find-energy-certificate.service.gov.uk/find-a-certificate/search-by-postcode?postcode=${encodeURIComponent(String(r.postcode).replace(/\s+/g, "+"))}`
      : "https://find-energy-certificate.service.gov.uk/",
  };
}

// ---------- EPC API call (postcode-level, cached) ----------
async function fetchPostcode(postcode) {
  const cached = cacheGet(postcode);
  if (cached) return cached;

  const url = `https://epc.opendatacommunities.org/api/v1/domestic/search?postcode=${encodeURIComponent(postcode)}&size=200`;
  const res = await fetch(url, {
    headers: {
      "Accept": "application/json",
      "Authorization": EPC_AUTH,
    },
  });

  if (res.status === 401 || res.status === 403) {
    const body = await res.text().catch(() => "");
    const err = new Error("EPC API authentication failed. Check EPC_EMAIL and EPC_API_KEY.");
    err.status = 502;
    err.detail = body.slice(0, 300);
    throw err;
  }
  if (res.status === 404) {
    cacheSet(postcode, []);
    return [];
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const err = new Error(`EPC API returned ${res.status}`);
    err.status = 502;
    err.detail = body.slice(0, 300);
    throw err;
  }

  const data = await res.json();
  const rows = Array.isArray(data?.rows) ? data.rows : [];
  // The latest record per address is most useful — sort by lodgement date desc
  rows.sort((a, b) => String(b["lodgement-date"] || "").localeCompare(String(a["lodgement-date"] || "")));
  const mapped = rows.map(mapRow);
  cacheSet(postcode, mapped);
  return mapped;
}

// ---------- Routes ----------
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, hasCredentials: Boolean(EPC_AUTH) });
});

app.get("/api/property", rateLimit, async (req, res) => {
  if (!EPC_AUTH) {
    return res.status(503).json({
      error: "missing_credentials",
      message: "Server is missing EPC_EMAIL / EPC_API_KEY. Set them as environment variables and restart.",
    });
  }

  const postcodeRaw = String(req.query.postcode || "").trim();
  const house = String(req.query.house || "").trim();

  if (!POSTCODE_RE.test(postcodeRaw)) {
    return res.status(400).json({ error: "bad_postcode", message: "That doesn't look like a valid UK postcode." });
  }
  if (!house) {
    return res.status(400).json({ error: "missing_house", message: "Please provide a house number or name." });
  }

  const postcode = normalisePostcode(postcodeRaw);

  try {
    const all = await fetchPostcode(postcode);

    if (!all.length) {
      return res.status(404).json({ error: "no_postcode_match", message: "No EPC records on file for that postcode." });
    }

    // Find best match by house number/name
    const matches = all.filter(p => houseMatches(p.address, house));
    if (!matches.length) {
      return res.status(404).json({
        error: "no_address_match",
        message: `No record matched "${house}" at ${postcode}. ${all.length} other addresses on this postcode have an EPC.`,
        siblings: all.slice(0, 8).map(p => ({ address: p.address, propertyType: p.propertyType, epcCurrent: p.epcCurrent })),
      });
    }

    // Best match = first (most recent lodgement)
    res.json({ property: matches[0], otherCertificates: matches.slice(1, 4) });
  } catch (err) {
    console.error("EPC lookup failed:", err);
    res.status(err.status || 500).json({
      error: "upstream_error",
      message: err.message || "Failed to contact EPC service.",
    });
  }
});

// SPA fallback — serve index.html for any non-API route
app.get(/^\/(?!api\/).*/, (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

app.listen(Number(PORT), () => {
  console.log(`UK Property Checker listening on http://localhost:${PORT}`);
  console.log(`Credentials configured: ${Boolean(EPC_AUTH)}`);
});
