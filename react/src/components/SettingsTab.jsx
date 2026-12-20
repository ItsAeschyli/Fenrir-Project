// "Ayarlar" sekmesi (uzman görünümü): model ağırlıkları, kendi verisini yükleme, önbellek.
import { useState } from "react";
import { st, useStore } from "../state/store.js";
import { setCfg, resetCfg, clearCache } from "../core/actions.js";
import { applyTuikCsv, applyCustomGeoJSON } from "../core/importData.js";
import { Btn, Card, Hint, Range, download } from "./ui.jsx";

const FORMULA = `R = 100 · H · (1 + a·(2·Y − 1))        a = yer etkisi
Y = (wE·E + wV·V + wT·T) / Σw
H: 0,2 / 0,4 / 0,6 / 0,8 = resmî sınıf sınırları
   yağış  21 / 51 / 76 / 101 mm (MGM, 12 saat)
   hamle  39 / 62 / 75 / 89 km/sa (MGM)
   PM2.5  15 / 35 / 55 / 125 µg/m³ (DSÖ, EPA)
   sıcak  32°C → 0,3 · 41°C → 0,6 (NOAA)
   don    ayın normalinden sapma (MGM normalleri)
E = yoğunluk ve nüfus · V = yaş, hane, SEGE, yapı
T = havza eğimi ve büyüklüğü (selde)`;
const TEMPLATE = "il;ilce;mahalle;nufus;p65;p04;hane;sege;kronik;klimasiz;yesil;gecirimsiz;bina_eski\nİzmir;Konak;Alsancak;18500;19.4;3.8;2.45;1;18;12;4.5;0.82;65\nRize;Merkez;;152000;14.8;4.7;2.78;3;14;45;12;0.58;42\n";

function DropZone({ accept, onText, children }) {
  const [over, setOver] = useState(false), [msg, setMsg] = useState("");
  const read = async f => { if (f) setMsg(onText(await f.text(), f.name) || ""); };
  return <>
    <label className={`dropzone${over ? " over" : ""}`}
      onDragEnter={e => { e.preventDefault(); setOver(true); }} onDragOver={e => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); read(e.dataTransfer.files[0]); }}>
      {children}<input type="file" accept={accept} onChange={e => { read(e.target.files[0]); e.target.value = ""; }} />
    </label>
    <div className="hint" style={{ color: "var(--primary)" }} aria-live="polite">{msg}</div>
  </>;
}

export default function SettingsTab() {
  useStore();
  const c = st.cfg;
  return <>
    <Card title="Risk ağırlıkları" side={<Btn onClick={resetCfg}>Sıfırla</Btn>}>
      <Range label="Maruziyet (wE)" min={0} max={100} value={c.wE} onChange={v => setCfg({ wE: v })} />
      <Range label="Kırılganlık (wV)" min={0} max={100} value={c.wV} onChange={v => setCfg({ wV: v })} />
      <Range label="Topoloji (wT)" min={0} max={100} value={c.wT} onChange={v => setCfg({ wT: v })} />
      <Range label="Yer etkisi (±)" min={0} max={60} value={Math.round(c.alpha * 100)} show={c.alpha.toFixed(2)} onChange={v => setCfg({ alpha: v / 100 })} />
      <Range label="Drenaj (mm/sa)" min={5} max={50} value={c.dcap} onChange={v => setCfg({ dcap: v })} />
      <div className="row">
        <span style={{ width: 118, fontSize: 12.5 }}>Zemin Nemi (AMC)</span>
        <select aria-label="Zemin nemi" value={c.amc} onChange={e => setCfg({ amc: e.target.value })}>
          <option value="oto">Otomatik (son 24 saat yağış + toprak nemi)</option>
          <option value="I">AMC I (Kuru)</option>
          <option value="II">AMC II (Normal)</option>
          <option value="III">AMC III (Doygun)</option>
        </select>
      </div>
      <div className="formula-box">{FORMULA}</div>
    </Card>
    <Card title="CSV / GeoJSON içe aktar" side={<Btn onClick={() => download("Aiolus_TUIK_Sablon.csv", TEMPLATE)}>Şablon İndir</Btn>}>
      <DropZone accept=".csv,.txt,.tsv" onText={applyTuikCsv}>TÜİK CSV dosyasını sürükleyin veya seçin</DropZone>
      <Hint>Sütunlar: <code className="mono">il;ilce;mahalle;nufus;p65;p04;hane;sege;kronik;klimasiz;yesil;gecirimsiz;bina_eski</code>. Boş bırakılan sütunlar atlanır.</Hint>
      <DropZone accept=".geojson,.json" onText={applyCustomGeoJSON}>Özel GeoJSON sınır dosyası yükle (İlçe / Mahalle)</DropZone>
    </Card>
    <Card title="Tarayıcı önbelleği" side={<Btn onClick={clearCache}>Temizle</Btn>}><Hint>{st.cacheText}</Hint></Card>
  </>;
}
