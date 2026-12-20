// "Harita" sekmesi: açılış özeti, tehlike düğmeleri, zaman, olay tekrarı, yer seçimi, katmanlar.
import { useEffect, useMemo, useState } from "react";
import * as E from "../engine/engine.js";
import { EN, L, low, kind, kinds, byName } from "../core/i18n.js";
import { st, useStore, changed } from "../state/store.js";
import { COUNTRIES, EVENTS, REPLAY, WORLD_READY, GLOBAL_WORLD_ENTITIES, REGIONS_BY_COUNTRY, DISTRICTS_BY_REGION, MAHALLE_BY_DIST } from "../core/places.js";
import { TR_DISTRICTS, ALARM, evalOf, evalVersion, activeEntities, layerRisk, popAbove } from "../core/evaluate.js";
import { LAYERS, HAZ_LAYERS, hazardName, hourLabel, layerMetric } from "../core/layers.js";
import { fmt, fmt1, shortPop, trDate } from "../core/format.js";
import {
  setLayer, setHour, setOpt, locateMe, selectEntity, enterReplay, exitReplay, selectCountry, showWholeCountry, showWholeProvince, openProvince, openDistrict, ensureWorld, goHome
} from "../core/actions.js";
import { Btn, Icon, LinkBtn, Card, Hint, Pill, Seg } from "./ui.jsx";

// Özetin ve tehlike düğmelerinin dayandığı liste: Türkiye'de ilçeler, dünyada bölgeler
function useOverview() {
  const isTr = st.scope !== "world" && (!st.activeCountry || st.activeCountry.iso2 === "TR");
  const iso = st.activeCountry?.iso2 || "", provId = st.activeProv?.id || "", distId = st.activeDist?.id || "";
  const list = useMemo(
    () => (isTr ? TR_DISTRICTS() : activeEntities()).map(d => ({ d, ev: evalOf(d) })).filter(x => !x.ev.missing),
    [isTr, st.scope, iso, provId, distId, evalVersion, st.hourIdx, DISTRICTS_BY_REGION.size, MAHALLE_BY_DIST.size]
  );
  return { isTr, unit: isTr ? L("ilçe", "districts") : L("bölge", "regions"), list, val: (x, k) => k === "composite" ? x.ev.composite : x.ev.R[k] };
}

function Insight({ isTr, unit, list, val }) {
  if (!list.length) {
    return <div className="insight" aria-live="polite"><p>{REPLAY ? L("Olay tekrarı yalnızca Türkiye'yi kapsar.", "Event replay covers Türkiye only.") : L("Bu görünüm için tahmin henüz yok. Veri gelince özet burada çıkar.", "No forecast for this view yet. The summary appears here when data arrives.")}</p></div>;
  }
  const k = HAZ_LAYERS.includes(st.layer) ? st.layer : "composite", score = x => val(x, k) ?? -1;
  const top = list.reduce((a, b) => score(b) > score(a) ? b : a), r = Math.max(0, score(top));
  const over = list.filter(x => score(x) >= ALARM), pop = over.reduce((s, x) => s + (x.ev.entity.popEst ? 0 : x.ev.entity.pop || 0), 0);
  const when = st.hourIdx < 0 ? (REPLAY ? L(`${trDate(REPLAY.ev.gun)} olayında`, `Event of ${trDate(REPLAY.ev.gun)}`) : L(`Önümüzdeki ${E.HOURS} saatte`, `Next ${E.HOURS} hours`)) : L(`${hourLabel()} için`, hourLabel());
  const about = k === "composite" ? "" : L(`${low(hazardName(k))} açısından `, ` for ${low(hazardName(k))}`);
  const whose = isTr ? L("Türkiye'nin en riskli yeri", "riskiest place in Türkiye") : st.scope === "world" ? L("dünyanın en riskli yeri", "riskiest place in the world") : list.length === 1 ? top.d.name : L(`en riskli yer (${(st.activeProv || st.activeCountry).name})`, `riskiest place in ${(st.activeProv || st.activeCountry).name}`);
  const parent = top.d.provName || top.d.countryName;
  return (
    <div className="insight" aria-live="polite">
      <div className="ins-kick">{EN ? `${when}: ${whose}${about}` : `${when} ${about}${whose}`}</div>
      <div className="ins-top">{top.d.name}{parent ? `, ${parent}` : ""} <Pill r={r}>{E.shown(r)} · {E.riskClass(r).n}</Pill></div>
      <p>{k === "composite" ? top.ev.reason : E.describeHazard(top.ev, k)}</p>
      <Hint>{over.length
        ? L(`${fmt(over.length)} ${unit}de${isTr ? ` (${new Set(over.map(x => x.d.provKey)).size} il, ${shortPop(pop)} kişi)` : ""} puan uyarı eşiğini (${ALARM}) geçiyor.`,
          `${fmt(over.length)} ${unit}${isTr ? ` (${new Set(over.map(x => x.d.provKey)).size} provinces, ${shortPop(pop)} people)` : ""} score at or above the warning threshold (${ALARM}).`)
        : L(`Hiçbir ${unit}de puan uyarı eşiğini (${ALARM}) geçmiyor.`, `No ${unit} reach the warning threshold (${ALARM}).`)}</Hint>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <Btn primary onClick={st.home?.id ? goHome : locateMe}>{L("Benim yerim", "My location")}</Btn>
        <Btn onClick={() => selectEntity(top.d, true)}>{L("Bu yeri göster", "Show this place")}</Btn>
      </div>
    </div>
  );
}

const HazardChips = ({ unit, list, val }) => (
  <div className="hz-chips" role="group" aria-label={L("Haritada gösterilen tehlike", "Hazard shown on the map")}>
    {HAZ_LAYERS.map(k => {
      const n = list.filter(x => val(x, k) >= ALARM).length, any = list.some(x => val(x, k) != null);
      return <button type="button" key={k} aria-pressed={st.layer === k} onClick={() => setLayer(k)}>
        {k === "composite" ? L("Hepsi", "All") : k === "aq" ? L("Hava kirliliği", "Air pollution") : hazardName(k)}
        <small>{!any ? L("veri yok", "no data") : n ? L(`${fmt(n)} ${unit}de uyarı`, `warning in ${fmt(n)} ${unit}`) : L("uyarı yok", "no warning")}</small>
      </button>;
    })}
  </div>
);

export function Timeline() {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setHour((st.hourIdx + 1) % E.HOURS), 650);
    return () => clearInterval(t);
  }, [playing]);
  return (
    <Card title={L("Zaman", "Time")} side={<span className="row" style={{ gap: 6 }}><span className="mono">{hourLabel()}</span>{st.hourIdx >= 0 && <Btn size="xs" onClick={() => { setPlaying(false); setHour(-1); }}>{E.HOURS} {L("sa", "h")}</Btn>}</span>}>
      <div className="row">
        <Btn aria-label={playing ? L("Durdur", "Stop") : L("Zaman çizelgesini oynat", "Play the timeline")} onClick={() => { if (!playing && st.hourIdx < 0) setHour(0); setPlaying(!playing); }}>{playing ? "❚❚" : "▶"}</Btn>
        <input type="range" min="-1" max={E.HOURS - 1} value={st.hourIdx} aria-label={L("Tahmin saati", "Forecast hour")} aria-valuetext={hourLabel()} onChange={e => { setPlaying(false); setHour(+e.target.value); }} />
      </div>
    </Card>
  );
}

function ReplayResult() {
  const { ev, rows } = REPLAY;
  const hits = rows.filter(x => x.hit), rest = rows.filter(x => !x.hit);
  const share = fmt1(100 * rest.filter(x => x.r >= ALARM).length / rest.length);
  return <>
    <div className="ev-res">
      {hits.map(h => [
        <LinkBtn key={h.d.id} style={{ textAlign: "left" }} onClick={() => selectEntity(h.d, true)}>{h.d.name}, {h.d.provName}</LinkBtn>,
        <Pill key={h.d.id + "p"} r={h.r}>{E.shown(h.r)}</Pill>,
        <small key={h.d.id + "s"}>{L(`${rows.indexOf(h) + 1}. sıra`, `rank ${rows.indexOf(h) + 1}`)}</small>
      ])}
    </div>
    <p className="hint" style={{ marginTop: 8 }}>{L(`Etkilenen ${hits.length} ilçeden ${hits.filter(h => h.r >= ALARM).length} tanesi uyarı eşiğini (${ALARM}) aşıyor. Sıra ${fmt(rows.length)} ilçe arasındadır. Diğer ilçelerin %${share} kadarında da uyarı var.`,
      `${hits.filter(h => h.r >= ALARM).length} of the ${hits.length} affected districts pass the warning threshold (${ALARM}). Rank is among ${fmt(rows.length)} districts. ${share}% of the other districts also get a warning.`)}</p>
    <Hint>{ev.not} {L("Kaynak", "Source")}: {ev.kaynak.map((u, i) => <span key={u}>{i > 0 && ", "}<a href={u} target="_blank" rel="noopener">{new URL(u).hostname.replace("www.", "")}</a></span>)}</Hint>
  </>;
}
const ReplayCard = () => (
  <Card title={L("Geçmiş olayı tekrar oynat", "Replay a past event")}>
    <Hint>{L("O günkü tahmin arşivi aynı modelden geçer. Model, olaydan önceki gün uyarır mıydı?", "That day's archived forecast goes through the same model. Would it have warned the day before?")}</Hint>
    <select aria-label={L("Geçmiş olay seç", "Choose a past event")} value={st.scenario} onChange={e => e.target.value === "live" ? exitReplay() : enterReplay(e.target.value)}>
      <option value="live">{L("Olay seçin…", "Choose an event…")}</option>
      {EVENTS.filter(e => e.tekrar).map(e => <option key={e.id} value={e.id}>{e.ad} · {trDate(e.gun)}</option>)}
    </select>
    {REPLAY && <div><ReplayResult /></div>}
  </Card>
);

function Step({ n, state, label, children, box }) {
  return <div className={`step-row${box ? " step-dist-box" : ""}${state ? " " + state : ""}`}>
    <div className="step-lbl"><span className="step-num">{n}</span><span>{label}</span></div>
    {children}
  </div>;
}

function DistrictGuide({ c, prov, dists, sel }) {
  if (!c) return <span>{L("Önce listeden bir ülke ve il/eyalet seçin; ardından listeden veya haritadan ilçe seçin.", "Choose a country and province/state from the list first, then a district from the list or map.")}</span>;
  if (!prov) return <span><b>{c.name}</b> {L("seçili. Şimdi 2. adımdan bir", "is selected. Now choose a")} <b>{low(kind(c.regionLabel))}</b> {L("seçin veya haritada çift tıklayın.", "in step 2 or double-click on the map.")}</span>;
  if (st.distLoading || (!sel && st.distMsg)) return <span>{st.distMsg}</span>;
  if (!sel) return <span>{L("Yukarıdaki", "Choose from the list of")} <b>{dists.length} {low(kinds(dists.length, c.distLabel))}</b> {L("listesinden seçin veya haritada bir ilçeye tıklayın.", "above or click a district on the map.")}</span>;
  const m = layerMetric(sel), r = m.missing ? null : layerRisk(evalOf(sel));
  return <>
    <div className="step-dist-pill"><span>📍 {sel.name}</span><Pill r={r} style={{ fontSize: 10.5 }}>{m.missing ? L("Veri yok", "No data") : `${E.riskClass(r).n} · ${m.txt}`}</Pill></div>
    <div className="step-dist-actions">
      <Btn primary onClick={() => openDistrict(sel)}>{L("Mahalleler →", "Neighbourhoods →")}</Btn>
      <Btn onClick={showWholeProvince}>{L(`${prov.name} Geneli`, `All of ${prov.name}`)}</Btn>
    </div>
  </>;
}

function PlacePicker() {
  const c = st.activeCountry, prov = st.activeProv, n = fmt(activeEntities().length);
  const regs = useMemo(() => c ? (REGIONS_BY_COUNTRY.get(c.iso2) || []).slice().sort(byName) : [], [c?.iso2]);
  const dists = useMemo(() => c && prov ? (DISTRICTS_BY_REGION.get(`${c.iso2}|${prov.key}`) || []).slice().sort(byName) : [], [c?.iso2, prov?.key, DISTRICTS_BY_REGION.size]);
  const sel = prov && (st.selected?.level === "district" ? st.selected : st.scope === "district" ? st.activeDist : null);
  const others = useMemo(() => COUNTRIES.filter(x => x.iso2 !== "TR").sort(byName), [COUNTRIES.length]);
  return (
    <details className="card-sec d-more">
      <summary>{L("Listeden yer seç", "Choose a place from the list")}</summary>
      <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
        <div className="sec-lbl"><span>{L("Ülke, il, ilçe", "Country, province, district")}</span><span className="badge">{n} {st.scope === "world" ? kinds(n, "Bölge") : st.scope === "country" ? kinds(n, c.regionLabel) : st.scope === "province" ? kinds(n, c.distLabel) : kinds(n, "Mahalle")}</span></div>
        <div className="crumb">
          <button type="button" onClick={() => selectCountry()}>{L("Dünya", "World")}</button>
          {c && st.scope !== "world" && <><span className="sep">›</span><button type="button" onClick={() => selectCountry(c.iso2)}>{c.name}</button></>}
          {prov && <><span className="sep">›</span><button type="button" onClick={showWholeProvince}>{prov.name}</button></>}
          {st.activeDist && <><span className="sep">›</span><span className="badge">{st.activeDist.name}</span></>}
        </div>
        <div className="step-selector">
          <Step n="1" label={L("Ülke", "Country")} state={c ? "done" : "active"}>
            <select aria-label={L("1. Adım: Ülke seçimi", "Step 1: country")} value={c ? c.iso2 : "__world__"} onChange={e => selectCountry(e.target.value)}>
              <option value="__world__">{L("Tüm Dünya", "Whole world")} {WORLD_READY ? `(${fmt(GLOBAL_WORLD_ENTITIES.length)} ${kinds(2, "Bölge")})` : ""}</option>
              <option value="TR">{L("Türkiye (81 İl)", "Türkiye (81 provinces)")}</option>
              {others.map(x => <option key={x.iso2} value={x.iso2}>{x.name}</option>)}
            </select>
            {!WORLD_READY && <Btn onClick={ensureWorld}>{L("Bütün ülkeleri indir (7 MB)", "Download all countries (7 MB)")}</Btn>}
          </Step>
          <Step n="2" label={kind(c?.regionLabel || "İl / Eyalet")} state={prov ? "done" : c ? "active" : ""}>
            <select aria-label={L("2. Adım: İl veya eyalet seçimi", "Step 2: province or state")} disabled={!c} value={prov ? prov.key : ""}
              onChange={e => e.target.value ? openProvince(regs.find(r => r.key === e.target.value)) : showWholeCountry()}>
              <option value="">{c ? `${L("Tümü", "All")}: ${c.name} (${regs.length} ${kinds(regs.length, c.regionLabel)})` : L("Önce ülke seçin…", "Choose a country first…")}</option>
              {regs.map(r => <option key={r.id} value={r.key}>{r.plaka != null ? `${String(r.plaka).padStart(2, "0")} · ` : ""}{r.name}</option>)}
            </select>
          </Step>
          <Step n="3" box label={`${kind(c?.distLabel || "İlçe")} (${L("Liste veya Harita", "list or map")})`} state={prov ? "active" : ""}>
            <select aria-label={L("3. Adım: İlçe seçimi", "Step 3: district")} disabled={!dists.length} value={sel ? sel.key : ""}
              onChange={e => e.target.value ? selectEntity(dists.find(d => d.key === e.target.value), true) : showWholeProvince()}>
              <option value="">{!prov ? L(`Önce ${c ? low(c.regionLabel) : "il/eyalet"} seçin…`, `Choose a ${c ? low(kind(c.regionLabel)) : "province/state"} first…`) : st.distLoading ? L(`${prov.name} ilçeleri yükleniyor…`, `Loading districts of ${prov.name}…`) : dists.length ? `${L("Tümü", "All")}: ${prov.name} (${dists.length} ${kinds(dists.length, c.distLabel)})` : L("İlçe verisi bulunamadı", "No district data found")}</option>
              {dists.map(d => <option key={d.id} value={d.key}>{d.name}</option>)}
            </select>
            <div className="step-dist-state"><DistrictGuide c={c} prov={prov} dists={dists} sel={sel} /></div>
          </Step>
        </div>
      </div>
    </details>
  );
}

const OPTS = [["borders", L("Sınır çizgileri", "Boundaries")], ["flow", L("D8 su akış yönü", "D8 water flow direction")], ["wind", L("Rüzgâr yön okları", "Wind arrows")], ["front", L("Yağış cephesi", "Rain front")], ["labels", L("İsim etiketleri", "Name labels")]];
const ExpertLayers = () => <>
  <Card title={L("Bütün katmanlar", "All layers")}>
    <select aria-label={L("Harita katmanı", "Map layer")} value={st.layer} onChange={e => setLayer(e.target.value)}>
      {LAYERS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
    </select>
    <div className="sec-lbl" style={{ marginTop: 4 }}><span>{L("Harita Altlığı", "Base map")}</span></div>
    <Seg label={L("Harita altlığı", "Base map")} value={st.baseType} onChange={k => { st.baseType = k; changed(); }}
      options={[["roadmap", L("Yol", "Road")], ["terrain", L("Arazi", "Terrain")], ["satellite", L("Uydu", "Satellite")], ["hybrid", L("Hibrit", "Hybrid")]]} />
    <div className="row" style={{ marginTop: 4 }}>
      <span className="hint" style={{ minWidth: 68 }}>{L("Opaklık", "Opacity")}</span>
      <input type="range" min="20" max="95" value={Math.round(st.opacity * 100)} aria-label={L("Katman opaklığı", "Layer opacity")} onChange={e => { st.opacity = +e.target.value / 100; changed(); }} />
      <span className="mono hint" style={{ width: 36, textAlign: "right" }}>{Math.round(st.opacity * 100)}%</span>
    </div>
  </Card>
  <Card title={L("Harita Katmanları", "Map overlays")}>
    <div className="chk-list">
      {OPTS.map(([k, n]) => <label className="chk-item" key={k}><input type="checkbox" checked={st.opts[k]} onChange={e => setOpt(k, e.target.checked)} /> {n}</label>)}
    </div>
  </Card>
</>;

function Kpis() {
  const iso = st.activeCountry?.iso2 || "", provId = st.activeProv?.id || "", distId = st.activeDist?.id || "";
  const { list, highs, pop, top } = useMemo(() => {
    const l = activeEntities().map(ent => ({ ent, ev: evalOf(ent), m: layerMetric(ent) }));
    const h = l.filter(x => { const r = layerRisk(x.ev); return r != null && r >= ALARM; });
    const p = h.reduce((s, x) => s + popAbove(x.ev, ALARM), 0);
    const t = l.filter(x => !x.m.missing && x.m.v != null).sort((a, b) => b.m.v - a.m.v)[0];
    return { list: l, highs: h, pop: p, top: t };
  }, [st.scope, iso, provId, distId, evalVersion, st.layer, st.hourIdx, DISTRICTS_BY_REGION.size, MAHALLE_BY_DIST.size]);
  return (
    <div className="kpi-row">
      <div className="kpi-box"><b>{pop >= 1e6 ? fmt1(pop / 1e6) + "M" : fmt(pop)}</b><span title={L("Seçili katmanda puanı 40 ve üzeri olan ilçelerin nüfusu. Nüfusu tahmini olan bölgeler sayılmaz.", "Population of districts scoring 40 or above in the selected layer. Regions with estimated population are not counted.")}>{L("Uyarı altındaki nüfus", "People under a warning")}</span></div>
      <div className="kpi-box"><b>{fmt(highs.length)} / {fmt(list.length)}</b><span>{L("Puanı 40+ bölge", "Regions at 40+")}</span></div>
      <div className="kpi-box"><b>{!top ? L("Veri yok", "No data") : top.m.v > 0 ? `${top.ent.name} · ${top.m.txt}` : L("Öne çıkan bölge yok", "No region stands out")}</b><span>{HAZ_LAYERS.includes(st.layer) ? L("En yüksek puan", "Highest score") : L("En yüksek değer", "Highest value")}</span></div>
    </div>
  );
}

// Telefonda haritanın üstünde, yana kaydırılan tehlike düğmeleri ve zaman
export function MapChips() {
  const [time, setTime] = useState(false);
  return <div className="map-chips">
    <div className="chip-row" role="group" aria-label={L("Haritada gösterilen tehlike", "Hazard shown on the map")}>
      <button type="button" aria-expanded={time} onClick={() => setTime(!time)}><Icon.clock />{st.hourIdx < 0 ? L(`${E.HOURS} saat`, `${E.HOURS} hours`) : hourLabel().split(" · ")[0]}</button>
      {HAZ_LAYERS.map(k => <button type="button" key={k} aria-pressed={st.layer === k} onClick={e => { setLayer(k); e.currentTarget.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }); }}>{k === "composite" ? L("Hepsi", "All") : hazardName(k)}</button>)}
    </div>
    {time && <Timeline />}
  </div>;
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
