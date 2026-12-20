// Haritadaki katmanların değeri, metni ve rengi.
import * as E from "../engine/engine.js";
import { st } from "../state/store.js";
import { L, pct, clock, fmt, fmt1, fmt2 } from "./i18n.js";
import { evalOf, layerRisk, nowSec } from "./evaluate.js";

export const LAYERS = [
  ["composite", L("Bütün tehlikeler (en yüksek risk)", "All hazards (highest risk)")], ["flood", L("Sel Riski (48 saatlik tahmin)", "Flood risk (48-hour forecast)")], ["rain", L("Saatlik Yağış Şiddeti (mm/sa)", "Hourly rain intensity (mm/h)")],
  ["twi", L("Topolojik Islaklık İndeksi (TWI)", "Topographic wetness index (TWI)")], ["slope", L("Arazi Eğimi (%)", "Terrain slope (%)")], ["heat", L("Aşırı Sıcak Sağlık Riski (NOAA)", "Extreme heat health risk (NOAA)")],
  ["wind", L("Fırtına / Rüzgâr Riski", "Storm / wind risk")], ["frost", L("Don Riski", "Frost risk")], ["vuln", L("Demografik Kırılganlık (V)", "Demographic vulnerability (V)")],
  ["density", L("Nüfus Yoğunluğu (kişi/km²)", "Population density (people/km²)")], ["aq", L("Hava Kalitesi (PM2.5 · CAMS)", "Air quality (PM2.5 · CAMS)")]
];
export const HAZ_LAYERS = ["composite", "flood", "heat", "wind", "frost", "aq"];
export const hazardName = k => (E.HAZARDS.find(h => h.k === k) || {}).short || k;
export const layerTitle = () => LAYERS.find(l => l[0] === st.layer)[1].split(" (")[0];

export function hourLabel() {
  if (st.hourIdx < 0) return L("En yüksek (48 saat)", "Peak (48 hours)");
  const t = clock((Math.floor(nowSec() / 3600) + st.hourIdx) * 3600);
  return st.hourIdx === 0 ? `${L("Şimdi", "Now")} · ${t}` : `+${st.hourIdx} ${L("sa", "h")} · ${t}`;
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
      if (r == null) return { v: null, txt: L("Veri yok", "No data"), color: E.MISSING_COLOR, missing: true, unit: "" };
      return { v: r, txt: fmt1(r), color: E.riskClass(r).c, missing: false, unit: "/100" };
    }
    case "rain": {
      if (!ev.flood) return { v: null, txt: L("Veri yok", "No data"), color: E.MISSING_COLOR, missing: true, unit: "" };
      const mm = st.hourIdx >= 0 ? (ev.flood.ser[Math.min(st.hourIdx, ev.flood.ser.length - 1)]?.p || 0) : ev.flood.pk.p;
      return { v: mm, txt: fmt1(mm) + L(" mm/sa", " mm/h"), color: ramp(["#eef5fa", "#93c5fd", "#2563eb", "#6d28d9", "#be185d"], E.nrm(mm, 0, 35)), missing: false, unit: "mm/sa" };
    }
    case "twi": {
      const v = ev.topo.twi;
      return { v: v * 100, txt: fmt2(v), color: ramp(["#f5f0dc", "#a7d4c0", "#2f8f9d", "#1e4b8f", "#172554"], v), missing: false, unit: "" };
    }
    case "slope": {
      const v = ev.entity.slope ?? 5;
      return { v, txt: pct(fmt1(v)), color: ramp(["#f4efe2", "#dec89b", "#bc8d54", "#8a562d", "#4f2d15"], E.nrm(v, 0, 26)), missing: false, unit: "%" };
    }
    case "vuln": {
      const v = ev.vFlood.val;
      return { v: v * 100, txt: fmt2(v), color: ramp(["#f3ebf8", "#c4a3de", "#7e4fb3", "#4c1d95"], v), missing: false, unit: "" };
    }
    case "density": {
      if (ev.entity.popEst && ev.entity.level !== "mahalle") return { v: null, txt: L("Veri yok", "No data"), color: E.MISSING_COLOR, missing: true, unit: "" };
      const d = (ev.entity.pop || 1000) / Math.max(0.1, ev.entity.area || 10);
      return { v: d, txt: fmt(d) + "/km²", color: ramp(["#e8f2ee", "#8bc4c1", "#2b8091", "#0c3c54"], E.nrm(Math.log10(Math.max(10, d)), 1, 4.4)), missing: false, unit: "" };
    }
  }
  return { v: null, txt: L("Veri yok", "No data"), color: E.MISSING_COLOR, missing: true, unit: "" };
}
