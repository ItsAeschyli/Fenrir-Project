// Veri servisleri: tahmin dosyaları, yerel sunucu, sınırlar, rakım, arama ve tarayıcı önbelleği.
import { L, LANG } from "../core/i18n.js";
import * as E from "../engine/engine.js";
const DB_NAME = "aiolus_geo_v3";
const DB_VER = 1;
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (!window.indexedDB) return resolve(null);
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  return dbPromise;
}

async function cacheGet(key) {
  const db = await openDB();
  if (!db) return null;
  return new Promise(res => {
    try {
      const tx = db.transaction("kv", "readonly");
      const r = tx.objectStore("kv").get(key);
      r.onsuccess = () => res(r.result ?? null);
      r.onerror = () => res(null);
    } catch { res(null); }
  });
}

async function cacheSet(key, val) {
  const db = await openDB();
  if (!db) return false;
  return new Promise(res => {
    try {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put(val, key);
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    } catch { res(false); }
  });
}

async function cacheKeys() {
  const db = await openDB();
  if (!db) return [];
  return new Promise(res => {
    try {
      const tx = db.transaction("kv", "readonly");
      const r = tx.objectStore("kv").getAllKeys();
      r.onsuccess = () => res(r.result || []);
      r.onerror = () => res([]);
    } catch { res([]); }
  });
}

async function cacheClear() {
  const db = await openDB();
  if (!db) return;
  return new Promise(res => {
    try {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").clear();
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    } catch { res(false); }
  });
}

// --- Geometri Yardımcıları ---
function ringCentroid(ring) {
  let sx = 0, sy = 0, n = ring.length;
  if (!n) return [35, 39];
  for (const p of ring) { sx += p[0]; sy += p[1]; }
  return [sx / n, sy / n];
}

function ringAreaKm2(ring) {
  if (!ring || ring.length < 3) return 1;
  let latAvg = 0;
  for (const p of ring) latAvg += p[1];
  latAvg /= ring.length;
  const kx = 111.32 * Math.cos(latAvg * Math.PI / 180);
  const ky = 110.574;
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += (ring[j][0] * kx) * (ring[i][1] * ky) - (ring[i][0] * kx) * (ring[j][1] * ky);
  }
  return Math.max(0.05, Math.abs(sum) / 2);
}

function geomMetrics(geom) {
  if (!geom) return { lat: 39, lon: 35, area: 10, bbox: [34, 38, 36, 40] };
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : [];
  let bestRing = null, bestA = -1, totalA = 0;
  let minX = 999, minY = 999, maxX = -999, maxY = -999;
  for (const poly of polys) {
    if (!poly || !poly[0]) continue;
    const r = poly[0];
    const a = ringAreaKm2(r);
    totalA += a;
    if (a > bestA) { bestA = a; bestRing = r; }
    for (const p of r) {
      if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
    }
  }
  const c = bestRing ? ringCentroid(bestRing) : [35, 39];
  return { lon: +c[0].toFixed(5), lat: +c[1].toFixed(5), area: +Math.max(0.1, totalA).toFixed(2), bbox: [minX, minY, maxX, maxY] };
}

// Overpass relation outer ways -> stitched GeoJSON MultiPolygon/Polygon
function stitchWaysToRings(ways, maxPts = 260) {
  const segs = ways
    .map(w => (w.geometry || []).map(pt => [pt.lon, pt.lat]))
    .filter(s => s.length >= 2);
  const rings = [];
  const samePt = (a, b) => Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4;
  const used = new Array(segs.length).fill(false);

  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    let chain = segs[i].slice();
    let grew = true;
    while (grew) {
      grew = false;
      const head = chain[0], tail = chain[chain.length - 1];
      if (chain.length >= 4 && samePt(head, tail)) break;
      for (let j = 0; j < segs.length; j++) {
        if (used[j]) continue;
        const s = segs[j], s0 = s[0], s1 = s[s.length - 1];
        if (samePt(tail, s0)) { chain = chain.concat(s.slice(1)); used[j] = true; grew = true; break; }
        if (samePt(tail, s1)) { chain = chain.concat(s.slice(0, -1).reverse()); used[j] = true; grew = true; break; }
        if (samePt(head, s1)) { chain = s.slice(0, -1).concat(chain); used[j] = true; grew = true; break; }
        if (samePt(head, s0)) { chain = s.slice(1).reverse().concat(chain); used[j] = true; grew = true; break; }
      }
    }
    if (chain.length >= 4) {
      if (!samePt(chain[0], chain[chain.length - 1])) chain.push(chain[0]);
      // hafif nokta sadeleştirme
      if (chain.length > maxPts) {
        const target = Math.max(40, Math.round(maxPts * 0.72));
        const step = Math.ceil(chain.length / target);
        const simp = [];
        for (let k = 0; k < chain.length - 1; k += step) simp.push(chain[k]);
        simp.push(chain[0]);
        chain = simp;
      }
      rings.push(chain);
    }
  }
  return rings;
}

function overpassToGeoJSON(data, levelTag, maxPts = 260) {
  const features = [];
  for (const el of (data.elements || [])) {
    if (el.type !== "relation" || !el.members || !el.tags || !el.tags.name) continue;
    const outers = el.members.filter(m => m.type === "way" && (m.role === "outer" || m.role === "") && m.geometry);
    const rings = stitchWaysToRings(outers, maxPts);
    if (!rings.length) continue;
    const geom = rings.length === 1
      ? { type: "Polygon", coordinates: [rings[0]] }
      : { type: "MultiPolygon", coordinates: rings.map(r => [r]) };
    const meta = geomMetrics(geom);
    features.push({
      type: "Feature",
      properties: {
        osm_id: String(el.id),
        name: el.tags.name,
        admin_level: levelTag,
        pop: el.tags.population ? parseInt(String(el.tags.population).replace(/[^0-9]/g, ""), 10) || null : null,
        lat: meta.lat, lon: meta.lon, area: meta.area, bbox: meta.bbox
      },
      geometry: geom
    });
  }
  return { type: "FeatureCollection", features };
}

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
];

// İkinci sunucu 5 saniye sonra devreye girer; ilk yanıt veren kullanılır
async function queryOverpass(ql) {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 30000);
  const ask = async (ep, i) => {
    if (i) await new Promise(r => setTimeout(r, 5000 * i));
    const r = await fetch(ep, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: "data=" + encodeURIComponent(ql),
      signal: ctrl.signal
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  };
  try {
    return await Promise.any(OVERPASS_ENDPOINTS.map(ask));
  } catch (e) {
    console.warn("Overpass:", (e.errors || [e]).map(x => x.message).join(" · "));
    throw new Error(L("OpenStreetMap sınır sunucusu şu an yanıt vermiyor, birazdan yeniden deneyin", "the OpenStreetMap boundary server is not responding, try again shortly"));
  } finally {
    clearTimeout(tid);
    ctrl.abort();
  }
}

// Seçili ilin/eyaletin TÜM ilçelerini çek ve IndexedDB'ye kaydet
async function fetchDistrictsForProvince(prov) {
  const cacheKey = "dist:" + prov.key;
  const cached = await cacheGet(cacheKey);
  if (cached && cached.features && cached.features.length) return { fc: cached, fromCache: true };

  const [minX, minY, maxX, maxY] = prov.bbox || [prov.lon - 0.9, prov.lat - 0.7, prov.lon + 0.9, prov.lat + 0.7];
  const esc = s => String(s).replace(/"/g, "");
  const ql = `[out:json][timeout:25];
area["boundary"="administrative"]["admin_level"="4"]["name"~"^${esc(prov.name)}$",i]->.p;
(relation(area.p)["boundary"="administrative"]["admin_level"="6"];);
out geom;`;
  let fc = null;
  try {
    const raw = await queryOverpass(ql);
    fc = overpassToGeoJSON(raw, 6);
  } catch { fc = null; }
  if (!fc || !fc.features.length) {
    // bbox yedeği
    const ql2 = `[out:json][timeout:25];relation["boundary"="administrative"]["admin_level"="6"](${minY},${minX},${maxY},${maxX});out geom;`;
    const raw2 = await queryOverpass(ql2);
    fc = overpassToGeoJSON(raw2, 6);
  }
  if (fc && fc.features.length) {
    await cacheSet(cacheKey, fc);
    return { fc, fromCache: false };
  }
  throw new Error(L(`${prov.name} için ilçe sınırı bulunamadı`, `no district boundaries found for ${prov.name}`));
}

async function fetchDistrictsForRegion(country, region) {
  if (!country || country.iso2 === "TR") return fetchDistrictsForProvince(region);

  const cacheKey = `dist:${country.iso2}:${region.key}`;
  const cached = await cacheGet(cacheKey);
  if (cached && cached.features && cached.features.length) return { fc: cached, fromCache: true };

  const [minX, minY, maxX, maxY] = region.bbox || [region.lon - 0.9, region.lat - 0.7, region.lon + 0.9, region.lat + 0.7];
  const esc = s => String(s).replace(/"/g, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const stateLvl = country.stateLvl || 4;
  const distLvls = (country.distLvl && country.distLvl.length) ? country.distLvl : [6, 7, 8];
  const rName = esc(region.osmName || region.name);

  const areaHeader = region.osmId
    ? `area(${3600000000 + Number(region.osmId)})->.p;`
    : `area["ISO3166-1"="${country.iso2}"]["admin_level"="2"]->.c;
area(area.c)["boundary"="administrative"]["admin_level"="${stateLvl}"]["name"~"^${rName}$",i]->.p;`;

  let netErr = null; // sunucu kapalıysa bütün seviyeleri tek tek beklemeyelim
  for (const dLvl of distLvls) {
    if (netErr) break;
    try {
      const ql = `[out:json][timeout:26];
${areaHeader}
(relation(area.p)["boundary"="administrative"]["admin_level"="${dLvl}"];);
out geom;`;
      const raw = await queryOverpass(ql);
      const fc = overpassToGeoJSON(raw, dLvl, 200);
      if (fc && fc.features.length) {
        await cacheSet(cacheKey, fc);
        return { fc, fromCache: false };
      }
    } catch (e) { netErr = e; }
  }

  // bbox yedek sorgusu (merkezi region.bbox içinde kalanları filtrele)
  if (netErr) throw netErr;
  for (const dLvl of distLvls) {
    try {
      const pad = 0.08;
      const ql2 = `[out:json][timeout:26];relation["boundary"="administrative"]["admin_level"="${dLvl}"](${minY},${minX},${maxY},${maxX});out geom;`;
      const raw2 = await queryOverpass(ql2);
      const fc2 = overpassToGeoJSON(raw2, dLvl, 200);
      fc2.features = fc2.features.filter(f => {
        const p = f.properties;
        return p.lon >= minX - pad && p.lon <= maxX + pad && p.lat >= minY - pad && p.lat <= maxY + pad;
      });
      if (fc2.features.length) {
        await cacheSet(cacheKey, fc2);
        return { fc: fc2, fromCache: false };
      }
    } catch { /* sonraki seviye */ }
  }

  throw new Error(L(`${region.name} için ilçe sınırı bulunamadı`, `no district boundaries found for ${region.name}`));
}

// Yerel mahalle dosyası (data/mahalle/<il>.json): OSM sınırı + TÜİK nüfusu, mahData ile aynı delta kodlaması
const LOCAL_MAH = new Map();
async function localMahalle(provKey, distKey) {
  if (!LOCAL_MAH.has(provKey)) {
    LOCAL_MAH.set(provKey, fetch(`/data/mahalle/${provKey}.json`).then(r => r.ok ? r.json() : null).catch(() => null));
  }
  const data = await LOCAL_MAH.get(provKey);
  const recs = data && data.d[distKey];
  if (!recs || !recs.length) return null;
  const q = data.q;
  return { type: "FeatureCollection", features: recs.map(rec => {
    const coordinates = rec.g.map(poly => poly.map(fl => {
      let x = fl[0], y = fl[1];
      const ring = [[x / q, y / q]];
      for (let i = 2; i < fl.length; i += 2) { x += fl[i]; y += fl[i + 1]; ring.push([x / q, y / q]); }
      ring.push(ring[0]);
      return ring;
    }));
    const geometry = { type: "MultiPolygon", coordinates };
    const gm = geomMetrics(geometry);
    return { type: "Feature", geometry, properties: { name: rec.n, pop: rec.p || null, lat: rec.c[0], lon: rec.c[1], area: gm.area, bbox: gm.bbox } };
  }) };
}

// Seçili ilçenin mahalleleri: önce yerel dosya, yoksa Overpass (admin_level=8, yedek 8|9|10)
async function fetchMahalleForDistrict(prov, dist) {
  if (dist.isTurkey) {
    const local = await localMahalle(prov.key, dist.key);
    if (local) return { fc: local, fromCache: true };
  }
  const cacheKey = `mah:${prov.key}:${dist.key}`;
  const cached = await cacheGet(cacheKey);
  if (cached && cached.features && cached.features.length) return { fc: cached, fromCache: true };

  const [minX, minY, maxX, maxY] = dist.bbox || [dist.lon - 0.25, dist.lat - 0.2, dist.lon + 0.25, dist.lat + 0.2];
  const ql = `[out:json][timeout:25];
(relation["boundary"="administrative"]["admin_level"="8"](${minY},${minX},${maxY},${maxX}););
out geom;`;
  const raw = await queryOverpass(ql);
  let fc = overpassToGeoJSON(raw, 8);
  // Sadece merkez noktası ilçe bbox içinde kalanları filtrele
  fc.features = fc.features.filter(f => {
    const p = f.properties;
    return p.lon >= minX - 0.05 && p.lon <= maxX + 0.05 && p.lat >= minY - 0.05 && p.lat <= maxY + 0.05;
  });
  if (fc.features.length) {
    await cacheSet(cacheKey, fc);
    return { fc, fromCache: false };
  }
  // osm_id varsa area bazlı ikinci deneme (8, ardından 8|9|10)
  if (dist.osmId) {
    const areaId = 3600000000 + Number(dist.osmId);
    for (const lvlExpr of ['["admin_level"="8"]', '["admin_level"~"^(8|9|10)$"]']) {
      try {
        const ql2 = `[out:json][timeout:25];area(${areaId})->.d;relation(area.d)["boundary"="administrative"]${lvlExpr};out geom;`;
        const raw2 = await queryOverpass(ql2);
        fc = overpassToGeoJSON(raw2, 8);
        if (fc.features.length) {
          await cacheSet(cacheKey, fc);
          return { fc, fromCache: false };
        }
      } catch { /* devam */ }
    }
  }
  // Son yedek: bbox içinde 8|9|10
  try {
    const ql3 = `[out:json][timeout:25];(relation["boundary"="administrative"]["admin_level"~"^(8|9|10)$"](${minY},${minX},${maxY},${maxX}););out geom;`;
    const raw3 = await queryOverpass(ql3);
    fc = overpassToGeoJSON(raw3, 8);
    fc.features = fc.features.filter(f => {
      const p = f.properties;
      return p.lon >= minX - 0.05 && p.lon <= maxX + 0.05 && p.lat >= minY - 0.05 && p.lat <= maxY + 0.05;
    });
    if (fc.features.length) {
      await cacheSet(cacheKey, fc);
      return { fc, fromCache: false };
    }
  } catch { /* hata aşağıda fırlatılır */ }
  throw new Error(L(`${dist.name} için OSM mahalle sınırı bulunamadı`, `no OSM neighbourhood boundaries found for ${dist.name}`));
}

// --- Genel HTTP JSON Yardımcıları ---

// --- AWS Mapzen Terrarium DEM PNG Tile Çözücü (Ücretsiz, Anahtarsız, Küresel 30m, CORS *) ---
// Yükseklik formülü: elevation_m = (R * 256 + G + B / 256) - 32768
const TILE_CACHE = new Map();

function latLonToTilePixel(lat, lon, zoom) {
  const n = Math.pow(2, zoom);
  const latClamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = latClamped * Math.PI / 180;
  const xFloat = ((lon + 180) / 360) * n * 256;
  const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n * 256;
  const tx = Math.max(0, Math.min(n - 1, Math.floor(xFloat / 256)));
  const ty = Math.max(0, Math.min(n - 1, Math.floor(yFloat / 256)));
  const px = Math.max(0, Math.min(255, Math.floor(xFloat - tx * 256)));
  const py = Math.max(0, Math.min(255, Math.floor(yFloat - ty * 256)));
  return { tx, ty, px, py };
}

function loadTerrariumTile(zoom, tx, ty) {
  const key = `${zoom}/${tx}/${ty}`;
  if (TILE_CACHE.has(key)) return TILE_CACHE.get(key);
  const p = new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = setTimeout(() => resolve(null), 9000);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        resolve(ctx.getImageData(0, 0, 256, 256).data);
      } catch { resolve(null); }
    };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${tx}/${ty}.png`;
  });
  TILE_CACHE.set(key, p);
  return p;
}

async function fetchBatchElevations(points, zoom = 11) {
  const res = new Array(points.length).fill(null);
  const groups = new Map();
  points.forEach((pt, idx) => {
    if (pt == null || pt.lat == null || pt.lon == null) return;
    const tp = latLonToTilePixel(pt.lat, pt.lon, zoom);
    const gk = `${zoom}/${tp.tx}/${tp.ty}`;
    if (!groups.has(gk)) groups.set(gk, { tx: tp.tx, ty: tp.ty, items: [] });
    groups.get(gk).items.push({ idx, px: tp.px, py: tp.py });
  });

  await Promise.all([...groups.values()].map(async g => {
    const data = await loadTerrariumTile(zoom, g.tx, g.ty);
    if (!data) return;
    for (const it of g.items) {
      const off = (it.py * 256 + it.px) * 4;
      const elev = (data[off] * 256 + data[off + 1] + data[off + 2] / 256) - 32768;
      if (!isNaN(elev) && elev > -500 && elev < 9000) res[it.idx] = Math.round(elev * 10) / 10;
    }
  }));
  return res;
}

// Tek bir nokta için 5 noktalı (+500m K/G/D/B) yerel AWS Terrarium DEM eğim ve çukurluk analizi
async function fetchLocalTopology(lat, lon) {
  const dLat = 0.0045; // ~500m
  const dLon = 0.0045 / Math.max(0.3, Math.cos(lat * Math.PI / 180));
  const pts = [
    { lat, lon },
    { lat: lat + dLat, lon },
    { lat: lat - dLat, lon },
    { lat, lon: lon + dLon },
    { lat, lon: lon - dLon }
  ];
  const el = await fetchBatchElevations(pts, 12);
  if (el[0] == null) return null;
  const e0 = el[0];
  const nbs = el.slice(1).filter(v => v != null);
  if (!nbs.length) return { elev: Math.round(e0), slope: 4.0, rel: 0 };
  const dzNS = (el[1] != null && el[2] != null) ? (el[1] - el[2]) / 1000 : 0;
  const dzEW = (el[3] != null && el[4] != null) ? (el[3] - el[4]) / 1000 : 0;
  const slope = +(Math.hypot(dzNS, dzEW) * 100).toFixed(1);
  const avgNb = nbs.reduce((a, b) => a + b, 0) / nbs.length;
  const rel = +(e0 - avgNb).toFixed(1);
  return { elev: Math.round(e0), slope, rel };
}

// Komşuluk + yerel eğim türetme (bir ilçedeki mahalleler için)
async function enrichMahalleTopology(provKey, distKey, mahList) {
  const cacheKey = `topo:${provKey}:${distKey}`;
  const cached = await cacheGet(cacheKey);
  if (cached && cached.length === mahList.length) {
    mahList.forEach((m, i) => Object.assign(m, cached[i]));
    return true;
  }
  const elevs = await fetchBatchElevations(mahList, 11);
  const nbs = mahList.map(() => []);
  for (let i = 0; i < mahList.length; i++) {
    const a = mahList[i].bbox;
    if (!a) continue;
    for (let j = i + 1; j < mahList.length; j++) {
      const b = mahList[j].bbox;
      if (!b) continue;
      if (a[0] <= b[2] + 0.003 && a[2] >= b[0] - 0.003 && a[1] <= b[3] + 0.003 && a[3] >= b[1] - 0.003) {
        nbs[i].push(j); nbs[j].push(i);
      }
    }
  }
  const d8 = E.buildD8Flow(mahList, (_, i) => elevs[i], (_, i) => nbs[i]);
  const packed = mahList.map((m, i) => {
    const e0 = elevs[i];
    let slSum = 0, slCnt = 0, nbSum = 0;
    for (const j of nbs[i]) {
      if (e0 != null && elevs[j] != null) {
        const distM = Math.max(120, Math.hypot((m.lon - mahList[j].lon) * 88000, (m.lat - mahList[j].lat) * 111300));
        slSum += Math.abs(e0 - elevs[j]) / distM * 100;
        nbSum += elevs[j];
        slCnt++;
      }
    }
    const res = {
      elev: e0 != null ? Math.round(e0) : (m.elev ?? 50),
      slope: slCnt ? +(slSum / slCnt).toFixed(1) : (m.slope ?? 5.0),
      rel: slCnt ? +(e0 - nbSum / slCnt).toFixed(1) : 0,
      terrSrc: e0 != null ? "" : L("ilçe değeri", "district value"),
      acc: d8.acc[i] || 1,
      downIdx: d8.down[i],
      nb: nbs[i]
    };
    Object.assign(m, res);
    return res;
  });
  // Rakım karoları gelmediyse yedek değerler kalıcı saklanmaz
  if (elevs.every(v => v != null)) await cacheSet(cacheKey, packed);
  return true;
}

// --- Sıfır Bağımlılıklı TopoJSON Çözücü (Natural Earth Admin-1) ---
function decodeTopoJson(topo) {
  if (!topo || topo.type !== "Topology" || !topo.objects) {
    return { type: "FeatureCollection", features: [] };
  }
  const arcs = topo.arcs || [];
  const tr = topo.transform;
  const sx = tr && tr.scale ? tr.scale[0] : 1;
  const sy = tr && tr.scale ? tr.scale[1] : 1;
  const tx = tr && tr.translate ? tr.translate[0] : 0;
  const ty = tr && tr.translate ? tr.translate[1] : 0;
  const decodedArcs = new Array(arcs.length);
  for (let i = 0; i < arcs.length; i++) {
    const arc = arcs[i];
    const pts = new Array(arc.length);
    let x = 0, y = 0;
    for (let j = 0; j < arc.length; j++) {
      if (tr) {
        x += arc[j][0];
        y += arc[j][1];
        pts[j] = [x * sx + tx, y * sy + ty];
      } else {
        pts[j] = [arc[j][0], arc[j][1]];
      }
    }
    decodedArcs[i] = pts;
  }

  function decodeRing(arcRefs) {
    const ring = [];
    for (let i = 0; i < arcRefs.length; i++) {
      const ref = arcRefs[i];
      const arc = ref < 0 ? decodedArcs[~ref] : decodedArcs[ref];
      if (!arc || !arc.length) continue;
      if (ref < 0) {
        const start = ring.length ? arc.length - 2 : arc.length - 1;
        for (let k = start; k >= 0; k--) ring.push(arc[k]);
      } else {
        const start = ring.length ? 1 : 0;
        for (let k = start; k < arc.length; k++) ring.push(arc[k]);
      }
    }
    return ring;
  }

  function computeGeomBboxes(geom) {
    const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : [];
    let minX = 999, minY = 999, maxX = -999, maxY = -999;
    const compBboxes = [];
    for (let pIdx = 0; pIdx < polys.length; pIdx++) {
      const outer = polys[pIdx] && polys[pIdx][0];
      if (!outer || !outer.length) { compBboxes.push(null); continue; }
      let cMinX = 999, cMinY = 999, cMaxX = -999, cMaxY = -999;
      for (let k = 0; k < outer.length; k++) {
        const pt = outer[k];
        if (pt[0] < cMinX) cMinX = pt[0];
        if (pt[0] > cMaxX) cMaxX = pt[0];
        if (pt[1] < cMinY) cMinY = pt[1];
        if (pt[1] > cMaxY) cMaxY = pt[1];
      }
      compBboxes.push([cMinX, cMinY, cMaxX, cMaxY]);
      if (cMinX < minX) minX = cMinX;
      if (cMinY < minY) minY = cMinY;
      if (cMaxX > maxX) maxX = cMaxX;
      if (cMaxY > maxY) maxY = cMaxY;
    }
    geom._compBboxes = compBboxes;
    return minX <= maxX ? [minX, minY, maxX, maxY] : [0, 0, 0, 0];
  }

  const features = [];
  const objKeys = Object.keys(topo.objects);
  for (const objKey of objKeys) {
    const root = topo.objects[objKey];
    const geoms = root && root.type === "GeometryCollection" ? (root.geometries || []) : (root ? [root] : []);
    for (let gIdx = 0; gIdx < geoms.length; gIdx++) {
      const g = geoms[gIdx];
      if (!g) continue;
      const p = g.properties || {};
      const isoA2 = p.iso_a2 || p.iso2 || "";
      const adm0 = p.adm0_a3 || "";
      // Türkiye tekilleştirme savunması: NE TUR/TR asla ikinci kez eklenmez
      if (adm0 === "TUR" || isoA2 === "TR") continue;

      let geom = null;
      if (g.type === "Polygon" && Array.isArray(g.arcs)) {
        geom = { type: "Polygon", coordinates: g.arcs.map(decodeRing) };
      } else if (g.type === "MultiPolygon" && Array.isArray(g.arcs)) {
        geom = { type: "MultiPolygon", coordinates: g.arcs.map(poly => poly.map(decodeRing)) };
      } else {
        continue;
      }

      const adm1 = p.adm1_code || "";
      const id = g.id || p.id || (adm1 ? ("ne:" + adm1) : ("ne:" + gIdx));
      const displayName = p.displayName || p.name_tr || p.name || (p.admin ? (p.admin + " (" + (adm1 || id) + ")") : (adm1 || id));
      const bbox = computeGeomBboxes(geom);
      const needMetrics = p.repLat == null || p.repLon == null || p.area == null;
      const gm = needMetrics ? geomMetrics(geom) : null;
      const repLat = p.repLat != null ? +p.repLat : (p.latitude != null && !isNaN(+p.latitude) ? +p.latitude : gm.lat);
      const repLon = p.repLon != null ? +p.repLon : (p.longitude != null && !isNaN(+p.longitude) ? +p.longitude : gm.lon);
      const area = p.area != null ? +p.area : gm.area;

      features.push({
        type: "Feature",
        id,
        properties: Object.assign({}, p, {
          id,
          adm1_code: adm1,
          iso_a2: isoA2,
          adm0_a3: adm0,
          admin: p.admin || "",
          name: p.name || displayName,
          name_tr: p.name_tr || "",
          displayName,
          repLat,
          repLon,
          area,
          pop: p.pop != null ? +p.pop : null,
          bbox
        }),
        geometry: geom
      });
    }
  }
  return { type: "FeatureCollection", features };
}

// --- Bileşen Bazlı Ray-Casting Nokta-İçinde-Poligon (PiP) & Mekânsal Grid İndeksi ---
function pointInRing(x, y, ring) {
  if (!ring || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-15) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInPolygonComponent(x, y, rings) {
  if (!rings || !rings.length) return false;
  if (!pointInRing(x, y, rings[0])) return false;
  for (let h = 1; h < rings.length; h++) {
    if (pointInRing(x, y, rings[h])) return false;
  }
  return true;
}

function pointInGeometry(lon, lat, geom) {
  if (!geom) return false;
  if (geom.type === "Polygon") {
    const cb = geom._compBboxes && geom._compBboxes[0];
    if (cb && (lon < cb[0] || lon > cb[2] || lat < cb[1] || lat > cb[3])) return false;
    return pointInPolygonComponent(lon, lat, geom.coordinates);
  }
  if (geom.type === "MultiPolygon") {
    const polys = geom.coordinates;
    const cbs = geom._compBboxes;
    for (let i = 0; i < polys.length; i++) {
      const cb = cbs && cbs[i];
      if (cb && (lon < cb[0] || lon > cb[2] || lat < cb[1] || lat > cb[3])) continue;
      if (pointInPolygonComponent(lon, lat, polys[i])) return true;
    }
  }
  return false;
}

function buildSpatialIndex(items, cellDeg = 4) {
  const cols = Math.ceil(360 / cellDeg);
  const rows = Math.ceil(180 / cellDeg);
  const buckets = new Map();
  const list = items || [];

  for (let idx = 0; idx < list.length; idx++) {
    const it = list[idx];
    const bb = it && it.bbox;
    if (!bb || bb.length < 4) continue;
    const gx0 = Math.max(0, Math.min(cols - 1, Math.floor((bb[0] + 180) / cellDeg)));
    const gx1 = Math.max(0, Math.min(cols - 1, Math.floor((bb[2] + 180) / cellDeg)));
    const gy0 = Math.max(0, Math.min(rows - 1, Math.floor((bb[1] + 90) / cellDeg)));
    const gy1 = Math.max(0, Math.min(rows - 1, Math.floor((bb[3] + 90) / cellDeg)));
    for (let gy = gy0; gy <= gy1; gy++) {
      const rowOff = gy * cols;
      for (let gx = gx0; gx <= gx1; gx++) {
        const key = rowOff + gx;
        let arr = buckets.get(key);
        if (!arr) { arr = []; buckets.set(key, arr); }
        arr.push(idx);
      }
    }
  }

  const seen = new Uint32Array(list.length);
  let stamp = 0;

  function queryBbox(minX, minY, maxX, maxY) {
    if (!list.length) return [];
    stamp = (stamp + 1) >>> 0;
    if (stamp === 0) { seen.fill(0); stamp = 1; }
    const gx0 = Math.max(0, Math.min(cols - 1, Math.floor((minX + 180) / cellDeg)));
    const gx1 = Math.max(0, Math.min(cols - 1, Math.floor((maxX + 180) / cellDeg)));
    const gy0 = Math.max(0, Math.min(rows - 1, Math.floor((minY + 90) / cellDeg)));
    const gy1 = Math.max(0, Math.min(rows - 1, Math.floor((maxY + 90) / cellDeg)));
    const out = [];
    for (let gy = gy0; gy <= gy1; gy++) {
      const rowOff = gy * cols;
      for (let gx = gx0; gx <= gx1; gx++) {
        const arr = buckets.get(rowOff + gx);
        if (!arr) continue;
        for (let k = 0; k < arr.length; k++) {
          const idx = arr[k];
          if (seen[idx] === stamp) continue;
          seen[idx] = stamp;
          const it = list[idx];
          const bb = it.bbox;
          if (bb[2] >= minX && bb[0] <= maxX && bb[3] >= minY && bb[1] <= maxY) {
            out.push(it);
          }
        }
      }
    }
    return out;
  }

  function queryPoint(lon, lat) {
    if (!list.length) return [];
    const gx = Math.max(0, Math.min(cols - 1, Math.floor((lon + 180) / cellDeg)));
    const gy = Math.max(0, Math.min(rows - 1, Math.floor((lat + 90) / cellDeg)));
    const arr = buckets.get(gy * cols + gx);
    if (!arr) return [];
    const out = [];
    for (let k = 0; k < arr.length; k++) {
      const it = list[arr[k]];
      const bb = it.bbox;
      if (lon >= bb[0] && lon <= bb[2] && lat >= bb[1] && lat <= bb[3]) out.push(it);
    }
    return out;
  }

  return { items: list, queryBbox, queryPoint };
}

// --- Yerel veri dosyaları ve sunucu uçları ---
async function fetchLocalJson(path) {
  const r = await fetch(path, { cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
const fetchPopulation = () => fetchLocalJson("/data/tr_population.json");
async function fetchForecast(scope) {
  const d = await fetchLocalJson(`/data/forecast_${scope}.json`);
  return d && d.schema === 1 && d.cells && d.ids ? d : null;
}
const fetchClimate = () => fetchLocalJson("/data/iklim_normal.json");
const fetchBasins = () => fetchLocalJson("/data/havza.json");
const fetchEvents = () => fetchLocalJson("/data/olaylar.json");
const fetchEventFile = id => fetchLocalJson(`/data/olay/${id}.json`);
const fetchYear = () => fetchLocalJson("/data/yil_ornek.json");
const fetchStatus = () => fetchLocalJson("/api/status");
async function requestRefresh() {
  const r = await fetch("/api/refresh", { method: "POST" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
// { mgm: istasyon ölçümü | null, fx: nokta tahmini | null, errors: [] }
async function fetchLocationDetail(q) {
  const qs = new URLSearchParams({ lat: q.lat.toFixed(4), lon: q.lon.toFixed(4), iso: q.iso, prov: q.prov, dist: q.dist, fx: q.fx ? "1" : "0" });
  const r = await fetch(`/api/detail?${qs}`, { cache: "no-store" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

// Nominatim (OSM) ücretsiz KÜRESEL yer araması
async function searchNominatim(q) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=7&addressdetails=1&accept-language=${LANG},en&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { headers: { "Accept": "application/json" } });
  if (!r.ok) return [];
  const arr = await r.json();
  return (arr || []).map(x => ({
    name: x.name || x.display_name.split(",")[0],
    sub: x.display_name.split(",").slice(1, 3).join(",").trim(),
    lat: parseFloat(x.lat),
    lon: parseFloat(x.lon),
    type: "osm",
    addr: x.address || {}
  }));
}

// Nominatim ters coğrafi kodlama (dünyada herhangi bir tıklanan nokta için gerçek yer adı)
async function reverseNominatim(lat, lon) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&accept-language=${LANG},en&zoom=12`;
  const r = await fetch(url, { headers: { "Accept": "application/json" } });
  if (!r.ok) return null;
  const j = await r.json();
  if (!j || !j.address) return null;
  const a = j.address;
  const locality = a.suburb || a.neighbourhood || a.city_district || a.town || a.city || a.village || a.county || a.state || j.name || "";
  const region = a.city || a.province || a.state || a.country || "";
  const country = a.country || "";
  const parts = [locality, region !== locality ? region : "", country !== region && country !== locality ? country : ""].filter(Boolean);
  return { label: parts.join(", ") || j.display_name || "", country, countryCode: (a.country_code || "").toUpperCase(), addr: a };
}

export {
  cacheGet, cacheSet, cacheKeys, cacheClear,
  geomMetrics, decodeTopoJson, pointInRing, pointInPolygonComponent, pointInGeometry, buildSpatialIndex,
  fetchPopulation, fetchClimate, fetchBasins, fetchEvents, fetchEventFile, fetchYear, fetchForecast, fetchStatus, requestRefresh, fetchLocationDetail,
  fetchDistrictsForProvince, fetchDistrictsForRegion, fetchMahalleForDistrict,
  fetchBatchElevations, fetchLocalTopology, enrichMahalleTopology,
  searchNominatim, reverseNominatim
};
