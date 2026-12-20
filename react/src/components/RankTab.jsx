// "Sıralama" sekmesi: etkin kapsamdaki yerlerin tablosu, CSV ve kurumlar için toplu metin.
import { useState } from "react";
import * as E from "../engine/engine.js";
import { st, useStore, bump } from "../state/store.js";
import { activeEntities, evalOf, layerRisk, popAbove, ALARM } from "../core/evaluate.js";
import { layerMetric } from "../core/layers.js";
import { shortPop } from "../core/format.js";
import { bulkMessage } from "../core/messages.js";
import { selectEntity } from "../core/actions.js";
import { Btn, Card, Pill, Seg, download } from "./ui.jsx";

function compare(a, b) {
  if (st.rankSort === "pop") { const d = popAbove(b.ev, ALARM) - popAbove(a.ev, ALARM); if (d) return d; }
  return (b.m.missing ? -1 : b.m.v ?? -1) - (a.m.missing ? -1 : a.m.v ?? -1);
}

function exportCsv() {
  const head = "konum;seviye;nufus;nufus_tahmini;alan_km2;E;V_sel;V_sicak;TWI;sel_risk;sicak_risk;ruzgar_risk;don_risk;hava_kirliligi_risk;bilesik_risk;ana_neden";
  const rows = activeEntities().map(ent => {
    const ev = evalOf(ent), en = ev.entity, r = k => ev.missing || ev.R[k] == null ? "" : ev.R[k];
    return [ent.name, ent.level, en.pop, en.popEst ? "evet" : "hayir", ent.area, ev.E.toFixed(3), ev.vFlood.val.toFixed(3), ev.vHeat.val.toFixed(3), ev.topo.twi.toFixed(3),
      r("flood"), r("heat"), r("wind"), r("frost"), r("aq"), ev.missing ? "" : ev.composite, ev.reason].map(v => String(v).replace(/;/g, ",")).join(";");
  });
  download(`Aiolus_${st.scope}_risk.csv`, [head, ...rows].join("\n"));
}

export default function RankTab() {
  useStore();
  const [query, setQuery] = useState(""), [bulk, setBulk] = useState("");
  const q = E.normName(query);
  const rows = activeEntities().map(ent => ({ ent, m: layerMetric(ent), ev: evalOf(ent) })).sort(compare)
    .filter(x => !q || E.normName(x.ent.name).includes(q) || E.normName(x.ent.countryName || "").includes(q)).slice(0, 250);
  return <>
    <div className="row">
      <input type="text" placeholder="Tabloda ara…" aria-label="Sıralamada ara" value={query} onChange={e => setQuery(e.target.value)} />
      <Btn primary onClick={exportCsv}>CSV İndir</Btn>
    </div>
    <Seg label="Sıralama ölçütü" value={st.rankSort} onChange={k => { st.rankSort = k; bump(); }} options={[["score", "En yüksek puan"], ["pop", "Uyarı altındaki nüfus"]]} />
    <div className="rank-wrap">
      <table className="tbl">
        <thead><tr><th>#</th><th>Konum</th><th>Seviye</th><th className="r">Skor</th><th /></tr></thead>
        <tbody>
          {rows.map(({ ent, m, ev }, i) => {
            const mis = m.missing || m.v == null, r = mis ? null : layerRisk(ev);
            return <tr key={ent.id} className={ent.id === st.selected?.id ? "sel" : ""} tabIndex={0}
              onClick={() => selectEntity(ent, true)} onKeyDown={e => e.key === "Enter" && selectEntity(ent, true)}>
              <td className="mono">{i + 1}</td>
              <td><b>{ent.name}</b>{st.scope === "world" && ent.countryName && <small style={{ color: "var(--muted)", display: "block", fontSize: 10.5 }}>{ent.countryName}</small>}</td>
              <td><Pill r={r} style={{ fontSize: 10.5 }}>{mis ? "Veri yok" : E.riskClass(r).n}</Pill></td>
              <td className="r mono">{st.rankSort === "pop" ? shortPop(popAbove(ev, ALARM)) : m.txt}</td>
              <td style={{ width: 52 }}><div className="rbar"><i style={{ width: `${mis ? 0 : E.clamp(m.v / 100) * 100}%`, background: m.color }} /></div></td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
    <Card title="Kurum için toplu uyarı metni" side={<Btn onClick={() => setBulk(bulkMessage())}>Üret</Btn>}>
      <textarea readOnly value={bulk} aria-label="Toplu uyarı metni" placeholder="Yüksek riskli bölgeler için SMS / AFAD duyuru taslağı burada üretilir." />
    </Card>
  </>;
}
