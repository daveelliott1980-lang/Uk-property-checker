/* UK Property Checker — frontend
 * Talks to /api/property on the same origin. The backend holds the EPC API
 * credentials and proxies the official EPC Open Data API.
 */

// ---------- API call ----------
async function lookupProperty(postcode, house) {
  const url = `/api/property?postcode=${encodeURIComponent(postcode)}&house=${encodeURIComponent(house)}`;
  const res = await fetch(url, { headers: { "Accept": "application/json" } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.message || `Lookup failed (${res.status})`);
    err.code = data?.error;
    err.siblings = data?.siblings;
    throw err;
  }
  return data;
}

// ---------- Rendering helpers ----------
function fmt(n) { return new Intl.NumberFormat("en-GB").format(n); }
function sqftFromSqm(sqm) { return Math.round(sqm * 10.7639); }
function escapeHtml(s) {
  if (s == null) return "";
  return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function formatDate(iso) {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  } catch { return iso; }
}
function titleCase(s) {
  if (!s) return "";
  return String(s).replace(/\b\w/g, c => c.toUpperCase());
}

function renderProperty(payload) {
  const p = payload.property;
  const others = payload.otherCertificates || [];
  const sqft = p.floorArea ? sqftFromSqm(p.floorArea) : null;

  return `
    <article class="result-card">
      <header class="result-head">
        <div class="address">
          <h2>${escapeHtml(titleCase(p.address))}</h2>
          <p>${escapeHtml(p.postcode || "")}${p.tenure ? " · " + escapeHtml(p.tenure) : ""}${p.localAuthority ? " · " + escapeHtml(p.localAuthority) : ""}</p>
        </div>
        ${p.epcCurrent ? `
        <div class="epc-pill" aria-label="Energy performance rating">
          <div>
            <span class="label">EPC rating</span>
            <div class="scores">
              <span class="epc-band" data-band="${escapeHtml(p.epcCurrent)}">${escapeHtml(p.epcCurrent)}</span>
              ${p.epcPotential ? `<span class="arrow" aria-hidden="true">→</span>
              <span class="epc-band small" data-band="${escapeHtml(p.epcPotential)}" title="Potential rating">${escapeHtml(p.epcPotential)}</span>` : ""}
            </div>
          </div>
        </div>` : ""}
      </header>

      <div class="facts">
        ${p.floorArea ? `
        <div class="fact">
          <span class="label">Floor area</span>
          <span class="value">${fmt(p.floorArea)} m²</span>
          <span class="sub">${fmt(sqft)} sq ft</span>
        </div>` : ""}
        ${p.propertyType ? `
        <div class="fact">
          <span class="label">Property type</span>
          <span class="value">${escapeHtml(p.propertyType)}</span>
          <span class="sub">${escapeHtml(p.builtForm || "—")}</span>
        </div>` : ""}
        ${p.ageBand ? `
        <div class="fact">
          <span class="label">Built</span>
          <span class="value">${escapeHtml(p.ageBand)}</span>
          <span class="sub">Age band</span>
        </div>` : ""}
        ${p.rooms != null ? `
        <div class="fact">
          <span class="label">Habitable rooms</span>
          <span class="value">${p.rooms}</span>
          <span class="sub">Per EPC assessment</span>
        </div>` : ""}
        ${p.co2PerYear != null ? `
        <div class="fact">
          <span class="label">CO₂ emissions</span>
          <span class="value">${p.co2PerYear} t</span>
          <span class="sub">Per year</span>
        </div>` : ""}
        ${p.energyPerYear != null ? `
        <div class="fact">
          <span class="label">Energy use</span>
          <span class="value">${fmt(p.energyPerYear)}</span>
          <span class="sub">kWh / m² / year</span>
        </div>` : ""}
      </div>

      ${anyConstruction(p) ? `
        <h3 class="section-title">Construction & systems</h3>
        <div class="construction">
          ${row("Walls", p.walls)}
          ${row("Roof", p.roof)}
          ${row("Floor", p.floor)}
          ${row("Windows", p.windows, p.glazedType ? "Glazing: " + p.glazedType : null)}
          ${row("Main heating", p.mainHeating, p.mainFuel ? "Fuel: " + p.mainFuel : null)}
          ${row("Hot water", p.hotWater)}
          ${row("Lighting", p.lighting)}
        </div>
      ` : ""}

      ${anyCosts(p) ? `
        <h3 class="section-title">Estimated annual energy costs</h3>
        <div class="construction">
          ${costRow("Heating", p.heatingCostCurrent)}
          ${costRow("Hot water", p.hotWaterCostCurrent)}
          ${costRow("Lighting", p.lightingCostCurrent)}
        </div>
      ` : ""}

      <div class="cert-row">
        <a href="${escapeHtml(p.certificateUrl)}" target="_blank" rel="noopener" class="btn-secondary">
          View full EPC certificate
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
            <path d="M7 5h8v8M15 5L5 15" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </a>
        <span style="color:var(--ink-3); font-size:0.88rem;">
          Last inspected ${formatDate(p.inspectionDate)}${p.transactionType ? " · " + escapeHtml(p.transactionType) : ""}
        </span>
      </div>

      ${others.length ? `
        <h3 class="section-title">Earlier certificates for this address</h3>
        <div class="history-list">
          ${others.map(o => `
            <a class="history-item" href="${escapeHtml(o.certificateUrl)}" target="_blank" rel="noopener">
              <span class="epc-band small" data-band="${escapeHtml(o.epcCurrent || "D")}">${escapeHtml(o.epcCurrent || "—")}</span>
              <span class="meta">
                <span class="addr">${escapeHtml(formatDate(o.inspectionDate))}</span>
                <span class="when">${escapeHtml(o.transactionType || "Earlier assessment")} · ${o.floorArea || "—"} m²</span>
              </span>
            </a>
          `).join("")}
        </div>
      ` : ""}
    </article>
  `;
}

function anyConstruction(p) {
  return p.walls || p.roof || p.floor || p.windows || p.mainHeating || p.hotWater || p.lighting;
}
function anyCosts(p) {
  return p.heatingCostCurrent != null || p.hotWaterCostCurrent != null || p.lightingCostCurrent != null;
}

function row(k, v, sub) {
  if (!v) return "";
  return `<div class="construction-row"><div class="k">${escapeHtml(k)}</div><div class="v">${escapeHtml(v)}${sub ? `<small>${escapeHtml(sub)}</small>` : ""}</div></div>`;
}
function costRow(k, gbp) {
  if (gbp == null) return "";
  return `<div class="construction-row"><div class="k">${escapeHtml(k)}</div><div class="v">£${fmt(Math.round(gbp))}<small>per year (estimated)</small></div></div>`;
}

function renderError(err) {
  const msg = err?.message || "Something went wrong.";
  let extra = "";
  if (err?.code === "no_address_match" && Array.isArray(err.siblings) && err.siblings.length) {
    extra = `
      <h3 class="section-title" style="margin-top: 24px;">Other properties at this postcode</h3>
      <div class="construction" style="text-align:left;">
        ${err.siblings.map(s => `
          <div class="construction-row">
            <div class="k">${escapeHtml(s.epcCurrent || "—")}</div>
            <div class="v">${escapeHtml(titleCase(s.address))}<small>${escapeHtml(s.propertyType || "")}</small></div>
          </div>`).join("")}
      </div>`;
  }
  return `<div class="error-card"><h2>No record found</h2><p>${escapeHtml(msg)}</p>${extra}</div>`;
}

function renderLoading() {
  return `<div class="loading"><div class="spinner"></div><span>Looking up property records…</span></div>`;
}

// ---------- History (in-memory) ----------
let HISTORY_STATE = [];
function loadHistory() { return HISTORY_STATE.slice(); }
function saveHistory(items) { HISTORY_STATE = items.slice(); }
function addToHistory(postcode, house, address) {
  const items = loadHistory().filter(it => !(it.postcode === postcode && it.house === house));
  items.unshift({ postcode, house, address, ts: Date.now() });
  saveHistory(items.slice(0, 8));
  renderHistory();
}
function renderHistory() {
  const items = loadHistory();
  const sec = document.getElementById("history");
  const list = document.getElementById("history-list");
  if (!items.length) { sec.hidden = true; return; }
  sec.hidden = false;
  list.innerHTML = items.map(it => `
    <button class="history-item" type="button" data-postcode="${escapeHtml(it.postcode)}" data-house="${escapeHtml(it.house)}">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
        <path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-7H10v7H4a1 1 0 01-1-1v-9z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
      </svg>
      <span class="meta">
        <span class="addr">${escapeHtml(titleCase(it.address))}</span>
        <span class="when">${escapeHtml(it.postcode)} · ${timeAgo(it.ts)}</span>
      </span>
    </button>
  `).join("");
}
function timeAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s/60)}m ago`;
  if (s < 86400) return `${Math.round(s/3600)}h ago`;
  return `${Math.round(s/86400)}d ago`;
}

// ---------- Form handling ----------
const POSTCODE_RE = /^[A-Z]{1,2}\d{1,2}[A-Z]?\s*\d[A-Z]{2}$/i;

function normalisePostcode(s) {
  return s.toUpperCase().replace(/\s+/g, "").replace(/^(.*)(\d[A-Z]{2})$/, "$1 $2");
}

async function handleSubmit(e) {
  e.preventDefault();
  const pcEl = document.getElementById("postcode");
  const hsEl = document.getElementById("house");
  const pcField = pcEl.closest(".field");
  const hsField = hsEl.closest(".field");
  pcField.classList.remove("invalid");
  hsField.classList.remove("invalid");

  const rawPc = pcEl.value.trim();
  const house = hsEl.value.trim();

  if (!POSTCODE_RE.test(rawPc)) {
    pcField.classList.add("invalid", "shake");
    setTimeout(() => pcField.classList.remove("shake"), 500);
    pcEl.focus();
    return;
  }
  if (!house) {
    hsField.classList.add("invalid", "shake");
    setTimeout(() => hsField.classList.remove("shake"), 500);
    hsEl.focus();
    return;
  }

  const postcode = normalisePostcode(rawPc);

  const resultsSec = document.getElementById("results");
  const resultsBox = document.getElementById("result-content");
  resultsSec.hidden = false;
  resultsBox.innerHTML = renderLoading();
  resultsSec.scrollIntoView({ behavior: "smooth", block: "start" });

  try {
    const payload = await lookupProperty(postcode, house);
    resultsBox.innerHTML = renderProperty(payload);
    addToHistory(postcode, house, payload.property.address);
  } catch (err) {
    console.error(err);
    resultsBox.innerHTML = renderError(err);
  }
}

// ---------- Init ----------
document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("lookup-form").addEventListener("submit", handleSubmit);

  // sample chips trigger a search
  document.querySelectorAll(".chip").forEach(chip => {
    chip.addEventListener("click", () => {
      document.getElementById("postcode").value = chip.dataset.postcode;
      document.getElementById("house").value = chip.dataset.house;
      document.getElementById("lookup-form").requestSubmit();
    });
  });

  document.getElementById("history-list").addEventListener("click", e => {
    const btn = e.target.closest(".history-item");
    if (!btn || !btn.dataset.postcode) return;
    document.getElementById("postcode").value = btn.dataset.postcode;
    document.getElementById("house").value = btn.dataset.house;
    document.getElementById("lookup-form").requestSubmit();
  });

  document.getElementById("clear-history").addEventListener("click", () => {
    saveHistory([]);
    renderHistory();
  });

  // uppercase postcode as user types
  document.getElementById("postcode").addEventListener("input", e => {
    const pos = e.target.selectionStart;
    e.target.value = e.target.value.toUpperCase();
    e.target.setSelectionRange(pos, pos);
  });

  renderHistory();
});
