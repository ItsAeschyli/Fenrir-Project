// "Doğrulama" sekmesi: modelin gerçek olaylardaki sonucu ve verilerin kaynağı.
import * as E from "../engine/engine.js";
import { L, pct } from "../core/i18n.js";
import { st, useStore } from "../state/store.js";
import { EVENTS } from "../core/places.js";
import { ALARM } from "../core/evaluate.js";
import { runProof } from "../core/actions.js";
import { fmt, fmt1, trDate } from "../core/format.js";
import { Btn, Card, Hint } from "./ui.jsx";

const HZ = { flood: L("Sel", "Flood"), heat: L("Sıcak", "Heat"), wind: L("Fırtına", "Wind") };
const tally = list => {
  const hits = list.flatMap(e => e.hits);
  return { ev: list.filter(e => e.caught).length, n: list.length, h: hits.filter(x => x.r >= ALARM).length, m: hits.length };
};

function Result({ evs, yr, sen }) {
  // "sinav" olayları model ayarlandıktan sonra eklendi; ayar yapılırken hiç görülmedi
  const seen = evs.filter(e => !e.ev.sinav), fresh = evs.filter(e => e.ev.sinav), big = evs.filter(e => e.n > 500);
  const floods = evs.filter(e => e.ev.tur === "flood").length, ts = tally(seen), tf = tally(fresh), perYear = k => `${fmt1(365 * yr.cnt[k] / yr.cnt.days)} ${L("gün", "days")}`;
  return <>
    <div className="big-stat">
      {tf.n > 0 && <div><b>{tf.ev} / {tf.n}</b><span>{L("modelin ayarlanırken görmediği selde uyarı çıkıyor", "floods the model never saw while being tuned get a warning")} ({tf.h} / {tf.m} {L("ilçe", "districts")})</span></div>}
      <div><b>{ts.ev} / {ts.n}</b><span>{L("model ayarlanırken bakılan olayda uyarı çıkıyor", "events used while tuning get a warning")} ({ts.h} / {ts.m} {L("ilçe", "districts")})</span></div>
      {big.length > 0 && <div><b>{pct(fmt1(100 * big.reduce((s, e) => s + e.auc, 0) / big.length))}</b><span>{L("olasılıkla etkilenen ilçe, rastgele bir ilçeden yüksek puan alıyor (yazı tura %50)", "chance that an affected district scores higher than a random one (coin toss: 50%)")}</span></div>}
      {yr && <div><b>{perYear("flood")}</b><span>{L(`sıradan bir ilçede yılda sel uyarısı çıkan gün (${yr.n} ilçe, ${fmt(yr.cnt.days)} gün)`, `with a flood warning per year in an ordinary district (${yr.n} districts, ${fmt(yr.cnt.days)} days)`)}</span></div>}
    </div>
    <Card title={L("Olay olay sonuç", "Results by event")}>
      <table className="vt">
        <thead><tr><th>{L("Olay ve etkilenen ilçeler", "Event and affected districts")}</th><th className="r">{L("Uyarı", "Warned")}</th><th className="r" title={L("Etkilenenler listesinde olmayıp yine de uyarı çıkan ilçelerin oranı", "Share of districts not on the affected list that still got a warning")}>{L("Diğer ilçeler", "Other districts")}</th></tr></thead>
        <tbody>{[...fresh, ...seen].map(e => <tr key={e.ev.id}>
          <td>
            <b>{e.ev.ad}</b>{e.ev.sinav && <span className="hint"> <b>{L("ilk kez görülen", "never seen before")}</b></span>} <span className="hint">{HZ[e.ev.tur]}, {trDate(e.ev.gun)}</span><br />
            {e.hits.map((h, i) => <span key={h.ad}>{i > 0 && " · "}{h.ad} <b>{E.shown(h.r)}</b></span>)}
          </td>
          <td className="r">{e.caught}/{e.hits.length}</td>
          <td className="r">{pct(Math.round(100 * e.alarmShare))}</td>
        </tr>)}</tbody>
      </table>
    </Card>
    {yr && <Card title={L("Boşuna alarm veriyor mu?", "Does it raise false alarms?")}>
      <table className="vt">
        <thead><tr><th>{L("İlçe başına yılda", "Per district per year")}</th><th className="r">40+</th><th className="r">60+</th></tr></thead>
        <tbody>{[[L("Sel", "Flood"), "flood"], [L("Don", "Frost"), "frost"], [L("Fırtına", "Wind"), "wind"]].map(([n, k]) => <tr key={k}><td>{n}</td><td className="r">{perYear(k)}</td><td className="r">{perYear(k + "60")}</td></tr>)}</tbody>
      </table>
    </Card>}
    <Card title={L("Bu sonuç neyi kanıtlamaz?", "What does this not prove?")}>
      <ul className="why">
        <li>{L(`Olay sayısı az (${floods} sel). Oranlar kesin başarı yüzdesi değildir.`, `There are few events (${floods} floods). The rates are not a definitive success percentage.`)}</li>
        <li>{L(`Uyarı sayılan puan ${ALARM}'tır. Modelin 25 km'lik yakın çevre payı ilk ${ts.n} olaya bakılarak seçildi.`, `A score of ${ALARM} counts as a warning. The model's 25 km neighbourhood share was chosen by looking at the first ${ts.n} events.`)} {tf.n > 0 ? L(`Bu yüzden asıl sınav, sonradan eklenen ${tf.n} seldir.`, `So the real test is the ${tf.n} floods added later.`) : L("Bu yüzden sonuç iyimser olabilir.", "So the result may be optimistic.")}</li>
        <li>{L("“Diğer ilçeler” sütunu, etkilenenler listesinde olmadığı hâlde uyarı çıkan ilçelerin oranıdır. Çoğu selde yalnız olayın bölgesi incelendiği için bu oran yüksektir.", "“Other districts” is the share of districts that got a warning without being on the affected list. It is high because most floods were checked only within the event's own region.")}</li>
        {evs.length < EVENTS.length && <li>{L(`Modelin hiç görmediği ${EVENTS.length - evs.length} selin arşivi henüz eklenmedi; model onlarla sınanmadı.`, `The archive of ${EVENTS.length - evs.length} floods the model never saw has not been added yet; it was not tested on them.`)}</li>}
        {!yr && <li>{L("Sıradan bir yılda kaç kez boşuna alarm verdiği henüz ölçülmedi.", "How often it raises false alarms in an ordinary year has not been measured yet.")}</li>}
        <li>{L("Geçmiş olaylarda 48 saate bakılır: kayıt olaydan bir gün önce öğlen başlar. Canlı ekran ve yıllık sayım 24 saate bakar.", "Past events look 48 hours ahead: the record starts at noon on the day before. The live view and the yearly count look 24 hours ahead.")}</li>
        <li>{L("Arşiv, o günlerin kısa vadeli tahmin çıktısıdır. 24 saat önceki gerçek tahmin biraz daha zayıf olabilir.", "The archive holds short-range forecasts of those days. A real forecast 24 hours ahead may be somewhat weaker.")}</li>
        <li>{L("Sıralama başarısının büyük bölümü yağış tahmininden gelir. Aiolus'un katkısı: yere göre eşik, kişiye göre puan ve ne yapılacağı.", "Most of the ranking skill comes from the rain forecast. What Aiolus adds: local thresholds, a personal score and what to do.")}</li>
        {sen && <li>{L(`Ağırlıklar ekip varsayımıdır. Her biri yarıya indirilip 1,5 katına çıkarıldığında ilçe sıralaması neredeyse aynı kalıyor (en kötü sıra uyumu ${sen.rho.toFixed(3).replace(".", ",")}; 1 = aynı). En riskli 50 ilçenin en az ${Math.round(50 * sen.top)} tanesi değişmiyor.`,
          `The weights are the team's assumption. When each is halved or raised by 50%, the district ranking stays almost the same (worst rank agreement ${sen.rho.toFixed(3)}; 1 = identical). At least ${Math.round(50 * sen.top)} of the 50 riskiest districts stay the same.`)}</li>}
      </ul>
    </Card>
  </>;
}

export default function ProofTab() {
  useStore();
  const { running, status, result } = st.proof;
  return <>
    <Card title={L("Model gerçekten işe yarıyor mu?", "Does the model really work?")}>
      <Hint>{L("Kaynağı belli geçmiş olayların tahmin arşivi, haritadaki modelin aynısından geçirilir. Sonuç bu cihazda, şimdi hesaplanır.", "Archived forecasts of documented past events go through the same model as the map. The result is calculated now, on this device.")}</Hint>
      <Btn size="" primary disabled={running} onClick={runProof}>{L("Modeli şimdi sına", "Test the model now")}</Btn>
      <p className="hint" aria-live="polite">{status}</p>
    </Card>
    {result && <Result {...result} />}
    <Card title={L("Veriler nereden geliyor?", "Where does the data come from?")}>
      <Hint>{st.srcStatus}</Hint>
      <Hint><b>{L("Tahmin (model):", "Forecast (model):")}</b> {L("Open-Meteo saatlik yağış, sıcaklık, rüzgâr ve toprak nemi. Türkiye 8 saatte bir, dünya günde bir yenilenir. Hava kirliliği Copernicus CAMS modelinden (Open-Meteo üzerinden).", "Hourly rain, temperature, wind and soil moisture from Open-Meteo. Türkiye is refreshed every 8 hours, the world once a day. Air pollution comes from the Copernicus CAMS model (via Open-Meteo).")}</Hint>
      <Hint><b>{L("Ölçüm:", "Measurement:")}</b> {L("Türkiye'de seçili konum için MGM istasyonu. Adres resmî bir açık API değildir; yanıt vermezse yalnızca tahmin gösterilir.", "The MGM station for the selected place in Türkiye. It is not an official open API; if it does not respond, only the forecast is shown.")}</Hint>
      <Hint><b>{L("Nüfus:", "Population:")}</b> {L("TÜİK ADNKS 2025 (il, ilçe, eşleşen mahalleler). 65+ ve hane oranları il düzeyindedir. 0–4 yaş ve SEGE sütunları resmî tabloyla henüz denetlenmedi.", "TÜİK ADNKS 2025 (provinces, districts, matched neighbourhoods). Age 65+ and household figures are at province level. The 0–4 age and SEGE columns have not been checked against the official tables yet.")}</Hint>
      <Hint><b>{L("Dünya:", "World:")}</b> {L("Sınırlar Natural Earth. Bölge nüfuslarının çoğu ile eğim, kıyı ve havza değerleri yaklaşıktır; tahmini nüfuslar toplamlara katılmaz.", "Boundaries from Natural Earth. Most region populations and the slope, coast and basin values are approximate; estimated populations are left out of totals.")}</Hint>
      <Hint><b>{L("İklim normalleri:", "Climate normals:")}</b> {L("MGM'nin il il uzun yıllar sıcaklık ortalaması, en yüksek günlük yağış ve rüzgâr kayıtları.", "MGM's long-term temperature averages, record daily rain and wind for each province.")}</Hint>
      <Hint><b>{L("Havza:", "Basin:")}</b> {L("AWS rakım verisinden, her ilçeye su gönderen alan hesaplandı (en çok 1.500 km²).", "The area draining into each district was calculated from AWS elevation data (up to 1,500 km²).")}</Hint>
      <Hint><b>{L("Risk puanı:", "Risk score:")}</b> {L("Aiolus'un kendi modelidir, resmî bir uyarı değildir. Puan basamakları MGM, AEMET, DWD, NOAA, EPA ve Dünya Sağlık Örgütü sınıflarına oturur. Ağırlıklar ve kişisel çarpanlar ekip varsayımıdır.", "Aiolus's own model, not an official warning. The score steps follow MGM, AEMET, DWD, NOAA, EPA and World Health Organization classes. The weights and personal multipliers are the team's assumptions.")}</Hint>
      <Hint><b>{L("Harita:", "Map:")}</b> {L("OpenStreetMap, OpenTopoMap, Esri; rakım AWS Terrain Tiles; arama Nominatim.", "OpenStreetMap, OpenTopoMap, Esri; elevation AWS Terrain Tiles; search Nominatim.")}</Hint>
    </Card>
  </>;
}
