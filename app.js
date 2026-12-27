"use strict";
const APP_VERSIE = "1.3.2";
const CATEGORIEEN = ["Varken", "Gevogelte", "Vis", "Divers", "Rund & kalf"];
const NIVEAUS = ["Beginner", "Intermediate", "Expert"];
const FAV_SLEUTEL = "recepten-favorieten";
const DATUM_SLEUTEL = "recepten-datums";
const OPM_SLEUTEL = "recepten-opmerkingen";
const SEED_SLEUTEL = "recepten-gemaakt-op-seed";
const WACHTRIJ_SLEUTEL = "recepten-sync-wachtrij";
const SYNC_ACTIEF_SLEUTEL = "recepten-sync-actief";
const EERSTE_SYNC_SLEUTEL = "recepten-eerste-sync-gedaan";
// Zelfde Supabase-project als vocabulaire en HoReCaLog. De publishable
// (anon) key is publiek; toegang wordt afgeschermd door RLS-policies
// die alleen Lieven en Romina toelaten (zie supabase-recepten.sql).
const SUPABASE_URL = "https://ckxgvhslgofmyylrztpp.supabase.co";
const SUPABASE_KEY = "sb_publishable_gAdpyJCQJK3Zad65WCEhwg_Glq5Xs8T";
const MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni",
  "juli", "augustus", "september", "oktober", "november", "december"];

function laadJson(sleutel, standaard) {
  try {
    const waarde = JSON.parse(localStorage.getItem(sleutel) || "null");
    return waarde && typeof waarde === "object" ? waarde : standaard;
  } catch (e) { return standaard; }
}

let recepten = [];
let favorieten = new Set(laadJson(FAV_SLEUTEL, []));
let datums = laadJson(DATUM_SLEUTEL, {});       // slug -> ["2026-12-26", ...]
let eigenOpmerkingen = laadJson(OPM_SLEUTEL, {}); // slug -> [{tekst, datum}]
let filter = { zoek: "", categorie: "Alles", niveau: "Alle niveaus", alleenFav: false, sorteer: "alfabetisch" };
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
function bewaarDatums() {
  localStorage.setItem(DATUM_SLEUTEL, JSON.stringify(datums));
}
function bewaarOpmerkingen() {
  localStorage.setItem(OPM_SLEUTEL, JSON.stringify(eigenOpmerkingen));
}

/* ---------- Datums ---------- */
function vandaagIso() {
  const nu = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${nu.getFullYear()}-${p(nu.getMonth() + 1)}-${p(nu.getDate())}`;
}
function geldigeDatum(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return false;
  const [j, m, d] = iso.split("-").map(Number);
  const datum = new Date(j, m - 1, d);
  return datum.getFullYear() === j && datum.getMonth() === m - 1 && datum.getDate() === d;
}
function datumNl(iso) {
  if (!geldigeDatum(iso)) return iso || "";
  const [j, m, d] = iso.split("-").map(Number);
  return `${d} ${MAANDEN[m - 1]} ${j}`;
}
function datumsVan(slug) {
  return [...(datums[slug] || [])].sort().reverse(); // nieuwste eerst
}
function laatsteDatum(slug) {
  const lijst = datumsVan(slug);
  return lijst.length ? lijst[0] : null;
}
// Datums die in recepten.json staan als "gemaakt_op" (omgezette oude
// Wix-datumopmerkingen) één keer overnemen in de eigen datums, zodat ze
// meetellen als eigen datums (kaart, sortering, back-up, verwijderbaar).
// De vlag onthoudt wat al overgenomen is: een verwijderde datum komt
// bij herladen niet terug, en bestaande eigen datums blijven staan.
function zaaiGemaaktOp() {
  const gedaan = new Set(laadJson(SEED_SLEUTEL, []));
  let gewijzigd = false;
  recepten.forEach((r) => {
    (r.gemaakt_op || []).forEach((iso) => {
      const sleutel = r.slug + "|" + iso;
      if (!geldigeDatum(iso) || gedaan.has(sleutel)) return;
      gedaan.add(sleutel);
      gewijzigd = true;
      if (!(datums[r.slug] || []).includes(iso)) {
        datums[r.slug] = [...(datums[r.slug] || []), iso];
      }
    });
  });
  if (gewijzigd) {
    bewaarDatums();
    localStorage.setItem(SEED_SLEUTEL, JSON.stringify([...gedaan]));
  }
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
  } else if (filter.sorteer === "laatst-gemaakt") {
    lijst.sort((a, b) => {
      const da = laatsteDatum(a.slug), db = laatsteDatum(b.slug);
      if (da && db) return db.localeCompare(da) || a.titel.localeCompare(b.titel, "nl");
      if (da) return -1;
      if (db) return 1;
      return a.titel.localeCompare(b.titel, "nl");
    });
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
      ${laatsteDatum(r.slug) ? `<span class="laatst-gemaakt">Laatst gemaakt: ${esc(datumNl(laatsteDatum(r.slug)))}</span>` : ""}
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
        <option value="laatst-gemaakt"${filter.sorteer === "laatst-gemaakt" ? " selected" : ""}>Laatst gemaakt</option>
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
  if (favorieten.has(slug)) {
    favorieten.delete(slug);
    toast("Verwijderd uit favorieten");
    syncMutatie({ actie: "fav-verwijderen", slug });
  } else {
    favorieten.add(slug);
    toast("Toegevoegd aan favorieten");
    syncMutatie({ actie: "fav-toevoegen", slug });
  }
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
  const ingredientenHtml = r.ingredienten.map((ing) => {
    if (typeof ing !== "string") return `<li class="kop">${esc(ing.kop)}</li>`;
    return `<li class="ing">${esc(ing)}</li>`;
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
        <ul class="ingredienten">${ingredientenHtml}</ul>
      </section>
      <section class="bereiding-kolom">
        <h2>Bereiding</h2>
        <ol class="bereiding">${bereidingHtml}</ol>
      </section>
    </div>
    <div class="detail-extra">
      <section class="paneel" id="datums-sectie"></section>
      <section class="paneel" id="opmerkingen-sectie"></section>
    </div>
  </div>`;

  document.getElementById("detail-fav").addEventListener("click", () => wisselFavoriet(r.slug));
  document.getElementById("deel").addEventListener("click", () => deelRecept(r));
  document.getElementById("print").addEventListener("click", () => window.print());
  document.getElementById("wakker").addEventListener("click", wisselWakeLock);
  toonDatums(r);
  toonOpmerkingen(r);
}

/* ---------- Gemaakt op (datums) ---------- */
function toonDatums(r) {
  const sectie = document.getElementById("datums-sectie");
  if (!sectie) return;
  const lijst = datumsVan(r.slug);
  sectie.innerHTML = `
    <h2>Gemaakt op</h2>
    ${lijst.length
      ? `<ul class="datum-lijst">${lijst.map((d) => `
          <li><span>${esc(datumNl(d))}</span>
          <button type="button" class="verwijder-btn" data-verwijder-datum="${esc(d)}"
            aria-label="Verwijder datum ${esc(datumNl(d))}">Verwijder</button></li>`).join("")}
        </ul>`
      : `<p class="paneel-leeg">Nog geen datums genoteerd voor dit recept.</p>`}
    <div class="invoer-rij">
      <input type="date" id="datum-invoer" value="${vandaagIso()}" aria-label="Datum waarop je dit recept maakte">
      <button type="button" class="toevoeg-btn" id="datum-toevoegen">Toevoegen</button>
    </div>
    <button type="button" class="vandaag-btn" id="datum-vandaag">Vandaag gemaakt</button>
    <p class="foutmelding" id="datum-fout" hidden></p>`;

  const fout = document.getElementById("datum-fout");
  const toonFout = (tekst) => {
    fout.textContent = tekst;
    fout.hidden = false;
    fout.scrollIntoView({ block: "nearest" });
  };
  const voegToe = (iso) => {
    if (!geldigeDatum(iso)) { toonFout("Kies eerst een geldige datum."); return; }
    if ((datums[r.slug] || []).includes(iso)) {
      toonFout(`${datumNl(iso)} staat er al bij.`);
      return;
    }
    datums[r.slug] = [...(datums[r.slug] || []), iso];
    bewaarDatums();
    syncMutatie({ actie: "datum-toevoegen", slug: r.slug, datum: iso });
    toonDatums(r);
    toast(`Genoteerd: gemaakt op ${datumNl(iso)}`);
  };
  document.getElementById("datum-toevoegen").addEventListener("click", () =>
    voegToe(document.getElementById("datum-invoer").value));
  document.getElementById("datum-vandaag").addEventListener("click", () => voegToe(vandaagIso()));
  sectie.querySelectorAll("[data-verwijder-datum]").forEach((el) =>
    el.addEventListener("click", () => {
      const iso = el.dataset.verwijderDatum;
      datums[r.slug] = (datums[r.slug] || []).filter((d) => d !== iso);
      if (!datums[r.slug].length) delete datums[r.slug];
      bewaarDatums();
      syncMutatie({ actie: "datum-verwijderen", slug: r.slug, datum: iso });
      toonDatums(r);
      toast(`Datum ${datumNl(iso)} verwijderd`);
    }));
}

/* ---------- Opmerkingen (Wix + eigen) ---------- */
function toonOpmerkingen(r) {
  const sectie = document.getElementById("opmerkingen-sectie");
  if (!sectie) return;
  const wix = (r.opmerkingen || []).map((o) => ({ ...o, bron: "wix" }));
  const eigen = (eigenOpmerkingen[r.slug] || []).map((o, i) => ({ ...o, bron: "eigen", index: i }));
  // Eén chronologische lijst, oudste eerst; opmerkingen zonder datum
  // (oude Wix-notities) komen vooraan, in hun oorspronkelijke volgorde.
  const alles = [...wix, ...eigen].sort((a, b) => {
    if (!a.datum && !b.datum) return 0;
    if (!a.datum) return -1;
    if (!b.datum) return 1;
    return a.datum.localeCompare(b.datum);
  });
  sectie.innerHTML = `
    <h2>Opmerkingen</h2>
    ${alles.length
      ? `<ul class="opm-lijst">${alles.map((o) => `
          <li>
            <div class="opm-kop">
              <span class="opm-label ${o.bron}">${o.bron === "wix" ? "Wix" : "Eigen"}</span>
              ${o.datum ? `<span class="opm-datum">${esc(datumNl(o.datum))}</span>` : ""}
              ${o.auteur ? `<span class="opm-auteur">${esc(o.auteur)}</span>` : ""}
              ${o.bron === "eigen"
                ? `<button type="button" class="verwijder-btn" data-verwijder-opm="${o.index}"
                     aria-label="Verwijder deze opmerking">Verwijder</button>` : ""}
            </div>
            <p class="opm-tekst">${esc(o.tekst)}</p>
          </li>`).join("")}
        </ul>`
      : `<p class="paneel-leeg">Nog geen opmerkingen bij dit recept.</p>`}
    <div class="invoer-rij opm-invoer-rij">
      <textarea id="opm-invoer" rows="2" placeholder="Bv. volgende keer minder zout…"
        aria-label="Nieuwe opmerking"></textarea>
      <button type="button" class="toevoeg-btn" id="opm-toevoegen">Opmerking toevoegen</button>
    </div>
    <p class="foutmelding" id="opm-fout" hidden></p>`;

  const fout = document.getElementById("opm-fout");
  document.getElementById("opm-toevoegen").addEventListener("click", () => {
    const tekst = document.getElementById("opm-invoer").value.trim();
    if (!tekst) {
      fout.textContent = "Schrijf eerst een opmerking.";
      fout.hidden = false;
      fout.scrollIntoView({ block: "nearest" });
      return;
    }
    const nieuw = { id: nieuweId(), tekst, datum: vandaagIso() };
    eigenOpmerkingen[r.slug] = [...(eigenOpmerkingen[r.slug] || []), nieuw];
    bewaarOpmerkingen();
    syncMutatie({ actie: "opm-toevoegen", slug: r.slug, id: nieuw.id, tekst: nieuw.tekst, datum: nieuw.datum });
    toonOpmerkingen(r);
    toast("Opmerking toegevoegd");
  });
  sectie.querySelectorAll("[data-verwijder-opm]").forEach((el) =>
    el.addEventListener("click", () => {
      const i = Number(el.dataset.verwijderOpm);
      const weg = eigenOpmerkingen[r.slug][i];
      eigenOpmerkingen[r.slug].splice(i, 1);
      if (!eigenOpmerkingen[r.slug].length) delete eigenOpmerkingen[r.slug];
      bewaarOpmerkingen();
      if (weg) syncMutatie({ actie: "opm-verwijderen", slug: r.slug, id: weg.id || null, tekst: weg.tekst, datum: weg.datum });
      toonOpmerkingen(r);
      toast("Opmerking verwijderd");
    }));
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
    if (syncGebruiker) syncNu();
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

/* ---------- Back-up: export / import van eigen ingaves ---------- */
function backupMelding(tekst, isFout = false) {
  const el = document.getElementById("backup-melding");
  el.textContent = tekst;
  el.classList.toggle("fout", isFout);
  el.hidden = false;
  el.scrollIntoView({ block: "nearest" });
}
function exporteerBackup() {
  const inhoud = {
    app: "recepten",
    backupVersie: 1,
    geexporteerd: new Date().toISOString(),
    favorieten: [...favorieten],
    datums,
    opmerkingen: eigenOpmerkingen
  };
  const blob = new Blob([JSON.stringify(inhoud, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `recepten-backup-${vandaagIso()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  const nDatums = Object.values(datums).reduce((n, l) => n + l.length, 0);
  const nOpm = Object.values(eigenOpmerkingen).reduce((n, l) => n + l.length, 0);
  backupMelding(`Back-up gedownload: ${favorieten.size} favorieten, ${nDatums} datums, ${nOpm} opmerkingen.`);
  toast("Back-up gedownload");
}
function valideerBackup(data) {
  if (!data || typeof data !== "object" || data.app !== "recepten") return null;
  const fav = Array.isArray(data.favorieten) ? data.favorieten.filter((s) => typeof s === "string") : [];
  const dat = {};
  if (data.datums && typeof data.datums === "object") {
    for (const [slug, lijst] of Object.entries(data.datums)) {
      if (Array.isArray(lijst)) {
        const geldig = [...new Set(lijst.filter(geldigeDatum))];
        if (geldig.length) dat[slug] = geldig;
      }
    }
  }
  const opm = {};
  if (data.opmerkingen && typeof data.opmerkingen === "object") {
    for (const [slug, lijst] of Object.entries(data.opmerkingen)) {
      if (Array.isArray(lijst)) {
        const geldig = lijst
          .filter((o) => o && typeof o.tekst === "string" && o.tekst.trim())
          .map((o) => ({ tekst: o.tekst.trim(), datum: geldigeDatum(o.datum) ? o.datum : vandaagIso() }));
        if (geldig.length) opm[slug] = geldig;
      }
    }
  }
  return { favorieten: fav, datums: dat, opmerkingen: opm };
}
async function importeerBackup(bestand) {
  let data;
  try {
    data = valideerBackup(JSON.parse(await bestand.text()));
  } catch (e) { data = null; }
  if (!data) {
    backupMelding("Dit bestand is geen geldige Recepten-back-up. Er is niets gewijzigd.", true);
    return;
  }
  const nDatums = Object.values(data.datums).reduce((n, l) => n + l.length, 0);
  const nOpm = Object.values(data.opmerkingen).reduce((n, l) => n + l.length, 0);
  const akkoord = confirm(
    `Back-up importeren?\n\n${data.favorieten.length} favorieten, ${nDatums} datums en ${nOpm} opmerkingen.\n` +
    "Ze worden samengevoegd met wat er al op dit toestel staat; er wordt niets verwijderd.");
  if (!akkoord) { backupMelding("Import geannuleerd, niets gewijzigd."); return; }

  let nieuwFav = 0, nieuwDatums = 0, nieuwOpm = 0;
  data.favorieten.forEach((slug) => {
    if (!favorieten.has(slug)) {
      favorieten.add(slug); nieuwFav++;
      syncMutatie({ actie: "fav-toevoegen", slug });
    }
  });
  for (const [slug, lijst] of Object.entries(data.datums)) {
    const bestaand = new Set(datums[slug] || []);
    lijst.forEach((d) => {
      if (!bestaand.has(d)) {
        bestaand.add(d); nieuwDatums++;
        syncMutatie({ actie: "datum-toevoegen", slug, datum: d });
      }
    });
    datums[slug] = [...bestaand];
  }
  for (const [slug, lijst] of Object.entries(data.opmerkingen)) {
    const bestaand = eigenOpmerkingen[slug] || [];
    lijst.forEach((o) => {
      if (!bestaand.some((b) => b.tekst === o.tekst && b.datum === o.datum)) {
        const nieuw = { id: nieuweId(), tekst: o.tekst, datum: o.datum };
        bestaand.push(nieuw); nieuwOpm++;
        syncMutatie({ actie: "opm-toevoegen", slug, id: nieuw.id, tekst: nieuw.tekst, datum: nieuw.datum });
      }
    });
    eigenOpmerkingen[slug] = bestaand;
  }
  bewaarFavorieten(); bewaarDatums(); bewaarOpmerkingen();
  backupMelding(`Import klaar: ${nieuwFav} nieuwe favorieten, ${nieuwDatums} nieuwe datums, ${nieuwOpm} nieuwe opmerkingen toegevoegd.`);
  toast("Back-up geïmporteerd");
  route(false);
}
document.getElementById("backup-export").addEventListener("click", exporteerBackup);
document.getElementById("backup-import").addEventListener("click", () =>
  document.getElementById("backup-bestand").click());
document.getElementById("backup-bestand").addEventListener("change", (e) => {
  if (e.target.files[0]) importeerBackup(e.target.files[0]);
  e.target.value = "";
});

/* ---------- Cloudsync (Supabase) ----------
   Datums, eigen opmerkingen en favorieten syncen automatisch over
   alle toestellen zodra je ingelogd bent (zelfde account als
   HoReCaLog). Zonder login werkt alles lokaal zoals voorheen.

   Werking:
   - Elke wijziging gaat in een wachtrij (localStorage) en wordt
     meteen naar de cloud gestuurd; offline blijft ze in de
     wachtrij staan en gaat ze mee zodra er weer verbinding is.
     Verwijderingen staan ook in de wachtrij, dus die propageren
     echt naar andere toestellen.
   - Bij de eerste sync op een toestel wordt lokaal en cloud
     samengevoegd (union): niets van wat al ingegeven was gaat
     verloren, dubbels worden vermeden.
   - Daarna is de cloud de bron van waarheid: ophalen vervangt
     de lokale kopie (na het leegmaken van de wachtrij, dus
     eigen wijzigingen zitten dan al in de cloud).
   - De 4 geseede gemaakt-op-datums (oude Wix-datumopmerkingen)
     herrijzen niet: heeft de cloud bij de eerste sync al datums,
     dan worden de auto-geseede datums lokaal weggehaald in plaats
     van geüpload, en een geseede datum die op dit toestel al
     verwijderd was, wordt ook in de cloud verwijderd.
   - Wix-opmerkingen in recepten.json syncen niet; alleen eigen
     opmerkingen, datums en favorieten. */
let syncClient = null;
let syncGebruiker = null;
let syncBezig = false;
let syncOpnieuw = false;
let laatsteSync = 0;

function nieuweId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}
function laadWachtrij() {
  const w = laadJson(WACHTRIJ_SLEUTEL, []);
  return Array.isArray(w) ? w : [];
}
function bewaarWachtrij(w) {
  localStorage.setItem(WACHTRIJ_SLEUTEL, JSON.stringify(w));
}
function syncIsActief() {
  return !!syncGebruiker || localStorage.getItem(SYNC_ACTIEF_SLEUTEL) === "1";
}
// Registreer een wijziging voor de cloud. Voor de allereerste login
// op dit toestel is dat niet nodig: de eerste merge uploadt dan
// alles wat lokaal staat.
function syncMutatie(op) {
  if (!syncIsActief()) return;
  const w = laadWachtrij();
  w.push(op);
  bewaarWachtrij(w);
  if (syncGebruiker) syncNu(true);
}
function maakSyncClient() {
  if (syncClient) return syncClient;
  if (!window.supabase || !window.supabase.createClient) return null;
  syncClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  return syncClient;
}
function syncStatus(tekst, soort) {
  const el = document.getElementById("sync-status");
  if (!el) return;
  el.textContent = tekst;
  el.classList.toggle("fout", soort === "fout");
  el.hidden = false;
}
function syncUiBijwerken() {
  const form = document.getElementById("sync-login");
  const uit = document.getElementById("sync-ingelogd");
  if (!form || !uit) return;
  form.hidden = !!syncGebruiker;
  uit.hidden = !syncGebruiker;
  if (syncGebruiker) {
    document.getElementById("sync-email-ingelogd").textContent = syncGebruiker.email || "";
  }
}
function tabellenOntbreken(error) {
  const m = String((error && error.message) || error || "").toLowerCase();
  return (error && (error.code === "42P01" || error.code === "PGRST205")) ||
    m.includes("does not exist") || m.includes("could not find the table") ||
    m.includes("schema cache");
}

async function voerOpUit(client, op) {
  const door = syncGebruiker ? syncGebruiker.id : null;
  let r = null;
  if (op.actie === "datum-toevoegen") {
    r = await client.from("recepten_datums")
      .upsert({ slug: op.slug, datum: op.datum, aangemaakt_door: door },
        { onConflict: "slug,datum", ignoreDuplicates: true });
  } else if (op.actie === "datum-verwijderen") {
    r = await client.from("recepten_datums").delete()
      .eq("slug", op.slug).eq("datum", op.datum);
  } else if (op.actie === "opm-toevoegen") {
    r = await client.from("recepten_opmerkingen")
      .upsert({ id: op.id, slug: op.slug, tekst: op.tekst, datum: op.datum, aangemaakt_door: door },
        { onConflict: "id", ignoreDuplicates: true });
  } else if (op.actie === "opm-verwijderen") {
    r = op.id
      ? await client.from("recepten_opmerkingen").delete().eq("id", op.id)
      : await client.from("recepten_opmerkingen").delete()
          .eq("slug", op.slug).eq("tekst", op.tekst).eq("datum", op.datum);
  } else if (op.actie === "fav-toevoegen") {
    r = await client.from("recepten_favorieten")
      .upsert({ slug: op.slug, aangemaakt_door: door },
        { onConflict: "slug", ignoreDuplicates: true });
  } else if (op.actie === "fav-verwijderen") {
    r = await client.from("recepten_favorieten").delete().eq("slug", op.slug);
  }
  if (r && r.error) throw r.error;
}

// Eerste sync op dit toestel: lokaal + cloud samenvoegen (union),
// zodat niets verloren gaat. Geeft de samengevoegde cloudstand terug.
async function eersteMerge(client, cloudDatums, cloudOpm, cloudFav) {
  const door = syncGebruiker.id;
  const seedParen = [];
  recepten.forEach((r) => (r.gemaakt_op || []).forEach((iso) =>
    seedParen.push({ slug: r.slug, datum: iso })));

  if (cloudDatums.length) {
    // Cloud heeft al datums: niet opnieuw zaaien. Auto-geseede datums
    // lokaal weghalen (niet uploaden), en een geseede datum die hier
    // al verwijderd was ook in de cloud verwijderen.
    const gedaan = new Set(laadJson(SEED_SLEUTEL, []));
    for (const p of seedParen) {
      const sleutel = p.slug + "|" + p.datum;
      const lokaalAanwezig = (datums[p.slug] || []).includes(p.datum);
      if (gedaan.has(sleutel) && !lokaalAanwezig) {
        const r = await client.from("recepten_datums").delete()
          .eq("slug", p.slug).eq("datum", p.datum);
        if (r.error) throw r.error;
        cloudDatums = cloudDatums.filter((d) => !(d.slug === p.slug && d.datum === p.datum));
      }
      if (datums[p.slug]) {
        datums[p.slug] = datums[p.slug].filter((d) => d !== p.datum);
        if (!datums[p.slug].length) delete datums[p.slug];
      }
      gedaan.add(sleutel);
    }
    localStorage.setItem(SEED_SLEUTEL, JSON.stringify([...gedaan]));
    bewaarDatums();
  } else {
    zaaiGemaaktOp(); // cloud leeg: zaaien en mee uploaden
  }

  const cloudDatumSet = new Set(cloudDatums.map((d) => d.slug + "|" + d.datum));
  const nieuweDatums = [];
  for (const [slug, lijst] of Object.entries(datums)) {
    for (const datum of lijst) {
      if (!cloudDatumSet.has(slug + "|" + datum)) {
        nieuweDatums.push({ slug, datum, aangemaakt_door: door });
      }
    }
  }
  if (nieuweDatums.length) {
    const r = await client.from("recepten_datums")
      .upsert(nieuweDatums, { onConflict: "slug,datum", ignoreDuplicates: true });
    if (r.error) throw r.error;
    cloudDatums = [...cloudDatums, ...nieuweDatums];
  }

  const cloudOpmIds = new Set(cloudOpm.map((o) => o.id));
  const cloudOpmSleutels = new Map(cloudOpm.map((o) =>
    [o.slug + "|" + o.tekst + "|" + (o.datum || ""), o]));
  const nieuweOpm = [];
  for (const [slug, lijst] of Object.entries(eigenOpmerkingen)) {
    for (const o of lijst) {
      if (o.id && cloudOpmIds.has(o.id)) continue;
      const match = cloudOpmSleutels.get(slug + "|" + o.tekst + "|" + (o.datum || ""));
      if (match) { o.id = match.id; continue; }
      if (!o.id) o.id = nieuweId();
      nieuweOpm.push({ id: o.id, slug, tekst: o.tekst, datum: o.datum, aangemaakt_door: door });
    }
  }
  if (nieuweOpm.length) {
    const r = await client.from("recepten_opmerkingen")
      .upsert(nieuweOpm, { onConflict: "id", ignoreDuplicates: true });
    if (r.error) throw r.error;
    cloudOpm = [...cloudOpm, ...nieuweOpm];
  }
  bewaarOpmerkingen();

  const cloudFavSet = new Set(cloudFav.map((f) => f.slug));
  const nieuweFav = [...favorieten].filter((s) => !cloudFavSet.has(s))
    .map((slug) => ({ slug, aangemaakt_door: door }));
  if (nieuweFav.length) {
    const r = await client.from("recepten_favorieten")
      .upsert(nieuweFav, { onConflict: "slug", ignoreDuplicates: true });
    if (r.error) throw r.error;
    cloudFav = [...cloudFav, ...nieuweFav];
  }

  localStorage.setItem(EERSTE_SYNC_SLEUTEL, "1");
  return { cloudDatums, cloudOpm, cloudFav };
}

function pasCloudToe(cloudDatums, cloudOpm, cloudFav) {
  const nieuweDatums = {};
  cloudDatums.forEach((d) => {
    (nieuweDatums[d.slug] = nieuweDatums[d.slug] || []).push(d.datum);
  });
  const nieuweOpm = {};
  [...cloudOpm]
    .sort((a, b) => String(a.datum || "").localeCompare(String(b.datum || "")))
    .forEach((o) => {
      (nieuweOpm[o.slug] = nieuweOpm[o.slug] || [])
        .push({ id: o.id, tekst: o.tekst, datum: o.datum });
    });
  const nieuweFav = new Set(cloudFav.map((f) => f.slug));
  const veranderd =
    JSON.stringify(datums) !== JSON.stringify(nieuweDatums) ||
    JSON.stringify(eigenOpmerkingen) !== JSON.stringify(nieuweOpm) ||
    JSON.stringify([...favorieten].sort()) !== JSON.stringify([...nieuweFav].sort());
  datums = nieuweDatums;
  eigenOpmerkingen = nieuweOpm;
  favorieten = nieuweFav;
  bewaarDatums(); bewaarOpmerkingen(); bewaarFavorieten();
  return veranderd;
}

async function syncNu(forceer = false) {
  if (!syncGebruiker) return;
  if (syncBezig) { syncOpnieuw = true; return; }
  if (!forceer && Date.now() - laatsteSync < 3000) return;
  const client = maakSyncClient();
  if (!client) {
    syncStatus("Sync niet beschikbaar: Supabase kon niet geladen worden. Je data staat veilig op dit toestel.", "fout");
    return;
  }
  syncBezig = true;
  syncStatus("Syncen…");
  let gelukt = false;
  try {
    // 1. Wachtrij leegmaken (eigen wijzigingen, incl. verwijderingen).
    while (true) {
      const w = laadWachtrij();
      if (!w.length) break;
      const op = w[0];
      await voerOpUit(client, op);
      const huidig = laadWachtrij();
      const i = huidig.findIndex((o) => JSON.stringify(o) === JSON.stringify(op));
      if (i !== -1) huidig.splice(i, 1);
      bewaarWachtrij(huidig);
    }
    // 2. Alles ophalen.
    const [dRes, oRes, fRes] = await Promise.all([
      client.from("recepten_datums").select("slug,datum"),
      client.from("recepten_opmerkingen").select("id,slug,tekst,datum"),
      client.from("recepten_favorieten").select("slug")
    ]);
    for (const r of [dRes, oRes, fRes]) if (r.error) throw r.error;
    let cloud = {
      cloudDatums: dRes.data || [],
      cloudOpm: oRes.data || [],
      cloudFav: fRes.data || []
    };
    // 3. Eerste keer: samenvoegen. Daarna: cloud is de waarheid.
    if (localStorage.getItem(EERSTE_SYNC_SLEUTEL) !== "1") {
      cloud = await eersteMerge(client, cloud.cloudDatums, cloud.cloudOpm, cloud.cloudFav);
    }
    // Kwam er tijdens het syncen een nieuwe wijziging bij, dan eerst
    // die wegsturen en opnieuw ophalen in plaats van lokaal te overschrijven.
    if (laadWachtrij().length) {
      syncOpnieuw = true;
    } else {
      const veranderd = pasCloudToe(cloud.cloudDatums, cloud.cloudOpm, cloud.cloudFav);
      const actief = document.activeElement;
      const aanHetTypen = actief && ["INPUT", "TEXTAREA", "SELECT"].includes(actief.tagName);
      if (veranderd && !aanHetTypen) route(false);
    }
    laatsteSync = Date.now();
    gelukt = true;
    const tijd = new Date().toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" });
    syncStatus(`Ingelogd als ${syncGebruiker.email} — sync aan. Laatst gesynct om ${tijd}.`);
  } catch (e) {
    if (tabellenOntbreken(e)) {
      syncStatus(`Ingelogd als ${syncGebruiker.email}, maar de sync-tabellen ontbreken nog in Supabase. ` +
        "Draai eerst supabase-recepten.sql in de SQL Editor van het Vocabulaire-project. " +
        "Tot dan staat je data alleen op dit toestel.", "fout");
    } else {
      syncStatus("Sync mislukt: " + ((e && e.message) || "geen verbinding") +
        ". Je wijzigingen staan veilig op dit toestel en worden automatisch opnieuw geprobeerd.", "fout");
    }
  } finally {
    syncBezig = false;
    if (gelukt && syncOpnieuw) {
      syncOpnieuw = false;
      syncNu(true);
    } else {
      syncOpnieuw = false;
    }
  }
}

function vertaalAuthFout(error) {
  const m = String((error && error.message) || "").toLowerCase();
  if (m.includes("invalid login credentials")) return "e-mailadres of wachtwoord klopt niet.";
  if (m.includes("email not confirmed")) return "dit e-mailadres is nog niet bevestigd.";
  return (error && error.message) || "onbekende fout.";
}
async function syncInloggen() {
  const client = maakSyncClient();
  if (!client) {
    syncStatus("Sync niet beschikbaar: Supabase kon niet geladen worden. Probeer opnieuw met verbinding.", "fout");
    return;
  }
  const email = document.getElementById("sync-email").value.trim();
  const wachtwoord = document.getElementById("sync-wachtwoord").value;
  if (!email || !wachtwoord) {
    syncStatus("Vul je e-mailadres en wachtwoord in.", "fout");
    return;
  }
  syncStatus("Inloggen…");
  const { data, error } = await client.auth.signInWithPassword({ email, password: wachtwoord });
  if (error) {
    syncStatus("Inloggen mislukt: " + vertaalAuthFout(error), "fout");
    return;
  }
  document.getElementById("sync-wachtwoord").value = "";
  syncGebruiker = data.user;
  localStorage.setItem(SYNC_ACTIEF_SLEUTEL, "1");
  syncUiBijwerken();
  syncNu(true);
}
async function syncUitloggen() {
  const client = maakSyncClient();
  if (client) { try { await client.auth.signOut(); } catch (e) { /* lokaal toch uitloggen */ } }
  syncGebruiker = null;
  syncUiBijwerken();
  syncStatus("Uitgelogd — data alleen op dit toestel. Log in om automatisch te syncen over je toestellen.");
}
async function syncStart() {
  const client = maakSyncClient();
  if (!client) {
    syncStatus("Sync niet beschikbaar: Supabase kon niet geladen worden (offline?). Je data staat op dit toestel.", "fout");
    syncUiBijwerken();
    return;
  }
  try {
    const { data } = await client.auth.getSession();
    syncGebruiker = (data && data.session && data.session.user) || null;
  } catch (e) {
    syncGebruiker = null;
  }
  syncUiBijwerken();
  if (syncGebruiker) {
    localStorage.setItem(SYNC_ACTIEF_SLEUTEL, "1");
    syncNu(true);
  } else {
    syncStatus("Niet ingelogd — data alleen op dit toestel. Log in om automatisch te syncen over je toestellen.");
  }
  client.auth.onAuthStateChange((event, session) => {
    const vorigeId = syncGebruiker && syncGebruiker.id;
    syncGebruiker = (session && session.user) || null;
    syncUiBijwerken();
    if (syncGebruiker && syncGebruiker.id !== vorigeId) {
      localStorage.setItem(SYNC_ACTIEF_SLEUTEL, "1");
      syncNu(true);
    } else if (!syncGebruiker) {
      syncStatus("Niet ingelogd — data alleen op dit toestel. Log in om automatisch te syncen over je toestellen.");
    }
  });
}
document.getElementById("sync-inloggen").addEventListener("click", syncInloggen);
document.getElementById("sync-uitloggen").addEventListener("click", syncUitloggen);
document.getElementById("sync-nu").addEventListener("click", () => syncNu(true));
document.getElementById("sync-wachtwoord").addEventListener("keydown", (e) => {
  if (e.key === "Enter") syncInloggen();
});
window.addEventListener("focus", () => { if (syncGebruiker) syncNu(); });
window.addEventListener("online", () => { if (syncGebruiker) syncNu(true); });
setInterval(() => {
  if (syncGebruiker && document.visibilityState === "visible") syncNu();
}, 60000);

/* ---------- Start ---------- */
async function start() {
  try {
    const antwoord = await fetch("recepten.json", { cache: "no-cache" });
    if (!antwoord.ok) throw new Error(antwoord.status);
    recepten = await antwoord.json();
    zaaiGemaaktOp();
  } catch (e) {
    app.innerHTML = `<h1>Recepten</h1><p class="leeg">De recepten konden niet geladen worden.<br>Controleer je verbinding en <a href="">probeer opnieuw</a>.</p>`;
    return;
  }
  route(true);
  controleerVersie();
  syncStart();
}
start();

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
