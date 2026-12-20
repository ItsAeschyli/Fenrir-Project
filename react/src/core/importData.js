// Kullanıcının kendi CSV ve GeoJSON dosyaları. İşlevler ekranda gösterilecek sonucu metin olarak döndürür.
import * as E from "../engine/engine.js";
import { L } from "./i18n.js";
import * as S from "../services/services.js";
import { st, changed } from "../state/store.js";
import { COUNTRY_BY_ISO, DISTRICTS_BY_REGION, DISTRICT_SPATIAL_MAP, CSV_OVERRIDES, ensureGeomCompBboxes, getDistrictSpatialIndex } from "./places.js";
import { clearEvalCache } from "./evaluate.js";

export function parseCsvText(txt) {
  const lines = txt.replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return null;
  const sep = [";", "\t", ","].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  const hdr = lines[0].split(sep).map(h => E.normName(h.replace(/^"|"$/g, "")));
  const rows = lines.slice(1).map(l => l.split(sep).map(c => c.trim().replace(/^"|"$/g, "")));
  return { hdr, rows };
}

export function applyTuikCsv(txt) {
  const parsed = parseCsvText(txt);
  if (!parsed) { return L("Geçersiz CSV biçimi.", "Invalid CSV format."); }
  const col = name => parsed.hdr.indexOf(name);
  const toN = v => { if (v == null || v === "") return null; const n = parseFloat(String(v).replace(/\./g, "").replace(",", ".")); return isNaN(n) ? null : n; };
  const toDec = v => { if (v == null || v === "") return null; const n = parseFloat(String(v).replace(",", ".")); return isNaN(n) ? null : n; };
  let cnt = 0;
  for (const r of parsed.rows) {
    const il = col("il") >= 0 ? E.normProv(r[col("il")]) : "";
    const ilce = col("ilce") >= 0 ? E.normName(r[col("ilce")]) : "";
    const mah = col("mahalle") >= 0 ? E.normMah(r[col("mahalle")]) : "";
    const key = mah && il && ilce ? `${il}|${ilce}|${mah}` : il && ilce ? `${il}|${ilce}` : (il || E.normProv(r[0]));
    if (!key) continue;
    const obj = {};
    if (col("nufus") >= 0 && toN(r[col("nufus")]) != null) obj.pop = toN(r[col("nufus")]);
    if (col("p65") >= 0 && toDec(r[col("p65")]) != null) obj.p65 = toDec(r[col("p65")]);
    if (col("p04") >= 0 && toDec(r[col("p04")]) != null) obj.p04 = toDec(r[col("p04")]);
    if (col("hane") >= 0 && toDec(r[col("hane")]) != null) obj.hh = toDec(r[col("hane")]);
    if (col("sege") >= 0 && toDec(r[col("sege")]) != null) obj.sege = toDec(r[col("sege")]);
    if (col("kronik") >= 0 && toDec(r[col("kronik")]) != null) obj.kronik = toDec(r[col("kronik")]);
    if (col("klimasiz") >= 0 && toDec(r[col("klimasiz")]) != null) obj.klimasiz = toDec(r[col("klimasiz")]);
    if (col("yesil") >= 0 && toDec(r[col("yesil")]) != null) obj.yesil = toDec(r[col("yesil")]);
    if (col("gecirimsiz") >= 0 && toDec(r[col("gecirimsiz")]) != null) obj.impOverride = toDec(r[col("gecirimsiz")]);
    if (col("binaeski") >= 0 && toDec(r[col("binaeski")]) != null) obj.binaEski = toDec(r[col("binaeski")]);
    CSV_OVERRIDES.set(key, obj);
    cnt++;
  }
  clearEvalCache();
  changed();
  return L(`${cnt} kayıt yüklendi ve puanlara uygulandı.`, `${cnt} records loaded and applied to the scores.`);
}

export function applyCustomGeoJSON(txt, fname) {
  try {
    const fc = JSON.parse(txt);
    if (!fc.features || !fc.features.length) throw new Error(L("FeatureCollection bulunamadı", "No FeatureCollection found"));
    const prov = st.activeProv || (st.selected && st.selected.level === "province" ? st.selected : null);
    if (!prov) return L("Önce haritadan sınırların ait olduğu ili seçin, sonra dosyayı yükleyin.", "First select on the map the province the boundaries belong to, then upload the file.");
    const list = fc.features.filter(f => f.geometry && /Polygon/.test(f.geometry.type)).map((f, i) => {
      ensureGeomCompBboxes(f.geometry);
      const p = f.properties || {};
      const name = p.name || p.ilce || p.mahalle || p.AD || p.NAME_2 || L(`Alan ${i + 1}`, `Area ${i + 1}`);
      const gm = S.geomMetrics(f.geometry);
      return {
        id: `custom:${i}:${E.normName(name)}`, level: "district", parentId: prov.id,
        countryIso: prov.countryIso, countryName: prov.countryName, isTurkey: prov.isTurkey, popEst: !(p.nufus || p.population), terrSrc: L("il ortalaması", "province average"),
        provKey: prov.key, provName: prov.name, key: E.normName(name), name,
        lat: gm.lat, lon: gm.lon, area: gm.area, pop: p.nufus || p.population || 25000,
        p65: prov.p65, p04: prov.p04, hh: prov.hh, sege: prov.sege,
        elev: prov.elev, slope: prov.slope, rel: 0, coast: prov.coast, basin: prov.basin, acc: 1,
        bbox: gm.bbox, feature: f, vSrc: L("Özel GeoJSON", "Custom GeoJSON")
      };
    });
    const rKey = `${prov.countryIso}|${prov.key}`;
    DISTRICTS_BY_REGION.set(rKey, list);
    DISTRICT_SPATIAL_MAP.delete(rKey);
    DISTRICT_SPATIAL_MAP.delete("TR");
    getDistrictSpatialIndex(rKey, list);
    st.activeCountry = COUNTRY_BY_ISO.get(prov.countryIso); st.activeProv = prov; st.activeDist = null; st.scope = "province";
    clearEvalCache();
    changed();
    return L(`${fname}: ${list.length} poligon haritaya yüklendi.`, `${fname}: ${list.length} polygons loaded on the map.`);
  } catch (err) { return L("Okunamadı: ", "Could not be read: ") + err.message; }
}
