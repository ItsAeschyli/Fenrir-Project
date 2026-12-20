// Haritadaki katmanların değeri, metni ve rengi.
import * as E from "../engine/engine.js";
import { st } from "../state/store.js";
import { fmt, fmt1 } from "./format.js";
import { evalOf, layerRisk, nowSec } from "./evaluate.js";

export const LAYERS = [
  ["composite", "Bütün tehlikeler (en yüksek risk)"], ["flood", "Sel Riski (48 saatlik tahmin)"], ["rain", "Saatlik Yağış Şiddeti (mm/sa)"],
  ["twi", "Topolojik Islaklık İndeksi (TWI)"], ["slope", "Arazi Eğimi (%)"], ["heat", "Aşırı Sıcak Sağlık Riski (NOAA)"],
  ["wind", "Fırtına / Rüzgâr Riski"], ["frost", "Don Riski"], ["vuln", "Demografik Kırılganlık (V)"],
  ["density", "Nüfus Yoğunluğu (kişi/km²)"], ["aq", "Hava Kalitesi (PM2.5 · CAMS)"]
];
export const HAZ_LAYERS = ["composite", "flood", "heat", "wind", "frost", "aq"];
export const hazardName = k => (E.HAZARDS.find(h => h.k === k) || {}).short || k;
export const layerTitle = () => LAYERS.find(l => l[0] === st.layer)[1].split(" (")[0];

export function hourLabel() {
  if (st.hourIdx < 0) return "En yüksek (48 saat)";
  const t = new Date((Math.floor(nowSec() / 3600) + st.hourIdx) * 3600e3).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return st.hourIdx === 0 ? `Şimdi · ${t}` : `+${st.hourIdx} sa · ${t}`;
}

export function ramp(stops, t) {
  const x = E.clamp(t) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const h2r = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const a = h2r(stops[i]), b = h2r(stops[i + 1]);
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * f)},${Math.round(a[1] + (b[1] - a[1]) * f)},${Math.round(a[2] + (b[2] - a[2]) * f)})`;
}

export function layerMetric(ent) {
  const ev = evalOf(ent);
  switch (st.layer) {
    case "flood":
    case "composite":
    case "heat":
    case "wind":
    case "aq":
    case "frost": {
      const r = layerRisk(ev);
      if (r == null) return { v: null, txt: "Veri yok", color: E.MISSING_COLOR, missing: true, unit: "" };
      return { v: r, txt: fmt1(r), color: E.riskClass(r).c, missing: false, unit: "/100" };
    }
    case "rain": {
      if (!ev.flood) return { v: null, txt: "Veri yok", color: E.MISSING_COLOR, missing: true, unit: "" };
      const mm = st.hourIdx >= 0 ? (ev.flood.ser[Math.min(st.hourIdx, ev.flood.ser.length - 1)]?.p || 0) : ev.flood.pk.p;
      return { v: mm, txt: fmt1(mm) + " mm/sa", color: ramp(["#eef5fa", "#93c5fd", "#2563eb", "#6d28d9", "#be185d"], E.nrm(mm, 0, 35)), missing: false, unit: "mm/sa" };
    }
    case "twi": {
      const v = ev.topo.twi;
      return { v: v * 100, txt: v.toFixed(2), color: ramp(["#f5f0dc", "#a7d4c0", "#2f8f9d", "#1e4b8f", "#172554"], v), missing: false, unit: "" };
    }
    case "slope": {
      const v = ev.entity.slope ?? 5;
      return { v, txt: "%" + fmt1(v), color: ramp(["#f4efe2", "#dec89b", "#bc8d54", "#8a562d", "#4f2d15"], E.nrm(v, 0, 26)), missing: false, unit: "%" };
    }
    case "vuln": {
      const v = ev.vFlood.val;
      return { v: v * 100, txt: v.toFixed(2), color: ramp(["#f3ebf8", "#c4a3de", "#7e4fb3", "#4c1d95"], v), missing: false, unit: "" };
    }
    case "density": {
      if (ev.entity.popEst && ev.entity.level !== "mahalle") return { v: null, txt: "Veri yok", color: E.MISSING_COLOR, missing: true, unit: "" };
      const d = (ev.entity.pop || 1000) / Math.max(0.1, ev.entity.area || 10);
      return { v: d, txt: fmt(d) + "/km²", color: ramp(["#e8f2ee", "#8bc4c1", "#2b8091", "#0c3c54"], E.nrm(Math.log10(Math.max(10, d)), 1, 4.4)), missing: false, unit: "" };
    }
  }
  return { v: null, txt: "Veri yok", color: E.MISSING_COLOR, missing: true, unit: "" };
}
