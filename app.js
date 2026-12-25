"use strict";
const APP_VERSIE = "1.0";
const CATEGORIEEN = ["Varken", "Gevogelte", "Vis", "Divers", "Rund & kalf"];
const NIVEAUS = ["Beginner", "Intermediate", "Expert"];
const FAV_SLEUTEL = "recepten-favorieten";

let recepten = [];
let favorieten = new Set(JSON.parse(localStorage.getItem(FAV_SLEUTEL) || "[]"));
let filter = { zoek: "", categorie: "Alles", niveau: "Alle niveaus", alleenFav: false, sorteer: "alfabetisch" };
let afgevinkt = {}; // slug -> Set van ingrediënt-indexen (alleen deze sessie)
let wakeLock = null;
let wakeLockAan = false;

const app = document.getElementById("app");

/* ---------- Hulpfuncties ---------- */
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function normaal(s) {
  return String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
function kookMinuten(kooktijd) {
  if (!kooktijd) return null;
  const t = normaal(kooktijd).replace(",", ".");
  let minuten = 0, gevonden = false;
  const uur = t.match(/(\d+(?:\.\d+)?)\s*(?:uur|u\b|h\b)/);
  if (uur) { minuten += parseFloat(uur[1]) * 60; gevonden = true; }
  const min = t.match(/(\d+(?:\.\d+)?)\s*(?:minuten|minuut|min\b)/);
  if (min) { minuten += parseFloat(min[1]); gevonden = true; }
  if (!gevonden) {
    const kaal = t.match(/(\d+(?:\.\d+)?)/);
    if (kaal) { minuten = parseFloat(kaal[1]); gevonden = true; }
  }
  return gevonden ? minuten : null;
}
let toastTimer = null;
function toast(tekst) {
  const el = document.getElementById("toast");
  el.textContent = tekst;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}
function bewaarFavorieten() {
  localStorage.setItem(FAV_SLEUTEL, JSON.stringify([...favorieten]));
}

/* ---------- Iconen (inline SVG) ---------- */
const ICO = {
  zoek: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg>',
  hart: (vol) => `<svg viewBox="0 0 24 24" fill="${vol ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M12 20.7C6.4 16.9 3 13.6 3 9.9 3 7.2 5 5 7.7 5c1.7 0 3.3.9 4.3 2.3C13 5.9 14.6 5 16.3 5 19 5 21 7.2 21 9.9c0 3.7-3.4 7-9 10.8z"/></svg>`,
  dobbel: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.2" cy="8.2" r="1.6" fill="currentColor" stroke="none"/><circle cx="15.8" cy="15.8" r="1.6" fill="currentColor" stroke="none"/><circle cx="15.8" cy="8.2" r="1.6" fill="currentColor" stroke="none"/><circle cx="8.2" cy="15.8" r="1.6" fill="currentColor" stroke="none"/></svg>',
  klok: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>',
  personen: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5"/><path d="M16 5.2a3.5 3.5 0 0 1 0 5.9M18.6 15.4c1.6.7 2.6 2.2 3 4.6"/></svg>',
  deel: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m0 0L8 7m4-4 4 4"/><path d="M5 13v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/></svg>',
  print: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M7 8V3h10v5"/><rect x="3" y="8" width="18" height="8" rx="2"/><path d="M7 13h10v8H7z"/></svg>',
  scherm: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>',
  terug: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m14.5 5-7 7 7 7"/></svg>',
  vink: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 12.5 5 5 10-11"/></svg>',
  cloche: '<svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 17a8 8 0 0 1 16 0"/><path d="M2.5 20.5h19"/><circle cx="12" cy="6.5" r="1.4"/></svg>'
};

/* ---------- Startscherm ---------- */
function alleNiveaus() {
  const aanwezig = [...new Set(recepten.map((r) => r.niveau).filter(Boolean))];
  return aanwezig.sort((a, b) => {
    const ia = NIVEAUS.indexOf(a), ib = NIVEAUS.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return a.localeCompare(b, "nl");
  });
}
function gefilterd() {
  const zoek = normaal(filter.zoek.trim());
  let lijst = recepten.filter((r) => {
    if (filter.categorie !== "Alles" && !r.categorieen.includes(filter.categorie)) return false;
    if (filter.niveau !== "Alle niveaus" && r.niveau !== filter.niveau) return false;
    if (filter.alleenFav && !favorieten.has(r.slug)) return false;
    if (zoek) {
      const hooi = normaal(r.titel + " " + (r.beschrijving || "") + " " + r.categorieen.join(" ") + " " +
        r.ingredienten.map((i) => (typeof i === "string" ? i : i.kop)).join(" "));
      if (!zoek.split(/\s+/).every((w) => hooi.includes(w))) return false;
    }
    return true;
  });
  if (filter.sorteer === "kooktijd") {
    lijst.sort((a, b) => (kookMinuten(a.kooktijd) ?? 1e9) - (kookMinuten(b.kooktijd) ?? 1e9) || a.titel.localeCompare(b.titel, "nl"));
  } else {
    lijst.sort((a, b) => a.titel.localeCompare(b.titel, "nl"));
  }
  return lijst;
}

function kaartHtml(r) {
  const fav = favorieten.has(r.slug);
  const foto = r.foto
    ? `<img class="foto" src="${esc(r.foto)}" alt="" loading="lazy">`
    : `<div class="geen-foto">${ICO.cloche}</div>`;
  const meta = [
    r.kooktijd ? `<span>${ICO.klok}${esc(r.kooktijd)}</span>` : "",
    r.personen ? `<span>${ICO.personen}${esc(r.personen)}</span>` : ""
  ].join("");
  return `<a class="kaart" href="#/recept/${encodeURIComponent(r.slug)}">
    ${foto}
    <button type="button" class="fav-btn${fav ? " actief" : ""}" data-fav="${esc(r.slug)}" aria-label="${fav ? "Verwijder uit favorieten" : "Voeg toe aan favorieten"}">${ICO.hart(fav)}</button>
    <div class="kaart-body">
      ${r.niveau ? `<span class="niveau-badge ${esc(normaal(r.niveau))}">${esc(r.niveau)}</span>` : ""}
      <span class="kaart-titel">${esc(r.titel)}</span>
      <span class="kaart-meta">${meta}</span>
    </div>
  </a>`;
}

function toonStart() {
  stopWakeLock();
  const telling = {};
  CATEGORIEEN.forEach((c) => { telling[c] = recepten.filter((r) => r.categorieen.includes(c)).length; });
  const chips = ["Alles", ...CATEGORIEEN].map((c) => {
    const aantal = c === "Alles" ? recepten.length : telling[c];
    return `<button type="button" class="chip${filter.categorie === c ? " actief" : ""}" data-cat="${esc(c)}">${esc(c)}<span class="aantal">${aantal}</span></button>`;
  }).join("");
  const lijst = gefilterd();

  app.innerHTML = `
    <h1>Recepten</h1>
    <p class="subtitel">${recepten.length} recepten van Lieven</p>
    <div class="zoekrij">
      <div class="zoekveld">${ICO.zoek}<input id="zoek" type="search" placeholder="Zoek op recept of ingrediënt…" value="${esc(filter.zoek)}" autocomplete="off"></div>
      <button type="button" class="verras-btn" id="verras">${ICO.dobbel}Verras me</button>
    </div>
    <div class="chips">
      ${chips}
      <button type="button" class="chip fav-chip${filter.alleenFav ? " actief" : ""}" id="fav-filter">Favorieten<span class="aantal">${favorieten.size}</span></button>
    </div>
    <div class="filterrij">
      <label for="niveau">Niveau</label>
      <select id="niveau">
        ${["Alle niveaus", ...alleNiveaus()].map((n) => `<option${filter.niveau === n ? " selected" : ""}>${n}</option>`).join("")}
      </select>
      <label for="sorteer">Sorteer</label>
      <select id="sorteer">
        <option value="alfabetisch"${filter.sorteer === "alfabetisch" ? " selected" : ""}>Alfabetisch</option>
        <option value="kooktijd"${filter.sorteer === "kooktijd" ? " selected" : ""}>Kooktijd (kort eerst)</option>
      </select>
    </div>
    <p class="resultaat-aantal">${lijst.length} ${lijst.length === 1 ? "recept" : "recepten"}</p>
    ${lijst.length
      ? `<div class="kaarten">${lijst.map(kaartHtml).join("")}</div>`
      : `<p class="leeg">${filter.alleenFav && favorieten.size === 0
          ? "Nog geen favorieten. Tik op het hartje bij een recept om het hier te bewaren."
          : "Geen recepten gevonden. Probeer een andere zoekterm of filter."}</p>`}
  `;

  const zoekInput = document.getElementById("zoek");
  zoekInput.addEventListener("input", () => {
    filter.zoek = zoekInput.value;
    const pos = zoekInput.selectionStart;
    toonStart();
    const nieuw = document.getElementById("zoek");
    nieuw.focus();
    nieuw.setSelectionRange(pos, pos);
  });
  document.getElementById("verras").addEventListener("click", () => {
    const bron = lijst.length ? lijst : recepten;
    const keuze = bron[Math.floor(Math.random() * bron.length)];
    location.hash = "#/recept/" + encodeURIComponent(keuze.slug);
  });
  app.querySelectorAll("[data-cat]").forEach((el) =>
    el.addEventListener("click", () => { filter.categorie = el.dataset.cat; toonStart(); }));
  document.getElementById("fav-filter").addEventListener("click", () => {
    filter.alleenFav = !filter.alleenFav; toonStart();
  });
  document.getElementById("niveau").addEventListener("change", (e) => { filter.niveau = e.target.value; toonStart(); });
  document.getElementById("sorteer").addEventListener("change", (e) => { filter.sorteer = e.target.value; toonStart(); });
  koppelFavKnoppen();
}

function koppelFavKnoppen() {
  app.querySelectorAll("[data-fav]").forEach((el) =>
    el.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      wisselFavoriet(el.dataset.fav);
    }));
}
function wisselFavoriet(slug) {
  if (favorieten.has(slug)) { favorieten.delete(slug); toast("Verwijderd uit favorieten"); }
  else { favorieten.add(slug); toast("Toegevoegd aan favorieten"); }
  bewaarFavorieten();
  route(false);
}

/* ---------- Detail ---------- */
function toonDetail(slug) {
  const r = recepten.find((x) => x.slug === slug);
  if (!r) {
    app.innerHTML = `<a class="terug-btn" href="#/">${ICO.terug}Alle recepten</a><p class="leeg">Dit recept bestaat niet (meer).</p>`;
    return;
  }
  const fav = favorieten.has(r.slug);
  const gedaan = afgevinkt[r.slug] || new Set();
  const ingredientenHtml = r.ingredienten.map((ing, i) => {
    if (typeof ing !== "string") return `<li class="kop">${esc(ing.kop)}</li>`;
    const af = gedaan.has(i);
    return `<li><button type="button" class="ing${af ? " afgevinkt" : ""}" data-ing="${i}" aria-pressed="${af}">
      <span class="vink">${af ? ICO.vink : ""}</span><span class="ing-tekst">${esc(ing)}</span></button></li>`;
  }).join("");
  // Bereiding: genummerde stappen; regels die als subkop/extra herkenbaar zijn
  // (korte regel eindigend op ':' of vetgedrukte kop in de bron) blijven ongenummerd.
  const bereidingHtml = r.bereiding.map((stap) => {
    const extra = stap.length <= 60 && /:$/.test(stap.trim());
    return `<li class="${extra ? "extra" : "stap"}">${esc(stap)}</li>`;
  }).join("");
  const meta = [
    r.niveau ? `<span class="meta-pil">${esc(r.niveau)}</span>` : "",
    r.kooktijd ? `<span class="meta-pil">${ICO.klok}${esc(r.kooktijd)}</span>` : "",
    r.personen ? `<span class="meta-pil">${ICO.personen}${esc(r.personen)}</span>` : "",
    ...r.categorieen.map((c) => `<span class="meta-pil categorie">${esc(c)}</span>`)
  ].join("");

  app.innerHTML = `
  <div class="detail">
    <a class="terug-btn" href="#/">${ICO.terug}Alle recepten</a>
    ${r.foto ? `<img class="detail-foto" src="${esc(r.foto)}" alt="${esc(r.titel)}">` : ""}
    <h1>${esc(r.titel)}</h1>
    ${r.beschrijving ? `<p class="beschrijving">${esc(r.beschrijving)}</p>` : ""}
    <div class="meta-rij">${meta}</div>
    <div class="actie-rij">
      <button type="button" class="actie-btn${fav ? " fav-actief" : ""}" id="detail-fav">
        <span style="display:inline-flex;width:19px;height:19px">${ICO.hart(fav)}</span>${fav ? "Favoriet" : "Bewaar als favoriet"}
      </button>
      <button type="button" class="actie-btn" id="deel">${ICO.deel}Deel</button>
      <button type="button" class="actie-btn" id="print">${ICO.print}Afdrukken</button>
      <button type="button" class="actie-btn${wakeLockAan ? " actief" : ""}" id="wakker">${ICO.scherm}Scherm aan houden</button>
    </div>
    <div class="detail-kolommen">
      <section>
        <h2>Ingrediënten</h2>
        <p class="hint">Tik een ingrediënt aan om het af te vinken.</p>
        <ul class="ingredienten">${ingredientenHtml}</ul>
        ${gedaan.size ? `<button type="button" class="reset-btn" id="reset-ing">Afvinken resetten</button>` : ""}
      </section>
      <section class="bereiding-kolom">
        <h2>Bereiding</h2>
        <ol class="bereiding">${bereidingHtml}</ol>
      </section>
    </div>
  </div>`;

  document.getElementById("detail-fav").addEventListener("click", () => wisselFavoriet(r.slug));
  document.getElementById("deel").addEventListener("click", () => deelRecept(r));
  document.getElementById("print").addEventListener("click", () => window.print());
  document.getElementById("wakker").addEventListener("click", wisselWakeLock);
  app.querySelectorAll("[data-ing]").forEach((el) =>
    el.addEventListener("click", () => {
      const i = Number(el.dataset.ing);
      if (!afgevinkt[r.slug]) afgevinkt[r.slug] = new Set();
      if (afgevinkt[r.slug].has(i)) afgevinkt[r.slug].delete(i); else afgevinkt[r.slug].add(i);
      toonDetail(r.slug);
    }));
  const reset = document.getElementById("reset-ing");
  if (reset) reset.addEventListener("click", () => { afgevinkt[r.slug] = new Set(); toonDetail(r.slug); });
}

async function deelRecept(r) {
  const url = location.origin + location.pathname + "#/recept/" + encodeURIComponent(r.slug);
  const tekst = `${r.titel}${r.kooktijd ? " · " + r.kooktijd : ""}`;
  if (navigator.share) {
    try { await navigator.share({ title: r.titel, text: tekst, url }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  try {
    await navigator.clipboard.writeText(tekst + "\n" + url);
    toast("Link gekopieerd");
  } catch (e) {
    toast("Delen lukt niet op dit toestel");
  }
}

/* ---------- WakeLock ---------- */
async function wisselWakeLock() {
  if (wakeLockAan) { stopWakeLock(); route(false); toast("Scherm mag weer uit"); return; }
  if (!("wakeLock" in navigator)) { toast("Scherm aan houden wordt niet ondersteund op dit toestel"); return; }
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLockAan = true;
    wakeLock.addEventListener("release", () => { wakeLockAan = false; });
    toast("Scherm blijft aan tijdens het koken");
  } catch (e) {
    toast("Scherm aan houden lukt niet");
  }
  route(false);
}
function stopWakeLock() {
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  wakeLockAan = false;
}
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible") {
    controleerVersie();
    if (wakeLockAan && !wakeLock && "wakeLock" in navigator) {
      try { wakeLock = await navigator.wakeLock.request("screen"); } catch (e) { wakeLockAan = false; }
    }
  }
});

/* ---------- Routing ---------- */
let laatsteHash = null;
function route(scrollTop = true) {
  const hash = location.hash || "#/";
  const m = hash.match(/^#\/recept\/(.+)$/);
  if (m) toonDetail(decodeURIComponent(m[1]));
  else toonStart();
  if (scrollTop && hash !== laatsteHash) window.scrollTo(0, 0);
  laatsteHash = hash;
}
window.addEventListener("hashchange", () => route(true));

/* ---------- Versie / update ---------- */
function versieNieuwER(a, b) {
  const pa = String(a).replace(/^v/, "").split(".").map(Number);
  const pb = String(b).replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}
async function controleerVersie() {
  try {
    const antwoord = await fetch("versie.json?cb=" + Date.now(), { cache: "no-store" });
    if (!antwoord.ok) return;
    const data = await antwoord.json();
    if (data.versie && versieNieuwER(data.versie, APP_VERSIE)) {
      document.getElementById("update-banner").hidden = false;
    }
  } catch (e) { /* offline: niets tonen */ }
}
document.getElementById("versie").textContent = "Recepten v" + APP_VERSIE;
document.getElementById("update-btn").addEventListener("click", () => location.reload());
document.getElementById("update-close").addEventListener("click", () => {
  document.getElementById("update-banner").hidden = true;
});

/* ---------- Start ---------- */
async function start() {
  try {
    const antwoord = await fetch("recepten.json", { cache: "no-cache" });
    if (!antwoord.ok) throw new Error(antwoord.status);
    recepten = await antwoord.json();
  } catch (e) {
    app.innerHTML = `<h1>Recepten</h1><p class="leeg">De recepten konden niet geladen worden.<br>Controleer je verbinding en <a href="">probeer opnieuw</a>.</p>`;
    return;
  }
  route(true);
  controleerVersie();
}
start();

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
