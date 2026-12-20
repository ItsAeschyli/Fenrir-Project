// "Sıralama" sekmesi: etkin kapsamdaki yerlerin tablosu, CSV ve kurumlar için toplu metin.
import { useState } from "react";
import * as E from "../engine/engine.js";
import { L } from "../core/i18n.js";
import { st, useStore, bump } from "../state/store.js";
import { activeEntities, evalOf, layerRisk, popAbove, ALARM } from "../core/evaluate.js";
import { layerMetric } from "../core/layers.js";
import { shortPop } from "../core/format.js";
import { bulkMessage } from "../core/messages.js";
import { selectEntity } from "../core/actions.js";
import { showToast } from "../state/store.js";
import { Btn, Card, Hint, Pill, Seg, download } from "./ui.jsx";

async function copy(text) {
  try { await navigator.clipboard.writeText(text); showToast(L("Panoya kopyalandı.", "Copied to clipboard."), 2500); }
  catch { showToast(L("Kopyalanamadı; metni seçip Ctrl+C ile kopyalayın.", "Could not copy; select the text and press Ctrl+C."), 4000); }
}

function compare(a, b) {
  if (st.rankSort === "pop") { const d = popAbove(b.ev, ALARM) - popAbove(a.ev, ALARM); if (d) return d; }
  return (b.m.missing ? -1 : b.m.v ?? -1) - (a.m.missing ? -1 : a.m.v ?? -1);
}

// İlde puanın geldiği ilçe (yalnız puan katmanlarında)
const worstOf = ev => st.layer === "composite" ? ev.worst : ev.at && ev.at[st.layer];

function exportCsv() {
  const head = "konum;seviye;nufus;nufus_tahmini;alan_km2;E;V_sel;V_sicak;TWI;sel_risk;sicak_risk;ruzgar_risk;don_risk;hava_kirliligi_risk;yildirim_risk;en_yuksek_risk;ana_neden";
  const rows = activeEntities().map(ent => {
    const ev = evalOf(ent), en = ev.entity, r = k => ev.missing || ev.R[k] == null ? "" : ev.R[k];
    return [ent.name, ent.level, en.pop, en.popEst ? "evet" : "hayir", ent.area, ev.E.toFixed(3), ev.vFlood.val.toFixed(3), ev.vHeat.val.toFixed(3), ev.topo.twi.toFixed(3),
      r("flood"), r("heat"), r("wind"), r("frost"), r("aq"), r("hail"), ev.missing ? "" : ev.composite, ev.reason].map(v => String(v).replace(/;/g, ",")).join(";");
  });
  download(`Aiolus_${st.scope}_risk.csv`, [head, ...rows].join("\n"));
}

export default function RankTab() {
  useStore();
  const [max, setMax] = useState(80), [query, setQuery] = useState(""), [bulk, setBulk] = useState("");
  const q = E.normName(query);
  const found = activeEntities().map(ent => ({ ent, m: layerMetric(ent), ev: evalOf(ent) })).sort(compare).map((x, i) => Object.assign(x, { no: i + 1 }))
    .filter(x => !q || E.normName(x.ent.name).includes(q) || E.normName(x.ent.countryName || "").includes(q)), rows = found.slice(0, max);
  return <>
    <div className="row">
      <input type="text" placeholder={L("Tabloda ara…", "Search the table…")} aria-label={L("Sıralamada ara", "Search the ranking")} value={query} onChange={e => setQuery(e.target.value)} />
      <Btn primary onClick={exportCsv}>{L("CSV İndir", "Download CSV")}</Btn>
    </div>
    <Seg label={L("Sıralama ölçütü", "Sort by")} value={st.rankSort} onChange={k => { st.rankSort = k; bump(); }} options={[["score", L("En yüksek puan", "Highest score")], ["pop", L("Uyarı altındaki nüfus", "People under a warning")]]} />
    <div className="rank-wrap">
      <table className="tbl">
        <thead><tr><th>#</th><th>{L("Konum", "Place")}</th><th>{L("Seviye", "Level")}</th><th className="r">{L("Puan", "Score")}</th><th /></tr></thead>
        <tbody>
          {rows.map(({ ent, m, ev, no }) => {
            const mis = m.missing || m.v == null, r = mis ? null : layerRisk(ev);
            return <tr key={ent.id} className={ent.id === st.selected?.id ? "sel" : ""} tabIndex={0}
              onClick={() => selectEntity(ent, true)} onKeyDown={e => e.key === "Enter" && selectEntity(ent, true)}>
              <td className="mono">{no}</td>
              <td><b>{ent.name}</b>{ev.parts && !mis && r >= 20 && worstOf(ev) && <small style={{ color: "var(--muted)", display: "block", fontSize: 10.5 }}>{L("en riskli", "riskiest")}: {worstOf(ev).name}</small>}{st.scope === "world" && ent.countryName && <small style={{ color: "var(--muted)", display: "block", fontSize: 10.5 }}>{ent.countryName}</small>}</td>
              <td><Pill r={r} style={{ fontSize: 10.5 }}>{mis ? L("Veri yok", "No data") : E.riskClass(r).n}</Pill></td>
              <td className="r mono">{st.rankSort === "pop" ? shortPop(popAbove(ev, ALARM)) : m.txt}</td>
              <td style={{ width: 52 }}><div className="rbar"><i style={{ width: `${mis ? 0 : E.clamp(m.v / 100) * 100}%`, background: m.color }} /></div></td>
            </tr>;
          })}
        </tbody>
      </table>
      {found.length > max && <Btn className="more" onClick={() => setMax(max + 200)}>{L("Daha fazla göster", "Show more")} ({found.length - max})</Btn>}
    </div>
    <Card title={L("Kurum için toplu uyarı metni", "Bulk warning text for agencies")} side={<span className="row" style={{ gap: 6 }}>
      {bulk && <Btn onClick={() => copy(bulk)}>{L("Kopyala", "Copy")}</Btn>}<Btn onClick={() => setBulk(bulkMessage())}>{L("Üret", "Generate")}</Btn></span>}>
      <Hint>{L("Belediye veya valilik gibi kurumlar için: listede puanı 40 ve üzeri olan yerleri tek metinde toplar. Hiçbir yere gönderilmez; kopyalayıp kendiniz paylaşırsınız.", "For agencies such as municipalities: gathers the listed places that score 40 or above into one text. Nothing is sent; you copy and share it yourself.")}</Hint>
      <textarea readOnly value={bulk} aria-label={L("Toplu uyarı metni", "Bulk warning text")} placeholder={L("“Üret”e basınca duyuru taslağı burada çıkar.", "Press “Generate” to get a draft announcement here.")} />
    </Card>
  </>;
}
