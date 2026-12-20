// Bir yerin tahminini bulur, motorun beklediği biçime çevirir ve puanlar (ekranla bağı yok).
import * as E from "../engine/engine.js";
import { st } from "../state/store.js";
import { FORECAST, CLIMATE, BASINS, GLOBAL_WORLD_ENTITIES, REGIONS_BY_COUNTRY, MAHALLE_BY_DIST, REPLAY, PROVINCES, PROV_BY_KEY, DISTRICTS_BY_REGION, DETAIL_DATA, EVAL_CACHE, CSV_OVERRIDES } from "./places.js";

export function activeEntities() {
  if (st.scope === "world") return GLOBAL_WORLD_ENTITIES;
  const iso = st.activeCountry ? st.activeCountry.iso2 : "TR";
  if (st.scope === "district" && st.activeProv && st.activeDist) {
    return MAHALLE_BY_DIST.get(`${iso}|${st.activeProv.key}|${st.activeDist.key}`) || [];
  }
  if (st.scope === "province" && st.activeProv) {
    return DISTRICTS_BY_REGION.get(`${iso}|${st.activeProv.key}`) || [];
  }
  if (st.scope === "country" && st.activeCountry) {
    return REGIONS_BY_COUNTRY.get(st.activeCountry.iso2) || [];
  }
  return GLOBAL_WORLD_ENTITIES;
}

export function applyCsvOverride(ent) {
  const keys = [
    ent.level === "mahalle" ? `${ent.provKey}|${ent.distKey}|${ent.key}` : null,
    ent.level === "district" ? `${ent.provKey}|${ent.key}` : null,
    ent.key
  ].filter(Boolean);
  for (const k of keys) {
    if (CSV_OVERRIDES.has(k)) {
      return Object.assign({}, ent, CSV_OVERRIDES.get(k), { vSrc: "Kesin (TÜİK CSV)" });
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
    return own ? { c: own, via: null } : up ? { c: up, via: ent.distName || ent.provName || "üst bölge" } : null;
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
    if (c && c.ts) return { c, via: "yakın nokta" };
  }
  const up = cell(ent.parentId);
  if (up) return { c: up, via: ent.distName || ent.provName || "üst bölge" };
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
    const v = near.map(([cum, sh, n]) => { const e = Math.min(n, Math.max(0, t + 1 + sh)); return cum[e] - cum[Math.max(0, e - h)]; }).sort((p, q) => q - p).slice(0, 3);
    return v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
  };
  const out = { r12: [], r24: [] };
  for (let t = 0; t < c.n; t++) { out.r12.push(top(t, 12)); out.r24.push(top(t, 24)); }
  CELL_NB.set(c, out);
  return out;
}

// hr = null: önümüzdeki 48 saatin en olumsuz değerleri; hr = k: yalnızca k. saat
export function windowWx(inp, hr) {
  const { c, ni, at } = inp;
  const a = ni + (hr == null ? 0 : Math.min(hr, c.n - ni - 1));
  const b = hr == null ? Math.min(c.n, ni + 48) : a + 1;
  let gust = null, tmin = null, wc = 0;
  for (let i = a; i < b; i++) {
    const g = at("g", i), t = at("T", i), w = at("wc", i);
    if (g != null && (gust == null || g > gust)) gust = g;
    if (t != null && (tmin == null || t < tmin)) tmin = t;
    if (w >= 95 && w > wc) wc = w;
  }
  return {
    t: at("T", a), rh: at("RH", a), w: at("w", a), wd: at("wd", a), gust, tmin, wc, pr: inp.p[a],
    pm25: c.pmd ?? null, pmNow: c.pm ?? null, hT: inp.hT, hRH: inp.hRH, hNow: ni - inp.mi
  };
}

// Seçili katmanın karşılık geldiği tehlike (tavsiye, kişisel risk ve uyarı metni bunu kullanır)
export function currentHazard(ev) {
  if (["flood", "heat", "wind", "frost", "aq"].includes(st.layer)) return st.layer;
  if (["rain", "twi", "slope"].includes(st.layer)) return "flood";
  return ev && !ev.missing ? personalBest(ev).hz : "flood";
}
// Kişinin profiliyle en yüksek puana çıkan tehlike
export function personalBest(ev) {
  let best = { hz: ev.dominant || "flood", r: 0, mult: 1, lv: 0, cls: E.riskClass(0) };
  for (const { k } of E.HAZARDS) {
    if (ev.R[k] == null) continue;
    const p = E.personalRisk(ev.R[k], st.profile, k);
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

// Tek bir konumun kendi değerlendirmesi
export function evalOwn(ent) {
  let enriched = applyCsvOverride(ent);
  const src = forecastOf(ent);
  const inp = src ? cellInputs(src.c) : null;
  const hr = st.hourIdx >= 0 ? st.hourIdx : null;
  const wx = inp ? windowWx(inp, hr) : null;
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
      const dz = ((src.c.el ?? ent.elev ?? 0) - (PROV_BY_KEY.get(pk).elev ?? ent.elev ?? 0)) * 0.0065;
      wx.nMin = cl.tmin[mon] == null ? null : +(cl.tmin[mon] - dz).toFixed(1);
      wx.nMax = cl.tmax[mon] == null ? null : +(cl.tmax[mon] - dz).toFixed(1);
    }
  }
  const res = E.evaluateEntity(enriched, wx, rain, st.cfg, hr);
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
    res.reason = src ? "Tahminin süresi geçti" : "Tahmin verisi yok";
  } else {
    if (wx.pm25 == null) res.R.aq = null;
    res.reason = (res.R[res.dominant] || 0) < 5 ? "Öne çıkan tehlike yok" : E.describeHazard(res, res.dominant);
  }
  return res;
}

// Türkiye'de ilin puanı, en riskli ilçesinin puanıdır (il merkezinin değil)
export function evalOf(ent) {
  const cKey = `${ent.id}|${st.hourIdx}`;
  if (EVAL_CACHE.has(cKey)) return EVAL_CACHE.get(cKey);
  let res = evalOwn(ent);
  if (ent.isTurkey && ent.level === "province") {
    const parts = (DISTRICTS_BY_REGION.get(`TR|${ent.key}`) || []).map(d => ({ d, ev: evalOf(d) })).filter(x => !x.ev.missing);
    if (parts.length) {
      const R = {}, src = {}, at = {};
      for (const { k } of E.HAZARDS) {
        R[k] = null;
        for (const x of parts) if (x.ev.R[k] != null && (R[k] == null || x.ev.R[k] > R[k])) { R[k] = x.ev.R[k]; src[k] = x.ev; at[k] = x.d; }
      }
      const top = parts.reduce((a, b) => b.ev.composite > a.ev.composite ? b : a);
      res = Object.assign({}, res, {
        missing: false, parts, R, src, at, worst: top.d, composite: top.ev.composite, dominant: top.ev.dominant, reason: top.ev.reason,
        flood: src.flood ? src.flood.flood : res.flood, heat: src.heat ? src.heat.heat : res.heat,
        wx: res.wx || top.ev.wx, rain: res.rain || (src.flood && src.flood.rain), fxTs: res.fxTs || top.ev.fxTs
      });
      if (top.ev.reason !== "Öne çıkan tehlike yok") res.reason = `${top.d.name}: ${top.ev.reason}`;
    }
  }
  EVAL_CACHE.set(cKey, res);
  return res;
}
// Tehlikenin hesaplandığı yer (ilde en riskli ilçe)
export const srcOf = (ev, hz) => ev.src && ev.src[hz] || ev;
// Seçili katmanda puanı eşiği aşan nüfus; ilde yalnız o ilçelerin nüfusu sayılır
export function popAbove(ev, thr) {
  if (ev.parts) return ev.parts.reduce((s, x) => s + popAbove(x.ev, thr), 0);
  const r = layerRisk(ev);
  return r != null && r >= thr && !ev.entity.popEst ? ev.entity.pop || 0 : 0;
}

export function clearEvalCache() { EVAL_CACHE.clear(); }

export const TR_DISTRICTS = () => PROVINCES.flatMap(p => DISTRICTS_BY_REGION.get(`TR|${p.key}`) || []);
export const ALARM = 40; // "Orta" ve üzeri = uyarı
