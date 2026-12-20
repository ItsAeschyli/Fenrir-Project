// Kullanıcının ve zamanlayıcının başlattığı işler: veri okuma, kapsam ve yer seçimi, olay tekrarı, açılış.
import * as E from "../engine/engine.js";
import * as S from "../services/services.js";
import { st, init, bump, changed, showToast, save, forget, saveCfg, saveProfile, emptyProfile, applyAppearance } from "../state/store.js";
import {
  COUNTRY_BY_ISO, REGIONS_BY_COUNTRY, GLOBAL_WORLD_ENTITIES, PROVINCES, PROV_BY_KEY, DISTRICTS_BY_REGION, MAHALLE_BY_DIST, FORECAST,
  DETAIL_DATA, EVENTS, REPLAY, WORLD_SPATIAL_IDX, setReplay, setBaseData, loadGeo, initEmbeddedData, getDistrictSpatialIndex,
  ensureGeomCompBboxes, decodeIzmirMahalleFor, buildDistrictEntitiesFromFC
} from "./places.js";
import { evalOf, clearEvalCache, forecastOf, cellInputs, TR_DISTRICTS } from "./evaluate.js";
import { scoreEvent, validateEvents, validateYear, sensitivity } from "./validate.js";
import { HAZ_LAYERS } from "./layers.js";
import { fmt, hm } from "./format.js";
import { checkWatch } from "./messages.js";
import { findEntityAtLatLng } from "../map/draw.js";
import { fitEntity, fitCountry, flyTo, getZoom } from "../map/controller.js";

const DATA_OFF = location.protocol === "file:";
const setSync = (mode, text) => { st.sync = { mode, text }; bump(); };

// ---------- Tahmin dosyaları ----------
function coverage(f) {
  if (!f) return { n: 0, total: 0, ts: null };
  const keys = [...new Set(Object.values(f.ids))];
  const ts = keys.map(k => f.cells[k]).filter(c => c && c.ts && (Date.now() / 1000 - c.t0) / 3600 + 24 <= c.n).map(c => c.ts).sort((a, b) => a - b);
  return { n: ts.length, total: keys.length, ts: ts.length ? ts[ts.length >> 1] : null };
}
function showForecastState(note) {
  const tr = coverage(FORECAST.tr), w = coverage(FORECAST.world);
  const part = (lbl, c) => !c.n ? `${lbl}: tahmin yok` : `${lbl}: ${hm(c.ts)}${c.n < c.total ? ` (%${Math.floor(100 * c.n / c.total)} dolu)` : ""}`;
  st.srcStatus = `Türkiye: ${fmt(tr.n)}/${fmt(tr.total)} nokta · Dünya: ${fmt(w.n)}/${fmt(w.total)} nokta`;
  setSync(tr.n ? "ok" : "err", `${part("Türkiye", tr)} · ${part("Dünya", w)}${note ? " · " + note : ""}`);
}
async function loadForecasts() {
  const [tr, world] = await Promise.all(["tr", "world"].map(k => S.fetchForecast(k).catch(e => { console.warn("forecast_" + k, e); return null; })));
  if (tr) FORECAST.tr = tr;
  if (world) FORECAST.world = world;
  clearEvalCache();
  showForecastState();
  changed();
}

// Arka plandaki güncellemeyi izler; bitince yeni dosyaları okur
let loadedRun = null;
export async function watchUpdate(userAsked) {
  if (st.updating) return;
  st.updating = true; bump();
  try {
    let s = await S.fetchStatus(), shown = 0;
    while (s && s.running) {
      setSync("loading", `${s.phase || "Güncelleme"}: ${fmt(s.done)}/${fmt(s.total)}`);
      await new Promise(r => setTimeout(r, 3000));
      if (++shown % 20 === 0) await loadForecasts();
      s = await S.fetchStatus();
    }
    if (!s) return;
    if (s.lastRun !== loadedRun) { loadedRun = s.lastRun; await loadForecasts(); checkWatch(); }
    showForecastState(s.error ? "bazı veriler güncellenemedi" : "");
    if (userAsked) showToast(s.error || "Tahminler güncel.", 6000);
  } catch {
    setSync("err", "Yerel sunucuya ulaşılamıyor. Aiolus_Baslat.bat penceresi açık mı?");
  } finally {
    st.updating = false; bump();
  }
}
export async function refreshNow() {
  if (REPLAY) exitReplay();
  DETAIL_DATA.clear();
  try { await S.requestRefresh(); } catch { /* watchUpdate hatayı gösterir */ }
  await watchUpdate(true);
  if (st.selected) fetchDetail(st.selected, true);
}

// Seçili yer için istasyon ölçümü (ve dosyada yoksa nokta tahmini)
async function fetchDetail(ent, force = false) {
  if (!ent || ent.lat == null || ent.lon == null || REPLAY || DATA_OFF) return;
  const old = DETAIL_DATA.get(ent.id);
  if (!force && old && Date.now() - old.at < 20 * 60 * 1000) return;
  const dk = ent.level === "mahalle" || ent.level === "point" ? ent.distKey : ent.level === "district" ? ent.key : "";
  const dName = dk && ent.provKey ? ((DISTRICTS_BY_REGION.get(`TR|${ent.provKey}`) || []).find(d => d.key === dk) || {}).name || "" : "";
  const src = forecastOf(ent);
  const fx = !src || !cellInputs(src.c) || (!ent.isTurkey && !!src.via); // dosyadaki tahmin yeterliyse ücretsiz hak harcanmaz
  if (!ent.isTurkey && !fx) return;
  let det;
  try {
    det = await S.fetchLocationDetail({
      lat: ent.lat, lon: ent.lon, iso: ent.isTurkey ? "TR" : "", fx,
      prov: ent.isTurkey ? (ent.level === "province" ? ent.name : ent.provName || "") : "",
      dist: / Merkez$/.test(dName) ? "" : dName
    });
  } catch {
    det = { mgm: null, fx: null, errors: ["Anlık veriye ulaşılamadı"] };
  }
  det.at = Date.now();
  DETAIL_DATA.set(ent.id, det);
  clearEvalCache();
  if (st.selected && st.selected.id === ent.id) changed();
}

// ---------- Kapsam ve seçim ----------
function setScope(scope, country = st.activeCountry, prov = null, dist = null) {
  Object.assign(st, { scope, activeCountry: country, activeProv: prov, activeDist: dist });
}
const trCountry = () => COUNTRY_BY_ISO.get("TR");
const distWord = c => c.distLabel.toLocaleLowerCase("tr");

// Açılışta en riskli il seçilir
function pickTop() {
  const best = PROVINCES.map(p => ({ p, ev: evalOf(p) })).filter(x => !x.ev.missing).sort((a, b) => b.ev.composite - a.ev.composite)[0];
  if (best) { st.selected = best.p; fetchDetail(best.p); }
}

export function selectCountry(iso2) {
  Object.assign(st, { distLoading: false, distMsg: "" });
  if (!iso2 || iso2 === "__world__") {
    setScope("world", null);
    flyTo(28, 22, 3);
    return changed();
  }
  const country = COUNTRY_BY_ISO.get(String(iso2).toUpperCase());
  if (!country) return;
  setScope("country", country);
  const regs = REGIONS_BY_COUNTRY.get(country.iso2) || [];
  if (country.iso2 === "TR") pickTop(); else if (regs.length) st.selected = regs[0];
  fitCountry(country);
  if (st.selected) fetchDetail(st.selected);
  changed();
}
export function showWholeCountry() {
  Object.assign(st, { distLoading: false, distMsg: "" });
  setScope("country");
  fitCountry(st.activeCountry);
  changed();
}
export function showWholeProvince() {
  setScope("province", st.activeCountry, st.activeProv);
  st.selected = st.activeProv;
  fitEntity(st.activeProv);
  changed();
}

export function selectEntity(ent, shouldZoom = false) {
  if (!ent) return;
  if (ent.level === "district" && ent.provKey) {
    const iso = ent.countryIso || "TR", c = COUNTRY_BY_ISO.get(iso);
    const prov = (REGIONS_BY_COUNTRY.get(iso) || []).find(r => r.key === ent.provKey) || PROV_BY_KEY.get(ent.provKey);
    if (c && prov) {
      if (st.scope !== "district" || !st.activeDist || st.activeDist.id !== ent.id) setScope("province", c, prov);
      else Object.assign(st, { activeCountry: c, activeProv: prov });
    }
  }
  if (ent.level !== "point") st.point = null;
  st.selected = ent;
  st.drawerOpen = true;
  if (shouldZoom) fitEntity(ent);
  changed();
  fetchDetail(ent);
}

export async function openProvince(prov) {
  if (!prov) return;
  const country = COUNTRY_BY_ISO.get(prov.countryIso || "TR") || trCountry();
  setScope("province", country, prov);
  st.selected = prov; st.drawerOpen = true;
  fetchDetail(prov);
  fitEntity(prov);
  const rKey = `${country.iso2}|${prov.key}`;
  Object.assign(st, { distLoading: false, distMsg: "" });
  if (DISTRICTS_BY_REGION.has(rKey)) return changed();

  st.distLoading = true;
  st.distMsg = `${prov.name} ${distWord(country)} sınırları yükleniyor…`;
  showToast(st.distMsg);
  changed();
  try {
    const { fc, fromCache } = await S.fetchDistrictsForRegion(country, prov);
    const dists = buildDistrictEntitiesFromFC(country, prov, fc);
    const elevs = await S.fetchBatchElevations(dists);
    dists.forEach((d, i) => { if (elevs[i] != null) d.elev = Math.round(elevs[i]); });
    DISTRICTS_BY_REGION.set(rKey, dists);
    getDistrictSpatialIndex(rKey, dists);
    st.distMsg = "";
    showToast(`${prov.name}: ${dists.length} ${distWord(country)} ${fromCache ? "önbellekten yüklendi" : "yüklendi ve önbelleğe alındı"}.`, 2600);
    updateCacheStats();
  } catch (err) {
    st.distMsg = `${prov.name}: ${err.message}. Haritada herhangi bir noktaya tıklayarak analiz yapabilirsiniz.`;
    showToast(`İlçe sınırları alınamadı: ${err.message}`, 4200);
  }
  st.distLoading = false;
  changed();
}

export async function openDistrict(dist) {
  const iso = dist.countryIso || "TR";
  const country = COUNTRY_BY_ISO.get(iso) || trCountry();
  const prov = (REGIONS_BY_COUNTRY.get(iso) || PROVINCES).find(r => r.key === dist.provKey) || st.activeProv;
  setScope("district", country, prov, dist);
  st.selected = dist; st.drawerOpen = true;
  fetchDetail(dist);
  fitEntity(dist);
  const mKey = `${iso}|${prov.key}|${dist.key}`;
  if (!MAHALLE_BY_DIST.has(mKey)) {
    if (iso === "TR" && prov.key === "izmir" && dist.seedIdx != null) decodeIzmirMahalleFor(dist);
    else {
      showToast(`${dist.name} mahalle sınırları ve rakımları yükleniyor…`);
      try {
        const { fc, fromCache } = await S.fetchMahalleForDistrict(prov, dist);
        const list = mahalleEntities(country, prov, dist, fc);
        await S.enrichMahalleTopology(prov.key, dist.key, list);
        MAHALLE_BY_DIST.set(mKey, list);
        showToast(fromCache ? `${dist.name}: ${list.length} mahalle yüklendi.` : `${dist.name}: ${list.length} mahalle ve D8 akış ağı hazır.`, 2600);
        updateCacheStats();
      } catch (err) {
        showToast(`Mahalle sınırları alınamadı: ${err.message}`, 4000);
        setScope("province", country, prov);
      }
    }
  }
  changed();
}

function mahalleEntities(country, prov, dist, fc) {
  const iso = country.iso2, dens = (dist.pop || 30000) / Math.max(1, dist.area || 50);
  return fc.features.map((f, idx) => {
    if (f.geometry) ensureGeomCompBboxes(f.geometry);
    const p = f.properties, area = p.area || 1.2, key = E.normMah(p.name);
    return {
      parentId: dist.id, id: `mah:${iso}:${prov.key}:${dist.key}:${key}_${idx}`, level: "mahalle",
      countryIso: iso, countryName: country.name, isTurkey: iso === "TR",
      provKey: prov.key, provName: prov.name, distKey: dist.key, distName: dist.name, key, name: p.name,
      lat: p.lat, lon: p.lon, area, pop: p.pop || Math.max(120, Math.round(dens * area)), popEst: !p.pop,
      p65: dist.p65, p04: dist.p04, hh: dist.hh, sege: dist.sege,
      elev: dist.elev, slope: dist.slope, rel: 0, coast: dist.coast, basin: dist.basin, acc: 1,
      bbox: p.bbox, feature: f,
      vSrc: dist.p65 == null ? "Demografi verisi yok" : iso === "TR" ? "Yaş/hane/SEGE il ort." : "Üst bölge değeri"
    };
  });
}

// Haritadaki serbest nokta: içinde bulunduğu bölgenin verisi, noktanın kendi rakımı ve adı
export async function analyzePoint(lat, lon, label = null) {
  const inside = (WORLD_SPATIAL_IDX ? WORLD_SPATIAL_IDX.queryPoint(lon, lat) : []).find(e => e.feature && S.pointInGeometry(lon, lat, e.feature.geometry)) || null;
  const inTurkey = !!(inside && inside.isTurkey);
  let near = inside;
  if (inTurkey) {
    near = (DISTRICTS_BY_REGION.get(`TR|${inside.key}`) || []).find(d => d.feature && S.pointInGeometry(lon, lat, d.feature.geometry)) || inside;
  } else if (!inside) { // denizde en yakın bölge
    const k = Math.cos(lat * Math.PI / 180), d2 = p => (p.lat - lat) ** 2 + ((p.lon - lon) * k) ** 2;
    near = GLOBAL_WORLD_ENTITIES.reduce((a, b) => d2(b) < d2(a) ? b : a);
  }
  const at = `${Math.abs(lat).toFixed(3)}°${lat >= 0 ? "K" : "G"}, ${Math.abs(lon).toFixed(3)}°${lon >= 0 ? "D" : "B"}`;
  const pt = {
    id: `pt:${lat.toFixed(4)},${lon.toFixed(4)}`, level: "point", key: "point", isTurkey: inTurkey,
    countryIso: inside ? inside.countryIso : "", parentId: near.id,
    provKey: inTurkey ? inside.key : null, provName: inTurkey ? inside.name : near.countryName || near.name,
    distKey: inTurkey && near.level === "district" ? near.key : "",
    country: inside ? inside.countryName || "Türkiye" : "Deniz / sınır dışı",
    name: label || `${near.name} Yakını (${at})`, lat, lon,
    area: 4, pop: Math.round((near.pop || 50000) / Math.max(1, near.area || 100) * 4), popEst: true,
    p65: near.p65, p04: near.p04, hh: near.hh, sege: near.sege,
    elev: near.elev, slope: near.slope, rel: 0, coast: near.coast, basin: near.basin, acc: 1,
    vSrc: near.p65 == null ? "Demografi verisi yok" : `${near.name} değeri`
  };
  st.point = { lat, lon };
  selectEntity(pt);
  showToast("Rakım ve yer adı alınıyor…");
  const [topo, rev] = await Promise.all([
    S.fetchLocalTopology(lat, lon).catch(() => null),
    label ? null : S.reverseNominatim(lat, lon).catch(() => null)
  ]);
  if (rev && rev.label) pt.name = rev.label;
  if (topo) Object.assign(pt, { elev: topo.elev, slope: topo.slope, rel: topo.rel, terrSrc: "DEM" });
  clearEvalCache();
  showToast("");
  changed();
}

export function locateMe() {
  if (!navigator.geolocation) return showToast("Tarayıcı konum servisini desteklemiyor.", 3000);
  showToast("GPS konumu alınıyor…");
  navigator.geolocation.getCurrentPosition(pos => {
    const lat = pos.coords.latitude, lon = pos.coords.longitude;
    st.gpsPos = { lat, lng: lon };
    flyTo(lat, lon, 12);
    const hit = findEntityAtLatLng(lat, lon, getZoom());
    if (hit) { showToast(""); selectEntity(hit); }
    else analyzePoint(lat, lon, "Mevcut GPS Konumum");
  }, err => showToast("Konum izni alınamadı: " + err.message, 3000));
}

// Arama sonucuna gitme
export async function goToHit(h) {
  if (h.kind === "country") return selectCountry(h.country.iso2);
  if (h.kind === "prov") return openProvince(h.ent);
  if (h.kind === "dist" || h.kind === "mah") return selectEntity(h.ent, true);
  if (h.kind === "iz_mah") {
    const d = (DISTRICTS_BY_REGION.get("TR|izmir") || []).find(x => x.name === h.dName);
    if (!d) return;
    await openDistrict(d);
    const m = (MAHALLE_BY_DIST.get("TR|izmir|" + d.key) || []).find(x => x.key === E.normMah(h.label));
    if (m) selectEntity(m, true);
    return;
  }
  flyTo(h.lat, h.lon, 12);
  return analyzePoint(h.lat, h.lon, h.label);
}

// ---------- Görünüm ----------
export function setLayer(k) { st.layer = k; changed(); }
export function setHour(h) { st.hourIdx = h; clearEvalCache(); changed(); }
export function setOpt(k, v) { st.opts = { ...st.opts, [k]: v }; changed(); }
export function setTheme(id) { st.theme = id; save("aiolus_theme", id); applyAppearance(); changed(); }
export function setExpert(on) {
  st.expert = on;
  save("aiolus_mode", on ? "uzman" : "sade");
  if (!on) {
    if (!HAZ_LAYERS.includes(st.layer)) st.layer = "composite";
    if (st.tab === "algo") st.tab = "map";
  }
  applyAppearance(); changed();
}
export function openTab(k) {
  st.tab = k; st.sideCollapsed = false;
  if (window.innerWidth <= 820) st.sideMobileOpen = true;
  bump();
}
export function toggleSidebar() {
  if (window.innerWidth <= 820) st.sideMobileOpen = !st.sideMobileOpen; else st.sideCollapsed = !st.sideCollapsed;
  bump();
}
export function setCfg(patch) { st.cfg = { ...st.cfg, ...patch }; saveCfg(); clearEvalCache(); changed(); }
export const resetCfg = () => setCfg(E.DEFAULT_CFG);
export function setProfile(patch) { st.profile = { ...st.profile, ...patch }; saveProfile(); bump(); }
export function clearProfile() { st.profile = emptyProfile(); forget("aiolus_profile"); bump(); }

export async function updateCacheStats() {
  const keys = (await S.cacheKeys()).map(String), n = p => keys.filter(k => k.startsWith(p)).length;
  st.cacheText = `Tarayıcıda saklanan ek sınırlar: ${n("dist:")} bölgenin ilçeleri, ${n("mah:")} ilçenin mahalleleri. Türkiye'nin ilçe sınırları uygulamayla birlikte gelir.`;
  bump();
}
export async function clearCache() {
  await S.cacheClear();
  updateCacheStats();
  showToast("Tarayıcı önbelleği temizlendi.", 2000);
}

// ---------- Geçmiş olay tekrarı ----------
export const replayHits = () => { const h = new Set(REPLAY.ev.ilce); return TR_DISTRICTS().filter(d => h.has(`${d.provKey}|${d.key}`)); };

export async function enterReplay(id) {
  const ev = EVENTS.find(e => e.id === id);
  if (!ev) return;
  showToast("Olay günü yükleniyor…");
  const file = await S.fetchEventFile(id).catch(() => null);
  if (!file) return showToast("Olay dosyası okunamadı.", 3000);
  showToast("");
  clearEvalCache();
  const rows = scoreEvent(ev, file, ev.tur).sort((a, b) => b.r - a.r);
  setReplay({ ev, file, rows });
  Object.assign(st, { scenario: id, layer: ev.tur, hourIdx: -1, point: null });
  clearEvalCache();
  setScope("country", trCountry());
  st.selected = (rows.find(x => x.hit) || rows[0]).d;
  fitCountry(st.activeCountry);
  changed();
}
export function exitReplay() {
  setReplay(null);
  Object.assign(st, { scenario: "live", layer: "composite", hourIdx: -1 });
  clearEvalCache(); pickTop(); changed();
}

// ---------- Doğrulama ----------
export async function runProof() {
  const say = status => { st.proof = { ...st.proof, status }; bump(); };
  const t0 = performance.now();
  st.proof = { running: true, status: "", result: st.proof.result };
  try {
    const evs = await validateEvents(n => say(`Sınanıyor: ${n}`));
    say("Bir yıllık örnek sınanıyor…");
    await new Promise(r => setTimeout(r, 30));
    const yr = await validateYear();
    const sen = REPLAY ? null : sensitivity();
    st.proof = { running: false, result: { evs, yr, sen }, status: `Bitti: ${((performance.now() - t0) / 1000).toFixed(1).replace(".", ",")} saniyede, bu bilgisayarda hesaplandı.` };
  } catch (e) {
    console.error(e);
    st.proof = { running: false, result: null, status: "Sınama tamamlanamadı: " + e.message };
  }
  clearEvalCache();
  changed();
}

// ---------- Açılış ----------
async function hydrateCachedTrDistricts() {
  try {
    for (const ks of (await S.cacheKeys()).map(String)) {
      const pk = ks.startsWith("dist:TR:") ? ks.slice(8) : ks.startsWith("dist:") && !ks.slice(5).includes(":") ? ks.slice(5) : null;
      const prov = pk && PROV_BY_KEY.get(pk), rKey = `TR|${pk}`;
      if (!prov || DISTRICTS_BY_REGION.has(rKey)) continue;
      const fc = await S.cacheGet(ks);
      if (!fc || !fc.features || !fc.features.length) continue;
      const dists = buildDistrictEntitiesFromFC(trCountry(), prov, fc);
      DISTRICTS_BY_REGION.set(rKey, dists);
      getDistrictSpatialIndex(rKey, dists);
      changed();
    }
  } catch { /* önbellek kapalı */ }
}

let booted = false;
export async function boot() {
  if (booted) return; // React geliştirme kipinde iki kez çağırır
  booted = true;
  applyAppearance();
  if (DATA_OFF) { st.bootError = "Sayfa dosyadan açılmış. Uygulamayı Aiolus_Baslat.bat ile açın."; return bump(); }
  const opt = (p, n) => p.catch(e => { console.warn(n + " okunamadı:", e); return null; });
  const [population, climate, basins, events, geo] = await Promise.all([
    opt(S.fetchPopulation(), "Nüfus"), opt(S.fetchClimate(), "İklim"), opt(S.fetchBasins(), "Havza"), opt(S.fetchEvents(), "Olaylar"), opt(loadGeo().then(() => true), "Sınırlar")
  ]);
  if (!geo) { st.bootError = "Sınır dosyaları okunamadı. Proje klasörünün eksiksiz olduğundan emin olun."; return bump(); }
  setBaseData({ population, climate, basins, events });
  initEmbeddedData();
  await loadForecasts();

  let autoPick = false, drill = null;
  const c = init.country && COUNTRY_BY_ISO.get(init.country);
  if (c) {
    setScope("country", c);
    const regs = REGIONS_BY_COUNTRY.get(c.iso2) || [];
    const reg = init.region && regs.find(r => [r.key, E.normName(r.osmName || ""), E.normName(r.name || "")].includes(init.region));
    if (reg) {
      setScope("province", c, reg);
      st.selected = (DISTRICTS_BY_REGION.get(`${c.iso2}|${reg.key}`) || []).find(d => d.key === init.district) || reg;
      if (!DISTRICTS_BY_REGION.has(`${c.iso2}|${reg.key}`)) drill = reg;
    } else if (c.iso2 === "TR") autoPick = true;
    else st.selected = regs[0] || null;
  } else {
    if (!init.world) setScope("country", trCountry());
    autoPick = true;
  }
  if (autoPick && !st.selected) pickTop();
  st.ready = true; // harita ilk kez çizilirken panel de yerinde olsun, odak kaymasın
  changed();
  hydrateCachedTrDistricts();
  updateCacheStats();

  if (init.replay) await enterReplay(init.replay);
  else if (drill) openProvince(drill);
  checkWatch();
  if (st.selected) fetchDetail(st.selected);
  watchUpdate(false);
  // Saat ilerledikçe "şimdi" kayar; arka plan güncellemesi de izlenir
  setInterval(() => { clearEvalCache(); changed(); checkWatch(); watchUpdate(false); }, 5 * 60 * 1000);
}
