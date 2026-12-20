// Bir yerin tahminini bulur, motorun beklediği biçime çevirir ve puanlar (ekranla bağı yok).
import * as E from "../engine/engine.js";
import { L } from "./i18n.js";
import { st } from "../state/store.js";
import { FORECAST, CLIMATE, BASINS, GLOBAL_WORLD_ENTITIES, REGIONS_BY_COUNTRY, REPLAY, PROVINCES, PROV_BY_KEY, DISTRICTS_BY_REGION, DETAIL_DATA, EVAL_CACHE, CSV_OVERRIDES } from "./places.js";

export function activeEntities() {
  if (st.scope === "world") return GLOBAL_WORLD_ENTITIES;
  const iso = st.activeCountry ? st.activeCountry.iso2 : "TR";
  if (st.scope === "province" && st.activeProv) {
    return DISTRICTS_BY_REGION.get(`${iso}|${st.activeProv.key}`) || [st.activeProv];
  }
  if (st.scope === "country" && st.activeCountry) {
    return REGIONS_BY_COUNTRY.get(st.activeCountry.iso2) || [];
  }
  return GLOBAL_WORLD_ENTITIES;
}

export function applyCsvOverride(ent) {
  const keys = [
    ent.level === "district" ? `${ent.provKey}|${ent.key}` : null,
    ent.level === "province" && ent.isTurkey ? ent.key : null
  ].filter(Boolean);
  for (const k of keys) {
    if (CSV_OVERRIDES.has(k)) {
      return Object.assign({}, ent, CSV_OVERRIDES.get(k), { vSrc: L("Yüklenen CSV", "Uploaded CSV") });
    }
  }
  return ent;
}

// Bir konumun tahmin hücresi: nokta tahmini > kendi hücresi > içinde bulunduğu ilçe/bölge
export function forecastOf(ent) {
  if (REPLAY) {
    if (!ent.isTurkey) return null;
    const f = REPLAY.file, get = id => f.cells[f.ids[id]] || null;
    const own = get(ent.id), up = own ? null : get(ent.parentId);
    return own ? { c: own, via: null } : up ? { c: up, via: ent.distName || ent.provName || L("üst bölge", "parent region") } : null;
  }
  const det = DETAIL_DATA.get(ent.id);
  const cell = id => {
    for (const f of [FORECAST.tr, FORECAST.world]) {
      const c = f && id && f.ids[id] != null ? f.cells[f.ids[id]] : null;
      if (c && c.ts) return c;
    }
    return null;
  };
  if (det && det.fx) return { c: det.fx, via: null };
  const own = cell(ent.id);
  if (own) return { c: own, via: null };
  if (ent.isTurkey && FORECAST.tr && FORECAST.tr.ids[ent.id]) {
    const c = cellNear(FORECAST.tr, FORECAST.tr.ids[ent.id]);
    if (c && c.ts) return { c, via: L("yakın nokta", "nearby point") };
  }
  const up = cell(ent.parentId);
  if (up) return { c: up, via: ent.distName || ent.provName || L("üst bölge", "parent region") };
  if (ent.level !== "province" || !ent.isTurkey) return null;
  // İl merkezinin tahmini henüz gelmediyse aynı ilin en yakın ilçesi
  const k = Math.cos(ent.lat * Math.PI / 180);
  const d2 = d => (d.lat - ent.lat) ** 2 + ((d.lon - ent.lon) * k) ** 2;
  const near = (DISTRICTS_BY_REGION.get(`TR|${ent.key}`) || []).filter(d => cell(d.id)).sort((a, b) => d2(a) - d2(b))[0];
  return near ? { c: cell(near.id), via: near.name } : null;
}

// "Şimdi": canlıda saat, olay tekrarında tahminin yapıldığı an
export const nowSec = () => REPLAY ? REPLAY.file.now : Date.now() / 1000;

// Sıkıştırılmış hücreyi motorun beklediği serilere açar; kalan tahmin 24 saatten azsa kullanılmaz
export const CELL_INPUTS = new WeakMap();
export function cellInputs(c) {
  const now = nowSec();
  const ni = Math.floor((now - c.t0) / 3600);
  const memo = CELL_INPUTS.get(c);
  if (memo && memo.ni === ni) return memo;
  if (!c.ts || !(ni >= 0) || ni + 24 > c.n) return null;
  const p = hourlyRain(c);
  const at = (k, i) => c[k][Math.min(c[k].length - 1, Math.floor(i / c.st))];
  const mi = Math.max(0, Math.round((Math.floor((now + c.off) / 86400) * 86400 - c.off - c.t0) / 3600)); // yerel gece yarısı
  const hT = [], hRH = [];
  for (let i = mi; i < c.n; i++) { hT.push(at("T", i)); hRH.push(at("RH", i)); }
  const out = { c, ni, mi, at, p, hT, hRH, rain: { p, pp: p.map((_, i) => at("pp", i)), sm: c.sm, t0: c.t0 * 1000, ni } };
  CELL_INPUTS.set(c, out);
  return out;
}

export const hourlyRain = c => {
  const p = new Array(c.n).fill(0);
  for (let i = 0; i < c.ps.length; i += 2) p[c.ps[i]] = c.ps[i + 1];
  return p;
};

// Hücre adı enlem_boylam×10'dur; dosyada yoksa en yakın hücre (en çok ~20 km) kullanılır
export const CELL_NEAR = new WeakMap();
export function cellNear(f, key) {
  if (f.cells[key]) return f.cells[key];
  if (!CELL_NEAR.has(f)) CELL_NEAR.set(f, { keys: Object.keys(f.cells).map(k => [k, ...k.split("_").map(Number)]), memo: new Map() });
  const m = CELL_NEAR.get(f);
  if (!m.memo.has(key)) {
    const [a, o] = key.split("_").map(Number);
    let best = null, bd = 2.5;
    for (const [k, x, y] of m.keys) { const d = Math.hypot(a - x, (o - y) * 0.77); if (d < bd && f.cells[k].ps) { bd = d; best = k; } }
    m.memo.set(key, best);
  }
  return f.cells[m.memo.get(key)] || null;
}

// İlçenin yukarı havzasındaki hücrelerin ağırlıklı saatlik yağışı (c'nin saatlerine hizalı)
export function upstreamRain(hv, c, f = REPLAY ? REPLAY.file : FORECAST.tr) {
  if (!hv || !f) return null;
  const u = new Array(c.n).fill(0);
  let tot = 0;
  for (const [k, w] of hv[3]) {
    const x = cellNear(f, k);
    if (!x || !x.ps) continue;
    const sh = Math.round((x.t0 - c.t0) / 3600);
    for (let i = 0; i < x.ps.length; i += 2) { const j = x.ps[i] + sh; if (j >= 0 && j < c.n) u[j] += w * x.ps[i + 1]; }
    tot += w;
  }
  return tot >= 0.5 ? u.map(v => v / tot) : null;
}

// 25 km içindeki hücrelerde en yağışlı üçünün ortalaması (12 ve 24 saatlik kayan toplam, c'nin saatlerine hizalı)
export const CELL_CUM = new WeakMap(), CELL_NB = new WeakMap();
export function cumRain(c) {
  if (!CELL_CUM.has(c)) { const a = [0]; hourlyRain(c).forEach((v, i) => a.push(a[i] + v)); CELL_CUM.set(c, a); }
  return CELL_CUM.get(c);
}
export function nearbyRain(f, key, c) {
  if (!f || !key) return null;
  if (CELL_NB.has(c)) return CELL_NB.get(c);
  const [a, o] = key.split("_").map(Number), near = [];
  for (let i = -2; i <= 2; i++) for (let j = -3; j <= 3; j++) {
    const x = Math.hypot(i, j * 0.77) <= 2.6 ? f.cells[`${a + i}_${o + j}`] : null;
    if (x && x.ps) near.push([cumRain(x), Math.round((c.t0 - x.t0) / 3600), x.n]);
  }
  const top = (t, h) => {
    let a1 = 0, a2 = 0, a3 = 0; // en yüksek üç toplam
    for (const [cum, sh, n] of near) {
      const e = Math.min(n, Math.max(0, t + 1 + sh)), v = cum[e] - cum[Math.max(0, e - h)];
      if (v > a1) { a3 = a2; a2 = a1; a1 = v; } else if (v > a2) { a3 = a2; a2 = v; } else if (v > a3) a3 = v;
    }
    return (a1 + a2 + a3) / Math.max(1, Math.min(3, near.length));
  };
  const out = { r12: [], r24: [] };
  for (let t = 0; t < c.n; t++) { out.r12.push(top(t, 12)); out.r24.push(top(t, 24)); }
  CELL_NB.set(c, out);
  return out;
}

// İki günden eski hava kirliliği değeri kullanılmaz
const aqFresh = c => !c.aqTs || nowSec() - c.aqTs < 48 * 3600;

// Verilen anın 24 saatlik PM2.5 ortalaması: 6 saatlik noktaların arası düz çizgiyle doldurulur
export function pmAt(c, sec) {
  if (!c.pma || !aqFresh(c)) return null;
  const x = (sec - c.aq0) / 21600, i = Math.floor(x), a = c.pma[i], b = c.pma[i + 1];
  return a == null ? null : b == null ? (x === i ? a : null) : a + (b - a) * (x - i);
}

// hr = null: önümüzdeki sürenin (E.HOURS) en olumsuz değerleri; hr = k: yalnızca k. saat
export function windowWx(inp, hr) {
  const { c, ni, at } = inp;
  const a = ni + (hr == null ? 0 : Math.min(hr, c.n - ni - 1));
  const b = hr == null ? Math.min(c.n, ni + E.HOURS) : a + 1;
  let gust = null, tmin = null, pm25 = null, wc = 0, gi = a, ti = a, pi = a;
  for (let i = a; i < b; i++) {
    const g = at("g", i), t = at("T", i), w = at("wc", i);
    if (g != null && (gust == null || g > gust)) { gust = g; gi = i; }
    if (t != null && (tmin == null || t < tmin)) { tmin = t; ti = i; }
    if (w >= 95 && w > wc) wc = w;
    const pm = pmAt(c, c.t0 + i * 3600);
    if (pm != null && (pm25 == null || pm > pm25)) { pm25 = pm; pi = i; }
  }
  return {
    t: at("T", a), rh: at("RH", a), w: at("w", a), wd: at("wd", a), gust, tmin, wc, pr: inp.p[a],
    gustT: c.t0 + gi * 3600, gustWd: at("wd", gi), gustW: at("w", gi), off: c.off, gustModels: hr == null ? c.gr || null : null, tminT: c.t0 + ti * 3600,
    pm25: pm25 == null ? null : Math.round(pm25 * 10) / 10, pmT: hr == null && pm25 != null ? c.t0 + pi * 3600 : null, pmNow: aqFresh(c) ? c.pm ?? null : null, hT: inp.hT, hRH: inp.hRH, hNow: ni - inp.mi
  };
}

// Yerin kendi noktasındaki hava sıcaklığı (°C): seçili saat ya da önümüzdeki sürenin en yükseği
export function tempOf(ent, hr = st.hourIdx) {
  const inp = cellInputs(forecastOf(ent)?.c || {});
  if (!inp) return null;
  const a = inp.ni + Math.max(0, hr), b = Math.min(inp.c.n, hr < 0 ? inp.ni + E.HOURS : a + 1);
  let max = null;
  for (let i = a; i < b; i++) { const t = inp.at("T", i); if (t != null && (max == null || t > max)) max = t; }
  return max;
}

// Seçili katmanın karşılık geldiği tehlike (tavsiye, kişisel risk ve uyarı metni bunu kullanır)
export function currentHazard(ev, prof = st.profile) {
  if (["flood", "heat", "wind", "frost", "aq"].includes(st.layer)) return st.layer;
  if (["rain", "twi", "slope"].includes(st.layer)) return "flood";
  return ev && !ev.missing ? personalBest(ev, prof).hz : "flood";
}
// Kişinin profiliyle en yüksek puana çıkan tehlike
export function personalBest(ev, prof = st.profile) {
  let best = { hz: ev.dominant || "flood", r: 0, mult: 1, lv: 0, cls: E.riskClass(0) };
  for (const { k } of E.HAZARDS) {
    if (ev.R[k] == null) continue;
    const p = E.personalRisk(ev.R[k], prof, k);
    if (p.r > best.r) best = Object.assign({ hz: k }, p);
  }
  return best;
}
// Seçili katmanın risk puanı; risk olmayan katmanlarda bileşik risk
export function layerRisk(ev) {
  if (ev.missing) return null;
  const v = ["vuln", "density", "composite"].includes(st.layer) ? ev.composite : ev.R[["rain", "twi", "slope"].includes(st.layer) ? "flood" : st.layer];
  return v == null ? null : v;
}

// Seçili saatin değerlendirmesi: bütün sürenin sonucundan türetilir, baştan hesaplanmaz
function evalHour(b, hr) {
  if (b.missing) return b;
  // Eskimiş kayıt bu saate yetmiyorsa son saat tekrar gösterilmez, "veri yok" yazılır
  if (hr >= b.inp.c.n - b.inp.ni) return Object.assign({}, b, { missing: true, composite: null, R: {}, reason: L("Eldeki tahmin bu saate yetmiyor", "The stored forecast does not reach this hour") });
  const wx = Object.assign(windowWx(b.inp, hr), { nMin: b.wx.nMin, nMax: b.wx.nMax });
  const res = Object.assign({}, b, E.evaluateEntity(b.entity, wx, b.rain, st.cfg, hr, b), { wx });
  if (wx.pm25 == null) dropAq(res);
  res.reason = (res.R[res.dominant] || 0) < 5 ? CALM : E.describeHazard(res, res.dominant);
  return res;
}
const CALM = L("Öne çıkan tehlike yok", "No notable hazard");
// Hava kirliliği verisi yoksa puanı 0 değil "yok"tur ve sıralamaya girmez
function dropAq(res) { res.R.aq = null; Object.assign(res, E.combine(res.R)); }

// Tek bir konumun kendi değerlendirmesi (bütün süre)
export function evalOwn(ent) {
  let enriched = applyCsvOverride(ent);
  const src = forecastOf(ent);
  const inp = src ? cellInputs(src.c) : null;
  const wx = inp ? windowWx(inp, null) : null;
  let rain = inp ? inp.rain : null;
  if (src && src.c.el != null && !ent.isTurkey) enriched = Object.assign({}, enriched, { elev: src.c.el });
  if (ent.isTurkey && inp) {
    const dk = ent.level === "district" ? ent.key : ent.distKey;
    const hv = BASINS && dk ? BASINS.d[`${ent.provKey}|${dk}`] : null;
    if (hv) enriched = Object.assign({}, enriched, { hv });
    const pk = ent.level === "province" ? ent.key : ent.provKey;
    const cl = CLIMATE && pk ? CLIMATE.il[pk] : null;
    const ff = REPLAY ? REPLAY.file : FORECAST.tr;
    rain = Object.assign({}, rain, { u: upstreamRain(hv, src.c), nb: ff ? nearbyRain(ff, ff.ids[ent.id] || ff.ids[ent.parentId], src.c) : null, rec: cl ? cl.rain24 : null });
    if (cl) {
      // İl normali, yerin yüksekliğine göre kaydırılır (100 m'de 0,65°C)
      const mon = new Date(nowSec() * 1000).getMonth();
      const dz = ((src.c.el ?? ent.elev ?? 0) - (PROV_BY_KEY.get(pk)?.elev ?? ent.elev ?? 0)) * 0.0065;
      wx.nMin = cl.tmin[mon] == null ? null : +(cl.tmin[mon] - dz).toFixed(1);
      wx.nMax = cl.tmax[mon] == null ? null : +(cl.tmax[mon] - dz).toFixed(1);
    }
  }
  const res = E.evaluateEntity(enriched, wx, rain, st.cfg);
  res.live = !REPLAY;
  res.missing = !inp;
  res.wx = wx;
  res.rain = rain;
  res.inp = inp;
  res.entity = enriched;
  res.detail = REPLAY ? null : DETAIL_DATA.get(ent.id) || null;
  res.fxTs = src ? src.c.ts : null;
  res.via = src ? src.via : null;
  if (!inp) {
    res.composite = null;
    res.R = {};
    res.reason = src ? L("Tahminin süresi geçti", "Forecast has expired") : L("Tahmin verisi yok", "No forecast data");
  } else {
    if (wx.pm25 == null) dropAq(res);
    res.reason = (res.R[res.dominant] || 0) < 5 ? CALM : E.describeHazard(res, res.dominant);
  }
  return res;
}

// 48 saate kadar sonuçlar tutulur; zaman çizelgesinde ileri geri oynatmak tekrar hesap yaptırmaz
const HOUR_CACHES = new Map(), OWN_BASE = new Map();
function hourCache(h) {
  let m = HOUR_CACHES.get(h);
  if (!m) {
    if (HOUR_CACHES.size >= 48) HOUR_CACHES.delete(HOUR_CACHES.keys().next().value);
    HOUR_CACHES.set(h, m = new Map());
  }
  return m;
}
// İlde bütün sürenin sonucu ilçelerden gelir; saatlik türetme için il merkezinin kendi sonucu gerekir
function ownBase(ent) {
  if (ent.level !== "country" && !(ent.isTurkey && ent.level === "province")) return evalOf(ent, -1);
  if (!OWN_BASE.has(ent.id)) OWN_BASE.set(ent.id, evalOwn(ent));
  return OWN_BASE.get(ent.id);
}

// Türkiye'de ilin puanı en riskli ilçesinin, ülkenin puanı en riskli ilinin ya da bölgesinin puanıdır
export function evalOf(ent, hour = st.hourIdx) {
  const cache = hour < 0 ? EVAL_CACHE : hourCache(hour);
  const hit = cache.get(ent.id);
  if (hit) return hit;
  let res = hour < 0 ? evalOwn(ent) : evalHour(ownBase(ent), hour);
  const list = ent.level === "country" ? REGIONS_BY_COUNTRY.get(ent.countryIso) : ent.isTurkey && ent.level === "province" ? DISTRICTS_BY_REGION.get(`TR|${ent.key}`) : null;
  if (list) {
    const parts = list.map(d => ({ d, ev: evalOf(d, hour) })).filter(x => !x.ev.missing);
    if (parts.length) {
      const R = {}, src = {}, at = {};
      for (const { k } of E.HAZARDS) {
        R[k] = null;
        for (const x of parts) if (x.ev.R[k] != null && (R[k] == null || x.ev.R[k] > R[k])) { R[k] = x.ev.R[k]; src[k] = srcOf(x.ev, k); at[k] = x.d; }
      }
      const top = parts.reduce((a, b) => b.ev.composite > a.ev.composite ? b : a);
      res = Object.assign({}, res, {
        missing: false, parts, R, src, at, worst: top.d, composite: top.ev.composite, dominant: top.ev.dominant, reason: top.ev.reason,
        flood: src.flood ? src.flood.flood : res.flood, heat: src.heat ? src.heat.heat : res.heat,
        wx: res.wx || top.ev.wx, rain: res.rain || (src.flood && src.flood.rain), fxTs: res.fxTs || top.ev.fxTs
      });
      if (top.ev.reason !== CALM) res.reason = `${top.d.name}: ${top.ev.reason}`;
    }
  }
  cache.set(ent.id, res);
  return res;
}
// Puanı veren alt yerin adı: ilde ilçe, Türkiye'de il, başka ülkede bölge. [yalın, iyelikli, çoğulu]
export const partWord = ent => ent.level !== "country" ? L(["ilçe", "ilçesi"], ["district", "districts"]) : ent.isTurkey ? L(["il", "ili"], ["province", "provinces"]) : L(["bölge", "bölgesi"], ["region", "regions"]);
// Tehlikenin hesaplandığı yer (ilde en riskli ilçe)
export const srcOf = (ev, hz) => ev.src && ev.src[hz] || ev;
// İlde bu tehlikede uyarı eşiğini geçen ilçe sayısı ve toplam ilçe
export const overIn = (ev, hz) => ev.parts ? { n: ev.parts.filter(x => x.ev.R[hz] >= ALARM).length, of: ev.parts.length } : null;
// Seçili katmanda puanı eşiği aşan nüfus; ilde yalnız o ilçelerin nüfusu sayılır
export function popAbove(ev, thr) {
  if (ev.parts) return ev.parts.reduce((s, x) => s + popAbove(x.ev, thr), 0);
  const r = layerRisk(ev);
  return r != null && r >= thr && !ev.entity.popEst ? ev.entity.pop || 0 : 0;
}

// Hesabı etkileyen her değişiklikte artar; harita yalnız o zaman yeniden boyanır
export let evalVersion = 0;
export function clearEvalCache() { EVAL_CACHE.clear(); HOUR_CACHES.clear(); OWN_BASE.clear(); evalVersion++; }
// Tek yerin verisi değiştiyse yalnız o yerin (ve ilinin) sonucu silinir
export function forgetEval(ent) {
  const ids = [ent.id, `ctry:${ent.isTurkey ? "TR" : ent.countryIso}`, ent.isTurkey && ent.provKey ? PROV_BY_KEY.get(ent.provKey)?.id : null];
  for (const id of ids) if (id) { EVAL_CACHE.delete(id); OWN_BASE.delete(id); for (const m of HOUR_CACHES.values()) m.delete(id); }
}

export const TR_DISTRICTS = () => PROVINCES.flatMap(p => DISTRICTS_BY_REGION.get(`TR|${p.key}`) || []);
export const ALARM = 40; // "Orta" ve üzeri = uyarı
