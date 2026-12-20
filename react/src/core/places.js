// Ülke, il, ilçe ve mahalle kayıtları. "let" değişkenleri yalnız bu modül değiştirir; diğerleri set... işlevlerini kullanır.
import * as E from "../engine/engine.js";
import * as S from "../services/services.js";
import { EN, L } from "./i18n.js";
import { TR_PROVINCES_RAW, IZMIR_SEED_RAW, WORLD_COUNTRIES_RAW } from "../data/regions.js";

// Sınır dosyasındaki ülke adları İngilizce; Türkçesi tarayıcının dil verisinden, orada olmayanlar buradan gelir
const TR_COUNTRY = EN ? { SOL: "Somaliland", CYN: "Northern Cyprus", MM: "Myanmar", FK: "Falkland Islands", TR: "Türkiye", US: "United States" } : {
  ESB: "Dikelya (İngiliz üssü)", WSB: "Ağrotur (İngiliz üssü)", SOL: "Somaliland", USG: "Guantanamo (ABD üssü)", CYN: "Kuzey Kıbrıs", KAS: "Siachen Buzulu",
  KAB: "Baykonur", IOA: "Hint Okyanusu Toprakları (Avustralya)", CSI: "Mercan Denizi Adaları", PGA: "Spratly Adaları", CLP: "Clipperton Adası",
  CI: "Fildişi Sahili", CG: "Kongo Cumhuriyeti", CD: "Demokratik Kongo Cumhuriyeti", TL: "Doğu Timor", CV: "Yeşil Burun Adaları", MM: "Myanmar", FK: "Falkland Adaları"
};
const regionNames = new Intl.DisplayNames([EN ? "en" : "tr"], { type: "region", fallback: "none" });
function trCountryName(iso, fallback) {
  if (TR_COUNTRY[iso]) return TR_COUNTRY[iso];
  return (/^[A-Z]{2}$/.test(iso) && iso !== "XX" && regionNames.of(iso)) || fallback;
}

const GEO = {}; // public/harita/*.json
export async function loadGeo() {
  const names = ["tr_il", "tr_ilce", "izmir_ilce", "izmir_mahalle_adlari"];
  await Promise.all(names.map(readGeo));
}
async function readGeo(n) {
  if (GEO[n]) return;
  const r = await fetch(`${import.meta.env.BASE_URL}harita/${n}.json`);
  if (!r.ok) throw new Error(`${L("Sınır dosyası okunamadı", "Boundary file could not be read")}: ${n}`);
  GEO[n] = await r.json();
}
// İzmir mahalleleri büyük dosyadır; yalnız istenince okunur
export async function loadIzmirMahalle() {
  await Promise.all([readGeo("izmir_mahalle"), readGeo("izmir_arazi")]);
  IZMIR_TERR = GEO.izmir_arazi;
}
export const izmirMahNames = () => GEO.izmir_mahalle_adlari || {};
export const setReplay = v => { REPLAY = v; E.setHours(v ? 48 : 24); };
export const setBaseData = d => { POPULATION = d.population; CLIMATE = d.climate; BASINS = d.basins; EVENTS = (d.events || []).map(e => EN && e.ad_en ? { ...e, ad: e.ad_en, not: e.not_en } : e); };

export const COUNTRIES = [];
export const COUNTRY_BY_ISO = new Map();
export const REGIONS_BY_COUNTRY = new Map();
export const GLOBAL_REGIONS = [];
export const GLOBAL_WORLD_ENTITIES = [];
export const PROVINCES = [];
export const PROV_BY_KEY = new Map();
export const DISTRICTS_BY_REGION = new Map();
export const MAHALLE_BY_DIST = new Map();
export const FORECAST = { tr: null, world: null };   // data/forecast_*.json
export let CLIMATE = null;                           // data/iklim_normal.json (MGM il normalleri)
export let BASINS = null;                            // data/havza.json (ilçe -> yukarı havza)
export let EVENTS = [];                              // data/olaylar.json (kaynaklı geçmiş olaylar)
export let REPLAY = null;                            // { ev, file } geçmiş olay tekrarı açıkken
export let POPULATION = null;                        // data/tr_population.json
export const DETAIL_DATA = new Map();                // ent.id -> { mgm, fx, errors, at }
export const EVAL_CACHE = new Map();
export const CSV_OVERRIDES = new Map();

export let WORLD_SPATIAL_IDX = null;                 // dünya yüklenene kadar yalnız Türkiye illeri
export let WORLD_READY = false;
export const DISTRICT_SPATIAL_MAP = new Map();

export let TR_PROV_GEO = null;
export let IZMIR_MAH_DECODED = null;
export let IZMIR_TERR = null;

export function ensureGeomCompBboxes(geom) {
  if (!geom || geom._compBboxes) return;
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : [];
  const cbs = [];
  for (let i = 0; i < polys.length; i++) {
    const outer = polys[i] && polys[i][0];
    if (!outer || !outer.length) { cbs.push(null); continue; }
    let minX = 999, minY = 999, maxX = -999, maxY = -999;
    for (let k = 0; k < outer.length; k++) {
      const pt = outer[k];
      if (pt[0] < minX) minX = pt[0]; if (pt[0] > maxX) maxX = pt[0];
      if (pt[1] < minY) minY = pt[1]; if (pt[1] > maxY) maxY = pt[1];
    }
    cbs.push([minX, minY, maxX, maxY]);
  }
  geom._compBboxes = cbs;
}

export function getDistrictSpatialIndex(rKey, dists) {
  if (!dists || !dists.length) return null;
  if (!DISTRICT_SPATIAL_MAP.has(rKey)) {
    for (const d of dists) if (d.feature && d.feature.geometry) ensureGeomCompBboxes(d.feature.geometry);
    DISTRICT_SPATIAL_MAP.set(rKey, S.buildSpatialIndex(dists, 0.5));
  }
  return DISTRICT_SPATIAL_MAP.get(rKey);
}

// Türkiye'de bir noktanın ilçesi: bütün ilçeler tek dizinde aranır, böylece il sınırındaki yer komşu ile kaymaz
export function trDistrictAt(lon, lat) {
  if (lon < 25.5 || lon > 45 || lat < 35.5 || lat > 42.5) return null;
  if (!DISTRICT_SPATIAL_MAP.has("TR")) {
    const all = PROVINCES.flatMap(p => DISTRICTS_BY_REGION.get(`TR|${p.key}`) || []);
    if (!all.length) return null;
    getDistrictSpatialIndex("TR", all);
  }
  return DISTRICT_SPATIAL_MAP.get("TR").queryPoint(lon, lat).find(d => d.feature && S.pointInGeometry(lon, lat, d.feature.geometry)) || null;
}

// Kaynak dosyada farklı bölgeler aynı adı taşıyabiliyor (Letonya'da 21 "Valmiera"): özgün adla, kent diye ya da yönüyle ayrılır
function splitSameNames(regs) {
  const groups = new Map();
  for (const e of regs) { const k = e.countryIso + "|" + e.name; groups.has(k) ? groups.get(k).push(e) : groups.set(k, [e]); }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => (E.normName(b.osmName) === E.normName(b.name)) - (E.normName(a.osmName) === E.normName(a.name)) || b.area - a.area);
    const main = g[0], same = [main];
    for (const e of g.slice(1)) if (E.normName(e.osmName) !== E.normName(main.osmName)) e.name = EN ? e.osmName : e.osmName.replace(/ City$/, " (kent)"); else same.push(e);
    if (same.length < 2) continue;
    const base = main.name.replace(/ Kontluğu$/, ""), big = Math.max(...same.map(e => e.area)), isCity = e => e.area < big / 8 && !/Tarafsız|Neutral/.test(base), city = same.filter(isCity), rest = same.filter(e => !isCity(e));
    for (const e of city) e.name = `${base} (${L("kent", "city")})`;
    if (rest.length === 2) {
      const [a, b] = rest, ns = Math.abs(a.lat - b.lat) > Math.abs(a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180), aFirst = ns ? a.lat > b.lat : a.lon > b.lon;
      const w = ns ? [L("kuzey", "north"), L("güney", "south")] : [L("doğu", "east"), L("batı", "west")];
      a.name = `${base} (${w[aFirst ? 0 : 1]})`; b.name = `${base} (${w[aFirst ? 1 : 0]})`;
    }
  }
}

// TÜİK nüfusu (il/ilçe); dosya yoksa alana göre tahmin edilir ve öyle işaretlenir
export const tuikPop = (pk, dk) => POPULATION ? (dk ? POPULATION.districts[`${pk}|${dk}`] : POPULATION.provinces[pk]) || null : null;

const curatedHintsByIso = new Map();
export function initEmbeddedData() {
  TR_PROV_GEO = GEO.tr_il;
  const geoByProv = new Map();
  for (const f of TR_PROV_GEO.features) {
    if (f.geometry) ensureGeomCompBboxes(f.geometry);
    const k = E.normProv(f.properties.name || f.properties.NAME_1 || "");
    geoByProv.set(k, f);
  }

  for (const r of TR_PROVINCES_RAW) {
    const key = E.normProv(r[1]);
    const feat = geoByProv.get(key) || null;
    const gm = feat ? S.geomMetrics(feat.geometry) : { lat: r[2], lon: r[3], area: r[4], bbox: [r[3] - 0.7, r[2] - 0.5, r[3] + 0.7, r[2] + 0.5] };
    const ent = {
      id: "prov:" + r[0],
      level: "province",
      countryIso: "TR",
      countryName: "Türkiye",
      isTurkey: true,
      plaka: r[0],
      key,
      name: r[1],
      osmName: r[1],
      lat: r[2], lon: r[3],
      area: r[4], pop: tuikPop(key) || r[5],
      p65: r[6], p04: r[7], hh: r[8], sege: r[9],
      elev: r[10], slope: r[11], rel: 0, coast: r[12], basin: r[13],
      acc: 1, bbox: gm.bbox, feature: feat,
      vSrc: L("TÜİK · il değeri", "TÜİK · province value")
    };
    PROVINCES.push(ent);
    PROV_BY_KEY.set(key, ent);
  }

  REGIONS_BY_COUNTRY.set("TR", PROVINCES);
  if (typeof WORLD_COUNTRIES_RAW !== "undefined") {
    for (const rawC of WORLD_COUNTRIES_RAW) {
      const c = Object.assign({}, rawC);
      if (EN) c.name = trCountryName(c.iso2, c.osmName || c.name);
      COUNTRIES.push(c);
      COUNTRY_BY_ISO.set(c.iso2, c);
      if (c.iso2 !== "TR") {
        REGIONS_BY_COUNTRY.set(c.iso2, []);
        if (Array.isArray(c.regions)) curatedHintsByIso.set(c.iso2, c.regions);
      }
    }
  }

  for (const p of PROVINCES) GLOBAL_WORLD_ENTITIES.push(p);
  WORLD_SPATIAL_IDX = S.buildSpatialIndex(GLOBAL_WORLD_ENTITIES, 4);

  try {
    const osmIlce = GEO.izmir_ilce;
    const featByDist = new Map();
    for (const f of osmIlce.features) {
      if (f.geometry) ensureGeomCompBboxes(f.geometry);
      featByDist.set(E.normName(f.properties.ilce), f);
    }
    const izDists = IZMIR_SEED_RAW.map((r, idx) => {
      const key = E.normName(r[0]);
      const feat = featByDist.get(key) || null;
      const gm = feat ? S.geomMetrics(feat.geometry) : { lat: r[1], lon: r[2], area: r[3], bbox: [r[2] - 0.15, r[1] - 0.12, r[2] + 0.15, r[1] + 0.12] };
      const fl = r[6];
      return {
        id: "dist:izmir:" + key, level: "district",
        countryIso: "TR", countryName: "Türkiye", isTurkey: true,
        seedIdx: idx, provKey: "izmir", provName: "İzmir", key, name: r[0],
        lat: r[1], lon: r[2], area: r[3], pop: tuikPop("izmir", key) || r[4], terrSrc: L("yaklaşık", "approximate"),
        p65: r[7], p04: r[8], hh: r[9], sege: r[10],
        elev: (POPULATION && POPULATION.elev[`izmir|${key}`]) ?? (fl.includes("h") ? 320 : fl.includes("c") ? 18 : 95),
        slope: fl.includes("h") ? 14.5 : fl.includes("f") ? 2.4 : 6.2,
        rel: fl.includes("f") ? -3.5 : 0,
        coast: fl.includes("c") || fl.includes("p") ? 1 : 24,
        basin: fl.includes("f") ? 0.85 : fl.includes("m") ? 0.74 : 0.58,
        acc: fl.includes("f") ? 8 : 2, bbox: gm.bbox,
        feature: feat ? { type: "Feature", properties: { name: r[0] }, geometry: feat.geometry } : null,
        vSrc: L("Nüfus TÜİK · diğerleri doğrulanmadı", "Population TÜİK · others unverified")
      };
    });
    DISTRICTS_BY_REGION.set("TR|izmir", izDists);
    getDistrictSpatialIndex("TR|izmir", izDists);
  } catch (e) { console.warn("Seed parse warning:", e); }

  // Türkiye diğer 80 ilin tüm ilçeleri (943 ilçe, gömülü gap-free TopoJSON -> sıfır ağ gecikmesi!)
  try {
    const topo = GEO.tr_ilce;
    if (topo) {
      const fc = S.decodeTopoJson(topo);
      if (fc && fc.features && fc.features.length) {
        const byProv = new Map();
        const areaSumByProv = new Map();
        for (const f of fc.features) {
          const p = f.properties || {};
          const pk = p.provKey;
          if (!pk || pk === "izmir") continue;
          if (f.geometry) ensureGeomCompBboxes(f.geometry);
          if (!byProv.has(pk)) byProv.set(pk, []);
          byProv.get(pk).push(f);
          areaSumByProv.set(pk, (areaSumByProv.get(pk) || 0) + (p.area || 20));
        }
        for (const [pk, feats] of byProv.entries()) {
          const prov = PROV_BY_KEY.get(pk);
          if (!prov) continue;
          const totalArea = areaSumByProv.get(pk) || prov.area || 1000;
          const dists = feats.map(f => {
            const p = f.properties || {};
            const area = p.area || 20;
            const key = p.key || E.normName(p.name);
            const offPop = tuikPop(pk, key);
            const pop = offPop || Math.max(2500, Math.round((prov.pop || 250000) * (area / totalArea)));
            const dElev = POPULATION ? POPULATION.elev[`${pk}|${key}`] : null;
            return {
              id: f.id || p.id || `dist:${pk}:${key}`,
              level: "district",
              countryIso: "TR",
              countryName: "Türkiye",
              isTurkey: true,
              provKey: pk,
              provName: prov.name,
              key,
              name: (POPULATION && POPULATION.names[`${pk}|${key}`]) || p.name,
              lat: p.repLat,
              lon: p.repLon,
              area,
              pop, popEst: !offPop,
              p65: prov.p65,
              p04: prov.p04,
              hh: prov.hh,
              sege: prov.sege,
              terrSrc: L("il ortalaması", "province average"),
              elev: dElev ?? prov.elev,
              slope: prov.slope,
              rel: 0,
              coast: prov.coast,
              basin: prov.basin,
              acc: 2,
              bbox: p.bbox,
              feature: f,
              vSrc: offPop ? L("Yaş/hane/SEGE il ort.", "Age/household/SEGE province avg.") : L("Tahmini (il ortalaması)", "Estimated (province average)")
            };
          });
          const rKey = `TR|${pk}`;
          DISTRICTS_BY_REGION.set(rKey, dists);
          getDistrictSpatialIndex(rKey, dists);
        }
      }
    }
  } catch (e) { console.warn("trDistTopo parse warning:", e); }
}

// Dünya sınırları 3,5 MB'tır: açılışı bekletmez, gerektiğinde okunur
export const loadWorldGeo = () => readGeo("dunya");
export function initWorld() {
  if (WORLD_READY) return;
  let hasNeTopo = false;
  try {
    const topo = GEO.dunya;
    if (topo) {
      const fc = S.decodeTopoJson(topo);
      if (fc && fc.features && fc.features.length) {
        hasNeTopo = true;
        const usedKeysByIso = new Map();
        for (let idx = 0; idx < fc.features.length; idx++) {
          const f = fc.features[idx];
          const p = f.properties || {};
          const isoRaw = (p.iso_a2 || "").toUpperCase();
          const adm0 = (p.adm0_a3 || "").toUpperCase();
          if (adm0 === "TUR" || isoRaw === "TR") continue;
          const iso2 = (isoRaw && isoRaw !== "-99" && isoRaw !== "-1" && isoRaw.length === 2) ? isoRaw : ((adm0 && adm0 !== "-99" && adm0 !== "-1") ? adm0 : "XX");

          let countryObj = COUNTRY_BY_ISO.get(iso2);
          if (!countryObj) {
            const cName = p.admin || iso2;
            countryObj = {
              iso2, name: trCountryName(iso2, cName), osmName: cName,
              regionLabel: "İl / Eyalet", distLabel: "İlçe / Alt Bölge",
              lat: p.repLat, lon: p.repLon, zoom: 5,
              bbox: p.bbox ? p.bbox.slice() : [p.repLon - 2, p.repLat - 2, p.repLon + 2, p.repLat + 2],
              stateLvl: 4, distLvl: [6], demo: [10.0, 7.5, 3.1, 3], regions: null
            };
            COUNTRIES.push(countryObj);
            COUNTRY_BY_ISO.set(iso2, countryObj);
            REGIONS_BY_COUNTRY.set(iso2, []);
          }

          let dispName = (!EN && (p.displayName || p.name_tr)) || p.name || (p.admin ? `${p.admin} (${p.adm1_code || f.id})` : (p.adm1_code || f.id));
          let matchedHint = null;
          const hints = curatedHintsByIso.get(iso2);
          if (hints && hints.length) {
            const nName = E.normName(p.name || "");
            const nDisp = E.normName(dispName);
            for (const rr of hints) {
              const rn = E.normName(rr[1] || rr[0]);
              const rtr = E.normName(rr[0]);
              if (rn === nName || rtr === nName || rn === nDisp || rtr === nDisp) {
                matchedHint = rr; break;
              }
            }
            const byName = !!matchedHint;
            if (!matchedHint && f.geometry) {
              for (const rr of hints) {
                if (rr[2] != null && rr[3] != null && S.pointInGeometry(rr[3], rr[2], f.geometry)) {
                  matchedHint = rr; break;
                }
              }
            }
            // Aynı adlı eyalet ile kent ya da bölge ile onun bir ili karışmasın: alanı tutmayan kaydın nüfusu kullanılmaz
            if (matchedHint && p.area) {
              const q = Math.max(p.area / matchedHint[4], matchedHint[4] / p.area);
              if (q > (byName ? 15 : 2)) matchedHint = null;
            }
            if (matchedHint && !p.name_tr && !EN) dispName = matchedHint[0];
          }

          if (p.iso_3166_2 === "US-DC") dispName = "Washington DC";
          if (p.iso_3166_2 === "GB-WRL") dispName = "Wirral"; // kaynakta komşusu Halton'ın adını taşıyor
          if (p.iso_3166_2 === "RU-ALT") dispName = L("Altay Krayı", "Altai Krai"); // kaynakta komşu cumhuriyetin adını taşıyor
          if (/\+99\?/.test(dispName)) dispName = `${countryObj.name}: ${L("adı kayıtlı olmayan ada", "unnamed island")}`;

          // Dosyadaki 10 / 7,5 / 3,1 / 3 dörtlüsü ölçüm değil ortak varsayılandır: boş sayılır
          const isDefDemo = v => v[0] === 10 && v[1] === 7.5 && v[2] === 3.1 && v[3] === 3;
          let demo = [p.p65, p.p04, p.hh, p.sege];
          if (demo.some(v => v == null) || isDefDemo(demo)) demo = countryObj.demo || demo;
          if (demo.some(v => v == null) || isDefDemo(demo)) demo = [null, null, null, null];
          let keySet = usedKeysByIso.get(iso2);
          if (!keySet) { keySet = new Set(); usedKeysByIso.set(iso2, keySet); }
          let regKey = E.normName(dispName);
          if (!regKey || keySet.has(regKey)) {
            regKey = (regKey || "reg") + "_" + E.normName(p.adm1_code || String(idx));
          }
          keySet.add(regKey);

          const area = p.area || (matchedHint ? matchedHint[4] : 5000);
          // Dosyadaki nüfus bazı küçük merkezlerde bütün metropolün nüfusudur: km² başına 8.000 ile sınırlanır ve tahmini sayılır
          const crowded = !(matchedHint && matchedHint[5]) && p.pop / area > 8000;
          const pop = crowded ? Math.round(area * 8000) : (matchedHint && matchedHint[5]) || p.pop || Math.max(15000, Math.round(area * 18));
          // Dosyadaki diğer nüfuslar ülke toplamlarıyla tutmuyor (Birleşik Krallık 27, Kanada 125 milyon): hepsi tahmini sayılır
          const popEst = !(matchedHint && matchedHint[5]);
          const ent = {
            id: f.id, level: "province", countryIso: iso2, countryName: countryObj.name, isTurkey: false,
            adm1Code: p.adm1_code || "", key: regKey, name: dispName, osmName: p.name || dispName,
            lat: p.repLat, lon: p.repLon, area, pop, popEst,
            p65: demo[0], p04: demo[1], hh: demo[2], sege: demo[3], terrSrc: L("varsayım", "assumed"),
            elev: p.elev != null ? +p.elev : (matchedHint ? matchedHint[6] : 140),
            slope: p.slope != null ? +p.slope : (matchedHint ? matchedHint[7] : 4.5),
            rel: 0,
            coast: p.coast != null ? +p.coast : (matchedHint ? matchedHint[8] : 90),
            basin: p.basin != null ? +p.basin : (matchedHint ? matchedHint[9] : 0.62),
            acc: 1, bbox: p.bbox, feature: f,
            vSrc: demo[0] == null ? L("Demografi verisi yok", "No demographic data") : L("Yaklaşık ülke değeri", "Approximate national value")
          };
          GLOBAL_REGIONS.push(ent);
          if (!REGIONS_BY_COUNTRY.has(iso2)) REGIONS_BY_COUNTRY.set(iso2, []);
          REGIONS_BY_COUNTRY.get(iso2).push(ent);
        }
      }
    }
  } catch (e) { console.warn("neAdmin1Topo parse warning:", e); }

  if (!hasNeTopo) {
    for (const c of COUNTRIES) {
      if (c.iso2 === "TR" || !Array.isArray(c.regions)) continue;
      const [p65, p04, hh, sege] = c.demo || [12, 6, 2.8, 2];
      const regs = c.regions.map((rr, idx) => {
        const [name, osmName, lat, lon, area, pop, elev, slope, coast, basin] = rr;
        const key = E.normName(name);
        const span = Math.max(0.55, Math.min(4.2, Math.sqrt(Math.max(400, area)) / 110));
        return {
          id: `reg:${c.iso2}:${key}_${idx}`, level: "province",
          countryIso: c.iso2, countryName: c.name, isTurkey: false,
          key, name, osmName: osmName || name, lat, lon,
          area: area || 5000, pop: pop || 500000, p65, p04, hh, sege,
          elev: elev ?? 120, slope: slope ?? 4.5, rel: 0, coast: coast ?? 100, basin: basin ?? 0.65,
          acc: 1, bbox: [lon - span * 1.1, lat - span * 0.85, lon + span * 1.1, lat + span * 0.85],
          feature: null, vSrc: `${L("Yaklaşık ülke değeri", "Approximate national value")} (${c.name})`
        };
      });
      REGIONS_BY_COUNTRY.set(c.iso2, regs);
      for (const ent of regs) GLOBAL_REGIONS.push(ent);
    }
  }

  splitSameNames(GLOBAL_REGIONS);
  GLOBAL_WORLD_ENTITIES.length = 0;
  for (const ent of GLOBAL_REGIONS) GLOBAL_WORLD_ENTITIES.push(ent);
  for (const p of PROVINCES) GLOBAL_WORLD_ENTITIES.push(p);

  WORLD_SPATIAL_IDX = S.buildSpatialIndex(GLOBAL_WORLD_ENTITIES, 4);
  WORLD_READY = true;
}

export function decodeIzmirMahalleFor(dist) {
  const cacheKey = "TR|izmir|" + dist.key;
  if (MAHALLE_BY_DIST.has(cacheKey)) return MAHALLE_BY_DIST.get(cacheKey);
  if (!IZMIR_MAH_DECODED) {
    const raw = GEO.izmir_mahalle;
    const q = raw.q || 100000;
    IZMIR_MAH_DECODED = raw.f.map((f, k) => {
      const coords = f.g.map(P => P.map(fl => {
        const ring = []; let x = fl[0], y = fl[1];
        ring.push([x / q, y / q]);
        for (let i = 2; i < fl.length; i += 2) { x += fl[i]; y += fl[i + 1]; ring.push([x / q, y / q]); }
        ring.push(ring[0]);
        return ring;
      }));
      const geom = { type: "MultiPolygon", coordinates: coords };
      ensureGeomCompBboxes(geom);
      const gm = S.geomMetrics(geom);
      const t = IZMIR_TERR && IZMIR_TERR.m ? IZMIR_TERR.m[f.id] : null;
      return {
        k, osmId: f.id, name: f.n, distIdx: f.i,
        lat: f.p ? f.p[1] : gm.lat, lon: f.p ? f.p[0] : gm.lon,
        area: gm.area, bbox: gm.bbox, coast: f.c ?? 5, nb: f.nb || [],
        elev: t ? Math.round(t[0]) : dist.elev,
        slope: t ? t[1] : dist.slope,
        rel: t ? t[2] : 0,
        feature: { type: "Feature", properties: { name: f.n }, geometry: geom }
      };
    });
  }
  const items = IZMIR_MAH_DECODED.filter(m => m.distIdx === dist.seedIdx);
  const localIdx = new Map(items.map((m, i) => [m.k, i]));
  const d8 = E.buildD8Flow(items, m => m.elev, m => m.nb.map(g => localIdx.get(g)).filter(x => x != null));
  const estPopPerKm2 = (dist.pop || 50000) / Math.max(1, dist.area || 50);
  const mahPop = (POPULATION && POPULATION.izmirMah && POPULATION.izmirMah[dist.key]) || {};
  const list = items.map((m, i) => ({
    parentId: dist.id,
    id: `mah:izmir:${dist.key}:${E.normMah(m.name)}_${i}`,
    level: "mahalle",
    countryIso: "TR", countryName: "Türkiye", isTurkey: true,
    provKey: "izmir", provName: "İzmir",
    distKey: dist.key, distName: dist.name,
    key: E.normMah(m.name),
    name: m.name,
    lat: m.lat, lon: m.lon, area: m.area,
    pop: mahPop[E.normMah(m.name)] || Math.max(120, Math.round(estPopPerKm2 * m.area)), popEst: !mahPop[E.normMah(m.name)],
    p65: dist.p65, p04: dist.p04, hh: dist.hh, sege: dist.sege,
    elev: m.elev, slope: m.slope, rel: m.rel, coast: m.coast,
    basin: dist.basin, acc: d8.acc[i] || 1, downIdx: d8.down[i],
    bbox: m.bbox, feature: m.feature,
    vSrc: L("Yaş/hane/SEGE ilçe değeri", "Age/household/SEGE district value")
  }));
  MAHALLE_BY_DIST.set(cacheKey, list);
  return list;
}

export function buildDistrictEntitiesFromFC(country, prov, fc) {
  const totalArea = fc.features.reduce((s, f) => s + (f.properties.area || 10), 0) || prov.area || 1000;
  return fc.features.map((f, idx) => {
    if (f.geometry) ensureGeomCompBboxes(f.geometry);
    const p = f.properties;
    const key = E.normName(p.name);
    const area = p.area || 20;
    const pop = p.pop || Math.max(2500, Math.round((prov.pop || 250000) * (area / totalArea) * 0.85));
    const id = f.id || p.id || (country.iso2 === "TR"
      ? `dist:${prov.key}:${key}`
      : `dist:${country.iso2}:${prov.key}:${key}_${idx}`);
    return {
      id,
      level: "district",
      countryIso: country.iso2,
      countryName: country.name,
      isTurkey: country.iso2 === "TR",
      osmId: p.osm_id,
      parentId: prov.id, popEst: !p.pop, terrSrc: L("üst bölge", "parent region"),
      provKey: prov.key, provName: prov.name,
      key, name: p.name,
      lat: p.repLat != null ? p.repLat : p.lat,
      lon: p.repLon != null ? p.repLon : p.lon,
      area, pop,
      p65: prov.p65, p04: prov.p04, hh: prov.hh,
      sege: prov.sege,
      elev: prov.elev, slope: prov.slope, rel: 0,
      coast: prov.coast, basin: prov.basin, acc: 2,
      bbox: p.bbox, feature: f,
      vSrc: prov.p65 == null ? L("Demografi verisi yok", "No demographic data") : L("Üst bölge değeri", "Parent region value")
    };
  });
}
