// Modeli gerçek olaylarla, sıradan bir yılla ve değişen ağırlıklarla sınar.
import * as E from "../engine/engine.js";
import * as S from "../services/services.js";
import { st } from "../state/store.js";
import { REPLAY, setReplay, EVENTS, CLIMATE, BASINS, PROV_BY_KEY } from "./places.js";
import { TR_DISTRICTS, ALARM, evalOwn, hourlyRain, upstreamRain, nearbyRain } from "./evaluate.js";

// Olay dosyasındaki bütün ilçelerin puanı; ekrandaki duruma dokunmaz
export function scoreEvent(ev, file, hz) {
  const keep = [REPLAY, st.hourIdx];
  setReplay({ ev, file }); st.hourIdx = -1;
  const rows = TR_DISTRICTS().map(d => ({ d, k: `${d.provKey}|${d.key}`, ev: evalOwn(d) })).filter(x => !x.ev.missing);
  setReplay(keep[0]); st.hourIdx = keep[1];
  const hit = new Set(ev.ilce);
  return rows.map(x => ({ d: x.d, hit: hit.has(x.k), r: x.ev.R[hz], why: E.describeHazard(x.ev, hz), raw: hz === "flood" ? Math.max(...x.ev.flood.ser.map(s => s.r12)) : null }));
}

export async function validateEvents(onStep) {
  const out = [];
  for (const ev of EVENTS) {
    if (onStep) onStep(ev.ad);
    const file = await S.fetchEventFile(ev.id).catch(() => null);
    if (!file) continue;
    const rows = scoreEvent(ev, file, ev.tur).sort((a, b) => b.r - a.r);
    const hits = rows.filter(x => x.hit), rest = rows.filter(x => !x.hit);
    // Etkilenen ilçe, rastgele bir başka ilçeden yüksek puan alıyor mu? (1 = hep, 0,5 = yazı tura)
    const auc = f => hits.length && rest.length ? hits.reduce((s, h) => s + rest.reduce((q, x) => q + (f(h) > f(x) ? 1 : f(h) === f(x) ? 0.5 : 0), 0), 0) / (hits.length * rest.length) : null;
    out.push({ ev, n: rows.length, hits: hits.map(h => ({ ad: h.d.name, r: h.r, why: h.why, rank: rows.findIndex(x => x === h) + 1 })),
      caught: hits.filter(h => h.r >= ALARM).length, auc: auc(x => x.r), aucRaw: ev.tur === "flood" ? auc(x => x.raw) : null,
      alarmShare: rest.filter(x => x.r >= ALARM).length / Math.max(1, rest.length) });
    await new Promise(r => setTimeout(r, 0));
  }
  return out;
}

// Rastgele bölgelerdeki ilçelerin bir yılı: her gün, sonraki 48 saat için uyarı çıkar mıydı?
export async function validateYear() {
  const Y = await S.fetchYear().catch(() => null);
  if (!Y || !Y.ilce) return null;
  const byKey = new Map(TR_DISTRICTS().map(d => [`${d.provKey}|${d.key}`, d]));
  const cnt = { days: 0, flood: 0, frost: 0, wind: 0, flood60: 0, frost60: 0, wind60: 0 }, per = [];
  for (const k of Y.ilce) {
    const d = byKey.get(k), ck = Y.ids["dist:" + k.replace("|", ":")], y = Y.cells[ck];
    if (!d || !y) continue;
    const cl = CLIMATE.il[d.provKey], dz = (y.el - (PROV_BY_KEY.get(d.provKey)?.elev ?? d.elev ?? 0)) * 0.0065, hv = BASINS.d[k];
    const ent = Object.assign({}, d, { hv }), p = hourlyRain(y), u = upstreamRain(hv, y, Y), nb = nearbyRain(Y, ck, y);
    const row = { k, flood: 0, frost: 0, wind: 0, days: 0 };
    for (let i = 2; i < y.tmin.length - 1; i++) {
      const a = (i - 2) * 24, b = (i + 2) * 24, mon = new Date((y.t0 + i * 86400 + 43200) * 1000).getMonth();
      const t = [y.tmin[i], y.tmin[i + 1]].filter(v => v != null), g = [y.g[i], y.g[i + 1]].filter(v => v != null);
      const r = E.evaluateEntity(ent, { tmin: t.length ? Math.min(...t) : null, gust: g.length ? Math.max(...g) : 0, nMin: cl.tmin[mon] - dz },
        { p: p.slice(a, b), u: u && u.slice(a, b), nb: { r12: nb.r12.slice(a, b), r24: nb.r24.slice(a, b) }, ni: 48, sm: y.sm[i - 1], rec: cl.rain24 }, st.cfg).R;
      row.days++; cnt.days++;
      for (const h of ["flood", "frost", "wind"]) { if (r[h] >= ALARM) { cnt[h]++; row[h]++; } if (r[h] >= 60) cnt[h + "60"]++; }
    }
    per.push(row);
  }
  if (per.length < Math.min(20, Y.ilce.length)) return null; // örnek daha tamamlanmadı; birkaç ilçeden yıllık oran çıkarılmaz
  return { cnt, n: per.length, per, gun: Y.gun };
}

// Ağırlıklar değişince sıralama ne kadar değişir? (Spearman ve ilk 50'nin örtüşmesi)
export function sensitivity() {
  const ds = TR_DISTRICTS(), keep = st.cfg, score = c => { st.cfg = Object.assign({}, keep, c); return ds.map(d => evalOwn(d)).map(e => e.missing ? null : e.composite); };
  const rank = v => { const o = v.map((x, i) => [x ?? -1, i]).sort((a, b) => b[0] - a[0]), r = []; o.forEach(([, i], k) => { r[i] = k; }); return r; };
  const base = rank(score({})), n = base.length;
  let worst = 1, top = 1;
  for (const c of [{ wE: keep.wE / 2 }, { wE: keep.wE * 1.5 }, { wV: keep.wV / 2 }, { wV: keep.wV * 1.5 }, { wT: keep.wT / 2 }, { wT: keep.wT * 1.5 }, { alpha: keep.alpha / 2 }, { alpha: keep.alpha * 1.5 }]) {
    const r = rank(score(c));
    worst = Math.min(worst, 1 - 6 * r.reduce((s, x, i) => s + (x - base[i]) ** 2, 0) / (n * (n * n - 1)));
    top = Math.min(top, r.filter((x, i) => x < 50 && base[i] < 50).length / 50);
  }
  st.cfg = keep;
  return { rho: worst, top };
}
