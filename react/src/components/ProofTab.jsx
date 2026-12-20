// "Doğrulama" sekmesi: modelin gerçek olaylardaki sonucu ve verilerin kaynağı.
import { st, useStore } from "../state/store.js";
import { EVENTS } from "../core/places.js";
import { ALARM } from "../core/evaluate.js";
import { runProof } from "../core/actions.js";
import { fmt, fmt1, trDate } from "../core/format.js";
import { Btn, Card, Hint } from "./ui.jsx";

const HZ = { flood: "Sel", heat: "Sıcak", wind: "Fırtına" };
const tally = list => {
  const hits = list.flatMap(e => e.hits);
  return { ev: list.filter(e => e.caught).length, n: list.length, h: hits.filter(x => x.r >= ALARM).length, m: hits.length };
};

function Result({ evs, yr, sen }) {
  // "sinav" olayları model ayarlandıktan sonra eklendi; ayar yapılırken hiç görülmedi
  const seen = evs.filter(e => !e.ev.sinav), fresh = evs.filter(e => e.ev.sinav), big = evs.filter(e => e.n > 500);
  const ts = tally(seen), tf = tally(fresh), perYear = k => `${fmt1(365 * yr.cnt[k] / yr.cnt.days)} gün`;
  return <>
    <div className="big-stat">
      {tf.n > 0 && <div><b>{tf.ev} / {tf.n}</b><span>modelin ayarlanırken görmediği selde uyarı çıkıyor ({tf.h} / {tf.m} ilçe)</span></div>}
      <div><b>{ts.ev} / {ts.n}</b><span>model ayarlanırken bakılan olayda uyarı çıkıyor ({ts.h} / {ts.m} ilçe)</span></div>
      {big.length > 0 && <div><b>%{fmt1(100 * big.reduce((s, e) => s + e.auc, 0) / big.length)}</b><span>olasılıkla etkilenen ilçe, rastgele bir ilçeden yüksek puan alıyor (yazı tura %50)</span></div>}
      {yr && <div><b>{perYear("flood")}</b><span>sıradan bir ilçede yılda sel uyarısı çıkan gün ({yr.n} ilçe, {fmt(yr.cnt.days)} gün)</span></div>}
    </div>
    <Card title="Olay olay sonuç">
      <table className="vt">
        <thead><tr><th>Olay ve etkilenen ilçeler</th><th className="r">Uyarı</th></tr></thead>
        <tbody>{[...fresh, ...seen].map(e => <tr key={e.ev.id}>
          <td>
            <b>{e.ev.ad}</b>{e.ev.sinav && <span className="hint"> <b>ilk kez görülen</b></span>} <span className="hint">{HZ[e.ev.tur]}, {trDate(e.ev.gun)}</span><br />
            {e.hits.map((h, i) => <span key={h.ad}>{i > 0 && " · "}{h.ad} <b>{Math.round(h.r)}</b></span>)}
          </td>
          <td className="r">{e.caught}/{e.hits.length}</td>
        </tr>)}</tbody>
      </table>
    </Card>
    {yr && <Card title="Boşuna alarm veriyor mu?">
      <table className="vt">
        <thead><tr><th>İlçe başına yılda</th><th className="r">40+</th><th className="r">60+</th></tr></thead>
        <tbody>{[["Sel", "flood"], ["Don", "frost"], ["Fırtına", "wind"]].map(([n, k]) => <tr key={k}><td>{n}</td><td className="r">{perYear(k)}</td><td className="r">{perYear(k + "60")}</td></tr>)}</tbody>
      </table>
    </Card>}
    <Card title="Bu sonuç neyi kanıtlamaz?">
      <ul className="why">
        <li>Olay sayısı az ({evs.filter(e => e.ev.tur === "flood").length} sel). Oranlar kesin başarı yüzdesi değildir.</li>
        <li>Uyarı sayılan puan {ALARM}'tır. Modelin 25 km'lik yakın çevre payı ilk {ts.n} olaya bakılarak seçildi. {tf.n > 0 ? `Bu yüzden asıl sınav, sonradan eklenen ${tf.n} seldir.` : "Bu yüzden sonuç iyimser olabilir."}</li>
        {evs.length < EVENTS.length && <li>Modelin hiç görmediği {EVENTS.length - evs.length} selin arşivi henüz eklenmedi; model onlarla sınanmadı.</li>}
        {!yr && <li>Sıradan bir yılda kaç kez boşuna alarm verdiği henüz ölçülmedi.</li>}
        <li>Arşiv, o günlerin kısa vadeli tahmin çıktısıdır. 24 saat önceki gerçek tahmin biraz daha zayıf olabilir.</li>
        <li>Sıralama başarısının büyük bölümü yağış tahmininden gelir. Aiolus'un katkısı: yere göre eşik, kişiye göre puan ve ne yapılacağı.</li>
        {sen && <li>Ağırlıklar ekip varsayımıdır. Her biri yarıya indirilip 1,5 katına çıkarıldığında ilçe sıralaması neredeyse aynı kalıyor (en kötü sıra uyumu {sen.rho.toFixed(2).replace(".", ",")}; 1 = aynı). En riskli 50 ilçenin en az {Math.round(50 * sen.top)} tanesi değişmiyor.</li>}
      </ul>
    </Card>
  </>;
}

export default function ProofTab() {
  useStore();
  const { running, status, result } = st.proof;
  return <>
    <Card title="Model gerçekten işe yarıyor mu?">
      <Hint>Kaynağı belli geçmiş olayların tahmin arşivi, haritadaki modelin aynısından geçirilir. Sonuç bu bilgisayarda, şimdi hesaplanır.</Hint>
      <Btn size="" primary disabled={running} onClick={runProof}>Modeli şimdi sına</Btn>
      <p className="hint" aria-live="polite">{status}</p>
    </Card>
    {result && <Result {...result} />}
    <Card title="Veriler nereden geliyor?">
      <Hint>{st.srcStatus}</Hint>
      <Hint><b>Tahmin (model):</b> Open-Meteo saatlik yağış, sıcaklık, rüzgâr ve toprak nemi. Türkiye 8 saatte bir, dünya günde bir yenilenir. Hava kirliliği Copernicus CAMS modelinden (Open-Meteo üzerinden).</Hint>
      <Hint><b>Ölçüm:</b> Türkiye'de seçili konum için MGM istasyonu. Adres resmî bir açık API değildir; yanıt vermezse yalnızca tahmin gösterilir.</Hint>
      <Hint><b>Nüfus:</b> TÜİK ADNKS 2025 (il, ilçe, eşleşen mahalleler). 65+ ve hane oranları il düzeyindedir. 0–4 yaş ve SEGE sütunları resmî tabloyla henüz denetlenmedi.</Hint>
      <Hint><b>Dünya:</b> Sınırlar Natural Earth. Bölge nüfuslarının bir kısmı ile eğim, kıyı ve havza değerleri yaklaşıktır.</Hint>
      <Hint><b>İklim normalleri:</b> MGM'nin il il uzun yıllar sıcaklık ortalaması, en yüksek günlük yağış ve rüzgâr kayıtları.</Hint>
      <Hint><b>Havza:</b> AWS rakım verisinden, her ilçeye su gönderen alan hesaplandı (en çok 1.500 km²).</Hint>
      <Hint><b>Risk puanı:</b> Aiolus'un kendi modelidir, resmî bir uyarı değildir. Puan basamakları MGM, NOAA, EPA ve Dünya Sağlık Örgütü sınıflarına oturur. Ağırlıklar ve kişisel çarpanlar ekip varsayımıdır.</Hint>
      <Hint><b>Harita:</b> OpenStreetMap, OpenTopoMap, Esri; rakım AWS Terrain Tiles; arama Nominatim.</Hint>
    </Card>
  </>;
}
