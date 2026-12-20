// "Profilim" sekmesi: yaş, ev, sağlık, izleme ve paylaşma. Bilgiler yalnız bu tarayıcıda durur.
import { useState } from "react";
import * as E from "../engine/engine.js";
import { st, useStore, bump, saveWatch } from "../state/store.js";
import { evalOf, personalBest } from "../core/evaluate.js";
import { hazardName } from "../core/layers.js";
import { messageFor, waLink, smsLink, notify, unwatch, checkWatch } from "../core/messages.js";
import { setProfile, clearProfile } from "../core/actions.js";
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
          <div className="tc-hz">{Object.entries(f.d).map(([k, v]) => <span key={k}>{hazardName(k)} +%{Math.round(v * 100)}</span>)}</div>
        </div>
      </label>;
    })}
  </div>;
}

function WatchList() {
  if (!st.watch.list.length) return <Hint>Henüz izlenen yer yok.</Hint>;
  return st.watch.list.map(w => {
    const ev = evalOf(w), p = ev.missing ? null : personalBest(ev);
    return <div key={w.id} className="row-between" style={{ fontSize: 12.5 }}>
      <span><b>{w.name}</b> · {p ? `${hazardName(p.hz)} ${Math.round(p.r)}` : "veri yok"}</span>
      <Btn size="xs" onClick={() => unwatch(w.id)}>Bırak</Btn>
    </div>;
  });
}

export default function ProfileTab() {
  useStore();
  const [copied, setCopied] = useState(false);
  const msg = st.selected ? messageFor(st.selected, st.profile.ch || "sms") : "Haritadan bir yer seçin.";
  const copy = async () => {
    try { await navigator.clipboard.writeText(msg); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* izin yok */ }
  };
  return <>
    <div className="profile-banner" aria-live="polite">
      {["flood", "heat", "frost", "aq", "wind"].map(k => <div className="profile-stat" key={k}><span>{hazardName(k)}</span><b className="mono">×{E.personalMultiplier(st.profile, k).mult.toFixed(2).replace(".", ",")}</b></div>)}
    </div>
    <Hint>Seçimleriniz <b>yalnızca kendi tarayıcınızda</b> saklanır; hiçbir sunucuya gönderilmez. Seçtiğiniz konumun risk puanı ve önerileri bu profile göre anında uyarlanır.</Hint>

    <Card title="1 · Yaşım">
      <div className="age-grid">
        {E.AGE_FACTORS.map(a => <button type="button" key={a.k} className="age-btn" aria-label={a.l} aria-pressed={st.profile.age === a.k} onClick={() => setProfile({ age: a.k })}>{a.k}</button>)}
      </div>
    </Card>
    <Card title="2 · Evim ve günlük hayatım"><Flags list={E.FLOOD_FLAGS} group="floodF" /></Card>
    <Card title="3 · Sağlığım"><Flags list={E.HEAT_FLAGS} group="heatF" /></Card>

    <Card title="4 · Uyarı al ve paylaş">
      <Hint>Haritadan bir yer seçip izlemeye alın. Kişisel puan eşiği geçince bu tarayıcı bildirim gösterir (uygulama açıkken).</Hint>
      <div className="row">
        <label className="hint" htmlFor="watchThr" style={{ flex: "none" }}>Eşik</label>
        <select id="watchThr" value={st.watch.thr} onChange={e => { st.watch.thr = +e.target.value; saveWatch(); bump(); checkWatch(); }}>
          <option value="20">20 · Düşük ve üzeri</option>
          <option value="40">40 · Orta ve üzeri</option>
          <option value="60">60 · Yüksek ve üzeri</option>
        </select>
        <Btn style={{ flex: "none" }} disabled={!st.selected} onClick={() => notify(`Aiolus: ${st.selected.name}`, messageFor(st.selected, "push"), "deneme")}>Dene</Btn>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}><WatchList /></div>
      <div className="row">
        <select aria-label="Mesaj biçimi" value={st.profile.ch || "sms"} onChange={e => setProfile({ ch: e.target.value })}>
          <option value="sms">Kısa mesaj</option>
          <option value="push">Bildirim</option>
          <option value="mail">Ayrıntılı özet</option>
        </select>
        <a className="btn sm" href={waLink(msg)} target="_blank" rel="noopener">WhatsApp</a>
        <a className="btn sm" href={smsLink(msg)}>SMS</a>
        <Btn onClick={copy}>Kopyala</Btn>
      </div>
      <textarea readOnly value={msg} aria-label="Gönderilecek mesaj" style={{ minHeight: 84 }} />
      <div className="row-between">
        <span className="hint" aria-live="polite">{copied ? "Panoya kopyalandı." : ""}</span>
        <Btn style={{ color: "var(--err)" }} onClick={clearProfile}>Bilgilerimi Sil</Btn>
      </div>
    </Card>
  </>;
}
