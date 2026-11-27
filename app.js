// ===================== USTAWIENIA =====================
// Linki do zakladek arkusza opublikowanych jako CSV
// (Google Sheets: Plik -> Udostepnij -> Opublikuj w internecie -> wybrana zakladka -> CSV).
// Gdy link jest pusty "", mapa pokaze kopie zapasowa z pliku fallback-data.js.
const SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTTpWvAB_qtOUFmxcJPS4A2hfPd3cBn3fGRV56NWSnSEdOR-jhGTk1THW0h60MHZJjqW53IlC2IOVol/pub?gid=1477127268&single=true&output=csv";
const PARTNERS_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTTpWvAB_qtOUFmxcJPS4A2hfPd3cBn3fGRV56NWSnSEdOR-jhGTk1THW0h60MHZJjqW53IlC2IOVol/pub?gid=2026112701&single=true&output=csv";
// ======================================================

(function () {
  "use strict";

  // ---------- narzedzia ----------
  function norm(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/ł/g, "l")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // Parser CSV obslugujacy cudzyslowy, przecinki i nowe linie w polach
  function parseCSV(text) {
    const rows = [];
    let row = [], field = "", i = 0, q = false;
    text = String(text).replace(/^﻿/, "");
    while (i < text.length) {
      const c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          q = false; i++; continue;
        }
        field += c; i++; continue;
      }
      if (c === '"') { q = true; i++; continue; }
      if (c === ",") { row.push(field); field = ""; i++; continue; }
      if (c === "\r") { i++; continue; }
      if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; i++; continue; }
      field += c; i++;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(v => String(v).trim() !== ""));
  }

  // Szuka kolumny po kilku mozliwych nazwach naglowka
  function findCol(headers, names) {
    const h = headers.map(norm);
    for (const n of names) {
      const idx = h.indexOf(norm(n));
      if (idx !== -1) return idx;
    }
    for (const n of names) {
      const idx = h.findIndex(x => x && x.includes(norm(n)));
      if (idx !== -1) return idx;
    }
    return -1;
  }

  function batchLabel(raw) {
    const m = String(raw || "").match(/md\s*-?\s*(\d+)/i);
    return m ? "MD" + m[1] : (String(raw || "").trim() || "—");
  }

  function cleanUrl(u) {
    u = String(u || "").trim();
    if (!/^https?:\/\//i.test(u)) return "";
    try { const p = new URL(u); return (p.protocol === "https:" || p.protocol === "http:") ? p.href : ""; }
    catch (e) { return ""; }
  }

  function cleanMail(m) {
    m = String(m || "").trim();
    return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(m) ? m : "";
  }

  // "Warszawa / San Francisco" -> ["Warszawa", "San Francisco"]; "Leuven, Belgia" -> ["Leuven"]
  function splitCities(raw) {
    return String(raw || "")
      .split(/\s*(?:\/|;|\||\boraz\b|&)\s*/i)
      .map(p => p.split(",")[0].trim())
      .filter(p => p && p !== "?" && p !== "-");
  }

  // "Wroclaw Metropolitan Area", "Wrocław i okolice", "Greater Warsaw" -> "wroclaw" / "warsaw"
  function cityKey(name) {
    return norm(name)
      .replace(/\b(metropolitan area|metropolitan|metro area|area|region|i okolice|okolice|obszar metropolitalny|aglomeracja|greater)\b/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function lookupCity(name, cities) {
    const key = cityKey(name);
    if (cities[key]) return { key, lat: cities[key][0], lng: cities[key][1], label: cities[key][2] || name };
    return null;
  }

  // kind: "fellow" albo "partner"
  function buildPeople(csvText, cities, kind, idStart) {
    kind = kind || "fellow";
    idStart = idStart || 0;
    let rows = parseCSV(csvText);
    if (!rows.length) return { people: [], missing: [] };
    // Gdy CSV wklejono do arkusza jako tekst w jednej kolumnie - parsujemy go jeszcze raz
    if (rows[0].filter(v => String(v).trim() !== "").length === 1 && /[,;]/.test(rows[0][0])) {
      rows = parseCSV(rows.map(r => r[0]).join("\n"));
    }
    // Separator srednik (np. plik zapisany w polskim Excelu)
    if (rows[0].length === 1 && rows[0][0].includes(";")) {
      rows = parseCSV(String(csvText).replace(/;/g, ","));
    }
    const H = rows[0];
    const cName = findCol(H, ["imię i nazwisko", "imie i nazwisko", "imię", "name"]);
    const cBatch = findCol(H, ["batch", "edycja"]);
    const cCity = findCol(H, ["miasto", "city", "lokalizacja"]);
    const cCat = findCol(H, ["kategoria", "category"]);
    let cDesc = findCol(H, ["opis", "description"]);
    const cUrl = findCol(H, ["linkedin_url", "linkedin url", "linkedin"]);
    const cMail = findCol(H, ["mail", "e-mail", "email"]);
    if (cDesc === -1 && kind === "fellow") cDesc = 4;

    const people = [], missing = [];
    rows.slice(1).forEach((r, i) => {
      const name = (r[cName] || "").trim();
      if (!name) return;
      const cityNames = splitCities(cCity > -1 ? r[cCity] : "");
      const locations = [];
      cityNames.forEach(cn => {
        const loc = lookupCity(cn, cities);
        if (loc) { if (!locations.some(l => l.key === loc.key)) locations.push(loc); }
        else missing.push(name + " (" + cn + ")");
      });
      people.push({
        id: idStart + i,
        kind,
        name,
        batch: kind === "partner" ? "Partner" : batchLabel(cBatch > -1 ? r[cBatch] : ""),
        category: cCat > -1 ? (r[cCat] || "").trim() : "",
        desc: cDesc > -1 ? (r[cDesc] || "").trim() : "",
        url: cUrl > -1 ? cleanUrl(r[cUrl]) : "",
        mail: cMail > -1 ? cleanMail(r[cMail]) : "",
        locations
      });
    });
    return { people, missing };
  }

  // eksport do testow w Node
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { parseCSV, buildPeople, splitCities, norm, cityKey, batchLabel, cleanUrl, cleanMail };
    return;
  }

  // ---------- aplikacja ----------
  const state = { people: [], kind: "all", batch: "all", query: "", markers: {} };
  const $ = id => document.getElementById(id);

  const map = L.map("map", { zoomControl: true, worldCopyJump: true }).setView([50, 12], 4);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);

  function matches(p) {
    if (state.kind === "fellows" && p.kind !== "fellow") return false;
    if (state.kind === "partners" && p.kind !== "partner") return false;
    if (state.kind === "fellows" && state.batch !== "all" && p.batch !== state.batch) return false;
    if (state.query && !norm(p.name).includes(state.query)) return false;
    return true;
  }

  function visiblePeople() { return state.people.filter(matches); }

  // jedna grupa (jedno kolko) na miasto - fellows i partnerzy razem
  function groupByCity(people) {
    const groups = {};
    people.forEach(p => p.locations.forEach(loc => {
      if (!groups[loc.key]) groups[loc.key] = { key: loc.key, loc, people: [] };
      groups[loc.key].people.push(p);
    }));
    return groups;
  }

  function personHTML(p) {
    const name = p.url
      ? `<a class="pop-name" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.name)}<span class="li">in ↗</span></a>`
      : `<span class="pop-name">${esc(p.name)}</span>`;
    const badge = `<span class="badge ${p.kind === "partner" ? "badge-partner" : ""}">${esc(p.batch)}</span>`;
    const desc = p.desc ? `<div class="pop-desc">${esc(p.desc)}</div>` : "";
    const mail = p.mail ? `<div class="pop-desc">${esc(p.mail)}</div>` : "";
    const multi = p.locations.length > 1
      ? `<div class="pop-desc">Jest w dwóch miejscach: ${esc(p.locations.map(l => l.label).join(" i "))}</div>` : "";
    return `<div class="pop-person" data-id="${p.id}">${name}${badge}${desc}${mail}${multi}</div>`;
  }

  function plural(n, one, few, many) {
    if (n === 1) return one;
    return (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? few : many;
  }

  function popupHTML(group, firstId) {
    const people = group.people.slice().sort((a, b) => {
      if (a.id === firstId) return -1;
      if (b.id === firstId) return 1;
      return a.name.localeCompare(b.name, "pl");
    });
    const n = people.length;
    const nP = people.filter(p => p.kind === "partner").length;
    const nF = n - nP;
    const parts = [];
    if (nF) parts.push(`${nF} ${nF === 1 ? "fellow" : "fellows"}`);
    if (nP) parts.push(`${nP} ${nP === 1 ? "partner" : "partnerów"}`);
    return `<div class="pop-city">${esc(group.loc.label)}</div>
      <div class="pop-count">${parts.join(" · ")}</div>
      <div class="pop-list">${people.map(personHTML).join("")}</div>`;
  }

  function markerIcon(count) {
    const size = Math.round(Math.min(64, 30 + Math.sqrt(count) * 7));
    return L.divIcon({
      className: "",
      html: `<div class="city-marker" style="width:${size}px;height:${size}px;font-size:${size > 44 ? 17 : 14}px">${count}</div>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      popupAnchor: [0, -size / 2]
    });
  }

  function renderMap(fit) {
    layer.clearLayers();
    state.markers = {};
    const groups = groupByCity(visiblePeople());
    const bounds = [];
    Object.values(groups).forEach(g => {
      const m = L.marker([g.loc.lat, g.loc.lng], {
        icon: markerIcon(g.people.length),
        title: g.loc.label, riseOnHover: true
      });
      m.bindPopup(() => popupHTML(g, null), { maxWidth: 320, autoPanPadding: [30, 30] });
      m._group = g;
      m.addTo(layer);
      state.markers[g.key] = m;
      bounds.push([g.loc.lat, g.loc.lng]);
    });
    if (fit && bounds.length) {
      if (bounds.length === 1) map.setView(bounds[0], 8);
      else map.fitBounds(bounds, { padding: [50, 50], maxZoom: 7 });
    }
  }

  function renderList() {
    const list = $("list");
    const vis = visiblePeople().slice().sort((a, b) => a.name.localeCompare(b.name, "pl"));
    if (!vis.length) { list.innerHTML = `<div class="empty">Nikt nie pasuje do wyszukiwania.</div>`; return; }
    list.innerHTML = vis.map(p => {
      const where = p.locations.length ? p.locations.map(l => l.label).join(" / ") : "brak lokalizacji";
      return `<button class="person" data-id="${p.id}"><div class="name">${esc(p.name)}</div><div class="meta"><span class="dot ${p.kind === "partner" ? "dot-partner" : ""}"></span>${esc(p.batch)} · ${esc(where)}</div></button>`;
    }).join("");
  }

  function renderControls() {
    $("kinds").querySelectorAll(".seg").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.kind === state.kind)));
    const chips = $("chips");
    if (state.kind !== "fellows") { chips.hidden = true; chips.innerHTML = ""; return; }
    chips.hidden = false;
    const batches = Array.from(new Set(state.people.filter(p => p.kind === "fellow").map(p => p.batch)))
      .sort((a, b) => (parseInt(a.replace(/\D/g, ""), 10) || 0) - (parseInt(b.replace(/\D/g, ""), 10) || 0));
    const all = [["all", "Wszystkie batche"]].concat(batches.map(b => [b, b]));
    chips.innerHTML = all.map(([v, label]) =>
      `<button class="chip" data-batch="${esc(v)}" aria-pressed="${state.batch === v}">${esc(label)}</button>`).join("");
  }

  function update(fit) { renderControls(); renderList(); renderMap(fit); }

  function focusPerson(id) {
    const p = state.people.find(x => x.id === id);
    if (!p || !p.locations.length) return;
    const loc = p.locations[0];
    const m = state.markers[loc.key];
    if (!m) return;
    map.flyTo([loc.lat, loc.lng], Math.max(map.getZoom(), 9), { duration: 0.7 });
    map.once("moveend", () => {
      m.setPopupContent(popupHTML(m._group, id));
      m.openPopup();
      m.once("popupclose", () => m.setPopupContent(() => popupHTML(m._group, null)));
    });
  }

  // ---------- zdarzenia ----------
  let t;
  $("search").addEventListener("input", e => {
    clearTimeout(t);
    t = setTimeout(() => { state.query = norm(e.target.value); update(true); }, 120);
  });
  $("kinds").addEventListener("click", e => {
    const b = e.target.closest(".seg"); if (!b) return;
    state.kind = b.dataset.kind; state.batch = "all"; update(true);
  });
  $("chips").addEventListener("click", e => {
    const b = e.target.closest(".chip"); if (!b) return;
    state.batch = b.dataset.batch; update(true);
  });
  $("list").addEventListener("click", e => {
    const b = e.target.closest(".person"); if (!b) return;
    focusPerson(Number(b.dataset.id));
  });

  // ---------- dane ----------
  async function loadCSV(url, fallback) {
    if (url) {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const txt = await res.text();
        if (/^\s*</.test(txt)) throw new Error("Arkusz zwrocil HTML zamiast CSV - sprawdz, czy zakladka jest opublikowana");
        return txt;
      } catch (err) {
        console.warn("Nie udalo sie pobrac arkusza, uzywam kopii zapasowej:", url, err);
      }
    }
    return fallback || "";
  }

  Promise.all([
    loadCSV(SHEET_CSV_URL, window.FALLBACK_CSV),
    loadCSV(PARTNERS_CSV_URL, window.FALLBACK_PARTNERS_CSV)
  ]).then(([fellowsTxt, partnersTxt]) => {
    const cities = window.CITIES || {};
    const f = buildPeople(fellowsTxt, cities, "fellow", 0);
    const p = buildPeople(partnersTxt, cities, "partner", 100000);
    state.people = f.people.concat(p.people);
    const missing = f.missing.concat(p.missing);
    if (missing.length) console.warn("Brak wspolrzednych (dopisz miasto w cities.js):", missing);
    update(true);
    $("loading").remove();
  });
})();
