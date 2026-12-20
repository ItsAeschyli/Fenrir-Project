import { useEffect, useRef, useState } from "react";
import { st, useStore, THEMES, isDarkTheme } from "./state/store.js";
import { boot, refreshNow, setTheme, setExpert, openTab } from "./core/actions.js";
import { Btn, Icon } from "./components/ui.jsx";
import MapTab from "./components/MapTab.jsx";
import ProfileTab from "./components/ProfileTab.jsx";
import RankTab from "./components/RankTab.jsx";
import ProofTab from "./components/ProofTab.jsx";
import SettingsTab from "./components/SettingsTab.jsx";
import MapStage from "./components/MapStage.jsx";
import Drawer from "./components/Drawer.jsx";

const TABS = [
  ["map", "Harita", Icon.map, MapTab], ["profile", "Profilim", Icon.user, ProfileTab], ["rank", "Sıralama", Icon.bars, RankTab],
  ["proof", "Doğrulama", Icon.check, ProofTab], ["algo", "Ayarlar", Icon.sliders, SettingsTab, true]
];

function ThemeMenu() {
  const [open, setOpen] = useState(false), box = useRef(null);
  const flip = () => setTheme(isDarkTheme() ? "solar-aegean" : "storm-night");
  useEffect(() => {
    const away = e => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("click", away);
    return () => document.removeEventListener("click", away);
  }, []);
  // Sade görünümde tek dokunuşla koyu/açık; uzman görünümünde altı tema
  return (
    <span ref={box} style={{ display: "contents" }}>
      <button type="button" className="icon-btn" aria-label="Koyu / açık tema" title="Koyu / açık tema" aria-expanded={open} onClick={() => st.expert ? setOpen(!open) : flip()}><Icon.palette /></button>
      {open && <div className="palette-pop" role="dialog" aria-label="Tema seçici">
        <div className="palette-head"><span>Tema Paleti</span><Btn onClick={flip}>Koyu / Açık</Btn></div>
        <div className="theme-grid">
          {THEMES.map(t => <button type="button" key={t.id} className="theme-opt" aria-pressed={st.theme === t.id} onClick={() => { setTheme(t.id); setOpen(false); }}>
            <span>{t.name} <small style={{ color: "var(--muted)" }}>({t.mode === "light" ? "Açık" : "Koyu"})</small></span>
            <span className="theme-dots">{t.dots.map(c => <i key={c} style={{ background: c }} />)}</span>
          </button>)}
        </div>
      </div>}
    </span>
  );
}

function Sidebar() {
  const tabs = TABS.filter(t => !t[4] || st.expert), { mode, text } = st.sync;
  const Pane = tabs.find(t => t[0] === st.tab)[3];
  return (
    <aside className={`sidebar${st.sideCollapsed ? " collapsed" : ""}${st.sideMobileOpen ? " mobile-open" : ""}`} aria-label="Aiolus Kontrol Merkezi">
      <header className="brand-bar">
        <div className="brand-left">
          <div className="brand-logo"><Icon.logo /></div>
          <div style={{ minWidth: 0 }}><h1 className="brand-title">Aiolus</h1><div className="brand-sub">48 saatlik yerel ve kişisel hava riski</div></div>
        </div>
        <div className="brand-actions">
          <ThemeMenu />
          <button type="button" className="icon-btn mode-btn" aria-pressed={st.expert} title="Uzman görünümü: teknik katmanlar, ağırlıklar ve veri içe aktarma" onClick={() => setExpert(!st.expert)}>{st.expert ? "Sade" : "Uzman"}</button>
          <button type="button" className="icon-btn primary" aria-label="Verileri yenile" title="Tahminleri ve istasyon ölçümünü güncelle" disabled={st.updating} onClick={refreshNow}><Icon.refresh /></button>
        </div>
      </header>
      <div className="sync-strip"><span><i className={`sync-dot${mode === "ok" ? "" : " " + mode}`} /><span>{text}</span></span></div>
      <nav className="side-tabs" role="tablist" aria-label="Kontrol sekmeleri">
        {tabs.map(([k, n, I]) => <button type="button" role="tab" key={k} id={`tab-${k}`} aria-controls={st.tab === k ? `pane-${k}` : undefined} aria-selected={st.tab === k} onClick={() => openTab(k)}><I /><span>{n}</span></button>)}
      </nav>
      <div className="side-body" id={`pane-${st.tab}`} role="tabpanel" aria-labelledby={`tab-${st.tab}`} key={st.tab}><Pane /></div>
    </aside>
  );
}
export default function App() {
  useStore();
  useEffect(() => { boot(); }, []);
  if (!st.ready) {
    return <div className="boot" role="status"><div><div className="brand-logo"><Icon.logo /></div><b>Aiolus</b><p>{st.bootError || "Harita ve tahminler okunuyor…"}</p></div></div>;
  }
  return <div className="app-shell"><Sidebar /><main className="workspace"><MapStage /><Drawer /></main></div>;
}
