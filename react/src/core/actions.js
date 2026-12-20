// Kullanıcının ve zamanlayıcının başlattığı işler: veri okuma, kapsam ve yer seçimi, olay tekrarı, açılış.
import * as E from "../engine/engine.js";
import * as S from "../services/services.js";
import { st, init, isPhone, bump, changed, showToast, save, forget, saveCfg, saveProfile, emptyProfile, applyAppearance } from "../state/store.js";
import {
  COUNTRY_BY_ISO, REGIONS_BY_COUNTRY, GLOBAL_WORLD_ENTITIES, PROVINCES, PROV_BY_KEY, DISTRICTS_BY_REGION, MAHALLE_BY_DIST, FORECAST,
  DETAIL_DATA, EVENTS, REPLAY, WORLD_SPATIAL_IDX, WORLD_READY, loadWorldGeo, initWorld, trDistrictAt, setReplay, setBaseData, loadGeo, loadIzmirMahalle, initEmbeddedData, getDistrictSpatialIndex,
  ensureGeomCompBboxes, decodeIzmirMahalleFor, buildDistrictEntitiesFromFC
} from "./places.js";
import { evalOf, clearEvalCache, forgetEval, forecastOf, cellInputs, TR_DISTRICTS } from "./evaluate.js";
import { scoreEvent, validateEvents, validateYear, sensitivity } from "./validate.js";
import { HAZ_LAYERS } from "./layers.js";
import { L, low, kind, srv, fmt, fmt1, hm } from "./i18n.js";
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
  const part = (lbl, c) => !c.n ? `${lbl}: ${L("tahmin yok", "no forecast")}` : `${lbl}: ${hm(c.ts)}${c.n < c.total ? ` (${Math.floor(100 * c.n / c.total)}% ${L("dolu", "loaded")})` : ""}`;
  const points = (lbl, c) => `${lbl}: ${fmt(c.n)}/${fmt(c.total)} ${L("nokta", "points")}`;
  st.srcStatus = points("Türkiye", tr) + " · " + (WORLD_READY ? points(L("Dünya", "World"), w) : L("Dünya: istenince indirilir", "World: downloaded on request"));
  setSync(tr.n ? "ok" : "err", `${part("Türkiye", tr)}${WORLD_READY ? ` · ${part(L("Dünya", "World"), w)}` : ""}${note ? " · " + note : ""}`);
}
async function loadForecasts() {
  const [tr, world] = await Promise.all(["tr", ...(WORLD_READY ? ["world"] : [])].map(k => S.fetchForecast(k).catch(e => { console.warn("forecast_" + k, e); return null; })));
  if (tr) FORECAST.tr = tr;
  if (world) FORECAST.world = world;
  loadedAt = Date.now();
  clearEvalCache();
  showForecastState();
  changed();
}

// Dünya sınırları ve tahmini 7 MB'tır. Bilgisayarda açılıştan sonra arkada, telefonda yalnız gerekince iner
let worldJob = null;
export function ensureWorld() {
  return worldJob ||= (async () => {
    const [f] = await Promise.all([S.fetchForecast("world").catch(() => null), loadWorldGeo()]);
    FORECAST.world = f;
    initWorld();
    for (const w of [...st.watch.list, st.selected]) if (w && !w.isTurkey) forgetEval(w);
    if (!FORECAST.tr) clearEvalCache();
    showForecastState();
    changed();
    return true;
  })().catch(e => { console.warn("dünya verisi:", e); worldJob = null; return false; });
}
let nav = 0; // her yer değişiminde artar; geç biten indirme kullanıcının yeni seçimini bozmaz
async function needWorld() {
  if (WORLD_READY) return true;
  const n = ++nav;
  showToast(L("Dünya verisi indiriliyor (7 MB)…", "Downloading world data (7 MB)…"));
  const ok = await ensureWorld();
  if (n !== nav) return false;
  showToast(ok ? "" : L("Dünya verisi indirilemedi. Bağlantınızı denetleyip yeniden deneyin.", "World data could not be downloaded. Check your connection and try again."), ok ? 0 : 5000);
  return ok;
}

// Arka plandaki güncellemeyi izler; bitince yeni dosyaları okur
let loadedRun = null, loadedAt = 0; // son okunan güncelleme ve okuma anı
export async function watchUpdate(userAsked) {
  if (st.updating) return;
  st.updating = true; bump();
  try {
    let s = await S.fetchStatus(), shown = 0;
    while (s && s.running) {
      setSync("loading", `${srv(s.phase) || L("Güncelleme", "Update")}: ${fmt(s.done)}/${fmt(s.total)}`);
      await new Promise(r => setTimeout(r, 3000));
      if (++shown % 20 === 0) await loadForecasts();
      s = await S.fetchStatus();
    }
    if (!s) return;
    const fresh = loadedRun == null ? (s.lastRun || 0) * 1000 > loadedAt : s.lastRun !== loadedRun;
    loadedRun = s.lastRun;
    if (fresh) { await loadForecasts(); checkWatch(); }
    showForecastState(s.error ? L("bazı veriler güncellenemedi", "some data could not be updated") : "");
    if (userAsked) showToast(srv(s.error) || L("Tahminler güncel.", "Forecasts are up to date."), 6000);
  } catch {
    setSync("err", L("Yerel sunucuya ulaşılamıyor. Aiolus_Baslat.bat penceresi açık mı?", "The local server cannot be reached. Is the Aiolus_Baslat.bat window open?"));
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

const pending = new Set();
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
  if (!force && pending.has(ent.id)) return;
  pending.add(ent.id);
  let det;
  try {
    det = await S.fetchLocationDetail({
      lat: ent.lat, lon: ent.lon, iso: ent.isTurkey ? "TR" : "", fx,
      prov: ent.isTurkey ? (ent.level === "province" ? ent.name : ent.provName || "") : "",
      dist: / Merkez$/.test(dName) ? "" : dName
    });
  } catch {
    det = { mgm: null, fx: null, errors: [L("Anlık veriye ulaşılamadı", "Live data could not be reached")] };
  }
  pending.delete(ent.id);
  det.at = Date.now();
  DETAIL_DATA.set(ent.id, det);
  forgetEval(ent);
  if (st.selected && st.selected.id === ent.id) changed();
}

// ---------- Kapsam ve seçim ----------
let loadingKey = "";
function setScope(scope, country = st.activeCountry, prov = null, dist = null) {
  nav++;
  // Başka yere geçildiyse eski yerin "yükleniyor" yazısı kalkar; geç gelen yanıtı da ekrana çıkmaz
  if (loadingKey && loadingKey !== `${prov?.id}|${dist?.id}`) { loadingKey = ""; Object.assign(st, { distLoading: false, distMsg: "" }); showToast(""); }
  Object.assign(st, { scope, activeCountry: country, activeProv: prov, activeDist: dist });
}
const trCountry = () => COUNTRY_BY_ISO.get("TR");
const distWord = c => low(kind(c.distLabel));

const topOf = list => list.map(p => ({ p, ev: evalOf(p) })).filter(x => !x.ev.missing).sort((a, b) => b.ev.composite - a.ev.composite)[0]?.p;
// Açılışta en riskli il seçilir
// Ülke açılınca haritada görünen kısımdan seçilir: Fransa'da kart Güney Amerika'daki Fransız Guyanası'nı açmasın
function topInView(c, regs) {
  const b = c.bbox, seen = b ? regs.filter(r => r.lon >= b[0] && r.lon <= b[2] && r.lat >= b[1] && r.lat <= b[3]) : regs;
  return topOf(seen) || topOf(regs) || regs[0] || null;
}
function pickTop() {
  const best = topOf(PROVINCES);
  if (best) { st.selected = best; fetchDetail(best); }
}

export async function selectCountry(iso2) {
  if (iso2 !== "TR" && !await needWorld()) return;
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
  if (country.iso2 === "TR") pickTop(); else if (regs.length) st.selected = topInView(country, regs);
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

// Seçilen yerin paneli görünür olsun; telefonda kapalıysa yarıya kadar açılır
function showPlace() {
  Object.assign(st, { drawerOpen: true, welcome: false });
  if (st.toastAct) showToast("");
  if (st.sheet === "peek") st.sheet = "half";
}

export function selectEntity(ent, shouldZoom = false) {
  if (!ent) return;
  nav++;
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
  showPlace();
  if (shouldZoom) { hidePage(); fitEntity(ent); }
  changed();
  fetchDetail(ent);
}

export async function openProvince(prov) {
  if (!prov) return;
  const country = COUNTRY_BY_ISO.get(prov.countryIso || "TR") || trCountry();
  setScope("province", country, prov);
  st.selected = prov; showPlace(); hidePage();
  fetchDetail(prov);
  fitEntity(prov);
  const rKey = `${country.iso2}|${prov.key}`;
  Object.assign(st, { distLoading: false, distMsg: "" });
  if (DISTRICTS_BY_REGION.has(rKey)) return changed();

  const key = loadingKey = `${prov.id}|undefined`, here = () => loadingKey === key;
  st.distLoading = true;
  st.distMsg = L(`${prov.name} ${distWord(country)} sınırları yükleniyor…`, `Loading ${distWord(country)} boundaries for ${prov.name}…`);
  showToast(st.distMsg);
  changed();
  try {
    const { fc, fromCache } = await S.fetchDistrictsForRegion(country, prov);
    const dists = buildDistrictEntitiesFromFC(country, prov, fc);
    const elevs = await S.fetchBatchElevations(dists);
    dists.forEach((d, i) => { if (elevs[i] != null) d.elev = Math.round(elevs[i]); });
    DISTRICTS_BY_REGION.set(rKey, dists);
    getDistrictSpatialIndex(rKey, dists);
    updateCacheStats();
    if (!here()) return changed();
    st.distMsg = "";
    showToast(`${prov.name}: ${dists.length} ${distWord(country)} ${fromCache ? L("önbellekten yüklendi", "loaded from cache") : L("yüklendi ve önbelleğe alındı", "loaded and cached")}.`, 2600);
  } catch (err) {
    if (!here()) return;
    st.distMsg = `${prov.name}: ${err.message}. ${L("Haritada herhangi bir noktaya tıklayarak analiz yapabilirsiniz.", "You can still click any point on the map to analyse it.")}`;
    showToast(`${L("İlçe sınırları alınamadı", "District boundaries could not be loaded")}: ${err.message}`, 4200);
  }
  loadingKey = "";
  st.distLoading = false;
  changed();
}

export async function openDistrict(dist) {
  const iso = dist.countryIso || "TR";
  const country = COUNTRY_BY_ISO.get(iso) || trCountry();
  const prov = (REGIONS_BY_COUNTRY.get(iso) || PROVINCES).find(r => r.key === dist.provKey) || st.activeProv;
  setScope("district", country, prov, dist);
  st.selected = dist; showPlace(); hidePage();
  fetchDetail(dist);
  fitEntity(dist);
  const mKey = `${iso}|${prov.key}|${dist.key}`;
  if (!MAHALLE_BY_DIST.has(mKey)) {
    const key = loadingKey = `${prov.id}|${dist.id}`, here = () => loadingKey === key;
    if (iso === "TR" && prov.key === "izmir" && dist.seedIdx != null) {
      try { await loadIzmirMahalle(); decodeIzmirMahalleFor(dist); }
      catch (err) { if (!here()) return; loadingKey = ""; showToast(`${L("Mahalle sınırları alınamadı", "Neighbourhood boundaries could not be loaded")}: ${err.message}`, 4000); setScope("province", country, prov); }
    }
    else {
      showToast(L(`${dist.name} mahalle sınırları ve rakımları yükleniyor…`, `Loading neighbourhoods and elevations for ${dist.name}…`));
      try {
        const { fc, fromCache } = await S.fetchMahalleForDistrict(prov, dist);
        const list = mahalleEntities(country, prov, dist, fc);
        await S.enrichMahalleTopology(prov.key, dist.key, list);
        MAHALLE_BY_DIST.set(mKey, list);
        updateCacheStats();
        if (!here()) return changed();
        showToast(fromCache ? L(`${dist.name}: ${list.length} mahalle yüklendi.`, `${dist.name}: ${list.length} neighbourhoods loaded.`) : L(`${dist.name}: ${list.length} mahalle ve D8 akış ağı hazır.`, `${dist.name}: ${list.length} neighbourhoods and D8 flow network ready.`), 2600);
      } catch (err) {
        if (!here()) return;
        loadingKey = "";
        showToast(`${L("Mahalle sınırları alınamadı", "Neighbourhood boundaries could not be loaded")}: ${err.message}`, 4000);
        setScope("province", country, prov);
      }
    }
    if (here()) loadingKey = "";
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
      vSrc: dist.p65 == null ? L("Demografi verisi yok", "No demographic data") : iso === "TR" ? L("Yaş/hane/SEGE il ort.", "Age/household/SEGE province avg.") : L("Üst bölge değeri", "Parent region value")
    };
  });
}

// Haritadaki serbest nokta: içinde bulunduğu bölgenin verisi, noktanın kendi rakımı ve adı
export async function analyzePoint(lat, lon, label = null) {
  const dist = trDistrictAt(lon, lat);
  if (!dist && !await needWorld()) return;
  const inside = dist ? PROV_BY_KEY.get(dist.provKey)
    : (WORLD_SPATIAL_IDX ? WORLD_SPATIAL_IDX.queryPoint(lon, lat) : []).find(e => e.feature && S.pointInGeometry(lon, lat, e.feature.geometry)) || null;
  const inTurkey = !!(inside && inside.isTurkey);
  let near = inside;
  if (inTurkey) {
    near = dist || inside;
  } else if (!inside) { // denizde en yakın bölge
    const k = Math.cos(lat * Math.PI / 180), d2 = p => (p.lat - lat) ** 2 + ((p.lon - lon) * k) ** 2;
    near = GLOBAL_WORLD_ENTITIES.reduce((a, b) => d2(b) < d2(a) ? b : a);
  }
  const at = `${Math.abs(lat).toFixed(3)}°${lat >= 0 ? L("K", "N") : L("G", "S")}, ${Math.abs(lon).toFixed(3)}°${lon >= 0 ? L("D", "E") : L("B", "W")}`;
  const pt = {
    id: `pt:${lat.toFixed(4)},${lon.toFixed(4)}`, level: "point", key: "point", isTurkey: inTurkey,
    countryIso: inside ? inside.countryIso : "", parentId: near.id,
    provKey: inTurkey ? inside.key : null, provName: inTurkey ? inside.name : near.countryName || near.name,
    distKey: inTurkey && near.level === "district" ? near.key : "",
    country: inside ? inside.countryName || "Türkiye" : L("Deniz / sınır dışı", "Sea / outside borders"),
    name: label || L(`${near.name} Yakını (${at})`, `Near ${near.name} (${at})`), lat, lon,
    area: 4, pop: inside ? Math.round((near.pop || 50000) / Math.max(1, near.area || 100) * 4) : 0, popEst: true,
    p65: near.p65, p04: near.p04, hh: near.hh, sege: near.sege,
    elev: near.elev, slope: near.slope, rel: 0, coast: near.coast, basin: near.basin, acc: 1,
    vSrc: near.p65 == null ? L("Demografi verisi yok", "No demographic data") : L(`${near.name} değeri`, `${near.name} value`)
  };
  st.point = { lat, lon };
  selectEntity(pt);
  showToast(L("Rakım ve yer adı alınıyor…", "Getting elevation and place name…"));
  const [topo, rev] = await Promise.all([
    S.fetchLocalTopology(lat, lon).catch(() => null),
    label ? null : S.reverseNominatim(lat, lon).catch(() => null)
  ]);
  if (rev && rev.label) pt.name = rev.label;
  if (topo) Object.assign(pt, { elev: topo.elev, slope: topo.slope, rel: topo.rel, terrSrc: "DEM" });
  forgetEval(pt);
  showToast("");
  changed();
}

// Haritada boş yere dokunma. Dünya inmediyse 7 MB'ı sormadan indirmez
export function tapPoint(lat, lon) {
  if (WORLD_READY || trDistrictAt(lon, lat)) return analyzePoint(lat, lon);
  showToast(L("Burası Türkiye dışında ya da denizde.", "This is at sea or outside Türkiye."), 9000, { label: L("Dünyayı indir (7 MB)", "Download world (7 MB)"), run: () => analyzePoint(lat, lon) });
}

export function locateMe() {
  if (!navigator.geolocation) return showToast(L("Tarayıcı konum servisini desteklemiyor.", "This browser does not support location."), 3000);
  showToast(L("GPS konumu alınıyor…", "Getting your GPS location…"));
  navigator.geolocation.getCurrentPosition(pos => {
    const lat = pos.coords.latitude, lon = pos.coords.longitude;
    st.gpsPos = { lat, lng: lon };
    hidePage();
    flyTo(lat, lon, 12);
    const hit = findEntityAtLatLng(lat, lon, getZoom());
    if (hit) { showToast(""); selectEntity(hit); }
    else analyzePoint(lat, lon, L("Mevcut GPS Konumum", "My GPS location"));
  }, err => showToast(L("Konum izni alınamadı: ", "Location permission was not given: ") + err.message, 3000));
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
export function setHour(h) { st.hourIdx = h; changed(); }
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
// Telefonda sekmeler haritanın üstünde tam sayfa açılır; telefonun geri tuşu haritaya döndürür
export function openTab(k) {
  st.tab = k; st.sideCollapsed = false;
  if (isPhone() && !st.sideMobileOpen) { st.sideMobileOpen = true; history.pushState({ aiolusPage: true }, ""); }
  bump();
}
function hidePage() {
  if (!st.sideMobileOpen) return;
  st.sideMobileOpen = false;
  if (history.state?.aiolusPage) history.back();
}
window.addEventListener("popstate", () => { if (st.sideMobileOpen) { st.sideMobileOpen = false; bump(); } });
export function closeMobileSidebar() { hidePage(); bump(); }
export function toggleSidebar() { st.sideCollapsed = !st.sideCollapsed; bump(); }
export function setSheet(v) { st.sheet = v; bump(); }

// ---------- Evim ----------
const homeEntity = () => st.home?.id ? TR_DISTRICTS().find(d => d.id === st.home.id) : null;
export function goHome() { const h = homeEntity(); if (h) selectEntity(h, true); else askHome(); }
export function askHome() { Object.assign(st, { welcome: true, drawerOpen: true, sheet: "full" }); hidePage(); bump(); }
export function skipHome() {
  if (!st.home) save("aiolus_home", st.home = { skip: true });
  Object.assign(st, { welcome: false, sheet: "half" });
  bump();
}
export function setHome(ent, age) {
  save("aiolus_home", st.home = { id: ent.id, name: ent.name, provName: ent.provName });
  st.profile = { ...st.profile, age }; saveProfile();
  st.sheet = "half";
  selectEntity(ent, true);
}
// Tarayıcının verdiği konumun ilçesi; Türkiye dışında ya da izin yoksa hata iletisi
export const homeByGps = () => new Promise((ok, no) => {
  if (!navigator.geolocation) return no(new Error(L("Tarayıcı konum servisini desteklemiyor.", "This browser does not support location.")));
  navigator.geolocation.getCurrentPosition(p => {
    const d = trDistrictAt(p.coords.longitude, p.coords.latitude);
    d ? ok(d) : no(new Error(L("Konumunuz Türkiye dışında görünüyor. İlçenizi yazarak seçin.", "Your location appears to be outside Türkiye. Type your district instead.")));
  }, () => no(new Error(L("Konum izni alınamadı. İlçenizi yazarak seçin.", "Location permission was not given. Type your district instead."))), { timeout: 12000 });
});

export async function focusWatched(w) {
  if (!w || (!w.isTurkey && !await needWorld())) return;
  const live = GLOBAL_WORLD_ENTITIES.find(x => x.id === w.id)
    || (w.provKey ? (DISTRICTS_BY_REGION.get(`${w.countryIso || "TR"}|${w.provKey}`) || []).find(x => x.id === w.id) : null)
    || (w.provKey && w.distKey ? (MAHALLE_BY_DIST.get(`${w.countryIso || "TR"}|${w.provKey}|${w.distKey}`) || []).find(x => x.id === w.id) : null);
  if (live) return selectEntity(live, true);
  if (w.lat != null && w.lon != null) {
    hidePage();
    flyTo(w.lat, w.lon, 11);
    selectEntity(w, false);
  }
}
export function setCfg(patch) { st.cfg = { ...st.cfg, ...patch }; saveCfg(); clearEvalCache(); changed(); }
export const resetCfg = () => setCfg(E.DEFAULT_CFG);
export function setProfile(patch) { st.profile = { ...st.profile, ...patch }; saveProfile(); bump(); }
export function clearProfile() { st.profile = emptyProfile(); st.home = null; forget("aiolus_profile"); forget("aiolus_home"); bump(); }

export async function updateCacheStats() {
  const keys = (await S.cacheKeys()).map(String), n = p => keys.filter(k => k.startsWith(p)).length;
  st.cacheText = L(`Tarayıcıda saklanan ek sınırlar: ${n("dist:")} bölgenin ilçeleri, ${n("mah:")} ilçenin mahalleleri. Türkiye'nin ilçe sınırları uygulamayla birlikte gelir.`, `Extra boundaries stored in the browser: districts of ${n("dist:")} regions, neighbourhoods of ${n("mah:")} districts. Türkiye's district boundaries ship with the app.`);
  bump();
}
export async function clearCache() {
  await S.cacheClear();
  updateCacheStats();
  showToast(L("Tarayıcı önbelleği temizlendi.", "Browser cache cleared."), 2000);
}

// ---------- Geçmiş olay tekrarı ----------
export const replayHits = () => { const h = new Set(REPLAY.ev.ilce); return TR_DISTRICTS().filter(d => h.has(`${d.provKey}|${d.key}`)); };

export async function enterReplay(id) {
  const ev = EVENTS.find(e => e.id === id);
  if (!ev) return;
  showToast(L("Olay günü yükleniyor…", "Loading the event day…"));
  const file = await S.fetchEventFile(id).catch(() => null);
  if (!file) return showToast(L("Olay dosyası okunamadı.", "The event file could not be read."), 3000);
  showToast("");
  clearEvalCache();
  const rows = scoreEvent(ev, file, ev.tur).sort((a, b) => b.r - a.r);
  setReplay({ ev, file, rows });
  Object.assign(st, { scenario: id, layer: ev.tur, hourIdx: -1, point: null });
  clearEvalCache();
  setScope("country", trCountry());
  st.selected = (rows.find(x => x.hit) || rows[0]).d;
  showPlace(); hidePage();
  st.sheet = "peek"; // telefonda önce harita ve etkilenen ilçelerin halkaları görünsün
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
    const evs = await validateEvents(n => say(`${L("Sınanıyor", "Testing")}: ${n}`));
    say(L("Bir yıllık örnek sınanıyor…", "Testing the one-year sample…"));
    await new Promise(r => setTimeout(r, 30));
    const yr = await validateYear();
    const sen = REPLAY ? null : sensitivity();
    st.proof = { running: false, result: { evs, yr, sen }, status: L(`Bitti: ${fmt1((performance.now() - t0) / 1000)} saniyede, bu cihazda hesaplandı.`, `Done: calculated on this device in ${fmt1((performance.now() - t0) / 1000)} seconds.`) };
  } catch (e) {
    console.error(e);
    st.proof = { running: false, result: null, status: L("Sınama tamamlanamadı: ", "The test could not be completed: ") + e.message };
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
  if (DATA_OFF) { st.bootError = L("Sayfa dosyadan açılmış. Uygulamayı Aiolus_Baslat.bat ile açın.", "The page was opened from a file. Start the app with Aiolus_Baslat.bat."); return bump(); }
  const opt = (p, n) => p.catch(e => { console.warn(n + " okunamadı:", e); return null; });
  const [population, climate, basins, events, geo] = await Promise.all([
    opt(S.fetchPopulation(), "Nüfus"), opt(S.fetchClimate(), "İklim"), opt(S.fetchBasins(), "Havza"), opt(S.fetchEvents(), "Olaylar"), opt(loadGeo().then(() => true), "Sınırlar")
  ]);
  if (!geo) { st.bootError = L("Sınır dosyaları okunamadı. Proje klasörünün eksiksiz olduğundan emin olun.", "Boundary files could not be read. Make sure the project folder is complete."); return bump(); }
  setBaseData({ population, climate, basins, events });
  initEmbeddedData();
  await loadForecasts();
  if (init.world || (init.country && init.country !== "TR")) await ensureWorld();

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
    else st.selected = topInView(c, regs);
  } else {
    if (!init.world) setScope("country", trCountry());
    autoPick = true;
  }
  const direct = init.country || init.world || init.replay, home = !direct && homeEntity();
  if (home) { setScope("province", trCountry(), PROV_BY_KEY.get(home.provKey)); st.selected = home; }
  else if (autoPick && !st.selected) pickTop();
  st.welcome = !direct && !st.home;
  if (st.welcome && window.innerHeight <= 700) st.sheet = "full"; // kısa ekranda sorular yarım panele sığmaz
  st.ready = true; // harita ilk kez çizilirken panel de yerinde olsun, odak kaymasın
  changed();
  hydrateCachedTrDistricts();
  updateCacheStats();

  if (init.replay) await enterReplay(init.replay);
  else if (drill) openProvince(drill);
  checkWatch();
  if (st.selected) fetchDetail(st.selected);
  watchUpdate(false);
  if (!isPhone() || st.watch.list.some(w => !w.isTurkey)) setTimeout(() => ensureWorld().then(checkWatch), 1200);
  // Saat ilerledikçe "şimdi" kayar; arka plan güncellemesi de izlenir
  let hour = Math.floor(Date.now() / 3600e3);
  setInterval(() => {
    const h = Math.floor(Date.now() / 3600e3);
    if (h !== hour) { hour = h; clearEvalCache(); changed(); checkWatch(); }
    watchUpdate(false);
  }, 5 * 60 * 1000);
}
