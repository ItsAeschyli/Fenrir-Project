// "Harita" sekmesi: açılış özeti, tehlike düğmeleri, zaman, olay tekrarı, yer seçimi, katmanlar.
import { useEffect, useState } from "react";
import * as E from "../engine/engine.js";
import { st, useStore, changed } from "../state/store.js";
import { COUNTRIES, EVENTS, REPLAY, GLOBAL_WORLD_ENTITIES, REGIONS_BY_COUNTRY, DISTRICTS_BY_REGION } from "../core/places.js";
import { TR_DISTRICTS, ALARM, evalOf, activeEntities, layerRisk, popAbove } from "../core/evaluate.js";
import { LAYERS, HAZ_LAYERS, hazardName, hourLabel, layerMetric } from "../core/layers.js";
import { fmt, fmt1, shortPop, trDate } from "../core/format.js";
import {
  setLayer, setHour, setOpt, locateMe, selectEntity, enterReplay, exitReplay, selectCountry, showWholeCountry, showWholeProvince, openProvince, openDistrict
} from "../core/actions.js";
import { Btn, LinkBtn, Card, Hint, Pill, Seg } from "./ui.jsx";

// Özetin ve tehlike düğmelerinin dayandığı liste: Türkiye'de ilçeler, dünyada bölgeler
function useOverview() {
  const isTr = st.scope !== "world" && (!st.activeCountry || st.activeCountry.iso2 === "TR");
  const list = (isTr ? TR_DISTRICTS() : activeEntities()).map(d => ({ d, ev: evalOf(d) })).filter(x => !x.ev.missing);
  return { isTr, unit: isTr ? "ilçe" : "bölge", list, val: (x, k) => k === "composite" ? x.ev.composite : x.ev.R[k] };
}

function Insight({ isTr, unit, list, val }) {
  if (!list.length) {
    return <div className="insight" aria-live="polite"><p>{REPLAY ? "Olay tekrarı yalnızca Türkiye'yi kapsar." : "Bu görünüm için tahmin henüz yok. Veri gelince özet burada çıkar."}</p></div>;
  }
  const k = HAZ_LAYERS.includes(st.layer) ? st.layer : "composite", score = x => val(x, k) ?? -1;
  const top = list.reduce((a, b) => score(b) > score(a) ? b : a), r = Math.max(0, score(top));
  const over = list.filter(x => score(x) >= ALARM), pop = over.reduce((s, x) => s + (x.ev.entity.popEst ? 0 : x.ev.entity.pop || 0), 0);
  const when = st.hourIdx < 0 ? (REPLAY ? `${trDate(REPLAY.ev.gun)} olayında` : "Önümüzdeki 48 saatte") : `${hourLabel()} için`;
  const about = k === "composite" ? "" : `${k === "aq" ? "hava kirliliği" : hazardName(k).toLocaleLowerCase("tr")} açısından `;
  const whose = isTr ? "Türkiye'nin en riskli yeri" : st.scope === "world" ? "dünyanın en riskli yeri" : `en riskli yer (${st.activeCountry.name})`;
  const parent = top.d.provName || top.d.countryName;
  return (
    <div className="insight" aria-live="polite">
      <div className="ins-kick">{when} {about}{whose}</div>
      <div className="ins-top">{top.d.name}{parent ? `, ${parent}` : ""} <Pill r={r}>{Math.round(r)} · {E.riskClass(r).n}</Pill></div>
      <p>{k === "composite" ? top.ev.reason : E.describeHazard(top.ev, k)}</p>
      <Hint>{over.length
        ? `${fmt(over.length)} ${unit}de${isTr ? ` (${new Set(over.map(x => x.d.provKey)).size} il, ${shortPop(pop)} kişi)` : ""} puan uyarı eşiğini (${ALARM}) geçiyor.`
        : `Hiçbir ${unit}de puan uyarı eşiğini (${ALARM}) geçmiyor.`}</Hint>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <Btn primary onClick={locateMe}>Benim yerim</Btn>
        <Btn onClick={() => selectEntity(top.d, true)}>Bu yeri göster</Btn>
      </div>
    </div>
  );
}

const HazardChips = ({ unit, list, val }) => (
  <div className="hz-chips" role="group" aria-label="Haritada gösterilen tehlike">
    {HAZ_LAYERS.map(k => {
      const n = list.filter(x => val(x, k) >= ALARM).length, any = list.some(x => val(x, k) != null);
      return <button type="button" key={k} aria-pressed={st.layer === k} onClick={() => setLayer(k)}>
        {k === "composite" ? "Hepsi" : k === "aq" ? "Hava kirliliği" : hazardName(k)}
        <small>{!any ? "veri yok" : n ? `${fmt(n)} ${unit}de uyarı` : "uyarı yok"}</small>
      </button>;
    })}
  </div>
);

function Timeline() {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setHour((st.hourIdx + 1) % 48), 650);
    return () => clearInterval(t);
  }, [playing]);
  return (
    <Card title="Zaman" side={<span className="mono">{hourLabel()}</span>}>
      <div className="row">
        <Btn aria-label={playing ? "Durdur" : "Zaman çizelgesini oynat"} onClick={() => { if (!playing && st.hourIdx < 0) setHour(0); setPlaying(!playing); }}>{playing ? "❚❚" : "▶"}</Btn>
        <input type="range" min="-1" max="47" value={st.hourIdx} aria-label="Tahmin saati" aria-valuetext={hourLabel()} onChange={e => setHour(+e.target.value)} />
      </div>
    </Card>
  );
}

function ReplayResult() {
  const { ev, rows } = REPLAY;
  const hits = rows.filter(x => x.hit), rest = rows.filter(x => !x.hit);
  return <>
    <div className="ev-res">
      {hits.map(h => [
        <LinkBtn key={h.d.id} style={{ textAlign: "left" }} onClick={() => selectEntity(h.d, true)}>{h.d.name}, {h.d.provName}</LinkBtn>,
        <Pill key={h.d.id + "p"} r={h.r}>{Math.round(h.r)}</Pill>,
        <small key={h.d.id + "s"}>{rows.indexOf(h) + 1}. sıra</small>
      ])}
    </div>
    <p className="hint" style={{ marginTop: 8 }}>Etkilenen {hits.length} ilçeden {hits.filter(h => h.r >= ALARM).length} tanesi uyarı eşiğini ({ALARM}) aşıyor. Sıra {fmt(rows.length)} ilçe arasındadır. Diğer ilçelerin %{fmt1(100 * rest.filter(x => x.r >= ALARM).length / rest.length)} kadarında da uyarı var.</p>
    <Hint>{ev.not} Kaynak: {ev.kaynak.map((u, i) => <span key={u}>{i > 0 && ", "}<a href={u} target="_blank" rel="noopener">{new URL(u).hostname.replace("www.", "")}</a></span>)}</Hint>
  </>;
}
const ReplayCard = () => (
  <Card title="Geçmiş olayı tekrar oynat">
    <Hint>O günkü tahmin arşivi aynı modelden geçer. Model, olaydan önceki gün uyarır mıydı?</Hint>
    <select aria-label="Geçmiş olay seç" value={st.scenario} onChange={e => e.target.value === "live" ? exitReplay() : enterReplay(e.target.value)}>
      <option value="live">Olay seçin…</option>
      {EVENTS.filter(e => e.tekrar).map(e => <option key={e.id} value={e.id}>{e.ad} · {trDate(e.gun)}</option>)}
    </select>
    {REPLAY && <div><ReplayResult /></div>}
  </Card>
);

const byName = (a, b) => a.name.localeCompare(b.name, "tr");
const low = s => s.toLocaleLowerCase("tr");

function Step({ n, state, label, children, box }) {
  return <div className={`step-row${box ? " step-dist-box" : ""}${state ? " " + state : ""}`}>
    <div className="step-lbl"><span className="step-num">{n}</span><span>{label}</span></div>
    {children}
  </div>;
}

function DistrictGuide({ c, prov, dists, sel }) {
  if (!c) return <span>Önce listeden bir ülke ve il/eyalet seçin; ardından listeden veya haritadan ilçe seçin.</span>;
  if (!prov) return <span><b>{c.name}</b> seçili. Şimdi 2. adımdan bir <b>{low(c.regionLabel)}</b> seçin veya haritada çift tıklayın.</span>;
  if (st.distLoading || (!sel && st.distMsg)) return <span>{st.distMsg}</span>;
  if (!sel) return <span>Yukarıdaki <b>{dists.length} {low(c.distLabel)}</b> listesinden seçin veya haritada bir ilçeye tıklayın.</span>;
  const m = layerMetric(sel), r = m.missing ? null : layerRisk(evalOf(sel));
  return <>
    <div className="step-dist-pill"><span>📍 {sel.name}</span><Pill r={r} style={{ fontSize: 10.5 }}>{m.missing ? "Veri yok" : `${E.riskClass(r).n} · ${m.txt}`}</Pill></div>
    <div className="step-dist-actions">
      <Btn primary onClick={() => openDistrict(sel)}>Mahalleler →</Btn>
      <Btn onClick={showWholeProvince}>{prov.name} Geneli</Btn>
    </div>
  </>;
}

function PlacePicker() {
  const c = st.activeCountry, prov = st.activeProv, n = fmt(activeEntities().length);
  const regs = c ? (REGIONS_BY_COUNTRY.get(c.iso2) || []).slice().sort(byName) : [];
  const dists = c && prov ? (DISTRICTS_BY_REGION.get(`${c.iso2}|${prov.key}`) || []).slice().sort(byName) : [];
  const sel = prov && (st.selected?.level === "district" ? st.selected : st.scope === "district" ? st.activeDist : null);
  const others = COUNTRIES.filter(x => x.iso2 !== "TR").sort(byName);
  return (
    <details className="card-sec d-more">
      <summary>Listeden yer seç</summary>
      <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
        <div className="sec-lbl"><span>Ülke, il, ilçe</span><span className="badge">{n} {st.scope === "world" ? "Bölge" : st.scope === "country" ? c.regionLabel : st.scope === "province" ? c.distLabel : "Mahalle"}</span></div>
        <div className="crumb">
          <button type="button" onClick={() => selectCountry()}>Dünya</button>
          {c && st.scope !== "world" && <><span className="sep">›</span><button type="button" onClick={() => selectCountry(c.iso2)}>{c.name}</button></>}
          {prov && <><span className="sep">›</span><button type="button" onClick={showWholeProvince}>{prov.name}</button></>}
          {st.activeDist && <><span className="sep">›</span><span className="badge">{st.activeDist.name}</span></>}
        </div>
        <div className="step-selector">
          <Step n="1" label="Ülke" state={c ? "done" : "active"}>
            <select aria-label="1. Adım: Ülke seçimi" value={c ? c.iso2 : "__world__"} onChange={e => selectCountry(e.target.value)}>
              <option value="__world__">Tüm Dünya ({fmt(GLOBAL_WORLD_ENTITIES.length)} Bölge)</option>
              <option value="TR">Türkiye (81 İl)</option>
              {others.map(x => <option key={x.iso2} value={x.iso2}>{x.name}</option>)}
            </select>
          </Step>
          <Step n="2" label={c?.regionLabel || "İl / Eyalet"} state={prov ? "done" : c ? "active" : ""}>
            <select aria-label="2. Adım: İl veya eyalet seçimi" disabled={!c} value={prov ? prov.key : ""}
              onChange={e => e.target.value ? openProvince(regs.find(r => r.key === e.target.value)) : showWholeCountry()}>
              <option value="">{c ? `Tümü: ${c.name} (${regs.length} ${c.regionLabel})` : "Önce ülke seçin…"}</option>
              {regs.map(r => <option key={r.id} value={r.key}>{r.plaka != null ? `${String(r.plaka).padStart(2, "0")} · ` : ""}{r.name}</option>)}
            </select>
          </Step>
          <Step n="3" box label={`${c?.distLabel || "İlçe"} (Liste veya Harita)`} state={prov ? "active" : ""}>
            <select aria-label="3. Adım: İlçe seçimi" disabled={!dists.length} value={sel ? sel.key : ""}
              onChange={e => e.target.value ? selectEntity(dists.find(d => d.key === e.target.value), true) : showWholeProvince()}>
              <option value="">{!prov ? `Önce ${c ? low(c.regionLabel) : "il/eyalet"} seçin…` : st.distLoading ? `${prov.name} ilçeleri yükleniyor…` : dists.length ? `Tümü: ${prov.name} (${dists.length} ${c.distLabel})` : "İlçe verisi bulunamadı"}</option>
              {dists.map(d => <option key={d.id} value={d.key}>{d.name}</option>)}
            </select>
            <div className="step-dist-state"><DistrictGuide c={c} prov={prov} dists={dists} sel={sel} /></div>
          </Step>
        </div>
      </div>
    </details>
  );
}

const OPTS = [["borders", "Sınır çizgileri"], ["flow", "D8 su akış yönü"], ["wind", "Rüzgâr yön okları"], ["front", "Yağış cephesi"], ["labels", "İsim etiketleri"]];
const ExpertLayers = () => <>
  <Card title="Bütün katmanlar">
    <select aria-label="Harita katmanı" value={st.layer} onChange={e => setLayer(e.target.value)}>
      {LAYERS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
    </select>
    <div className="sec-lbl" style={{ marginTop: 4 }}><span>Harita Altlığı</span></div>
    <Seg label="Harita altlığı" value={st.baseType} onChange={k => { st.baseType = k; changed(); }}
      options={[["roadmap", "Yol"], ["terrain", "Arazi"], ["satellite", "Uydu"], ["hybrid", "Hibrit"]]} />
    <div className="row" style={{ marginTop: 4 }}>
      <span className="hint" style={{ minWidth: 68 }}>Opaklık</span>
      <input type="range" min="20" max="95" value={Math.round(st.opacity * 100)} aria-label="Katman opaklığı" onChange={e => { st.opacity = +e.target.value / 100; changed(); }} />
      <span className="mono hint" style={{ width: 36, textAlign: "right" }}>%{Math.round(st.opacity * 100)}</span>
    </div>
  </Card>
  <Card title="Harita Katmanları">
    <div className="chk-list">
      {OPTS.map(([k, n]) => <label className="chk-item" key={k}><input type="checkbox" checked={st.opts[k]} onChange={e => setOpt(k, e.target.checked)} /> {n}</label>)}
    </div>
  </Card>
</>;

function Kpis() {
  const list = activeEntities().map(ent => ({ ent, ev: evalOf(ent), m: layerMetric(ent) }));
  const highs = list.filter(x => { const r = layerRisk(x.ev); return r != null && r >= ALARM; });
  const pop = highs.reduce((s, x) => s + popAbove(x.ev, ALARM), 0);
  const top = list.filter(x => !x.m.missing && x.m.v != null).sort((a, b) => b.m.v - a.m.v)[0];
  return (
    <div className="kpi-row">
      <div className="kpi-box"><b>{pop >= 1e6 ? fmt1(pop / 1e6) + "M" : fmt(pop)}</b><span title="Seçili katmanda puanı 40 ve üzeri olan ilçelerin nüfusu. Nüfusu tahmini olan bölgeler sayılmaz.">Uyarı altındaki nüfus</span></div>
      <div className="kpi-box"><b>{fmt(highs.length)} / {fmt(list.length)}</b><span>Puanı 40+ bölge</span></div>
      <div className="kpi-box"><b>{!top ? "Veri yok" : top.m.v > 0 ? `${top.ent.name} · ${top.m.txt}` : "Öne çıkan bölge yok"}</b><span>En yüksek puan</span></div>
    </div>
  );
}

export default function MapTab() {
  useStore();
  const o = useOverview();
  return <>
    <Insight {...o} />
    <HazardChips {...o} />
    <Timeline />
    <ReplayCard />
    <PlacePicker />
    {st.expert && <ExpertLayers />}
    <Kpis />
  </>;
}
