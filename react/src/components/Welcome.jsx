// İlk açılış: iki kısa soru. Cevaplarla harita kişinin ilçesinde açılır ve puan ona göre hesaplanır.
import { useState } from "react";
import * as E from "../engine/engine.js";
import { L } from "../core/i18n.js";
import { st } from "../state/store.js";
import { TR_DISTRICTS } from "../core/evaluate.js";
import { homeByGps, setHome, skipHome, setSheet } from "../core/actions.js";
import { Btn, LinkBtn, Icon } from "./ui.jsx";

// "izmir" yazınca İzmir'in ilçeleri, "konak" yazınca Konak çıkar
function districtHits(text) {
  const q = E.normName(text.trim());
  if (q.length < 2) return [];
  const rank = d => { const n = E.normName(d.name), p = E.normName(d.provName); return n === q ? 0 : n.startsWith(q) ? 1 : p.startsWith(q) ? 2 : n.includes(q) ? 3 : 9; };
  return TR_DISTRICTS().map(d => ({ d, k: rank(d) })).filter(x => x.k < 9).sort((a, b) => a.k - b.k || (b.d.pop || 0) - (a.d.pop || 0)).slice(0, 6).map(x => x.d);
}
const full = d => `${d.name}, ${d.provName}`;

export default function Welcome() {
  const [place, setPlace] = useState(() => st.home?.id ? TR_DISTRICTS().find(d => d.id === st.home.id) || null : null);
  const [text, setText] = useState(""), [age, setAge] = useState(st.profile.age), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const hits = place ? [] : districtHits(text);
  const gps = async () => {
    setBusy(true); setErr("");
    try { setPlace(await homeByGps()); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <form className="welcome" onSubmit={e => { e.preventDefault(); if (place) setHome(place, age); else if (hits[0]) setPlace(hits[0]); }}>
      <div className="wl-q">
        <h3>{L("Nerede oturuyorsunuz?", "Where do you live?")}</h3>
        {place
          ? <div className="wl-picked"><b>{full(place)}</b><LinkBtn onClick={() => { setPlace(null); setText(""); }}>{L("Değiştir", "Change")}</LinkBtn></div>
          : <>
            <div className="wl-place">
              <input type="text" autoComplete="off" enterKeyHint="search" value={text} onFocus={() => setSheet("full")} onChange={e => { setText(e.target.value); setErr(""); }}
                placeholder={L("İlçe ya da il yazın", "Type a district or province")} aria-label={L("İlçeniz", "Your district")} />
              <Btn onClick={gps} disabled={busy}><Icon.gps />{busy ? L("Bulunuyor…", "Locating…") : L("Konumumu bul", "Locate me")}</Btn>
            </div>
            {err && <p className="wl-err" role="alert">{err}</p>}
            {text.trim().length >= 2 && <div className="wl-hits">
              {hits.map(d => <button type="button" key={d.id} onClick={() => setPlace(d)}><b>{d.name}</b><small>{d.provName}</small></button>)}
              {!hits.length && <p className="hint">{L("Bu adla ilçe bulunamadı. İl adını deneyin.", "No district with this name. Try the province name.")}</p>}
            </div>}
          </>}
      </div>
      <div className="wl-q">
        <h3>{L("Kaç yaşındasınız?", "How old are you?")}</h3>
        <div className="age-grid">
          {E.AGE_FACTORS.map(a => <button type="button" key={a.k} className="age-btn" aria-label={a.l} aria-pressed={age === a.k} onClick={() => setAge(a.k)}>{a.k}</button>)}
        </div>
      </div>
      <div className="wl-go">
        <button type="submit" className="btn primary" disabled={!place}>{L("Bana özel riski göster", "Show my personal risk")}</button>
        <Btn size="" onClick={skipHome}>{st.home ? L("Vazgeç", "Cancel") : L("Şimdi değil", "Not now")}</Btn>
      </div>
    </form>
  );
}
