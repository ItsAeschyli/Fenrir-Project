import { Component, useEffect, useRef, useState } from "react";
import { st, useStore, THEMES, isDarkTheme, isPhone } from "./state/store.js";
import { boot, refreshNow, setTheme, setExpert, openTab, closeMobileSidebar } from "./core/actions.js";
import { Btn, Icon } from "./components/ui.jsx";
import { EN, L, switchLang } from "./core/i18n.js";
import MapTab from "./components/MapTab.jsx";
import ProfileTab from "./components/ProfileTab.jsx";
import RankTab from "./components/RankTab.jsx";
import ProofTab from "./components/ProofTab.jsx";
import SettingsTab from "./components/SettingsTab.jsx";
import MapStage from "./components/MapStage.jsx";
import Drawer from "./components/Drawer.jsx";

class ErrorBoundary extends Component {
  state = { err: null };
  static getDerivedStateFromError(err) { return { err }; }
  componentDidCatch(err) { console.error("Aiolus UI error:", err); }
  render() {
    if (!this.state.err) return this.props.children;
    return <div className="boot" role="alert"><div>
      <div className="brand-logo"><Icon.logo /></div>
      <b>Aiolus</b>
      <p>{L("Beklenmeyen bir ekran hatası oluştu.", "An unexpected display error occurred.")}</p>
      <div style={{ marginTop: 12 }}><Btn primary onClick={() => location.reload()}>{L("Sayfayı yenile", "Reload page")}</Btn></div>
    </div></div>;
  }
}

const TABS = [
  ["map", L("Harita", "Map"), Icon.map, MapTab], ["profile", L("Profilim", "My profile"), Icon.user, ProfileTab], ["rank", L("Sıralama", "Ranking"), Icon.bars, RankTab],
  ["proof", L("Doğrulama", "Validation"), Icon.check, ProofTab], ["algo", L("Ayarlar", "Settings"), Icon.sliders, SettingsTab, true]
];

function ThemeMenu() {
  const [open, setOpen] = useState(false), box = useRef(null);
  const flip = () => setTheme(isDarkTheme() ? "solar-aegean" : "storm-night");
  useEffect(() => { if (!st.expert && open) setOpen(false); }, [st.expert, open]);
  useEffect(() => {
    const away = e => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("click", away);
    return () => document.removeEventListener("click", away);
  }, []);
  // Sade görünümde tek dokunuşla koyu/açık; uzman görünümünde altı tema
  return (
    <span ref={box} style={{ display: "contents" }}>
      <button type="button" className="icon-btn" aria-label={L("Koyu / açık tema", "Dark / light theme")} title={L("Koyu / açık tema", "Dark / light theme")} aria-expanded={open} onClick={() => st.expert ? setOpen(!open) : flip()}><Icon.palette /></button>
      {open && <div className="palette-pop" role="dialog" aria-label={L("Tema seçici", "Theme picker")}>
        <div className="palette-head"><span>{L("Tema Paleti", "Theme palette")}</span><Btn onClick={flip}>{L("Koyu / Açık", "Dark / Light")}</Btn></div>
        <div className="theme-grid">
          {THEMES.map(t => <button type="button" key={t.id} className="theme-opt" aria-pressed={st.theme === t.id} onClick={() => { setTheme(t.id); setOpen(false); }}>
            <span>{t.name} <small style={{ color: "var(--muted)" }}>({t.mode === "light" ? L("Açık", "Light") : L("Koyu", "Dark")})</small></span>
            <span className="theme-dots">{t.dots.map(c => <i key={c} style={{ background: c }} />)}</span>
          </button>)}
        </div>
      </div>}
    </span>
  );
}

function Sidebar() {
  const tabs = TABS.filter(t => !t[4] || st.expert), { mode, text } = st.sync;
  const Pane = (tabs.find(t => t[0] === st.tab) || tabs[0])[3];
  useEffect(() => {
    if (!st.sideMobileOpen) return;
    const onKey = e => { if (e.key === "Escape") closeMobileSidebar(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [st.sideMobileOpen]);
  return <>
    <aside className={`sidebar${st.sideCollapsed ? " collapsed" : ""}${st.sideMobileOpen ? " mobile-open" : ""}`} aria-label={L("Aiolus Kontrol Merkezi", "Aiolus control centre")}>
      <header className="brand-bar">
        <div className="brand-left">
          <div className="brand-logo"><Icon.logo /></div>
          <div style={{ minWidth: 0 }}><h1 className="brand-title">Aiolus</h1><div className="brand-sub">{L("24 saatlik yerel ve kişisel hava riski", "24-hour local and personal weather risk")}</div></div>
        </div>
        <div className="brand-actions">
          <ThemeMenu />
          <button type="button" className="icon-btn mode-btn" aria-pressed={st.expert} title={L("Uzman görünümü: teknik katmanlar, ağırlıklar ve veri içe aktarma", "Expert view: technical layers, weights and data import")} onClick={() => setExpert(!st.expert)}>{st.expert ? L("Sade", "Simple") : L("Uzman", "Expert")}</button>
          {isPhone() && st.expert && <button type="button" className="icon-btn" aria-pressed={st.tab === "algo"} aria-label={L("Ayarlar", "Settings")} title={L("Ayarlar", "Settings")} onClick={() => openTab("algo")}><Icon.sliders /></button>}
          <button type="button" className="icon-btn mode-btn" lang={L("en", "tr")} title={L("Switch to English", "Türkçeye geç")} aria-label={L("Switch to English", "Türkçeye geç")} onClick={switchLang}>{EN ? "TR" : "EN"}</button>
          <button type="button" className="icon-btn primary" aria-label={L("Verileri yenile", "Refresh data")} title={L("Tahminleri ve istasyon ölçümünü güncelle", "Update forecasts and station readings")} disabled={st.updating} onClick={refreshNow}><Icon.refresh /></button>
        </div>
      </header>
      <div className="sync-strip"><span><i className={`sync-dot${mode === "ok" ? "" : " " + mode}`} /><span>{text}</span></span></div>
      <nav className="side-tabs" role="tablist" aria-label={L("Kontrol sekmeleri", "Control tabs")}>
        {tabs.map(([k, n, I]) => <button type="button" role="tab" key={k} id={`tab-${k}`} aria-controls={st.tab === k ? `pane-${k}` : undefined} aria-selected={st.tab === k} onClick={() => openTab(k)}><I /><span>{n}</span></button>)}
      </nav>
      <div className="side-body" id={`pane-${st.tab}`} role="tabpanel" aria-labelledby={`tab-${st.tab}`} key={st.tab}>{(!isPhone() || st.sideMobileOpen) && <Pane />}</div>
    </aside>
  </>;
}
// Telefonda alt menü: harita ile tam sayfa sekmeler arasında geçiş
function BottomNav() {
  const items = [["", L("Harita", "Map"), Icon.map], ["map", L("Özet", "Summary"), Icon.list], ["profile", L("Profilim", "Profile"), Icon.user], ["rank", L("Sıralama", "Ranking"), Icon.bars], ["proof", L("Doğrulama", "Proof"), Icon.check]];
  const now = st.sideMobileOpen ? st.tab : "";
  return <nav className="bottom-nav" aria-label={L("Ana menü", "Main menu")}>
    {items.map(([k, n, I]) => <button type="button" key={k} aria-current={now === k ? "page" : undefined} onClick={() => k ? openTab(k) : closeMobileSidebar()}><I /><span>{n}</span></button>)}
  </nav>;
}

export default function App() {
  useStore();
  useEffect(() => { boot(); }, []);
  if (!st.ready) {
    return <div className="boot" role="status"><div><div className="brand-logo"><Icon.logo /></div><b>Aiolus</b><p>{st.bootError || L("Harita ve tahminler okunuyor…", "Loading map and forecasts…")}</p></div></div>;
  }
  return <ErrorBoundary><div className="app-shell"><Sidebar /><main className="workspace" data-sheet={st.sheet}><MapStage /><Drawer /></main>{isPhone() && <BottomNav />}</div></ErrorBoundary>;
}
