// Haritanın üzerindeki öğeler: arama, olay bandı, bildirim, düğmeler, lejant.
import { useEffect, useRef, useState } from "react";
import * as E from "../engine/engine.js";
import { LOC, L, kind } from "../core/i18n.js";
import * as S from "../services/services.js";
import { st, useStore, bump, isPhone, showToast } from "../state/store.js";
import { COUNTRIES, PROVINCES, GLOBAL_REGIONS, DISTRICTS_BY_REGION, REPLAY } from "../core/places.js";
import { hourLabel, layerTitle } from "../core/layers.js";
import { goToHit, locateMe, toggleSidebar, exitReplay, selectCountry, goHome } from "../core/actions.js";
import { focusSelected, zoomBy } from "../map/controller.js";
import MapView from "../map/MapView.jsx";
import { MapChips } from "./MapTab.jsx";
import { Btn, Icon } from "./ui.jsx";

const NORM = new Map();
const norm = n => { let v = NORM.get(n); if (v == null) NORM.set(n, v = E.normName(n || "")); return v; };

// Uygulamadaki adlarda arama; OpenStreetMap sonuçları ardından eklenir
function localHits(raw) {
  const q = E.normName(raw), has = n => norm(n).includes(q), hits = [];
  const add = (list, test, make, max) => { let n = 0; for (const x of list) if (test(x)) { hits.push(make(x)); if (++n >= max) return; } };
  add(COUNTRIES, c => has(c.name) || has(c.osmName), c => ({ kind: "country", label: c.name, sub: `${kind("Ülke")} · ${kind(c.regionLabel)}`, country: c }), 4);
  add(PROVINCES, p => has(p.name), p => ({ kind: "prov", label: p.name, sub: `Türkiye · ${kind("İl")} · ${L("Plaka", "Plate")} ${String(p.plaka).padStart(2, "0")}`, ent: p }), 6);
  add([...DISTRICTS_BY_REGION.values()].flat(), d => has(d.name), d => ({ kind: "dist", label: d.name, sub: `${d.provName} · ${kind("İlçe")}`, ent: d }), 6);
  add(GLOBAL_REGIONS, r => has(r.name) || has(r.osmName), r => ({ kind: "prov", label: r.name, sub: `${r.countryName} · ${kind("İl / Eyalet")}`, ent: r }), 4);
  // Adı aramayla başlayanlar öne
  return hits.sort((a, b) => E.normName(b.label).startsWith(q) - E.normName(a.label).startsWith(q));
}

function SearchBar() {
  const [text, setText] = useState(""), [remote, setRemote] = useState(null), [open, setOpen] = useState(false), box = useRef(null);
  const raw = text.trim(), hits = open && raw.length >= 2 ? localHits(raw) : [];

  // Adres servisi yazarken değil, yalnız istenince sorulur (OpenStreetMap'in kullanım kuralı)
  const now = useRef(""), [busy, setBusy] = useState(false);
  now.current = raw;
  const far = async () => {
    if (busy || raw.length < 2) return;
    setBusy(true);
    const r = await S.searchNominatim(raw).catch(() => []);
    setBusy(false);
    if (now.current === raw) setRemote(r.map(x => ({ kind: "nom", label: x.name, sub: x.sub || L("Dünya · OSM", "World · OSM"), lat: x.lat, lon: x.lon })));
  };
  useEffect(() => {
    const away = e => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("click", away);
    return () => document.removeEventListener("click", away);
  }, []);

  const items = remote ? hits.slice(0, 6).concat(remote).slice(0, 10) : hits.slice(0, 8);
  const go = h => { setOpen(false); setText(h.label); goToHit(h); };
  return (
    <div className="search-float" role="search" ref={box}>
      <div className="search-pill">
        <Icon.search />
        <input type="text" autoComplete="off" placeholder={L("İlçe, şehir veya adres ara…", "Search district, city or address…")} aria-label={L("Konum ara", "Search a place")} value={text}
          onChange={e => { setText(e.target.value); setRemote(null); setOpen(true); }}
          onKeyDown={e => { if (e.key === "Enter") items[0] ? go(items[0]) : far(); if (e.key === "Escape") setOpen(false); }} />
        <button type="button" className="gps-btn" title={L("GPS ile mevcut konumuma git", "Go to my GPS location")} onClick={locateMe}><Icon.gps /><span>{L("Konumum", "My location")}</span></button>
      </div>
      {open && raw.length >= 2 && <div className="search-results">
        {items.map((x, i) => <button type="button" key={`${x.kind}${x.label}${x.sub}${i}`} onClick={() => go(x)}><span><b>{x.label}</b></span><small>{x.sub}</small></button>)}
        {remote ? !items.length && <div style={{ padding: "10px 13px" }} className="hint">{L("Eşleşen konum bulunamadı.", "No matching place found.")}</div>
          : <button type="button" disabled={busy} onClick={far}><span>{busy ? L("Dünya genelinde aranıyor…", "Searching worldwide…") : L(`“${raw}” için adres ve dünya araması yap`, `Search addresses worldwide for “${raw}”`)}</span></button>}
      </div>}
    </div>
  );
}

function ReplayBar() {
  if (!REPLAY) return null;
  const at = new Date(REPLAY.file.now * 1000).toLocaleString(LOC, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="replay-bar">
      <div style={{ flex: 1 }}><b>{L("Geçmiş olay", "Past event")}: {REPLAY.ev.ad}</b><span className="rb-more">{L(`Ekran ${at} anında. Siyah halkalar gerçekte etkilenen ilçeler.`, `The screen is set to ${at}. Black rings mark the districts actually affected.`)}</span></div>
      <Btn onClick={exitReplay}>{L("Canlıya dön", "Back to live")}</Btn>
    </div>
  );
}

const SCALES = {
  rain: [["#eef5fa", "0"], ["#93c5fd", "9"], ["#2563eb", "18"], ["#6d28d9", "26"], ["#be185d", L("35+ mm/sa", "35+ mm/h")], [E.MISSING_COLOR, L("Veri yok", "No data")]],
  twi: [["#f5f0dc", L("Kuru", "Dry")], ["#a7d4c0", L("Düşük", "Low")], ["#2f8f9d", L("Orta", "Medium")], ["#1e4b8f", L("Islak", "Wet")], ["#172554", L("Çukur/Birikme", "Hollow/ponding")]],
  slope: [["#f4efe2", L("%0 Düz", "0% flat")], ["#dec89b", L("%7", "7%")], ["#bc8d54", L("%13", "13%")], ["#8a562d", L("%20", "20%")], ["#4f2d15", L("%26+ Dik", "26%+ steep")]],
  vuln: [["#f3ebf8", "0"], ["#c4a3de", L("0,33", "0.33")], ["#7e4fb3", L("0,67", "0.67")], ["#4c1d95", "1"]],
  density: [["#e8f2ee", "≤10"], ["#8bc4c1", "140"], ["#2b8091", L("1.800", "1,800")], ["#0c3c54", L("25.000+", "25,000+")], [E.MISSING_COLOR, L("Veri yok", "No data")]]
};
const Arrow = ({ c, children = "➜" }) => <span className="leg-arrow" style={{ color: c }}>{children}</span>;

// Haritaya yazılan sayıların ne olduğu
const numbers = () => {
  const peak = st.hourIdx < 0, warn = t => L(`uyarı veren yerlerde ${t[0]}`, `in places with a warning, ${t[1]}`);
  return {
    heat: peak ? L(`${E.HOURS} saatin en yüksek hava sıcaklığı, °C`, `highest air temperature in ${E.HOURS} hours, °C`) : L("o saatin hava sıcaklığı, °C", "air temperature at that hour, °C"),
    flood: warn(["yağış miktarı", "rainfall"]), wind: warn(["rüzgâr hamlesi", "wind gust"]), frost: warn([peak ? "en düşük sıcaklık, °C" : "sıcaklık, °C", peak ? "lowest temperature, °C" : "temperature, °C"]),
    aq: warn(["24 saatlik ortalama PM2.5, µg/m³", "24-hour average PM2.5, µg/m³"])
  }[st.layer];
};

function Legend() {
  const scale = SCALES[st.layer];
  const items = scale || [...E.RISK_CLASSES.map((c, i) => [c.c, c.n, `${c.t}${E.RISK_CLASSES[i + 1] ? `–${E.RISK_CLASSES[i + 1].t}` : "+"}`]), [E.MISSING_COLOR, L("Veri yok", "No data")]];
  const what = numbers(), wind = st.opts.wind && st.layer !== "heat" && (st.expert || st.layer === "wind");
  const front = st.opts.front && st.scope !== "world" && ["flood", "rain"].includes(st.layer);
  return (
    <div className="map-legend">
      <div className="leg-title"><span>{layerTitle()}</span><span className="mono" style={{ color: "var(--muted)", fontWeight: 600 }}>{scale && st.layer !== "rain" ? "" : hourLabel()}</span></div>
      <div className="leg-items">{items.map(([c, n, rng]) => <span className="leg-it" key={n}><span className="sw" style={{ background: c }} />{n}{rng && <span className="leg-rng">&nbsp;{rng}</span>}</span>)}</div>
      {(what || wind || front) && <div className="leg-sub">
        {what && <div><strong>{L("Haritadaki sayılar:", "Numbers on the map:")}</strong> {what}</div>}
        {wind && <div><Arrow c="#0284c7">➤</Arrow><strong>{L("Rüzgâr yön okları:", "Wind arrows:")}</strong> {L("Ok, en kuvvetli hamlenin estiği yönü gösterir", "arrows show where the strongest gust blows to")}
          {[["#0284c7", "<50"], ["#d97706", "50–70"], ["#ea580c", "70–90"], ["#dc2626", L("90+ km/sa", "90+ km/h")]].map(([c, n]) => <span key={n}> · <span style={{ whiteSpace: "nowrap" }}><span style={{ color: c }}>●</span> {n}</span></span>)}</div>}
        {front && <div><Arrow c="#7c3aed" /><strong>{L("Yağış cephesi:", "Rain front:")}</strong> {L("Yağış kütlesinin tahmini ilerleme yönü", "forecast movement of the rain")}</div>}
      </div>}
    </div>
  );
}

const Ctl = ({ cls = "", ...p }) => <button type="button" className={`map-ctl-btn ${cls}`.trim()} {...p} />;

export default function MapStage() {
  useStore();
  return (
    <section className="map-stage" aria-label={L("İnteraktif Risk Haritası", "Interactive risk map")}>
      <MapView />
      <button type="button" className="toggle-side-btn" aria-label={L("Kontrol panelini aç veya kapat", "Open or close the control panel")} title={L("Kontrol paneli", "Control panel")} onClick={toggleSidebar}><Icon.menu /></button>
      <SearchBar />
      <ReplayBar />
      {st.toast && <div className="map-toast" role="status"><span>{st.toast}</span>{st.toastAct && <Btn primary onClick={() => { const { run } = st.toastAct; showToast(""); run(); }}>{st.toastAct.label}</Btn>}</div>}
      {isPhone() && !REPLAY && <MapChips />}
      <div className="map-controls">
        <div className="map-ctl-group">{st.home?.id && <Ctl cls="ctl-focus" title={`${L("Evim", "My home")}: ${st.home.name}`} aria-label={`${L("Evim", "My home")}: ${st.home.name}`} onClick={goHome}><Icon.home /><span>{L("Evim", "My home")}</span></Ctl>}<Ctl cls="ctl-focus" title={L("Seçili konuma veya aktif bölgeye odaklan", "Focus on the selected place or active region")} aria-label={L("Seçili konuma odaklan", "Focus on the selected place")} onClick={focusSelected}><Icon.target /><span>{L("Konuma odaklan", "Focus")}</span></Ctl></div>
        <div className="map-ctl-group">
          <Ctl aria-label={L("Yakınlaştır", "Zoom in")} onClick={() => zoomBy(1)}>+</Ctl>
          <Ctl aria-label={L("Uzaklaştır", "Zoom out")} onClick={() => zoomBy(-1)}>−</Ctl>
          <Ctl cls="ctl-world" title={L("Tüm dünya görünümü", "World view")} onClick={() => selectCountry()}>{L("Dünya", "World")}</Ctl>
          <Ctl cls="ctl-tr" title={L("Türkiye görünümü", "Türkiye view")} onClick={() => selectCountry("TR")}>TR</Ctl>
        </div>
      </div>
      <Legend />
      {!st.drawerOpen && <button type="button" className="reopen-drawer-btn" onClick={() => { st.drawerOpen = true; bump(); }}><span>{L("▲ Seçili Konum Verisini Göster", "▲ Show selected place")}</span></button>}
    </section>
  );
}
