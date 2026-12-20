// Leaflet haritası. Harita nesnesi React'in dışında yaşar; bileşen durum değişince katmanları yeniler.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { frontMotion } from "../engine/engine.js";
import { st, useStore, isDarkTheme } from "../state/store.js";
import { REPLAY } from "../core/places.js";
import { activeEntities, evalOf } from "../core/evaluate.js";
import { layerMetric, layerTitle } from "../core/layers.js";
import { windDirName } from "../core/format.js";
import { selectEntity, openProvince, openDistrict, analyzePoint, replayHits } from "../core/actions.js";
import { renderTileCanvas, findEntityAtLatLng } from "./draw.js";
import { setMap, fitEntity, fitCountry } from "./controller.js";

// Anahtarsız altlıklar. Karolar gelmese de renkli bölgeler kendi sınırlarıyla çizilir.
const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> katkıcıları';
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const ESRI_ATTR = "Uydu: Esri, Maxar, Earthstar Geographics";
const imagery = () => L.tileLayer(ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: ESRI_ATTR });
const BASEMAPS = {
  roadmap: () => [L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: OSM_ATTR, className: "base-road" })],
  terrain: () => [L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 19, maxNativeZoom: 17, attribution: OSM_ATTR + ", SRTM · © OpenTopoMap (CC-BY-SA)", className: "base-road" })],
  satellite: () => [imagery()],
  hybrid: () => [imagery(), L.tileLayer(ESRI + "Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, pane: "refs" })]
};

// Boyalı bölgeler: her karo bir tuval, veri değişince yalnız tuvaller yeniden boyanır
const RiskGrid = L.GridLayer.extend({
  createTile(c) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    canvas.__at = [{ x: c.x, y: c.y }, c.z];
    this.live.add(canvas);
    renderTileCanvas(canvas, ...canvas.__at);
    return canvas;
  },
  repaint() { for (const t of this.live) renderTileCanvas(t, ...t.__at); }
});
function riskGrid() {
  const g = new RiskGrid({ pane: "risk", tileSize: 256, minZoom: 1, maxZoom: 19, updateWhenZooming: false, attribution: "Sınırlar: Natural Earth, OpenStreetMap (ODbL) · Tahmin: Open-Meteo, CAMS" });
  g.live = new Set();
  g.on("tileunload", e => g.live.delete(e.tile));
  return g;
}

const arrowIcon = (deg, size, color) => L.divIcon({
  className: "map-arrow", iconSize: [size, size],
  html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="transform:rotate(${Math.round(deg)}deg)"><path d="M12 2 20 21 12 16.5 4 21Z" fill="${color}" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`
});
const bearingDeg = (a, b) => Math.atan2((b.lon - a.lon) * Math.cos(a.lat * Math.PI / 180), b.lat - a.lat) * 180 / Math.PI;
const still = { interactive: false, keyboard: false };

function drawExtras(group, setTip) {
  group.clearLayers();
  const list = activeEntities();

  if (st.opts.flow && st.scope === "district" && list.length > 1) {
    for (const m of list) {
      const dn = m.downIdx >= 0 ? list[m.downIdx] : null;
      if (!dn) continue;
      const ev = evalOf(m), on = !ev.missing && ev.R.flood >= 25, color = on ? "#1d4ed8" : "#64748b";
      L.polyline([[m.lat, m.lon], [dn.lat, dn.lon]], { color, opacity: on ? 0.9 : 0.45, weight: Math.min(4, 1 + Math.log10(m.acc || 1) * 1.1), interactive: false }).addTo(group);
      L.marker([(m.lat + dn.lat) / 2, (m.lon + dn.lon) / 2], { icon: arrowIcon(bearingDeg(m, dn), 10, color), ...still }).addTo(group);
    }
  }

  if (st.opts.wind && (st.layer === "wind" || st.expert) && list.length <= 90) {
    for (const ent of list) {
      const wx = evalOf(ent).wx;
      if (!wx || wx.wd == null || wx.w == null) continue;
      const g = wx.gust ?? wx.w, color = g >= 75 ? "#dc2626" : g >= 55 ? "#ea580c" : g >= 35 ? "#d97706" : "#0284c7";
      L.marker([ent.lat, ent.lon], { icon: arrowIcon((wx.wd + 180) % 360, Math.round(Math.min(26, 13 + wx.w * 0.22)), color), keyboard: false })
        .on("mousemove", e => { setTip({ kind: "wind", ent, wx, gust: g, x: e.originalEvent.clientX, y: e.originalEvent.clientY }); L.DomEvent.stopPropagation(e); })
        .on("mouseout", () => setTip(null))
        .on("click", () => selectEntity(ent))
        .addTo(group);
    }
  }

  if (st.opts.front && ["flood", "rain"].includes(st.layer) && st.scope !== "world" && list.length >= 4 && list.length <= 250) {
    const fr = frontMotion(list.map(e => ({ id: e.id, lat: e.lat, lon: e.lon, rain: evalOf(e).rain })));
    if (fr) {
      const rad = fr.bearing * Math.PI / 180, dLon = Math.sin(rad) * 0.6, dLat = Math.cos(rad) * 0.5;
      const lat = fr.my / 111.3, lon = fr.mx / 88, tip = [lat + dLat, lon + dLon];
      L.polyline([[lat - dLat, lon - dLon], tip], { color: "#7c3aed", opacity: 0.88, weight: 4, interactive: false }).addTo(group);
      L.marker(tip, { icon: arrowIcon(fr.bearing, 22, "#7c3aed"), ...still }).addTo(group);
    }
  }

  if (REPLAY) {
    for (const d of replayHits()) {
      L.marker([d.lat, d.lon], { icon: L.divIcon({ className: "hit-ring", iconSize: [18, 18] }), title: `${d.name}: olayda gerçekten etkilendi` })
        .on("click", () => selectEntity(d)).addTo(group);
    }
  }

  if (st.opts.labels && list.length <= 85) {
    for (const ent of list) {
      const span = document.createElement("span");
      span.textContent = ent.name;
      L.marker([ent.lat, ent.lon], { icon: L.divIcon({ className: "map-label" + (isDarkTheme() ? " dark" : ""), iconSize: [0, 0], html: span }), ...still }).addTo(group);
    }
  }
}

function Tip({ tip }) {
  const ref = useRef(null), [pos, setPos] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const el = ref.current, s = el.parentElement.getBoundingClientRect();
    let x = tip.x - s.left + 14, y = tip.y - s.top + 14;
    if (x + el.offsetWidth > s.width - 8) x -= el.offsetWidth + 28;
    if (y + el.offsetHeight > s.height - 8) y -= el.offsetHeight + 28;
    setPos({ left: Math.max(8, x), top: Math.max(8, y) });
  }, [tip]);
  const { ent } = tip;
  if (tip.kind === "wind") {
    return <div className="map-tip" ref={ref} style={pos}>
      <b>Rüzgâr: {ent.name}</b><br /><span>{windDirName(tip.wx.wd)}</span><br />
      <span>Hız: <b>{Math.round(tip.wx.w)} km/sa</b> · {st.hourIdx < 0 ? "En yüksek hamle" : "Hamle"}: <b>{Math.round(tip.gust)} km/sa</b></span>
    </div>;
  }
  const place = ent.provName || ent.countryName;
  const hint = ent.level === "district" ? "Tıkla → ilçeyi seç" : ent.level === "province" ? "Tıkla → seç · Çift tık → ilçeler" : "";
  return <div className="map-tip" ref={ref} style={pos}>
    <b>{ent.name}</b>{place && <> · <span style={{ color: "var(--muted)" }}>{place}</span></>}<br />
    <span>{layerTitle()}: <b>{layerMetric(ent).txt}</b></span>
    {hint && <><br /><span style={{ color: "var(--muted)", fontSize: 11 }}>{hint}</span></>}
  </div>;
}

export default function MapView() {
  const version = useStore().map;
  const box = useRef(null), refs = useRef({}), [tip, setTip] = useState(null);

  useEffect(() => {
    const map = L.map(box.current, { zoomControl: false, doubleClickZoom: false, minZoom: 2, maxZoom: 18, worldCopyJump: true, center: [28, 22], zoom: 3, preferCanvas: true });
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
    map.createPane("risk").style.zIndex = 350;
    map.createPane("refs").style.zIndex = 360;
    map.getPane("refs").style.pointerEvents = "none";
    const grid = riskGrid().addTo(map);
    refs.current = { map, grid, extras: L.layerGroup().addTo(map), base: [], sel: null, point: null };
    setMap(map);

    const at = e => { const ll = e.latlng.wrap(); return [ll, findEntityAtLatLng(ll.lat, ll.lng, map.getZoom())]; };
    const hover = ent => { map.getContainer().style.cursor = ent ? "pointer" : ""; };
    map.on("mousemove", e => { const ent = at(e)[1]; hover(ent); setTip(ent ? { ent, x: e.originalEvent.clientX, y: e.originalEvent.clientY } : null); });
    map.on("mouseout", () => { hover(null); setTip(null); });
    map.on("click", e => { const [ll, ent] = at(e); if (ent) selectEntity(ent); else analyzePoint(ll.lat, ll.lng); });
    map.on("dblclick", e => { const ent = at(e)[1]; if (ent?.level === "province") openProvince(ent); else if (ent?.level === "district") openDistrict(ent); });

    const ro = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    ro.observe(box.current);
    if (st.activeProv) fitEntity(st.activeProv); else if (st.activeCountry) fitCountry(st.activeCountry);
    return () => { ro.disconnect(); setMap(null); map.remove(); };
  }, []);

  useEffect(() => {
    const r = refs.current;
    r.base = BASEMAPS[st.baseType]().map(l => l.addTo(r.map));
    return () => r.base.forEach(l => l.remove());
  }, [st.baseType]);

  useEffect(() => { refs.current.grid.repaint(); }, [version, st.opacity]);
  useEffect(() => { drawExtras(refs.current.extras, setTip); }, [version]);

  useEffect(() => {
    const g = st.selected?.feature?.geometry;
    if (!g) return;
    const sel = L.geoJSON({ type: "Feature", properties: {}, geometry: { type: g.type, coordinates: g.coordinates } }, {
      interactive: false, style: { fill: false, color: isDarkTheme() ? "#ffffff" : "#0f172a", opacity: 1, weight: 3 }
    }).addTo(refs.current.map);
    return () => sel.remove();
  }, [st.selected, st.theme]);

  useEffect(() => {
    if (!st.point) return;
    const m = L.circleMarker([st.point.lat, st.point.lon], { radius: 8, color: "#fff", weight: 2.5, fillColor: "#0f172a", fillOpacity: 1 }).addTo(refs.current.map);
    return () => m.remove();
  }, [st.point]);

  return <><div id="map" ref={box} />{tip && <Tip tip={tip} />}</>;
}
