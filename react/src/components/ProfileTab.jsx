// "Profilim" sekmesi: yaş, ev, sağlık, izleme ve paylaşma. Bilgiler yalnız bu tarayıcıda durur.
import { useState } from "react";
import * as E from "../engine/engine.js";
import { L, pct, fmt2 } from "../core/i18n.js";
import { st, useStore, bump, saveWatch } from "../state/store.js";
import { evalOf, personalBest } from "../core/evaluate.js";
import { hazardName } from "../core/layers.js";
import { messageFor, waLink, smsLink, notify, unwatch, checkWatch } from "../core/messages.js";
import { setProfile, clearProfile, askHome, goHome } from "../core/actions.js";
import { Btn, Card, Hint } from "./ui.jsx";

function Flags({ list, group }) {
  const on = st.profile[group] || [];
  return <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
    {list.map(f => {
      const checked = on.includes(f.k);
      return <label key={f.k} className={`toggle-card${checked ? " on" : ""}`}>
        <input type="checkbox" checked={checked} onChange={() => setProfile({ [group]: checked ? on.filter(k => k !== f.k) : [...on, f.k] })} />
        <div className="tc-text">
          <div className="tc-title"><span>{f.icon} {f.l}</span></div>
          <div className="tc-desc">{f.desc}</div>
          <div className="tc-hz">{Object.entries(f.d).map(([k, v]) => <span key={k}>{hazardName(k)} +{pct(Math.round(v * 100))}</span>)}</div>
        </div>
      </label>;
    })}
  </div>;
}

function WatchList() {
  if (!st.watch.list.length) return <Hint>{L("Henüz izlenen yer yok.", "No watched places yet.")}</Hint>;
  return st.watch.list.map(w => {
    const ev = evalOf(w), p = ev.missing ? null : personalBest(ev);
    return <div key={w.id} className="row-between" style={{ fontSize: 12.5 }}>
      <span><b>{w.name}</b> · {p ? `${hazardName(p.hz)} ${E.shown(p.r)}` : L("veri yok", "no data")}</span>
      <Btn size="xs" onClick={() => unwatch(w.id)}>{L("Bırak", "Stop")}</Btn>
    </div>;
  });
}

export default function ProfileTab() {
  useStore();
  const [copied, setCopied] = useState(false);
  const msg = st.selected ? messageFor(st.selected, st.profile.ch || "sms") : L("Haritadan bir yer seçin.", "Select a place on the map.");
  const copy = async () => {
    try { await navigator.clipboard.writeText(msg); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* izin yok */ }
  };
  return <>
    <div className="profile-banner" aria-live="polite">
      {["flood", "heat", "frost", "aq", "wind"].map(k => <div className="profile-stat" key={k}><span>{hazardName(k)}</span><b className="mono">×{fmt2(E.personalMultiplier(st.profile, k).mult)}</b></div>)}
    </div>
    <Hint>{L("Seçimleriniz", "Your choices are stored")} <b>{L("yalnızca kendi tarayıcınızda", "only in your own browser")}</b> {L("saklanır; hiçbir sunucuya gönderilmez. Seçtiğiniz konumun risk puanı ve önerileri bu profile göre anında uyarlanır.", "and are not sent to any server. The risk score and advice for the selected place adapt to this profile at once.")}</Hint>

    <Card title={L("Evim", "My home")}>
      <div className="row-between">
        {st.home?.id ? <b>{st.home.name}, {st.home.provName}</b> : <Hint>{L("İlçenizi seçin; harita hep orada açılsın.", "Choose your district and the map will always open there.")}</Hint>}
        <span className="row" style={{ flex: "none" }}>{st.home?.id && <Btn onClick={goHome}>{L("Göster", "Show")}</Btn>}<Btn primary={!st.home?.id} onClick={askHome}>{st.home?.id ? L("Değiştir", "Change") : L("Evimi seç", "Choose my home")}</Btn></span>
      </div>
    </Card>
    <Card title={L("1 · Yaşım", "1 · My age")}>
      <div className="age-grid">
        {E.AGE_FACTORS.map(a => <button type="button" key={a.k} className="age-btn" aria-label={a.l} aria-pressed={st.profile.age === a.k} onClick={() => setProfile({ age: a.k })}>{a.k}</button>)}
      </div>
    </Card>
    <Card title={L("2 · Evim ve günlük hayatım", "2 · My home and daily life")}><Flags list={E.FLOOD_FLAGS} group="floodF" /></Card>
    <Card title={L("3 · Sağlığım", "3 · My health")}><Flags list={E.HEAT_FLAGS} group="heatF" /></Card>

    <Card title={L("4 · Uyarı al ve paylaş", "4 · Get and share warnings")}>
      <Hint>{L("Haritadan bir yer seçip izlemeye alın. Kişisel puan eşiği geçince bu tarayıcı bildirim gösterir (uygulama açıkken).", "Select a place on the map and watch it. When your personal score passes the threshold, this browser shows a notification (while the app is open).")}</Hint>
      <div className="row">
        <label className="hint" htmlFor="watchThr" style={{ flex: "none" }}>{L("Eşik", "Threshold")}</label>
        <select id="watchThr" value={st.watch.thr} onChange={e => { st.watch.thr = +e.target.value; saveWatch(); bump(); checkWatch(); }}>
          <option value="20">{L("20 · Düşük ve üzeri", "20 · Low and above")}</option>
          <option value="40">{L("40 · Orta ve üzeri", "40 · Moderate and above")}</option>
          <option value="60">{L("60 · Yüksek ve üzeri", "60 · High and above")}</option>
        </select>
        <Btn style={{ flex: "none" }} disabled={!st.selected} onClick={() => notify(`Aiolus: ${st.selected.name}`, messageFor(st.selected, "push"), "deneme")}>{L("Dene", "Test")}</Btn>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}><WatchList /></div>
      <div className="row">
        <select aria-label={L("Mesaj biçimi", "Message format")} value={st.profile.ch || "sms"} onChange={e => setProfile({ ch: e.target.value })}>
          <option value="sms">{L("Kısa mesaj", "Text message")}</option>
          <option value="push">{L("Bildirim", "Notification")}</option>
          <option value="mail">{L("Ayrıntılı özet", "Detailed summary")}</option>
        </select>
        <a className="btn sm" href={waLink(msg)} target="_blank" rel="noopener">WhatsApp</a>
        <a className="btn sm" href={smsLink(msg)}>SMS</a>
        <Btn onClick={copy}>{L("Kopyala", "Copy")}</Btn>
      </div>
      <textarea readOnly value={msg} aria-label={L("Gönderilecek mesaj", "Message to send")} style={{ minHeight: 84 }} />
      <div className="row-between">
        <span className="hint" aria-live="polite">{copied ? L("Panoya kopyalandı.", "Copied to clipboard.") : ""}</span>
        <Btn style={{ color: "var(--err)" }} onClick={clearProfile}>{L("Bilgilerimi Sil", "Delete my data")}</Btn>
      </div>
    </Card>
  </>;
}
