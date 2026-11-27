// ===================== USTAWIENIA =====================
// Wklej tu link do arkusza opublikowanego jako CSV
// (Google Sheets: Plik -> Udostepnij -> Opublikuj w internecie -> wybrany arkusz -> CSV).
// Gdy zostawisz puste "", mapa pokaze kopie zapasowa z pliku fallback-data.js.
const SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTTpWvAB_qtOUFmxcJPS4A2hfPd3cBn3fGRV56NWSnSEdOR-jhGTk1THW0h60MHZJjqW53IlC2IOVol/pub?gid=1477127268&single=true&output=csv";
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

  // "Warszawa / San Francisco" -> ["Warszawa", "San Francisco"]; "Leuven, Belgia" -> ["Leuven"]
  function splitCities(raw) {
    return String(raw || "")
      .split(/\s*(?:\/|;|\||\boraz\b|&)\s*/i)
      .map(p => p.split(",")[0].trim())
      .filter(p => p && p !== "?" && p !== "-");
  }

  function lookupCity(name, cities) {
    const key = norm(name);
    if (cities[key]) return { key, lat: cities[key][0], lng: cities[key][1], label: cities[key][2] || name };
    return null;
  }

  function buildPeople(csvText, cities) {
    let rows = parseCSV(csvText);
    if (!rows.length) return { people: [], missing: [] };
    // Gdy CSV wklejono do arkusza jako tekst w jednej kolumnie, kazdy wiersz to caly wiersz CSV - parsujemy go jeszcze raz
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
    let cDesc = findCol(H, ["opis", "description", "czym się zajmuje"]);
    const cUrl = findCol(H, ["linkedin_url", "linkedin url", "url", "linkedin"]);
    if (cDesc === -1) cDesc = 4; // w obecnym arkuszu opis jest w kolumnie E bez naglowka

    const people = [], missing = [];
    rows.slice(1).forEach((r, i) => {
      const name = (r[cName] || "").trim();
      if (!name) return;
      const cityNames = splitCities(r[cCity]);
      const locations = [];
      cityNames.forEach(cn => {
        const loc = lookupCity(cn, cities);
        if (loc) { if (!locations.some(l => l.key === loc.key)) locations.push(loc); }
        else missing.push(name + " (" + cn + ")");
      });
      if (!cityNames.length) missing.push(name + " (brak miasta)");
      people.push({
        id: i,
        name,
        batch: batchLabel(cBatch > -1 ? r[cBatch] : ""),
        category: cCat > -1 ? (r[cCat] || "").trim() : "",
        desc: (r[cDesc] || "").trim(),
        url: cUrl > -1 ? cleanUrl(r[cUrl]) : "",
        locations
      });
    });
    return { people, missing };
  }

  // eksport do testow w Node
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { parseCSV, buildPeople, splitCities, norm, batchLabel, cleanUrl };
    return;
  }

  // ---------- aplikacja ----------
  const state = { people: [], batch: "all", query: "", markers: {} };
  const $ = id => document.getElementById(id);

  const map = L.map("map", { zoomControl: true, worldCopyJump: true }).setView([50, 12], 4);
  L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
    maxZoom: 18,
    subdomains: "abcd",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);

  function matches(p) {
    if (state.batch !== "all" && p.batch !== state.batch) return false;
    if (state.query && !norm(p.name).includes(state.query)) return false;
    return true;
  }

  function visiblePeople() { return state.people.filter(matches); }

  function groupByCity(people) {
    const groups = {};
    people.forEach(p => p.locations.forEach(loc => {
      if (!groups[loc.key]) groups[loc.key] = { loc, people: [] };
      groups[loc.key].people.push(p);
    }));
    return groups;
  }

  function personHTML(p, cityKey, highlightId) {
    const name = p.url
      ? `<a class="pop-name" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.name)}<span class="li">in ↗</span></a>`
      : `<span class="pop-name">${esc(p.name)}</span>`;
    let multi = "";
    if (p.locations.length > 1) {
      multi = `<div class="pop-multi">📍 Jest w dwóch miejscach: ${esc(p.locations.map(l => l.label).join(" i "))}</div>`;
    }
    const desc = p.desc ? `<div class="pop-desc">${esc(p.desc)}</div>` : "";
    return `<div class="pop-person${p.id === highlightId ? " highlight" : ""}" data-id="${p.id}">${name}<span class="badge">${esc(p.batch)}</span>${desc}${multi}</div>`;
  }

  function popupHTML(group, highlightId) {
    const people = group.people.slice().sort((a, b) => {
      if (a.id === highlightId) return -1;
      if (b.id === highlightId) return 1;
      return a.name.localeCompare(b.name, "pl");
    });
    const n = people.length;
    const word = n === 1 ? "osoba" : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? "osoby" : "osób";
    return `<div class="pop-city">${esc(group.loc.label)}</div>
      <div class="pop-count">${n} ${word}</div>
      <div class="pop-list">${people.map(p => personHTML(p, group.loc.key, highlightId)).join("")}</div>`;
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
      const m = L.marker([g.loc.lat, g.loc.lng], { icon: markerIcon(g.people.length), title: g.loc.label, riseOnHover: true });
      m.bindPopup(() => popupHTML(g, null), { maxWidth: 320, autoPanPadding: [30, 30] });
      m._group = g;
      m.addTo(layer);
      state.markers[g.loc.key] = m;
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
      return `<button class="person" data-id="${p.id}"><div class="name">${esc(p.name)}</div><div class="meta">${esc(p.batch)} · ${esc(where)}</div></button>`;
    }).join("");
  }

  function renderStats() {
    if (!$("stats")) return;
    const vis = visiblePeople();
    const cities = new Set();
    vis.forEach(p => p.locations.forEach(l => cities.add(l.key)));
    const total = state.people.length;
    const c = cities.size;
    const cityWord = c === 1 ? "miasto" : (c % 10 >= 2 && c % 10 <= 4 && (c % 100 < 12 || c % 100 > 14)) ? "miasta" : "miast";
    const few = n => n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14);
    const os = n => n === 1 ? "osoba" : few(n) ? "osoby" : "osób";
    $("stats").textContent = (vis.length === total)
      ? `${total} ${os(total)} w ${c} ${c === 1 ? "mieście" : "miastach"}`
      : `${vis.length} z ${total} ${os(total)} · ${c} ${cityWord}`;
  }

  function renderChips() {
    const batches = Array.from(new Set(state.people.map(p => p.batch)))
      .sort((a, b) => (parseInt(a.replace(/\D/g, ""), 10) || 0) - (parseInt(b.replace(/\D/g, ""), 10) || 0));
    const all = [["all", "Wszyscy"]].concat(batches.map(b => [b, b]));
    $("chips").innerHTML = all.map(([v, label]) =>
      `<button class="chip" data-batch="${esc(v)}" aria-pressed="${state.batch === v}">${esc(label)}</button>`).join("");
  }

  function update(fit) { renderStats(); renderList(); renderMap(fit); renderChips(); }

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
      // po zamknieciu wracamy do zwyklej tresci
      m.once("popupclose", () => m.setPopupContent(() => popupHTML(m._group, null)));
    });
  }

  // ---------- zdarzenia ----------
  let t;
  $("search").addEventListener("input", e => {
    clearTimeout(t);
    t = setTimeout(() => { state.query = norm(e.target.value); update(true); }, 120);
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
  async function loadCSV() {
    if (SHEET_CSV_URL) {
      try {
        const res = await fetch(SHEET_CSV_URL, { cache: "no-store" });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const txt = await res.text();
        if (/^\s*</.test(txt)) throw new Error("Arkusz zwrocil HTML zamiast CSV - sprawdz link publikacji");
        return txt;
      } catch (err) {
        console.warn("Nie udalo sie pobrac arkusza, uzywam kopii zapasowej:", err);
      }
    }
    return window.FALLBACK_CSV || "";
  }

  loadCSV().then(txt => {
    const { people, missing } = buildPeople(txt, window.CITIES || {});
    state.people = people;
    if (missing.length) console.warn("Brak wspolrzednych (dopisz miasto w cities.js):", missing);
    update(true);
    $("loading").remove();
  });
})();
