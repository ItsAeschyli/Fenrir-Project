// "Ayarlar" sekmesi (uzman görünümü): model ağırlıkları, kendi verisini yükleme, önbellek.
import { useState } from "react";
import { st, useStore } from "../state/store.js";
import { L, fmt2 } from "../core/i18n.js";
import { setCfg, resetCfg, clearCache } from "../core/actions.js";
import { applyTuikCsv, applyCustomGeoJSON } from "../core/importData.js";
import { Btn, Card, Hint, Range, download } from "./ui.jsx";

const FORMULA = L(`R = 100 · H · (1 + a·(2·Y − 1))        a = yer etkisi
Y = (wE·E + wV·V + wT·T) / Σw
H: 0,2 / 0,4 / 0,6 / 0,8 = resmî sınıf sınırları
   yağış  21 / 51 / 76 / 101 mm (MGM, 12 saat)
   hamle  50 / 70 / 90 / 130 km/sa (DWD, AEMET)
   PM2.5  15 / 35 / 55 / 125 µg/m³ (DSÖ, EPA)
   sıcak  32°C → 0,3 · 41°C → 0,6 (NOAA)
   don    ayın normalinden sapma (MGM normalleri)
E = yoğunluk ve nüfus · V = yaş, hane, SEGE, yapı
T = havza eğimi ve büyüklüğü (selde)`, `R = 100 · H · (1 + a·(2·Y − 1))        a = place effect
Y = (wE·E + wV·V + wT·T) / Σw
H: 0.2 / 0.4 / 0.6 / 0.8 = official class limits
   rain   21 / 51 / 76 / 101 mm (MGM, 12 hours)
   gust   50 / 70 / 90 / 130 km/h (DWD, AEMET)
   PM2.5  15 / 35 / 55 / 125 µg/m³ (WHO, EPA)
   heat   32°C → 0.3 · 41°C → 0.6 (NOAA)
   frost  departure from the monthly normal (MGM normals)
E = density and population · V = age, household, SEGE, buildings
T = basin slope and size (for floods)`);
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
    <Card title={L("Risk ağırlıkları", "Risk weights")} side={<Btn onClick={resetCfg}>{L("Sıfırla", "Reset")}</Btn>}>
      <Range label={L("Maruziyet (wE)", "Exposure (wE)")} min={0} max={100} value={c.wE} onChange={v => setCfg({ wE: v })} />
      <Range label={L("Kırılganlık (wV)", "Vulnerability (wV)")} min={0} max={100} value={c.wV} onChange={v => setCfg({ wV: v })} />
      <Range label={L("Topoloji (wT)", "Terrain (wT)")} min={0} max={100} value={c.wT} onChange={v => setCfg({ wT: v })} />
      <Range label={L("Yer etkisi (±)", "Place effect (±)")} min={0} max={60} value={Math.round(c.alpha * 100)} show={fmt2(c.alpha)} onChange={v => setCfg({ alpha: v / 100 })} />
      <Range label={L("Drenaj (mm/sa)", "Drainage (mm/h)")} min={5} max={50} value={c.dcap} onChange={v => setCfg({ dcap: v })} />
      <div className="row">
        <span style={{ width: 118, fontSize: 12.5 }}>{L("Zemin Nemi (AMC)", "Soil moisture (AMC)")}</span>
        <select aria-label={L("Zemin nemi", "Soil moisture")} value={c.amc} onChange={e => setCfg({ amc: e.target.value })}>
          <option value="oto">{L("Otomatik (son 24 saat yağış + toprak nemi)", "Automatic (last 24 h rain + soil moisture)")}</option>
          <option value="I">{L("AMC I (Kuru)", "AMC I (Dry)")}</option>
          <option value="II">{L("AMC II (Normal)", "AMC II (Normal)")}</option>
          <option value="III">{L("AMC III (Doygun)", "AMC III (Saturated)")}</option>
        </select>
      </div>
      <div className="formula-box">{FORMULA}</div>
    </Card>
    <Card title={L("CSV / GeoJSON içe aktar", "Import CSV / GeoJSON")} side={<Btn onClick={() => download("Aiolus_TUIK_Sablon.csv", TEMPLATE)}>{L("Şablon İndir", "Download template")}</Btn>}>
      <DropZone accept=".csv,.txt,.tsv" onText={applyTuikCsv}>{L("CSV dosyasını sürükleyin veya seçin", "Drop or choose a CSV file")}</DropZone>
      <Hint>{L("Sütunlar", "Columns")}: <code className="mono">il;ilce;mahalle;nufus;p65;p04;hane;sege;kronik;klimasiz;yesil;gecirimsiz;bina_eski</code>. {L("Boş bırakılan sütunlar atlanır.", "Empty columns are skipped.")}</Hint>
      <DropZone accept=".geojson,.json" onText={applyCustomGeoJSON}>{L("Özel GeoJSON sınır dosyası yükle (İlçe / Mahalle)", "Upload custom GeoJSON boundaries (district / neighbourhood)")}</DropZone>
    </Card>
    <Card title={L("Tarayıcı önbelleği", "Browser cache")} side={<Btn onClick={clearCache}>{L("Temizle", "Clear")}</Btn>}><Hint>{st.cacheText}</Hint></Card>
  </>;
}
