'use strict';

/* =========================================================
   Kneipenkompass – Web-App
   Daten: OpenStreetMap (Overpass + Nominatim), alles lokal gespeichert
   ========================================================= */

/* ---------- Bier-Katalog ---------- */
const BEERS = [
  { id: 'guinness',   name: 'Guinness',      group: 'Irisch', aliases: ['guinness'] },
  { id: 'kilkenny',   name: 'Kilkenny',      group: 'Irisch', aliases: ['kilkenny'] },
  { id: 'murphys',    name: "Murphy's",      group: 'Irisch', aliases: ['murphy', 'murphys'] },
  { id: 'smithwicks', name: "Smithwick's",   group: 'Irisch', aliases: ['smithwick', 'smithwicks'] },
  { id: 'harp',       name: 'Harp Lager',    group: 'Irisch', aliases: ['harp lager'] },

  { id: 'frueh',      name: 'Früh',          group: 'Kölsch', aliases: ['frueh', 'coelner hofbraeu'] },
  { id: 'gaffel',     name: 'Gaffel',        group: 'Kölsch', aliases: ['gaffel'] },
  { id: 'reissdorf',  name: 'Reissdorf',     group: 'Kölsch', aliases: ['reissdorf'] },
  { id: 'sion',       name: 'Sion',          group: 'Kölsch', aliases: ['sion'] },
  { id: 'muehlen',    name: 'Mühlen',        group: 'Kölsch', aliases: ['muehlen koelsch', 'muehlenkoelsch', 'zur muehlen'] },
  { id: 'paeffgen',   name: 'Päffgen',       group: 'Kölsch', aliases: ['paeffgen'] },
  { id: 'peters',     name: 'Peters',        group: 'Kölsch', aliases: ['peters koelsch', 'peters brauhaus'] },
  { id: 'boennsch',   name: 'Bönnsch',       group: 'Kölsch', aliases: ['boennsch'] },

  { id: 'bitburger',  name: 'Bitburger',     group: 'Pils', aliases: ['bitburger'] },
  { id: 'krombacher', name: 'Krombacher',    group: 'Pils', aliases: ['krombacher'] },
  { id: 'veltins',    name: 'Veltins',       group: 'Pils', aliases: ['veltins'] },
  { id: 'warsteiner', name: 'Warsteiner',    group: 'Pils', aliases: ['warsteiner'] },
  { id: 'jever',      name: 'Jever',         group: 'Pils', aliases: ['jever'] },
  { id: 'radeberger', name: 'Radeberger',    group: 'Pils', aliases: ['radeberger'] },
  { id: 'becks',      name: "Beck's",        group: 'Pils', aliases: ["beck's", 'becks'] },

  { id: 'paulaner',   name: 'Paulaner',      group: 'Hell & Weizen', aliases: ['paulaner'] },
  { id: 'augustiner', name: 'Augustiner',    group: 'Hell & Weizen', aliases: ['augustiner'] },
  { id: 'erdinger',   name: 'Erdinger',      group: 'Hell & Weizen', aliases: ['erdinger'] },
  { id: 'franziskaner', name: 'Franziskaner', group: 'Hell & Weizen', aliases: ['franziskaner'] },
  { id: 'weihenstephaner', name: 'Weihenstephaner', group: 'Hell & Weizen', aliases: ['weihenstephan', 'weihenstephaner'] },

  { id: 'heineken',   name: 'Heineken',      group: 'International', aliases: ['heineken'] },
  { id: 'stella',     name: 'Stella Artois', group: 'International', aliases: ['stella artois'] },
];
const IRISH_BEERS = ['guinness', 'kilkenny', 'murphys'];
const IRISH_RE = /(^|[^a-z])(irish|ireland|dubliner|dublin|shamrock|celtic|galway|limerick|killarney|cork|o'[a-z]+|mc[a-z]{3,})/;

const SRC_RANK  = { fav: 4, osm: 3, name: 2, irish: 1 };
const SRC_LABEL = {
  fav: 'von dir eingetragen',
  osm: 'laut OpenStreetMap',
  name: 'laut Name der Kneipe',
  irish: 'vermutlich (Irish Pub)',
};
const KIND = { pub: 'Kneipe', bar: 'Bar', biergarten: 'Biergarten' };

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

/* ---------- Zustand ---------- */
const STORE_KEY = 'kneipenkompass.v1';
const PUBS_KEY  = 'kneipenkompass.pubs.v1';
const DEFAULT_STATE = { beers: [], customBeers: [], favorites: [], mode: 'nearest' };

const state = loadJSON(STORE_KEY, DEFAULT_STATE);
let pubCache = loadJSON(PUBS_KEY, null);       // {lat, lon, t, radius, pubs}
let pubs = (pubCache && pubCache.pubs) || [];

let pos = null;            // {lat, lon, acc}
let heading = null;        // Grad, 0 = Norden
let headingAcc = null;
let started = false;
let fetching = false;
let lastFetchFail = 0;
let manualTargetId = null;
let target = null;         // aktuelles Ziel (Kandidat)
let targetReason = 'idle';
let arrived = false;
let wakeLock = null;

function loadJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    if (v && typeof v === 'object') return fallback ? Object.assign({}, fallback, v) : v;
  } catch (e) { /* ignorieren */ }
  return fallback ? JSON.parse(JSON.stringify(fallback)) : null;
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
}
function savePubs() {
  try { localStorage.setItem(PUBS_KEY, JSON.stringify(pubCache)); } catch (e) {}
}

/* ---------- Helfer ---------- */
const $ = (sel) => document.querySelector(sel);
const rad = (d) => d * Math.PI / 180;
const deg = (r) => r * 180 / Math.PI;
const norm360 = (a) => ((a % 360) + 360) % 360;

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

function normalize(s) {
  return String(s || '').toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const reCache = new Map();
function beerRegex(beer) {
  const key = beer.id + '|' + beer.aliases.join(',');
  if (!reCache.has(key)) {
    const alt = beer.aliases.map((a) => escRe(normalize(a))).join('|');
    reCache.set(key, new RegExp('(?:^|[^a-z0-9])(?:' + alt + ')(?:[^a-z0-9]|$)'));
  }
  return reCache.get(key);
}

function distance(a, b) {
  const R = 6371000;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function bearing(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
            Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return norm360(deg(Math.atan2(y, x)));
}
function fmtDist(m) {
  if (m == null || isNaN(m)) return '';
  if (m < 1000) return Math.round(m / 5) * 5 + ' m';
  return (m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',') + ' km';
}
function cardinal(b) {
  return ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8];
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

/* ---------- Biere ---------- */
function allBeers() { return BEERS.concat(state.customBeers); }
function beerById(id) { return allBeers().find((b) => b.id === id); }

function detectBeers(p) {
  const m = new Map();
  const set = (id, src) => { if (!m.has(id) || SRC_RANK[src] > SRC_RANK[m.get(id)]) m.set(id, src); };
  const tags = p.tags || {};
  const osmText = normalize([tags.brewery, tags['brewery:note'], tags['drink:beer'], tags.description].filter(Boolean).join(' ; '));
  const nameText = normalize(p.name);
  for (const b of allBeers()) {
    const re = beerRegex(b);
    if (osmText && re.test(osmText)) set(b.id, 'osm');
    if (nameText && re.test(nameText)) set(b.id, 'name');
  }
  if (IRISH_RE.test(nameText) || /irish/.test(normalize(tags.cuisine))) {
    for (const id of IRISH_BEERS) set(id, 'irish');
  }
  if (p.fav && Array.isArray(p.beers)) for (const id of p.beers) if (beerById(id)) set(id, 'fav');
  return m;
}

/* ---------- Kandidaten & Ziel ---------- */
function candidates() {
  const favIds = new Set(state.favorites.map((f) => f.id));
  const pubMap = new Map(pubs.map((p) => [p.id, p]));
  const list = [];
  for (const f of state.favorites) {
    const fresh = pubMap.get(f.id);
    list.push(enrich({ ...f, tags: fresh ? fresh.tags : f.tags, fav: true }));
  }
  for (const p of pubs) if (!favIds.has(p.id)) list.push(enrich({ ...p, fav: false }));
  return list;
}
function enrich(c) {
  c.beerInfo = detectBeers(c);
  c.dist = pos ? distance(pos, c) : null;
  return c;
}

function updateTarget() {
  const list = candidates();
  let t = null, reason;

  if (manualTargetId) {
    t = list.find((c) => c.id === manualTargetId) || null;
    if (t) reason = 'manual'; else manualTargetId = null;
  }
  if (!t) {
    if (!started && !pos) reason = 'idle';
    else if (!pos) reason = 'nopos';
    else {
      let pool = list;
      reason = state.mode;
      if (state.mode === 'favs') {
        pool = list.filter((c) => c.fav);
        if (!pool.length) reason = 'nofavs';
      } else if (state.mode === 'beer') {
        if (!state.beers.length) { pool = []; reason = 'nobeer'; }
        else {
          pool = list.filter((c) => state.beers.some((id) => c.beerInfo.has(id)));
          if (!pool.length) reason = fetching ? 'loading' : 'nobeermatch';
        }
      } else if (!pool.length) {
        reason = fetching ? 'loading' : (lastFetchError ? 'neterr' : 'none');
      }
      if (pool.length) {
        pool.sort((a, b) => a.dist - b.dist);
        t = pool[0];
      }
    }
  }
  target = t;
  targetReason = reason;
  renderTarget();
}

/* ---------- Kompass-Zeichnung ---------- */
const SVGNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  return el;
}
function polar(r, a) {
  return [160 + r * Math.sin(rad(a)), 160 - r * Math.cos(rad(a))];
}
function buildDial() {
  const rose = $('#rose'), ticks = $('#ticks'), labels = $('#labels');
  // Kompassrose
  const point = (a, r, w, light, dark) => {
    const tip = polar(r, a), l = polar(w, a - 45), rr = polar(w, a + 45);
    rose.append(svg('polygon', { points: `160,160 ${tip} ${l}`, fill: light }));
    rose.append(svg('polygon', { points: `160,160 ${tip} ${rr}`, fill: dark }));
  };
  for (const a of [45, 135, 225, 315]) point(a, 66, 11, '#d9c391', '#b49a62');
  for (const a of [0, 90, 180, 270]) point(a, 92, 15, '#3f8a63', '#1d5a41');

  // Striche
  for (let a = 0; a < 360; a += 5) {
    const major = a % 30 === 0, mid = a % 10 === 0;
    const len = major ? 13 : mid ? 8 : 4.5;
    const [x1, y1] = polar(137, a), [x2, y2] = polar(137 - len, a);
    ticks.append(svg('line', {
      x1, y1, x2, y2,
      stroke: a === 0 ? '#a3271f' : '#2b3a2f',
      'stroke-width': major ? 2.2 : mid ? 1.3 : .8,
      'stroke-linecap': 'round',
    }));
  }
  // Beschriftung
  const card = { 0: 'N', 90: 'O', 180: 'S', 270: 'W' };
  for (let a = 0; a < 360; a += 30) {
    const isCard = a in card;
    const [x, y] = polar(isCard ? 110 : 112, a);
    const t = svg('text', {
      x, y, 'text-anchor': 'middle', 'dominant-baseline': 'central',
      transform: `rotate(${a} ${x} ${y})`,
      'font-size': isCard ? 24 : 10.5,
      'font-weight': isCard ? 700 : 500,
      fill: a === 0 ? '#a3271f' : isCard ? '#123a2c' : '#4a5a4e',
    });
    t.textContent = isCard ? card[a] : String(a);
    labels.append(t);
  }
}

/* ---------- Animation ---------- */
let dialAngle = 0, needleAngle = 0;
function approach(cur, goal, k) {
  const d = ((goal - cur) % 360 + 540) % 360 - 180;
  return cur + d * k;
}
function frame(t) {
  const hd = heading == null ? 0 : heading;
  dialAngle = approach(dialAngle, -hd, 0.18);

  let goal;
  if (target && pos) goal = bearing(pos, target) - hd;
  else goal = 25 * Math.sin(t / 700) + 8 * Math.sin(t / 230); // sucht …
  needleAngle = approach(needleAngle, goal, target ? 0.15 : 0.08);

  dialEl.setAttribute('transform', `rotate(${dialAngle.toFixed(2)} 160 160)`);
  needleEl.setAttribute('transform', `rotate(${needleAngle.toFixed(2)} 160 160)`);
  requestAnimationFrame(frame);
}
let dialEl, needleEl;

/* ---------- Sensoren ---------- */
function screenAngle() {
  if (screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
  return typeof window.orientation === 'number' ? window.orientation : 0;
}
function onOrient(e) {
  let hd = null;
  if (typeof e.webkitCompassHeading === 'number' && !isNaN(e.webkitCompassHeading)) {
    hd = e.webkitCompassHeading;                   // iOS
    headingAcc = e.webkitCompassAccuracy;
  } else if (e.absolute && typeof e.alpha === 'number') {
    hd = 360 - e.alpha;                            // Android
  }
  if (hd == null) return;
  heading = norm360(hd + screenAngle());
}

async function startCompass() {
  // iOS: Erlaubnis für Bewegungssensoren MUSS direkt im Tipp angefragt werden
  if (typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function') {
    try {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res === 'granted') window.addEventListener('deviceorientation', onOrient, true);
      else setHint('Ohne Zugriff auf „Bewegung & Ausrichtung“ kann der Kompass nicht drehen. App schließen, neu öffnen und „Erlauben“ tippen.');
    } catch (e) {
      setHint('Kompass-Freigabe fehlgeschlagen: ' + e.message);
    }
  } else if ('ondeviceorientationabsolute' in window) {
    window.addEventListener('deviceorientationabsolute', onOrient, true);
  } else {
    window.addEventListener('deviceorientation', onOrient, true);
  }

  started = true;
  $('#startBtn').hidden = true;
  startGeo();
  requestWakeLock();
  updateTarget();

  setTimeout(() => {
    if (heading == null) setHint('Kein Kompass-Sensor gefunden: Die Nadel zeigt relativ zu Norden (oben = Norden).');
  }, 3500);
}

let geoWatch = null;
function startGeo() {
  if (geoWatch != null) return;
  if (!('geolocation' in navigator)) { setHint('Dein Gerät liefert keinen Standort.'); return; }
  geoWatch = navigator.geolocation.watchPosition(onPos, onPosErr, {
    enableHighAccuracy: true, maximumAge: 5000, timeout: 30000,
  });
}
function onPos(p) {
  pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy };
  if (/Standort|GPS/.test($('#hint').textContent)) setHint('');
  maybeFetch();
  updateTarget();
  renderStatus();
  if (activeView === 'pubs') renderPubs();
}
function onPosErr(err) {
  if (err.code === 1) {
    setHint('Standort blockiert. iPhone: Einstellungen › Datenschutz & Sicherheit › Ortungsdienste › Safari-Websites › „Beim Verwenden der App“.');
  } else if (!pos) {
    setHint('Warte auf GPS … geh am besten kurz nach draußen.');
  }
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
  } catch (e) { /* nicht schlimm */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && started) requestWakeLock();
});

/* ---------- Kneipensuche (OpenStreetMap) ---------- */
const KEEP_TAGS = ['amenity', 'brewery', 'brewery:note', 'drink:beer', 'cuisine', 'description',
  'addr:street', 'addr:housenumber', 'addr:city', 'opening_hours', 'website'];

function timedFetch(url, opts, ms) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, Object.assign({}, opts, { signal: ctrl.signal })).finally(() => clearTimeout(to));
}

// Quelle 1: Overpass (komplette OSM-Daten inkl. Brauerei). Alle Server parallel, der erste gültige gewinnt.
async function overpass(p, radius) {
  const q = `[out:json][timeout:20];nwr["amenity"~"^(pub|bar|biergarten)$"](around:${radius},${p.lat.toFixed(5)},${p.lon.toFixed(5)});out center tags;`;
  const tryOne = async (url) => {
    const resp = await timedFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(q),
    }, 25000);
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const j = JSON.parse(await resp.text());
    if (!Array.isArray(j.elements)) throw new Error('keine Daten');
    if (j.remark && /error|timed out/i.test(j.remark)) throw new Error(j.remark);
    return j.elements.map((el) => {
      const tags = {};
      for (const k of KEEP_TAGS) if (el.tags && el.tags[k]) tags[k] = el.tags[k];
      return {
        id: el.type + '/' + el.id,
        name: (el.tags && el.tags.name) || '',
        lat: el.lat != null ? el.lat : el.center && el.center.lat,
        lon: el.lon != null ? el.lon : el.center && el.center.lon,
        tags,
      };
    }).filter((x) => x.lat != null && x.lon != null);
  };
  return Promise.any(OVERPASS.map(tryOne));
}

// Quelle 2: Photon (komoot), schnell und robust, aber ohne Brauerei-Angaben
const PHOTON_TYPES = { N: 'node', W: 'way', R: 'relation' };
async function photon(p, radiusKm) {
  const url = `https://photon.komoot.io/reverse?lat=${p.lat.toFixed(5)}&lon=${p.lon.toFixed(5)}&radius=${radiusKm}&limit=50` +
    '&osm_tag=amenity:pub&osm_tag=amenity:bar&osm_tag=amenity:biergarten';
  const resp = await timedFetch(url, {}, 12000);
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  const j = await resp.json();
  return (j.features || []).map((f) => {
    const pr = f.properties || {};
    const tags = { amenity: pr.osm_value };
    if (pr.street) tags['addr:street'] = pr.street;
    if (pr.housenumber) tags['addr:housenumber'] = pr.housenumber;
    if (pr.city) tags['addr:city'] = pr.city;
    const c = (f.geometry && f.geometry.coordinates) || [];
    return { id: (PHOTON_TYPES[pr.osm_type] || 'node') + '/' + pr.osm_id, name: pr.name || '', lat: c[1], lon: c[0], tags };
  }).filter((x) => KIND[x.tags.amenity] && isFinite(x.lat) && isFinite(x.lon));
}

function mergePubs(...lists) {
  const m = new Map();
  for (const list of lists) for (const p of list || []) {
    const old = m.get(p.id);
    m.set(p.id, old ? { ...old, ...p, name: p.name || old.name, tags: { ...old.tags, ...p.tags } } : p);
  }
  return [...m.values()];
}

let lastFetchError = '';
function applyPubs(list, center) {
  pubs = list;
  pubCache = { lat: center.lat, lon: center.lon, t: Date.now(), pubs: list };
  savePubs();
  lastFetchError = '';
  updateTarget();
  renderStatus();
  if (activeView === 'pubs') renderPubs();
}

async function maybeFetch(force) {
  if (!pos || fetching) return;
  if (!force) {
    if (Date.now() - lastFetchFail < 20000) return;
    if (pubCache && pubCache.pubs && pubCache.pubs.length && distance(pos, pubCache) < 800 &&
        Date.now() - pubCache.t < 30 * 60e3) return;
  }
  const center = { lat: pos.lat, lon: pos.lon };
  fetching = true;
  renderStatus();
  updateTarget();
  if (activeView === 'pubs') renderPubs();

  let ph = null, ov = null;
  const phP = photon(center, 3)
    .then(async (r) => (r.length >= 5 ? r : mergePubs(r, await photon(center, 10).catch(() => []))))
    .then((r) => { ph = r; if (r.length) applyPubs(mergePubs(r, ov), center); })
    .catch(() => {});
  const ovP = overpass(center, 3000)
    .then(async (r) => (r.length >= 5 ? r : overpass(center, 8000).catch(() => r)))
    .then((r) => { ov = r; if (r.length || !ph) applyPubs(mergePubs(ph, r), center); })
    .catch(() => {});
  await Promise.all([phP, ovP]);
  fetching = false;

  if (ph || ov) {
    if (!(ph && ph.length) && !(ov && ov.length)) applyPubs([], center);
    else if (force) toast(pubs.length + ' Kneipen & Bars gefunden 🍻');
  } else {
    lastFetchFail = Date.now();
    lastFetchError = navigator.onLine === false
      ? 'Kein Internet. Ich versuch’s gleich nochmal.'
      : 'Kneipen-Server gerade nicht erreichbar. Neuer Versuch in 20 Sekunden.';
    if (!pubs.length || force) toast(lastFetchError);
  }
  updateTarget();
  renderStatus();
  if (activeView === 'pubs') renderPubs();
}
setInterval(() => { if (pos && !fetching && (!pubs.length || lastFetchError)) maybeFetch(); }, 20000);

async function nominatim(q) {
  const params = new URLSearchParams({ q, format: 'jsonv2', limit: '8', 'accept-language': 'de' });
  if (pos) {
    const d = 0.3;
    params.set('viewbox', [pos.lon - d, pos.lat + d, pos.lon + d, pos.lat - d].join(','));
  }
  const r = await fetch('https://nominatim.openstreetmap.org/search?' + params.toString());
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  return j.map((x) => ({
    id: x.osm_type + '/' + x.osm_id,
    name: x.name || String(x.display_name).split(',')[0],
    addr: String(x.display_name).split(',').slice(1, 4).join(',').trim(),
    lat: +x.lat, lon: +x.lon,
  }));
}

/* ---------- Stammkneipen ---------- */
function isFav(id) { return state.favorites.some((f) => f.id === id); }
function addFav(c) {
  if (isFav(c.id)) return;
  state.favorites.push({
    id: c.id, name: c.name || 'Kneipe ohne Namen',
    lat: c.lat, lon: c.lon, tags: c.tags || {}, beers: [],
  });
  save();
}
function removeFav(id) {
  state.favorites = state.favorites.filter((f) => f.id !== id);
  if (manualTargetId === id && !pubs.some((p) => p.id === id)) manualTargetId = null;
  save();
}
function toggleFav(c) {
  if (isFav(c.id)) {
    const f = state.favorites.find((x) => x.id === c.id);
    if (f.beers.length && !confirm(`„${f.name}“ aus den Stammkneipen entfernen? Deine Bier-Einträge gehen verloren.`)) return;
    removeFav(c.id);
    toast('Aus Stammkneipen entfernt');
  } else {
    addFav(c);
    toast('★ Stammkneipe gemerkt');
  }
  refreshAll();
}

/* ---------- Rendering ---------- */
let activeView = 'compass';
function showView(v) {
  activeView = v;
  document.querySelectorAll('.view').forEach((el) => el.classList.toggle('active', el.id === 'view-' + v));
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  if (v === 'pubs') renderPubs();
  if (v === 'beer') renderBeers();
}

function refreshAll() {
  updateTarget();
  if (activeView === 'pubs') renderPubs();
  if (activeView === 'beer') renderBeers();
}

function setHint(msg) { $('#hint').textContent = msg; }

function renderStatus() {
  let s = 'Sláinte!';
  if (fetching) s = 'Suche Kneipen in der Nähe …';
  else if (pos) s = `GPS ±${Math.round(pos.acc)} m · ${pubs.length} Kneipen & Bars im Umkreis`;
  if (headingAcc != null && (headingAcc < 0 || headingAcc > 35)) s += ' · Kompass ungenau: Handy in einer 8 schwenken';
  $('#statusLine').textContent = s;
}
setInterval(() => { if (started) renderStatus(); }, 4000);

function renderModes() {
  document.querySelectorAll('.mode').forEach((b) =>
    b.classList.toggle('active', !manualTargetId && b.dataset.mode === state.mode));
}

const REASON_TEXT = {
  idle: 'Kompass noch nicht gestartet',
  nopos: 'Suche deinen Standort …',
  loading: 'Suche Kneipen in der Nähe …',
  none: 'Keine Kneipe im Umkreis. Durststrecke!',
  neterr: 'Kneipen-Server nicht erreichbar, neuer Versuch läuft',
  nofavs: 'Noch keine Stammkneipen',
  nobeer: 'Noch kein Lieblingsbier gewählt',
  nobeermatch: 'Dein Bier ist hier nicht bekannt',
};
const MODE_LABEL = {
  nearest: 'Nächste Kneipe', beer: 'Nächste Kneipe mit deinem Bier',
  favs: 'Nächste Stammkneipe', manual: 'Dein gewähltes Ziel',
};

function renderTarget() {
  renderModes();
  const card = $('#targetCard');
  const actions = $('#tActions');
  const beersEl = $('#tBeers');
  actions.replaceChildren();
  beersEl.replaceChildren();

  if (!target) {
    card.classList.remove('arrived');
    $('#tLabel').textContent = MODE_LABEL[state.mode] || 'Ziel';
    $('#tName').textContent = REASON_TEXT[targetReason] || '–';
    $('#tDist').textContent = '';
    let sub = '';
    if (targetReason === 'nofavs') {
      sub = 'Leg im Tab „Kneipen“ welche an.';
      actions.append(h('button', { class: 'small', onclick: () => showView('pubs') }, 'Zu den Kneipen'));
    } else if (targetReason === 'nobeer') {
      sub = 'Im Tab „Bier“ auswählen.';
      actions.append(h('button', { class: 'small', onclick: () => showView('beer') }, 'Bier wählen'));
    } else if (targetReason === 'nobeermatch') {
      sub = 'Trag bei deinen Stammkneipen ein, wo es dein Bier gibt.';
      actions.append(h('button', { class: 'small', onclick: () => showView('pubs') }, 'Stammkneipen'));
      actions.append(h('button', { class: 'small ghost', onclick: () => setMode('nearest') }, 'Nächste Kneipe'));
    }
    $('#tSub').textContent = sub;
    return;
  }

  const d = target.dist;
  const arriveRadius = Math.max(20, Math.min(pos ? pos.acc : 30, 45));
  const isThere = d != null && d < arriveRadius;
  if (isThere && !arrived) toast('Angekommen! Sláinte! 🍻');
  arrived = isThere;
  card.classList.toggle('arrived', isThere);

  $('#tLabel').textContent = (target.fav ? '★ ' : '') + (MODE_LABEL[targetReason] || 'Ziel');
  $('#tName').textContent = target.name || 'Kneipe ohne Namen';
  $('#tDist').textContent = isThere ? 'Du bist da! 🍻' :
    fmtDist(d) + (pos ? '  ' + cardinal(bearing(pos, target)) : '');
  $('#tSub').textContent = KIND[target.tags && target.tags.amenity] || (target.fav ? 'Stammkneipe' : '');

  for (const chip of beerChips(target, 5)) beersEl.append(chip);

  if (manualTargetId) {
    actions.append(h('button', { class: 'small ghost', onclick: () => { manualTargetId = null; updateTarget(); } }, '✕ Ziel lösen'));
  }
  actions.append(h('button', { class: 'small ghost', onclick: () => openPub(target.id) }, 'Details'));
  actions.append(h('a', {
    class: 'small ghost', style: 'text-decoration:none',
    href: `https://maps.apple.com/?daddr=${target.lat},${target.lon}&dirflg=w`,
  }, 'Karte'));
}

function beerChips(c, max) {
  const entries = [...c.beerInfo.entries()];
  entries.sort((a, b) => {
    const am = state.beers.includes(a[0]) ? 1 : 0, bm = state.beers.includes(b[0]) ? 1 : 0;
    return bm - am || SRC_RANK[b[1]] - SRC_RANK[a[1]];
  });
  return entries.slice(0, max || 99).map(([id, src]) => {
    const b = beerById(id);
    const mine = state.beers.includes(id);
    const guess = src === 'irish' || src === 'name';
    return h('span', {
      class: 'chip' + (mine ? ' on' : '') + (guess ? ' guess' : ''),
      title: SRC_LABEL[src],
    }, b.name + (src === 'irish' ? '?' : ''));
  });
}

function pubRow(c) {
  const kind = KIND[c.tags && c.tags.amenity] || 'Stammkneipe';
  const chips = beerChips(c, 4);
  return h('div', { class: 'row', onclick: () => openPub(c.id) },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, c.name || 'Kneipe ohne Namen'),
      h('div', { class: 'row-sub' }, kind + (c.dist != null ? ' · ' + fmtDist(c.dist) : '')),
      chips.length ? h('div', { class: 'chips' }, chips) : null,
    ),
    h('button', {
      class: 'star' + (c.fav ? ' on' : ''), 'aria-label': 'Stammkneipe',
      onclick: (e) => { e.stopPropagation(); toggleFav(c); },
    }, c.fav ? '★' : '☆'),
  );
}

function renderPubs() {
  const list = candidates();
  const byDist = (a, b) => (a.dist ?? 1e12) - (b.dist ?? 1e12);
  const favs = list.filter((c) => c.fav).sort(byDist);
  const near = list.filter((c) => !c.fav).sort(byDist).slice(0, 50);

  const favList = $('#favList');
  favList.replaceChildren(...(favs.length ? favs.map(pubRow) :
    [h('div', { class: 'empty' }, 'Noch keine Stammkneipen. Tipp unten auf ☆ oder oben auf „+ Hinzufügen“.')]));

  const nearList = $('#nearList');
  let emptyText = 'Keine Kneipen gefunden.';
  if (!pos && !pubs.length) emptyText = 'Starte zuerst den Kompass, damit ich weiß, wo du bist.';
  else if (fetching) emptyText = 'Suche Kneipen in der Nähe …';
  else if (lastFetchError) emptyText = lastFetchError;
  nearList.replaceChildren(...(near.length ? near.map(pubRow) : [h('div', { class: 'empty' }, emptyText)]));
}

function renderBeers() {
  const wrap = $('#beerGroups');
  wrap.replaceChildren();
  const groups = {};
  for (const b of allBeers()) (groups[b.group] = groups[b.group] || []).push(b);
  for (const [g, beers] of Object.entries(groups)) {
    wrap.append(h('div', { class: 'beer-group' },
      h('h3', null, g),
      h('div', { class: 'chips' }, beers.map((b) => {
        const on = state.beers.includes(b.id);
        const isCustom = b.id.startsWith('c:');
        return h('button', {
          class: 'chip' + (on ? ' on' : ''),
          onclick: () => toggleBeer(b.id),
        }, b.name, isCustom ? h('span', {
          class: 'x', onclick: (e) => { e.stopPropagation(); removeCustomBeer(b.id); },
        }, '✕') : null);
      })),
    ));
  }
}

function toggleBeer(id) {
  const i = state.beers.indexOf(id);
  if (i >= 0) state.beers.splice(i, 1); else state.beers.push(id);
  save();
  renderBeers();
  updateTarget();
}
function addCustomBeer(name) {
  name = name.trim();
  if (!name) return;
  const id = 'c:' + normalize(name).replace(/[^a-z0-9]+/g, '-');
  if (beerById(id)) { toast('Gibt’s schon'); return; }
  state.customBeers.push({ id, name, group: 'Eigene', aliases: [name] });
  state.beers.push(id);
  save();
  renderBeers();
  updateTarget();
}
function removeCustomBeer(id) {
  state.customBeers = state.customBeers.filter((b) => b.id !== id);
  state.beers = state.beers.filter((b) => b !== id);
  for (const f of state.favorites) f.beers = f.beers.filter((b) => b !== id);
  save();
  renderBeers();
  updateTarget();
}

function setMode(m) {
  state.mode = m;
  manualTargetId = null;
  save();
  updateTarget();
}

/* ---------- Bottom Sheet ---------- */
function openSheet(nodes) {
  $('#sheetBody').replaceChildren(...nodes);
  const s = $('#sheet');
  s.classList.remove('hidden');
  requestAnimationFrame(() => requestAnimationFrame(() => s.classList.add('open')));
}
function closeSheet() {
  const s = $('#sheet');
  s.classList.remove('open');
  setTimeout(() => s.classList.add('hidden'), 260);
}

function findCandidate(id) { return candidates().find((c) => c.id === id); }

function openPub(id) {
  const c = findCandidate(id);
  if (!c) return;
  const t = c.tags || {};
  const addr = [[t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' '), t['addr:city']].filter(Boolean).join(', ');
  const nodes = [
    h('h2', null, c.name || 'Kneipe ohne Namen'),
    h('div', { class: 'meta' },
      [KIND[t.amenity] || 'Stammkneipe', c.dist != null ? fmtDist(c.dist) + ' entfernt' : null].filter(Boolean).join(' · '),
      addr ? h('div', null, addr) : null,
      t.opening_hours ? h('div', null, 'Öffnungszeiten: ' + t.opening_hours) : null,
    ),
  ];

  const detected = [...c.beerInfo.entries()];
  if (detected.length) {
    nodes.push(h('div', { class: 'beer-group' }, h('h3', null, 'Bier hier')));
    for (const [bid, src] of detected) {
      const b = beerById(bid);
      nodes.push(h('div', { class: 'src' }, '🍺 ', h('b', null, b.name), ' · ' + SRC_LABEL[src]));
    }
  }

  if (c.fav) {
    const fav = state.favorites.find((f) => f.id === c.id);
    nodes.push(h('div', { class: 'beer-group' }, h('h3', null, 'Was gibt’s hier? (antippen)')));
    nodes.push(h('div', { class: 'chips' }, allBeers().map((b) => h('button', {
      class: 'chip' + (fav.beers.includes(b.id) ? ' on' : ''),
      onclick: () => {
        const i = fav.beers.indexOf(b.id);
        if (i >= 0) fav.beers.splice(i, 1); else fav.beers.push(b.id);
        save();
        updateTarget();
        openPub(c.id);
      },
    }, b.name))));
  } else {
    nodes.push(h('p', { class: 'src' }, 'Als Stammkneipe merken, um selbst einzutragen, welches Bier es hier gibt.'));
  }

  nodes.push(h('div', { class: 'btns' },
    h('button', {
      class: 'primary', onclick: () => {
        manualTargetId = c.id;
        closeSheet();
        showView('compass');
        updateTarget();
        if (!started) toast('Tipp auf „Kompass starten“');
      },
    }, '🧭 Hierhin führen'),
    h('button', {
      class: 'small', onclick: () => { toggleFav(c); openPub(c.id); },
    }, c.fav ? 'Aus Stammkneipen entfernen' : '☆ Als Stammkneipe merken'),
    h('a', {
      class: 'small ghost', style: 'text-align:center;text-decoration:none',
      href: `https://maps.apple.com/?daddr=${c.lat},${c.lon}&dirflg=w`,
    }, 'In Apple Karten öffnen'),
  ));
  openSheet(nodes);
}

function openAddPub() {
  const searchInput = h('input', { type: 'search', placeholder: 'Name, z. B. „Irish Pub Troisdorf“', enterkeyhint: 'search' });
  const results = h('div');
  const nameInput = h('input', { type: 'text', placeholder: 'Name der Kneipe' });

  const doSearch = async () => {
    const q = searchInput.value.trim();
    if (!q) return;
    searchInput.blur();
    results.replaceChildren(h('div', { class: 'src' }, 'Suche …'));
    try {
      const res = await nominatim(q);
      if (!res.length) { results.replaceChildren(h('div', { class: 'src' }, 'Nichts gefunden.')); return; }
      results.replaceChildren(...res.map((r) => h('div', {
        class: 'result', onclick: () => {
          const known = pubs.find((p) => p.id === r.id);
          addFav(known || { ...r, tags: {} });
          toast('★ ' + r.name + ' gemerkt');
          refreshAll();
          openPub(r.id);
        },
      }, h('b', null, r.name), h('div', null,
        r.addr + (pos ? ' · ' + fmtDist(distance(pos, r)) : '')))));
    } catch (e) {
      results.replaceChildren(h('div', { class: 'src' }, 'Suche fehlgeschlagen. Kein Netz?'));
    }
  };
  searchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });

  openSheet([
    h('h2', null, 'Stammkneipe hinzufügen'),
    h('div', { class: 'add-row' }, searchInput, h('button', { class: 'small', onclick: doSearch }, 'Suchen')),
    results,
    h('div', { class: 'divider' }, '– oder –'),
    h('div', { class: 'meta' }, 'Du stehst gerade drin? Dann speicher einfach deinen Standort:'),
    h('div', { class: 'add-row' }, nameInput, h('button', {
      class: 'small', onclick: () => {
        const name = nameInput.value.trim();
        if (!name) { toast('Gib der Kneipe einen Namen'); return; }
        if (!pos) { toast('Noch kein Standort. Starte zuerst den Kompass.'); return; }
        const id = 'own/' + Date.now();
        addFav({ id, name, lat: pos.lat, lon: pos.lon, tags: {} });
        toast('★ ' + name + ' gemerkt');
        refreshAll();
        openPub(id);
      },
    }, 'Hier speichern')),
  ]);
}

/* ---------- Start ---------- */
function init() {
  dialEl = $('#dial');
  needleEl = $('#needle');
  buildDial();

  document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
  document.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $('#startBtn').addEventListener('click', startCompass);
  $('#addPubBtn').addEventListener('click', openAddPub);
  $('#refreshBtn').addEventListener('click', () => {
    if (!pos) { toast('Starte zuerst den Kompass'); return; }
    maybeFetch(true);
    renderPubs();
  });
  $('#sheetBackdrop').addEventListener('click', closeSheet);
  $('#addBeerBtn').addEventListener('click', () => { addCustomBeer($('#customBeer').value); $('#customBeer').value = ''; });
  $('#customBeer').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { addCustomBeer(e.target.value); e.target.value = ''; }
  });
  $('#resetBtn').addEventListener('click', () => {
    if (!confirm('Wirklich alle Stammkneipen, Biere und Einstellungen löschen?')) return;
    localStorage.removeItem(STORE_KEY);
    localStorage.removeItem(PUBS_KEY);
    location.reload();
  });

  // Standort schon freigegeben? Dann direkt loslegen (Kompass braucht auf iOS trotzdem einen Tipp)
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'geolocation' }).then((p) => {
      if (p.state === 'granted') startGeo();
    }).catch(() => {});
  }

  updateTarget();
  renderStatus();
  requestAnimationFrame(frame);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
