// Leaflet haritası. Harita nesnesi React'in dışında yaşar; bileşen durum değişince katmanları yeniler.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { frontMotion, hazardValue, riskClass } from "../engine/engine.js";
import { st, useStore, isDarkTheme, isPhone } from "../state/store.js";
import { L as T } from "../core/i18n.js";
import { REPLAY, WORLD_READY, DISTRICTS_BY_REGION, PROVINCES, GLOBAL_WORLD_ENTITIES } from "../core/places.js";
import { activeEntities, evalOf, tempOf, partWord, srcOf, overIn, layerRisk, evalVersion, ALARM, TR_DISTRICTS } from "../core/evaluate.js";
import { layerMetric, layerTitle, HAZ_LAYERS } from "../core/layers.js";
import { windDirName, hm } from "../core/format.js";
import { selectEntity, openProvince, showWholeCountry, tapPoint, replayHits } from "../core/actions.js";
import { renderTileCanvas, findEntityAtLatLng } from "./draw.js";
import { setMap, mapResized, fitEntity, fitCountry } from "./controller.js";

// Anahtarsız altlıklar. Karolar gelmese de renkli bölgeler kendi sınırlarıyla çizilir.
const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' + T(" katkıcıları", " contributors");
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const ESRI_ATTR = T("Uydu", "Imagery") + ": Esri, Maxar, Earthstar Geographics";
const imagery = () => L.tileLayer(ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: ESRI_ATTR });
const BASEMAPS = {
  roadmap: () => [L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: OSM_ATTR, className: "base-road" })],
  terrain: () => [L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 19, maxNativeZoom: 17, attribution: OSM_ATTR + ", SRTM · © OpenTopoMap (CC-BY-SA)", className: "base-road" })],
  satellite: () => [imagery()],
  hybrid: () => [imagery(), L.tileLayer(ESRI + "Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, pane: "refs" })]
};

// Boyalı bölgeler: her karo asenkron ve kare bütçeli (8 ms) çizilir; hızlı yakınlaştırmada eski karolar iptal edilir
const RiskGrid = L.GridLayer.extend({
  createTile(c, done) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    canvas.__at = [{ x: c.x, y: c.y }, c.z];
    canvas.__done = done;
    this.live.add(canvas);
    this._enqueue(canvas);
    return canvas;
  },
  _enqueue(canvas) {
    this.queue.add(canvas);
    if (!this._raf) this._raf = requestAnimationFrame(() => this._drain());
  },
  _drain() {
    this._raf = 0;
    const deadline = performance.now() + 8;
    for (const canvas of this.queue) {
      this.queue.delete(canvas);
      if (!this.live.has(canvas)) continue;
      renderTileCanvas(canvas, ...canvas.__at);
      if (canvas.__done) { const cb = canvas.__done; canvas.__done = null; cb(null, canvas); }
      if (performance.now() >= deadline) break;
    }
    if (this.queue.size) this._raf = requestAnimationFrame(() => this._drain());
  },
  repaint() {
    for (const t of this.live) this.queue.add(t);
    if (this.queue.size && !this._raf) this._raf = requestAnimationFrame(() => this._drain());
  },
  destroy() {
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
    this.queue.clear();
    this.live.clear();
  }
});
function riskGrid() {
  const g = new RiskGrid({ pane: "risk", tileSize: 256, minZoom: 1, maxZoom: 19, keepBuffer: 1, updateWhenZooming: false, attribution: T("Sınırlar: Natural Earth, OpenStreetMap (ODbL) · Tahmin: Open-Meteo, CAMS", "Boundaries: Natural Earth, OpenStreetMap (ODbL) · Forecast: Open-Meteo, CAMS") });
  g.live = new Set();
  g.queue = new Set();
  g._raf = 0;
  g.on("tileunload", e => {
    g.live.delete(e.tile);
    g.queue.delete(e.tile);
    if (e.tile) e.tile.__done = null;
  });
  return g;
}

const arrowIcon = (deg, size, color) => L.divIcon({
  className: "map-arrow", iconSize: [size, size],
  html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="transform:rotate(${Math.round(deg)}deg)"><path d="M12 2 20 21 12 16.5 4 21Z" fill="${color}" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`
});
const still = { interactive: false, keyboard: false };

// Sayılar yalnız tek tehlike seçiliyken yazılır; "Hepsi" haritası sade kalır
const hasValues = () => st.layer !== "composite" && HAZ_LAYERS.includes(st.layer);
// Uyarı veren yerlerin üstüne uyarının ölçüsü (yağış, sıcaklık, hamle...) yazılır; Sıcak katmanında uyarısız yerlerin sıcaklığı da.
// Yüksek puan, sonra kalabalık yer önceliklidir; sığmayan yazılmaz. Yazılanların ekrandaki yeri döner.
function drawValues(group, map, dy) {
  const z = map.getZoom(), view = map.getBounds().pad(0.05), names = st.opts.labels || z >= 7, heat = st.layer === "heat", taken = [];
  const pick = a => a.filter(e => view.contains([e.lat, e.lon])).map(ent => {
    const ev = evalOf(ent), hz = st.layer, r = ev.missing ? null : ev.R[hz];
    return { ent, ev, hz, r, on: r >= ALARM };
  }).filter(x => x.on || (heat && x.r != null)).sort((a, b) => (b.on ? b.r : 0) - (a.on ? a.r : 0) || (b.ent.pop || 0) - (a.ent.pop || 0));
  const regions = WORLD_READY ? GLOBAL_WORLD_ENTITIES : PROVINCES, districts = st.scope === "province" && st.activeCountry?.iso2 !== "TR" ? [...TR_DISTRICTS(), ...activeEntities()] : TR_DISTRICTS();
  // İl uyarısı ilçesinden gelir: sayı, uyarıyı veren ilçenin üstünde durur
  const all = heat ? [...pick(regions), ...(z >= 8 || st.scope === "province" ? pick(districts) : [])] : pick([...regions.filter(e => !e.isTurkey), ...districts]);
  for (const { ent, ev, hz, r, on } of all) {
    const p = map.project([ent.lat, ent.lon]), y = p.y + dy, h = names ? 32 : 18;
    let w = Math.max(30, names ? ent.name.length * 6.4 : 0);
    if (taken.some(q => Math.abs(q.x - p.x) < (q.w + w) / 2 && Math.abs(q.y - y) < h)) continue;
    const txt = hazardValue(srcOf(ev, hz), hz, hz === "heat" ? tempOf(ent) : null);
    if (!txt) continue;
    w = Math.max(w, txt.length * 7 + 10);
    if (taken.some(q => Math.abs(q.x - p.x) < (q.w + w) / 2 && Math.abs(q.y - y) < h)) continue;
    taken.push({ x: p.x, y, w, h });
    const span = document.createElement("span"), b = document.createElement("b");
    if (names) span.append(ent.name);
    b.textContent = txt;
    if (on) { const c = riskClass(r); b.className = "on"; b.style.background = c.c; b.style.color = c.txt; }
    span.append(b);
    L.marker([ent.lat, ent.lon], { icon: L.divIcon({ className: "map-label temp" + (isDarkTheme() ? " dark" : ""), iconSize: [0, 0], iconAnchor: [0, -dy], html: span }), ...still }).addTo(group);
  }
  return taken;
}

function drawExtras(group, setTip, map) {
  group.clearLayers();
  const list = activeEntities();
  const arrows = st.opts.wind && st.layer !== "heat" && (st.layer === "wind" || st.expert);
  // Aynı noktada ok ya da olay halkası varsa sayı onun altına yazılır
  const used = hasValues() ? drawValues(group, map, arrows || REPLAY ? 20 : 0) : [];
  const covered = (ent, pad) => { const p = map.project([ent.lat, ent.lon]); return used.some(q => Math.abs(q.x - p.x) < q.w / 2 + pad && Math.abs(q.y - p.y) < q.h / 2 + pad); };

  if (arrows) {
    // Oklar üst üste binip bölgeleri örtmesin: kuvvetli rüzgâr öncelikli, aralarında en az 34 piksel; yalnız görünen alan
    const thin = isPhone() || list.length > 90, view = map.getBounds().pad(0.15);
    const winds = (thin ? list.filter(e => view.contains([e.lat, e.lon])) : list).map(ent => ({ ent, wx: srcOf(evalOf(ent), "wind").wx })).filter(({ wx }) => wx && wx.gustWd != null && wx.w != null)
      .map(x => ({ ...x, g: x.wx.gust ?? x.wx.w })), taken = [];
    if (thin) winds.sort((a, b) => b.g - a.g);
    for (const { ent, wx, g } of winds) {
      if (covered(ent, 6)) continue;
      if (thin) {
        const p = map.project([ent.lat, ent.lon]);
        if (taken.some(q => q.distanceTo(p) < 34)) continue;
        taken.push(p);
      }
      const color = g >= 90 ? "#dc2626" : g >= 70 ? "#ea580c" : g >= 50 ? "#d97706" : "#0284c7";
      L.marker([ent.lat, ent.lon], { icon: arrowIcon((wx.gustWd + 180) % 360, Math.round(Math.min(26, 13 + g * 0.13)), color), keyboard: false, bubblingMouseEvents: true })
        .on("mousemove", e => { setTip({ kind: "wind", ent, wx, gust: g, x: e.originalEvent.clientX, y: e.originalEvent.clientY }); L.DomEvent.stopPropagation(e); })
        .on("mouseout", () => setTip(null))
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
      L.marker([d.lat, d.lon], { icon: L.divIcon({ className: "hit-ring", iconSize: [18, 18] }), title: `${d.name}: ${T("olayda gerçekten etkilendi", "actually affected in the event")}` })
        .on("click", () => selectEntity(d)).addTo(group);
    }
  }

  if (st.opts.labels && st.layer !== "heat" && list.length <= 85) {
    for (const ent of list) {
      if (covered(ent, 6)) continue;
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
      <b>{T("Rüzgâr", "Wind")}: {ent.name}</b><br /><span>{windDirName(tip.wx.gustWd)}</span><br />
      <span>{st.hourIdx < 0 ? T("En yüksek hamle", "Strongest gust") : T("Hamle", "Gust")}: <b>{Math.round(tip.gust)} {T("km/sa", "km/h")}</b>{st.hourIdx < 0 && `, ${hm(tip.wx.gustT)}`}</span>
      {tip.wx.gustW != null && <><br /><span>{T("Ortalama rüzgâr", "Average wind")}: {Math.round(tip.wx.gustW)} {T("km/sa", "km/h")}</span></>}
    </div>;
  }
  const place = ent.provName || ent.countryName, ev = evalOf(ent), k = st.layer === "composite" ? ev.dominant : st.layer;
  const worst = HAZ_LAYERS.includes(st.layer) && ev.at && ev.at[k], ov = worst && overIn(ev, k);
  const hint = ent.level === "country" ? T(`Tıkla → ülkeyi seç · Çift tık → ${ent.isTurkey ? "iller" : "bölgeler"}`, `Click → select country · Double-click → ${partWord(ent)[1]}`) : ent.level === "district" ? T("Tıkla → ilçeyi seç", "Click → select district") : ent.level === "province" ? T("Tıkla → seç · Çift tık → ilçeler", "Click → select · Double-click → districts") : "";
  return <div className="map-tip" ref={ref} style={pos}>
    <b>{ent.name}</b>{place && <> · <span style={{ color: "var(--muted)" }}>{place}</span></>}<br />
    <span>{layerTitle()}: <b>{layerMetric(ent).txt}</b></span>
    {st.layer === "heat" && tempOf(ent) != null && <><br /><span>{st.hourIdx < 0 ? T("En yüksek sıcaklık", "Highest temperature") : T("Sıcaklık", "Temperature")}: <b>{Math.round(tempOf(ent)) || 0}°C</b></span></>}
    {worst && layerRisk(ev) >= 20 && <><br /><span>{T(`En riskli ${partWord(ent)[0]}`, `Riskiest ${partWord(ent)[0]}`)}: <b>{worst.name}</b> · {T(`uyarı olan ${partWord(ent)[0]}`, `${partWord(ent)[1]} with a warning`)} {ov.n} / {ov.of}</span></>}
    {hint && <><br /><span style={{ color: "var(--muted)", fontSize: 11 }}>{hint}</span></>}
  </div>;
}

function TipHost({ bind }) {
  const [tip, setTip] = useState(null);
  useEffect(() => { bind.current = setTip; return () => { bind.current = () => {}; }; }, [bind]);
  return tip ? <Tip tip={tip} /> : null;
}

export default function MapView() {
  useStore();
  // Boyamayı etkileyen her şey; yer seçmek ya da panel açmak haritayı yeniden boyatmaz
  const paint = [evalVersion, st.layer, st.hourIdx, st.scope, st.activeCountry?.iso2, st.activeProv?.id, REPLAY?.ev.id,
    DISTRICTS_BY_REGION.size, st.opts.borders, WORLD_READY, isDarkTheme()].join("|");
  const extra = paint + [st.expert, st.opts.wind, st.opts.front, st.opts.labels, isPhone()].join("|");
  const box = useRef(null), refs = useRef({}), setTipRef = useRef(() => {});
  // İpucu kutusu fareyle gezerken yararlıdır; dokunmatikte seçilen yerin üstünde asılı kalır
  const setTip = v => { if (matchMedia("(hover: hover)").matches) setTipRef.current(v); };

  useEffect(() => {
    const map = L.map(box.current, {
      zoomControl: false, doubleClickZoom: false, minZoom: 2, maxZoom: 18,
      worldCopyJump: true, center: [28, 22], zoom: 3, preferCanvas: true,
      wheelDebounceTime: 65, wheelPxPerZoomLevel: 90,
      zoomSnap: isPhone() ? 0.25 : 1 // dar ekranda Türkiye genişliğe tam otursun
    });
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
    map.createPane("risk").style.zIndex = 350;
    map.createPane("refs").style.zIndex = 360;
    map.getPane("refs").style.pointerEvents = "none";
    const grid = riskGrid().addTo(map);
    refs.current = { map, grid, extras: L.layerGroup().addTo(map), base: [], sel: null, point: null };
    setMap(map);

    const at = e => { const ll = e.latlng.wrap(); return [ll, findEntityAtLatLng(ll.lat, ll.lng, map.getZoom())]; };
    const hover = ent => { map.getContainer().style.cursor = ent ? "pointer" : ""; };
    // İmleç altındaki yer ekran karesi başına en çok bir kez aranır; harita kaydırılırken ya da yakınlaştırılırken aranmaz
    let last = null, frame = 0, moving = false;
    const look = () => {
      frame = 0;
      if (!last || moving) return;
      const ent = at(last)[1];
      hover(ent); setTip(ent ? { ent, x: last.originalEvent.clientX, y: last.originalEvent.clientY } : null);
    };
    map.on("mousemove", e => { last = e; if (!frame && !moving) frame = requestAnimationFrame(look); });
    map.on("mouseout", () => { last = null; hover(null); setTip(null); });
    map.on("movestart zoomstart", () => { moving = true; last = null; setTip(null); });
    map.on("moveend zoomend", () => { moving = false; });
    map.on("click", e => { const [ll, ent] = at(e); if (ent) selectEntity(ent); else tapPoint(ll.lat, ll.lng); });
    map.on("moveend", () => { if (isPhone() || hasValues() || activeEntities().length > 90) refs.current.extraDraw?.(); });
    map.on("dblclick", e => { const ent = at(e)[1]; if (ent?.level === "province") openProvince(ent); else if (ent?.level === "country") showWholeCountry(); });

    const ro = new ResizeObserver(mapResized);
    ro.observe(box.current);
    if (st.home?.id && st.selected?.id === st.home.id) fitEntity(st.selected); else if (st.activeProv) fitEntity(st.activeProv); else if (st.activeCountry) fitCountry(st.activeCountry);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      ro.disconnect();
      grid.destroy();
      setMap(null);
      map.remove();
    };
  }, []);

  useEffect(() => {
    const r = refs.current;
    r.base = BASEMAPS[st.baseType]().map(l => l.addTo(r.map));
    return () => r.base.forEach(l => l.remove());
  }, [st.baseType]);

  useEffect(() => { refs.current.grid.repaint(); }, [paint, st.opacity]);
  useEffect(() => { const r = refs.current; (r.extraDraw = () => drawExtras(r.extras, setTip, r.map))(); }, [extra]);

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

  return <><div id="map" ref={box} /><TipHost bind={setTipRef} /></>;
}
