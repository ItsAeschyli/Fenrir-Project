// Alt panel: seçili yerin puanı, nedeni, ne yapılacağı, saatlik grafik ve uzman ayrıntıları.
import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import * as E from "../engine/engine.js";
import { L, pct as per, kind, srv } from "../core/i18n.js";
import { st, useStore, bump, isPhone } from "../state/store.js";
import { REPLAY, COUNTRY_BY_ISO } from "../core/places.js";
import { evalOf, pmAt, srcOf, overIn, currentHazard, layerRisk } from "../core/evaluate.js";
import { hazardName, hourLabel } from "../core/layers.js";
import { fmt, fmt1, fmt2, fmtIsoTr, hm, windDirName } from "../core/format.js";
import { messageFor, waLink, PLAIN, isWatched, toggleWatch } from "../core/messages.js";
import { selectEntity, openProvince, openDistrict, openTab, setSheet } from "../core/actions.js";
import { sheetPx } from "../map/controller.js";
import { FloodChart, LineChart } from "./Charts.jsx";
import { Btn, Icon, LinkBtn, Hint, Pill } from "./ui.jsx";
import Welcome from "./Welcome.jsx";

function placeLine(ent) {
  const c = COUNTRY_BY_ISO.get(ent.countryIso) || st.activeCountry; // haritada başka ülke açık olabilir
  const what = ent.level === "province" ? (ent.isTurkey ? L("İl", "Province") : `${ent.countryName || ""} · ${kind(c ? c.regionLabel : "İl / Eyalet")}`)
    : ent.level === "district" ? `${ent.provName} · ${kind(c ? c.distLabel : "İlçe")}`
    : ent.level === "mahalle" ? `${ent.provName} / ${ent.distName} · ${L("Mahalle", "Neighbourhood")}`
    : `${L("Serbest Nokta", "Free point")} (${ent.country || ent.provName})`;
  const at = `${Math.abs(ent.lat).toFixed(4)}°${ent.lat >= 0 ? L("K", "N") : L("G", "S")}, ${Math.abs(ent.lon).toFixed(4)}°${ent.lon >= 0 ? L("D", "E") : L("B", "W")}`;
  return `${REPLAY ? `${L("GEÇMİŞ OLAY", "PAST EVENT")} (${REPLAY.ev.gun}) · ` : ""}${what} · ${at}`;
}

const Actions = ({ list }) => <ul className="act-list">{list.map(a => <li key={a}>{a}</li>)}</ul>;

function Chart({ hz, sev }) {
  const hours = k => sev.inp ? Array.from({ length: Math.min(E.HOURS, sev.inp.c.n - sev.inp.ni) }, (_, i) => sev.inp.at(k, sev.inp.ni + i)) : [];
  if (hz === "heat" && sev.heat?.HI) return <LineChart values={sev.heat.HI.slice(sev.heat.h0, sev.heat.h0 + E.HOURS)} unit="°C" label={L("Hissedilen en yüksek", "Feels like, highest")} pick="max" line={32} />;
  if (hz === "frost") return <LineChart values={hours("T")} unit="°C" label={L("En düşük", "Lowest")} pick="min" line={0} />;
  if (hz === "wind") return <LineChart values={hours("g")} unit={L(" km/sa", " km/h")} label={L("En yüksek hamle", "Strongest gust")} pick="max" line={70} />;
  if (hz === "aq") return sev.inp ? <LineChart values={Array.from({ length: E.HOURS }, (_, i) => pmAt(sev.inp.c, sev.inp.c.t0 + (sev.inp.ni + i) * 3600))} unit=" µg/m³" label={L("24 saatlik ort. PM2.5", "24-hour avg. PM2.5")} pick="max" line={15} /> : null;
  return <FloodChart flood={sev.flood} />;
}

function Summary({ ent, ev, hz, pr, hzR, sev }) {
  const acts = E.buildActions(hz, pr ? pr.lv : null, st.profile, !!ent.isTurkey, st.hourIdx >= 0);
  if (!pr) return <>
    <Hint>{ev.missing ? ev.reason : L("Bu tehlike için veri yok", "No data for this hazard")}. {REPLAY ? L("Olay tekrarı yalnızca Türkiye'yi kapsar; arşivde hava kirliliği bulunmaz.", "Event replay covers Türkiye only; the archive has no air pollution data.") : L("Yenile düğmesiyle tekrar deneyin.", "Try again with the refresh button.")}</Hint>
    <Actions list={acts} />
  </>;
  const worst = ev.at && ev.at[hz], ov = overIn(ev, hz), m = ev.detail?.mgm;
  return (
    <div className="sum-grid">
      <div className="sum-col">
        <div className="sum-score">
          <div className="num mono" style={{ background: pr.cls.c, color: pr.cls.txt }}>{E.shown(pr.r)}<small>/100</small></div>
          <div>
            <b>{worst ? `${worst.name}: ` : ""}{hazardName(hz)} {L("riski", "risk:")} {pr.cls.n}</b>
            <span>{pr.mult > 1
              ? L(`Size özel puan. Genel ${E.shown(hzR)} × ${fmt2(pr.mult)} (profiliniz)`, `Your personal score. General ${E.shown(hzR)} × ${fmt2(pr.mult)} (your profile)`)
              : <>{L("Genel puan.", "General score.")} <LinkBtn className="link-btn profile-link" onClick={() => openTab("profile")}>{L("Yaşınızı ve sağlığınızı ekleyin", "Add your age and health")}</LinkBtn></>}</span>
          </div>
        </div>
        {worst && <p className="worst-note">{L("Bu puan ilin tamamının değil, en riskli ilçesi", "This score is not for the whole province but for its riskiest district,")} <LinkBtn onClick={() => selectEntity(worst, true)}>{worst.name}</LinkBtn>{L(" içindir.", ".")} {ov.n
          ? <>{L("Uyarı olan ilçe:", "Districts with a warning:")} <b>{ov.n} / {ov.of}</b>.</> : <>{L(`${ov.of} ilçenin hiçbirinde uyarı yok.`, `No warning in any of its ${ov.of} districts.`)}</>}</p>}
        <h3>{L("Neden?", "Why?")}</h3>
        <ul className="why">{E.whyHazard(sev, hz).map(x => <li key={x}>{x}</li>)}</ul>
      </div>
      <div className="sum-col"><h3>{L("Ne yapmalı?", "What to do")}</h3><Actions list={acts} /></div>
      <div className="sum-col">
        <h3>{st.hourIdx < 0 ? L(`Önümüzdeki ${E.HOURS} saat`, `Next ${E.HOURS} hours`) : hourLabel()}</h3>
        <Chart hz={hz} sev={sev} />
        <div className="hz-bars" style={{ marginTop: 6 }}>
          {E.HAZARDS.map(({ k }) => {
            const v = ev.R[k];
            return [
              <span key={k} title={ev.at?.[k] && v ? `${L("En yüksek", "Highest")}: ${ev.at[k].name}` : undefined}>{hazardName(k)}</span>,
              <span key={k + "t"} className="trk"><i style={{ width: `${v || 0}%`, background: E.riskClass(v).c }} /></span>,
              <b key={k + "v"} className="mono">{v == null ? "–" : E.shown(v)}</b>
            ];
          })}
        </div>
        {m && m.temp != null && <p className="hint" style={{ marginTop: 6 }}>{L("Ölçülen", "Measured")}: <b>{fmt1(m.temp)}°C</b>{m.wind != null && L(`, rüzgâr ${fmt1(m.wind)} km/sa`, `, wind ${fmt1(m.wind)} km/h`)} · MGM {m.station}, {fmtIsoTr(m.obsTime)}</p>}
      </div>
    </div>
  );
}

const KV = ({ k, children }) => <div><span>{k}</span><b className="mono">{children}</b></div>;
const KVFull = ({ k, head, children }) => <div className={`kv-full${head ? " kv-head" : ""}`}><span>{k}</span><b>{children}</b></div>;

function TechCard({ id, title, badge, children }) {
  const toggle = e => {
    if (e.currentTarget.open === st.openCards.has(id)) return;
    if (e.currentTarget.open) st.openCards.add(id); else st.openCards.delete(id);
    bump();
  };
  return (
    <details className="d-card d-acc" open={st.openCards.has(id)} onToggle={toggle}>
      <summary className="d-acc-sum">
        <span className="d-acc-sum-left"><span className="d-acc-caret">▸</span><span className="d-sum-title">{title}</span></span>
        <span className="d-acc-sum-right"><span className="badge">{badge}</span></span>
      </summary>
      <div className="d-acc-body"><div className="kv-mini">{children}</div></div>
    </details>
  );
}

function TechCards({ ent, ev, sev }) {
  const m = ev.detail?.mgm, errs = ev.detail?.errors || [], wx = sev.wx || {}, fl = sev.flood, en = ev.entity, worst = ev.at && sev.entity, hv = sev.entity?.hv;
  const val = (v, u) => v == null ? L("Veri yok", "No data") : fmt1(v) + u, pct = v => v == null ? "–" : per(fmt1(v)), score = k => ev.missing ? L("Veri yok", "No data") : val(ev.R[k], "");
  const isTr = ent.countryIso === "TR" || ent.isTurkey;
  return (
    <div className="drawer-tech"><div className="drawer-grid">
      <TechCard id="c1" title={L("1 · Puanlar ve tahmin", "1 · Scores and forecast")} badge={ev.missing ? L("Veri yok", "No data") : `Open-Meteo${m ? " + MGM" : ""}`}>
        <KV k={L("En yüksek risk", "Highest risk")}>{ev.missing ? L("Veri yok", "No data") : `${fmt1(ev.composite)} / 100`}</KV>
        {E.HAZARDS.map(({ k }) => <KV key={k} k={hazardName(k)}>{score(k)}</KV>)}
        <KVFull k={L("Ana neden", "Main reason")}>{ev.reason}</KVFull>
        {!ev.missing && <>
          <KVFull head k={L("Model tahmini (Open-Meteo)", "Model forecast (Open-Meteo)")}>{worst ? L(`${worst.name} için · `, `for ${worst.name} · `) : ev.via ? L(`${ev.via} için · `, `for ${ev.via} · `) : ""}{L("", "fetched ")}{hm(sev.fxTs ?? ev.fxTs)}{L(" alındı", "")}</KVFull>
          <KV k={L("Sıcaklık / Nem", "Temperature / Humidity")}>{val(wx.t, "°C")}{wx.rh != null && ` · ${per(Math.round(wx.rh))}`}</KV>
          <KV k={st.hourIdx < 0 ? L(`Rüzgâr şimdi / ${E.HOURS} sa en yüksek hamle`, `Wind now / strongest gust in ${E.HOURS} h`) : L("Rüzgâr / Hamle", "Wind / Gust")}>{wx.w != null ? `${Math.round(wx.w)}/${Math.round(wx.gust ?? wx.w)} ${L("km/sa", "km/h")}` : "–"}</KV>
          <KV k={L("Rüzgâr yönü", "Wind direction")}>{wx.wd != null ? windDirName(wx.wd) : "–"}</KV>
          <KV k={L("PM2.5, 24 saatlik ort. (CAMS)", "PM2.5, 24-hour avg. (CAMS)")}>{val(srcOf(ev, "aq").wx?.pm25, " µg/m³")}</KV>
        </>}
        {m && <>
          <KVFull head k={L("İstasyon ölçümü (MGM)", "Station reading (MGM)")}>{m.station} · {fmt1(m.distKm)} {L("km uzakta", "km away")}</KVFull>
          <KV k={L("Sıcaklık / Nem", "Temperature / Humidity")}>{val(m.temp, "°C")}{m.rh != null && ` · ${per(Math.round(m.rh))}`}</KV>
          <KV k={L("Rüzgâr", "Wind")}>{val(m.wind, L(" km/sa", " km/h"))}</KV>
          <KV k={L("Yağış 1sa / 24sa", "Rain 1 h / 24 h")}>{fmt1(m.rain1h)} / {fmt1(m.rain24h)} mm</KV>
          <KV k={L("Ölçüm zamanı", "Time of reading")}>{fmtIsoTr(m.obsTime)}{m.ageMin > 180 && L(" (eski)", " (old)")}</KV>
          {m.desc && <KVFull k={L("Gözlem", "Observation")}>{srv(m.desc)}</KVFull>}
        </>}
        {errs.length > 0 && <KVFull k={L("Not", "Note")}>{errs.map(srv).join(" · ")}</KVFull>}
      </TechCard>
      <TechCard id="c2" title={L("2 · Arazi ve havza", "2 · Terrain and basin")} badge={ent.terrSrc ? `${L("Eğim", "Slope")}: ${ent.terrSrc}` : "DEM"}>
        <KV k={L("Rakım", "Elevation")}>{en.elev != null ? `${fmt(en.elev)} m` : "–"}</KV>
        <KV k={L("Arazi Eğimi", "Terrain slope")}>{pct(ent.slope)}</KV>
        <KV k={L("Çukurluk (Δz)", "Depression (Δz)")}>{fmt1(ent.rel ?? 0)} m</KV>
        <KV k={L("Islaklık (TWI)", "Wetness (TWI)")}>{fmt2(ev.topo.twi)}</KV>
        <KV k="SCS-CN · AMC">{fl ? `${fl.cn} · ${fl.amc}` : "–"}</KV>
        <KV k={L("Yukarı Havza", "Upstream basin")}>{hv ? `${fmt(hv[1])}${hv[1] >= 1500 ? "+" : ""} km² · ${L(`%${fmt1(hv[2])} eğim`, `${fmt1(hv[2])}% slope`)}` : "–"}</KV>
      </TechCard>
      <TechCard id="c3" title={isTr ? L("3 · Nüfus ve Kırılganlık", "3 · Population and vulnerability") : L("3 · Demografik Kırılganlık", "3 · Demographic vulnerability")} badge={ev.vFlood.src}>
        <KV k={L("Nüfus / Yoğunluk", "Population / Density")}>{fmt(en.pop)} · {fmt(en.pop / Math.max(0.1, en.area))}/km²{en.popEst && L(" (tahmini)", " (estimated)")}</KV>
        <KV k={L("Maruziyet E", "Exposure E")}>{fmt2(ev.E)}</KV>
        <KV k={L("Sel V / Sıcak V", "Flood V / Heat V")}>{fmt2(ev.vFlood.val)} / {fmt2(ev.vHeat.val)}</KV>
        <KV k={L("65+ / 0–4 Yaş", "Age 65+ / 0–4")}>{pct(en.p65)} / {pct(en.p04)}</KV>
        <KV k={L("Hane / Kademe", "Household / SEGE tier")}>{en.hh == null ? "–" : `${fmt1(en.hh)} ${L("kişi", "people")} · ${L("K", "T")}${en.sege}`}</KV>
        <KV k={L("Geçirimsizlik", "Imperviousness")}>{per(Math.round(E.imperviousness(en).val * 100))}</KV>
      </TechCard>
    </div></div>
  );
}

// Kâğıtta kapalı başlık açılamaz: uzman görünümünde bütün ayrıntılar açılıp öyle yazdırılır
function printReport() {
  const before = st.openCards;
  flushSync(() => { st.openCards = new Set(["c1", "c2", "c3"]); bump(); });
  window.print();
  st.openCards = before; bump();
}

// Telefonda panel parmakla üç boy arasında çekilir (peek | half | full); boy --sheet-h değişkenindedir
const SNAPS = ["peek", "half", "full"];
function useSheet() {
  const ref = useRef(null), drag = useRef(null);
  const setH = px => ref.current.parentElement.style.setProperty("--sheet-h", Math.round(px) + "px");
  useLayoutEffect(() => { if (isPhone()) setH(sheetPx()); });
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => { if (isPhone() && !drag.current?.on) setH(sheetPx()); });
    ro.observe(ref.current.parentElement);
    return () => ro.disconnect();
  }, []);
  const step = () => {
    let i = (SNAPS.indexOf(st.sheet) + 1) % 3;
    if (i === 2 && sheetPx("full") === sheetPx("half")) i = 0;
    setSheet(SNAPS[i]);
  };
  const end = e => {
    const d = drag.current; drag.current = null;
    if (!d?.on) return;
    ref.current.classList.remove("dragging");
    if (e.type === "pointerup") drag.current = { justDragged: true }; // ardından gelen tıklama sayılmaz
    const v = (d.y - d.prevY) / Math.max(1, d.t - d.prevT), now = ref.current.offsetHeight, px = SNAPS.map(s => sheetPx(s));
    let i = px.reduce((b, h, k) => Math.abs(h - now) < Math.abs(px[b] - now) ? k : b, 0);
    if (Math.abs(v) > 0.45) i = v < 0 ? px.findIndex(h => h > now + 1) : px.findLastIndex(h => h < now - 1); // hızlı itiş bir sonraki boya götürür
    if (i < 0) i = v < 0 ? 2 : 0;
    if (st.sheet === SNAPS[i]) setH(px[i]); else setSheet(SNAPS[i]);
  };
  const grab = {
    onPointerDown: e => { if (isPhone() && e.button === 0) drag.current = { y0: e.clientY, h0: ref.current.offsetHeight, y: e.clientY, t: e.timeStamp, prevY: e.clientY, prevT: e.timeStamp }; },
    onPointerMove: e => {
      const d = drag.current;
      if (!d || d.y0 == null) return;
      if (!d.on) {
        if (Math.abs(e.clientY - d.y0) < 6) return;
        d.on = true; e.currentTarget.setPointerCapture(e.pointerId); ref.current.classList.add("dragging");
      }
      if (e.timeStamp - d.t > 12) { d.prevY = d.y; d.prevT = d.t; }
      d.y = e.clientY; d.t = e.timeStamp;
      setH(Math.min(sheetPx("full"), Math.max(sheetPx("peek"), d.h0 + d.y0 - e.clientY)));
    },
    onPointerUp: end, onPointerCancel: end,
    onClick: () => { const was = drag.current?.justDragged; drag.current = null; if (!was && isPhone()) step(); }
  };
  return { ref, grab };
}
const Grip = () => <button type="button" className="drawer-grip" aria-expanded={st.sheet !== "peek"} aria-label={L("Paneli büyüt veya küçült", "Expand or shrink the panel")}><i /></button>;

export default function Drawer() {
  useStore();
  const { ref, grab } = useSheet(), folded = isPhone() && st.sheet === "peek";
  const ent = st.selected, cls = `loc-drawer${st.drawerOpen || isPhone() ? "" : " closed"}${st.drawerExpanded ? " expanded" : ""}`;
  const close = <button type="button" className="drawer-close" aria-label={L("Seçili konum panelini kapat", "Close the selected place panel")} title={L("Kapat", "Close")} onClick={() => { st.drawerOpen = false; bump(); }}>✕</button>;
  if (st.welcome || !ent) return (
    <section ref={ref} className={cls} aria-label={st.welcome ? L("İlk ayar", "First setup") : L("Seçili konumun verileri", "Data for the selected place")}>
      <div className="drawer-head"><div className="drawer-grab" {...grab}><Grip /><div className="drawer-head-left">{!st.welcome && close}<div style={{ minWidth: 0 }}>
        <h2 className="drawer-title">{st.welcome ? L("Hava sizin için ne kadar riskli?", "How risky is the weather for you?") : L("Bir konum seçin", "Select a place")}</h2>
        <div className="drawer-sub">{st.welcome ? L("İki kısa soru. Cevaplar yalnız bu cihazda kalır.", "Two short questions. Your answers stay on this device.") : L("Haritada bir ile, ilçeye, mahalleye veya herhangi bir noktaya tıklayın", "Click a province, district, neighbourhood or any point on the map")}</div>
      </div></div></div></div>
      <div className="drawer-body" inert={folded}>{st.welcome ? <Welcome /> : <Hint>{L("Seçtiğiniz yerin puanı, nedeni ve yapmanız gerekenler burada görünür.", "The score, the reason and what to do appear here.")}</Hint>}</div>
    </section>
  );

  const ev = evalOf(ent), hz = currentHazard(ev), sev = srcOf(ev, hz), mainR = layerRisk(ev);
  const hzR = ev.missing || ev.R[hz] == null ? null : ev.R[hz];
  const pr = hzR != null ? E.personalRisk(hzR, st.profile, hz) : null;
  const mine = pr && pr.mult > 1; // başlık, aşağıdaki büyük puanla aynı sayıyı gösterir
  const watched = isWatched(ent.id), allOpen = st.openCards.size >= 3;
  return (
    <section ref={ref} className={cls} aria-label={L("Seçili konumun verileri", "Data for the selected place")}>
      <div className="print-only"><b>Aiolus</b> · {L("yerel hava riski raporu", "local weather risk report")} · {hm(Date.now() / 1000)}<br />{L("Model tahminidir, resmî uyarı değildir. Resmî uyarılar için MGM ve AFAD.", "Model forecast, not an official warning. For official warnings, follow MGM and AFAD.")}</div>
      <div className="drawer-head">
        <div className="drawer-grab" {...grab}><Grip /><div className="drawer-head-left">
          {close}
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <h2 className="drawer-title">{ent.name}</h2>
              <Pill r={mine ? pr.r : mainR}>{mainR != null ? `${mine ? L("Size özel: ", "For you: ") : ev.parts ? L("En riskli ilçe: ", "Riskiest district: ") : ""}${E.riskClass(mine ? pr.r : mainR).n} · ${E.shown(mine ? pr.r : mainR)}` : L("Veri yok", "No data")}</Pill>
            </div>
            <div className="drawer-sub">{placeLine(ent)}</div>
          </div>
        </div></div>
        <div className="drawer-acts" inert={folded}>
          {ent.level === "province" && <Btn onClick={() => openProvince(ent)}>{L("İlçeleri Haritada Göster →", "Show districts on the map →")}</Btn>}
          {ent.level === "district" && <Btn onClick={() => openDistrict(ent)}>{L("Mahalleleri Yükle →", "Load neighbourhoods →")}</Btn>}
          <Btn primary aria-pressed={watched} onClick={() => toggleWatch(ent)}><Icon.bell /> {watched ? L("İzleniyor", "Watching") : L("İzle", "Watch")}</Btn>
          {st.expert && <Btn className="btn-all" title={L("Tüm detay başlıklarını aç veya kapat", "Open or close all details")} onClick={() => { st.openCards = new Set(allOpen ? [] : ["c1", "c2", "c3"]); bump(); }}>{allOpen ? L("Tümünü Kapat", "Close all") : L("Tümünü Aç", "Open all")}</Btn>}
          <Btn title={L("Paneli büyüt/küçült", "Expand/shrink the panel")} aria-label={L("Paneli büyüt veya küçült", "Expand or shrink the panel")} className="btn-expand" onClick={() => { st.drawerExpanded = !st.drawerExpanded; bump(); }}>⇕</Btn>
          <a className="btn sm" href={waLink(messageFor(ent, "sms", PLAIN))} target="_blank" rel="noopener">{L("WhatsApp'ta paylaş", "Share on WhatsApp")}</a>
          <Btn className="btn-print" onClick={printReport}>{L("Yazdır", "Print")}</Btn>
        </div>
      </div>
      <div className="drawer-body" inert={folded}>
        <Summary ent={ent} ev={ev} hz={hz} pr={pr} hzR={hzR} sev={sev} />
        {st.expert && <TechCards ent={ent} ev={ev} sev={sev} />}
      </div>
    </section>
  );
}
