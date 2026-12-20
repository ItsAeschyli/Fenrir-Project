// Haritanın üzerindeki öğeler: arama, olay bandı, bildirim, düğmeler, lejant.
import { useEffect, useRef, useState } from "react";
import * as E from "../engine/engine.js";
import * as S from "../services/services.js";
import { st, useStore, bump } from "../state/store.js";
import { COUNTRIES, PROVINCES, GLOBAL_REGIONS, DISTRICTS_BY_REGION, MAHALLE_BY_DIST, REPLAY, izmirMahNames } from "../core/places.js";
import { hourLabel, layerTitle } from "../core/layers.js";
import { goToHit, locateMe, toggleSidebar, exitReplay, selectCountry } from "../core/actions.js";
import { focusSelected, zoomBy } from "../map/controller.js";
import MapView from "../map/MapView.jsx";
import { Btn, Icon } from "./ui.jsx";

// Uygulamadaki adlarda arama; OpenStreetMap sonuçları ardından eklenir
function localHits(raw) {
  const q = E.normName(raw), has = n => E.normName(n || "").includes(q), hits = [];
  const add = (list, test, make, max) => { let n = 0; for (const x of list) if (test(x)) { hits.push(make(x)); if (++n >= max) return; } };
  add(COUNTRIES, c => has(c.name) || has(c.osmName), c => ({ kind: "country", label: c.name, sub: `Ülke · ${c.regionLabel} listesi`, country: c }), 4);
  add(PROVINCES, p => has(p.name), p => ({ kind: "prov", label: p.name, sub: `Türkiye · İl · Plaka ${String(p.plaka).padStart(2, "0")}`, ent: p }), 6);
  add([...DISTRICTS_BY_REGION.values()].flat(), d => has(d.name), d => ({ kind: "dist", label: d.name, sub: `${d.provName} · İlçe`, ent: d }), 6);
  add(GLOBAL_REGIONS, r => has(r.name) || has(r.osmName), r => ({ kind: "prov", label: r.name, sub: `${r.countryName} · İl / Eyalet`, ent: r }), 4);
  add([...MAHALLE_BY_DIST.values()].flat(), m => has(m.name), m => ({ kind: "mah", label: m.name, sub: `${m.distName}, ${m.provName} · Mahalle`, ent: m }), 4);
  add(Object.entries(izmirMahNames()).flatMap(([dName, a]) => a.map(label => ({ dName, label }))), m => has(m.label), m => ({ kind: "iz_mah", label: m.label, sub: `${m.dName}, İzmir · Mahalle`, dName: m.dName }), 4);
  // Adı aramayla başlayanlar öne
  return hits.sort((a, b) => E.normName(b.label).startsWith(q) - E.normName(a.label).startsWith(q));
}

function SearchBar() {
  const [text, setText] = useState(""), [remote, setRemote] = useState(null), [open, setOpen] = useState(false), box = useRef(null);
  const raw = text.trim(), hits = open && raw.length >= 2 ? localHits(raw) : [];

  useEffect(() => {
    if (!open || raw.length < 2) return;
    let live = true;
    const t = setTimeout(async () => {
      const r = await S.searchNominatim(raw).catch(() => []);
      if (live) setRemote(r.map(x => ({ kind: "nom", label: x.name, sub: x.sub || "Dünya · OSM", lat: x.lat, lon: x.lon })));
    }, 360);
    return () => { live = false; clearTimeout(t); };
  }, [raw, open]);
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
        <input type="text" autoComplete="off" placeholder="İlçe, mahalle, şehir veya adres ara…" aria-label="Konum ara" value={text}
          onChange={e => { setText(e.target.value); setRemote(null); setOpen(true); }}
          onKeyDown={e => { if (e.key === "Enter" && items[0]) go(items[0]); if (e.key === "Escape") setOpen(false); }} />
        <button type="button" className="gps-btn" title="GPS ile mevcut konumuma git" onClick={locateMe}><Icon.gps /><span>Konumum</span></button>
      </div>
      {open && raw.length >= 2 && <div className="search-results">
        {items.length ? items.map((x, i) => <button type="button" key={`${x.kind}${x.label}${x.sub}${i}`} onClick={() => go(x)}><span><b>{x.label}</b></span><small>{x.sub}</small></button>)
          : <div style={{ padding: "10px 13px" }} className="hint">{remote ? "Eşleşen konum bulunamadı." : "Dünya genelinde aranıyor…"}</div>}
      </div>}
    </div>
  );
}

function ReplayBar() {
  if (!REPLAY) return null;
  const at = new Date(REPLAY.file.now * 1000).toLocaleString("tr-TR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="replay-bar">
      <div style={{ flex: 1 }}><b>Geçmiş olay: {REPLAY.ev.ad}</b><span className="rb-more">Ekran {at} anında. Siyah halkalar gerçekte etkilenen ilçeler.</span></div>
      <Btn onClick={exitReplay}>Canlıya dön</Btn>
    </div>
  );
}

const SCALES = {
  rain: [["#eef5fa", "0"], ["#93c5fd", "5"], ["#2563eb", "15"], ["#6d28d9", "25"], ["#be185d", "35+ mm/sa"], [E.MISSING_COLOR, "Veri yok"]],
  twi: [["#f5f0dc", "Kuru"], ["#a7d4c0", "Düşük"], ["#2f8f9d", "Orta"], ["#1e4b8f", "Islak"], ["#172554", "Çukur/Birikme"]],
  slope: [["#f4efe2", "<%2 Düz"], ["#dec89b", "%5"], ["#bc8d54", "%12"], ["#8a562d", "%20"], ["#4f2d15", "%26+ Dik"]],
  vuln: [["#f3ebf8", "0,20"], ["#c4a3de", "0,45"], ["#7e4fb3", "0,70"], ["#4c1d95", "0,90+"]],
  density: [["#e8f2ee", "20"], ["#8bc4c1", "200"], ["#2b8091", "2.000"], ["#0c3c54", "20.000+"]]
};
const Arrow = ({ c, children = "➜" }) => <span className="leg-arrow" style={{ color: c }}>{children}</span>;

function Legend() {
  const scale = SCALES[st.layer];
  const items = scale || [...E.RISK_CLASSES.map((c, i) => [c.c, c.n, `${c.t}${E.RISK_CLASSES[i + 1] ? `–${E.RISK_CLASSES[i + 1].t}` : "+"}`]), [E.MISSING_COLOR, "Veri yok"]];
  const wind = st.opts.wind && st.expert, flow = st.opts.flow && st.scope === "district";
  const front = st.opts.front && st.scope !== "world" && ["flood", "rain"].includes(st.layer);
  return (
    <div className="map-legend">
      <div className="leg-title"><span>{layerTitle()}</span><span className="mono" style={{ color: "var(--muted)", fontWeight: 600 }}>{scale && st.layer !== "rain" ? "" : hourLabel()}</span></div>
      <div className="leg-items">{items.map(([c, n, rng]) => <span className="leg-it" key={n}><span className="sw" style={{ background: c }} />{n}{rng && <span className="leg-rng">&nbsp;{rng}</span>}</span>)}</div>
      {(wind || flow || front) && <div className="leg-sub">
        {wind && <div><Arrow c="#0284c7">➤</Arrow><strong>Rüzgâr yön okları:</strong> Ok, rüzgârın estiği yönü gösterir
          {[["#0284c7", "<35"], ["#d97706", "35–55"], ["#ea580c", "55–75"], ["#dc2626", "75+ km/sa"]].map(([c, n]) => <span key={n}> · <span style={{ whiteSpace: "nowrap" }}><span style={{ color: c }}>●</span> {n}</span></span>)}</div>}
        {front && <div><Arrow c="#7c3aed" /><strong>Yağış cephesi:</strong> Yağış kütlesinin tahmini ilerleme yönü</div>}
        {flow && <div><Arrow c="#1d4ed8" /><strong>D8 su akış yönü:</strong> Mahalleler arası yüzey akışı</div>}
      </div>}
    </div>
  );
}

const Ctl = ({ cls = "", ...p }) => <button type="button" className={`map-ctl-btn ${cls}`.trim()} {...p} />;

export default function MapStage() {
  useStore();
  return (
    <section className="map-stage" aria-label="İnteraktif Risk Haritası">
      <MapView />
      <button type="button" className="toggle-side-btn" aria-label="Kontrol panelini aç veya kapat" title="Kontrol paneli" onClick={toggleSidebar}><Icon.menu /></button>
      <SearchBar />
      <ReplayBar />
      {st.toast && <div className="map-toast" role="status">{st.toast}</div>}
      <div className="map-controls">
        <div className="map-ctl-group"><Ctl cls="ctl-focus" title="Seçili konuma veya aktif bölgeye odaklan" aria-label="Seçili konuma odaklan" onClick={focusSelected}><Icon.target /><span>Konuma odaklan</span></Ctl></div>
        <div className="map-ctl-group">
          <Ctl aria-label="Yakınlaştır" onClick={() => zoomBy(1)}>+</Ctl>
          <Ctl aria-label="Uzaklaştır" onClick={() => zoomBy(-1)}>−</Ctl>
          <Ctl cls="ctl-world" title="Tüm dünya görünümü" onClick={() => selectCountry()}>Dünya</Ctl>
          <Ctl title="Türkiye görünümü" onClick={() => selectCountry("TR")}>TR</Ctl>
        </div>
      </div>
      <Legend />
      {!st.drawerOpen && <button type="button" className="reopen-drawer-btn" onClick={() => { st.drawerOpen = true; bump(); }}><span>▲ Seçili Konum Verisini Göster</span></button>}
    </section>
  );
}
