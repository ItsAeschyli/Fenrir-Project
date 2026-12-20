// Alt panel: seçili yerin puanı, nedeni, ne yapılacağı, 48 saatlik grafik ve uzman ayrıntıları.
import * as E from "../engine/engine.js";
import { st, useStore, bump } from "../state/store.js";
import { REPLAY } from "../core/places.js";
import { evalOf, srcOf, currentHazard, layerRisk } from "../core/evaluate.js";
import { hazardName, hourLabel } from "../core/layers.js";
import { fmt, fmt1, fmtIsoTr, hm, windDirName } from "../core/format.js";
import { messageFor, waLink, PLAIN, isWatched, toggleWatch } from "../core/messages.js";
import { selectEntity, openProvince, openDistrict, openTab } from "../core/actions.js";
import { FloodChart, HeatChart, LineChart } from "./Charts.jsx";
import { Btn, LinkBtn, Hint, Pill } from "./ui.jsx";

function placeLine(ent) {
  const c = st.activeCountry;
  const kind = ent.level === "province" ? (ent.isTurkey ? "İl (TÜİK)" : `${ent.countryName || ""} · ${c ? c.regionLabel : "İl / Eyalet"}`)
    : ent.level === "district" ? `${ent.provName} · ${c ? c.distLabel : "İlçe"}`
    : ent.level === "mahalle" ? `${ent.provName} / ${ent.distName} · Mahalle`
    : `Serbest Nokta (${ent.country || ent.provName})`;
  const at = `${Math.abs(ent.lat).toFixed(4)}°${ent.lat >= 0 ? "K" : "G"}, ${Math.abs(ent.lon).toFixed(4)}°${ent.lon >= 0 ? "D" : "B"}`;
  return `${REPLAY ? `GEÇMİŞ OLAY (${REPLAY.ev.gun}) · ` : ""}${kind} · ${at}`;
}

const Actions = ({ list }) => <ul className="act-list">{list.map(a => <li key={a}>{a}</li>)}</ul>;

function Chart({ hz, sev }) {
  const hours = k => sev.inp ? Array.from({ length: Math.min(48, sev.inp.c.n - sev.inp.ni) }, (_, i) => sev.inp.at(k, sev.inp.ni + i)) : [];
  if (hz === "heat" && sev.heat?.HI) return <HeatChart heat={sev.heat} />;
  if (hz === "frost") return <LineChart values={hours("T")} unit="°C" label="En düşük" pick="min" line={0} />;
  if (hz === "wind") return <LineChart values={hours("g")} unit=" km/sa" label="En yüksek hamle" pick="max" line={62} />;
  if (hz === "aq") return null;
  return <FloodChart flood={sev.flood} />;
}

function Summary({ ent, ev, hz, pr, hzR, sev }) {
  const acts = E.buildActions(hz, pr ? pr.lv : null, st.profile, !!ent.isTurkey);
  if (!pr) return <>
    <Hint>{ev.missing ? ev.reason : "Bu tehlike için veri yok"}. {REPLAY ? "Olay tekrarı yalnızca Türkiye'yi kapsar; arşivde hava kirliliği bulunmaz." : "Yenile düğmesiyle tekrar deneyin."}</Hint>
    <Actions list={acts} />
  </>;
  const worst = ev.at && ev.at[hz], m = ev.detail?.mgm;
  return (
    <div className="sum-grid">
      <div className="sum-col">
        <div className="sum-score">
          <div className="num mono" style={{ background: pr.cls.c, color: pr.cls.txt }}>{Math.round(pr.r)}<small>/100</small></div>
          <div>
            <b>{hazardName(hz)} riski: {pr.cls.n}</b>
            <span>{pr.mult > 1
              ? `Size özel puan. Genel ${Math.round(hzR)} × ${pr.mult.toFixed(2).replace(".", ",")} (profiliniz)`
              : <>Genel puan. <LinkBtn onClick={() => openTab("profile")}>Yaşınızı ve sağlığınızı ekleyin</LinkBtn></>}</span>
          </div>
        </div>
        <h3>Neden?</h3>
        <ul className="why">{E.whyHazard(sev, hz).map(x => <li key={x}>{x}</li>)}</ul>
        {worst && <p className="hint" style={{ marginTop: 6 }}>İlin puanı en riskli ilçesinden gelir: <LinkBtn onClick={() => selectEntity(worst)}>{worst.name}</LinkBtn></p>}
      </div>
      <div className="sum-col"><h3>Ne yapmalı?</h3><Actions list={acts} /></div>
      <div className="sum-col">
        <h3>{st.hourIdx < 0 ? "Önümüzdeki 48 saat" : hourLabel()}</h3>
        <Chart hz={hz} sev={sev} />
        <div className="hz-bars" style={{ marginTop: 6 }}>
          {["flood", "heat", "wind", "frost", "aq"].map(k => {
            const v = ev.R[k];
            return [
              <span key={k}>{hazardName(k)}</span>,
              <span key={k + "t"} className="trk"><i style={{ width: `${v || 0}%`, background: E.riskClass(v).c }} /></span>,
              <b key={k + "v"} className="mono">{v == null ? "–" : Math.round(v)}</b>
            ];
          })}
        </div>
        {m && m.temp != null && <p className="hint" style={{ marginTop: 6 }}>Ölçülen: <b>{fmt1(m.temp)}°C</b>{m.wind != null && `, rüzgâr ${fmt1(m.wind)} km/sa`} · MGM {m.station}, {fmtIsoTr(m.obsTime)}</p>}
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
  const m = ev.detail?.mgm, errs = ev.detail?.errors || [], wx = ev.wx || {}, fl = ev.flood, en = ev.entity, hv = sev.entity?.hv;
  const val = (v, u) => v == null ? "Veri yok" : fmt1(v) + u, pct = v => v == null ? "–" : "%" + fmt1(v), score = k => ev.missing ? "Veri yok" : val(ev.R[k], "");
  const isTr = ent.countryIso === "TR" || ent.isTurkey;
  return (
    <div className="drawer-tech"><div className="drawer-grid">
      <TechCard id="c1" title="1 · Puanlar ve tahmin" badge={ev.missing ? "Veri yok" : `Open-Meteo${m ? " + MGM" : ""}`}>
        <KV k="Bileşik Risk">{ev.missing ? "Veri yok" : `${fmt1(ev.composite)} / 100`}</KV>
        {["flood", "heat", "wind", "frost", "aq"].map(k => <KV key={k} k={hazardName(k)}>{score(k)}</KV>)}
        <KVFull k="Ana neden">{ev.reason}</KVFull>
        {!ev.missing && <>
          <KVFull head k="Model tahmini (Open-Meteo)">{ev.via ? `${ev.via} için · ` : ""}{hm(ev.fxTs)} alındı</KVFull>
          <KV k="Sıcaklık / Nem">{val(wx.t, "°C")}{wx.rh != null && ` · %${Math.round(wx.rh)}`}</KV>
          <KV k={`Rüzgâr / ${st.hourIdx < 0 ? "48sa hamle" : "Hamle"}`}>{wx.w != null ? `${Math.round(wx.w)}/${Math.round(wx.gust ?? wx.w)} km/sa` : "–"}</KV>
          <KV k="Rüzgâr yönü">{wx.wd != null ? windDirName(wx.wd) : "–"}</KV>
          <KV k="PM2.5 (CAMS)">{val(wx.pmNow ?? wx.pm25, " µg/m³")}</KV>
        </>}
        {m && <>
          <KVFull head k="İstasyon ölçümü (MGM)">{m.station} · {fmt1(m.distKm)} km uzakta</KVFull>
          <KV k="Sıcaklık / Nem">{val(m.temp, "°C")}{m.rh != null && ` · %${Math.round(m.rh)}`}</KV>
          <KV k="Rüzgâr">{val(m.wind, " km/sa")}</KV>
          <KV k="Yağış 1sa / 24sa">{fmt1(m.rain1h)} / {fmt1(m.rain24h)} mm</KV>
          <KV k="Ölçüm zamanı">{fmtIsoTr(m.obsTime)}{m.ageMin > 180 && " (eski)"}</KV>
          {m.desc && <KVFull k="Gözlem">{m.desc}</KVFull>}
        </>}
        {errs.length > 0 && <KVFull k="Not">{errs.join(" · ")}</KVFull>}
      </TechCard>
      <TechCard id="c2" title="2 · Arazi ve havza" badge={ent.terrSrc ? `Eğim: ${ent.terrSrc}` : "DEM"}>
        <KV k="Rakım">{en.elev != null ? `${fmt(en.elev)} m` : "–"}</KV>
        <KV k="Arazi Eğimi">{pct(ent.slope)}</KV>
        <KV k="Çukurluk (Δz)">{fmt1(ent.rel ?? 0)} m</KV>
        <KV k="Islaklık (TWI)">{ev.topo.twi.toFixed(2)}</KV>
        <KV k="SCS-CN · AMC">{fl ? `${fl.cn} · ${fl.amc}` : "–"}</KV>
        <KV k="Yukarı Havza">{hv ? `${fmt(hv[1])}${hv[1] >= 1500 ? "+" : ""} km² · %${fmt1(hv[2])} eğim` : "–"}</KV>
      </TechCard>
      <TechCard id="c3" title={isTr ? "3 · Nüfus ve Kırılganlık" : "3 · Demografik Kırılganlık"} badge={ev.vFlood.src}>
        <KV k="Nüfus / Yoğunluk">{fmt(en.pop)} · {fmt(en.pop / Math.max(0.1, en.area))}/km²{en.popEst && " (tahmini)"}</KV>
        <KV k="Maruziyet E">{ev.E.toFixed(2)}</KV>
        <KV k="Sel V / Sıcak V">{ev.vFlood.val.toFixed(2)} / {ev.vHeat.val.toFixed(2)}</KV>
        <KV k="65+ / 0–4 Yaş">{pct(en.p65)} / {pct(en.p04)}</KV>
        <KV k="Hane / Kademe">{en.hh == null ? "–" : `${fmt1(en.hh)} kişi · K${en.sege}`}</KV>
        <KV k="Geçirimsizlik">%{Math.round(E.imperviousness(en).val * 100)}</KV>
      </TechCard>
    </div></div>
  );
}

export default function Drawer() {
  useStore();
  const ent = st.selected, cls = `loc-drawer${st.drawerOpen ? "" : " closed"}${st.drawerExpanded ? " expanded" : ""}`;
  const close = <button type="button" className="drawer-close" aria-label="Seçili konum panelini kapat" title="Kapat" onClick={() => { st.drawerOpen = false; bump(); }}>✕</button>;
  if (!ent) return (
    <section className={cls} aria-label="Seçili konumun verileri">
      <div className="drawer-head"><div className="drawer-head-left">{close}<div style={{ minWidth: 0 }}>
        <h2 className="drawer-title">Bir konum seçin</h2>
        <div className="drawer-sub">Haritada bir ile, ilçeye, mahalleye veya herhangi bir noktaya tıklayın</div>
      </div></div></div>
      <div className="drawer-body"><Hint>Seçtiğiniz yerin puanı, nedeni ve yapmanız gerekenler burada görünür.</Hint></div>
    </section>
  );

  const ev = evalOf(ent), hz = currentHazard(ev), sev = srcOf(ev, hz), mainR = layerRisk(ev);
  const hzR = ev.missing || ev.R[hz] == null ? null : ev.R[hz];
  const pr = hzR != null ? E.personalRisk(hzR, st.profile, hz) : null;
  const watched = isWatched(ent.id), allOpen = st.openCards.size >= 3;
  return (
    <section className={cls} aria-label="Seçili konumun verileri">
      <div className="drawer-head">
        <div className="drawer-head-left">
          {close}
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <h2 className="drawer-title">{ent.name}</h2>
              <Pill r={mainR}>{mainR != null ? `${E.riskClass(mainR).n} (${fmt1(mainR)})` : "Veri yok"}</Pill>
            </div>
            <div className="drawer-sub">{placeLine(ent)}</div>
          </div>
        </div>
        <div className="drawer-acts">
          {ent.level === "province" && <Btn onClick={() => openProvince(ent)}>İlçeleri Haritada Göster →</Btn>}
          {ent.level === "district" && <Btn onClick={() => openDistrict(ent)}>Mahalleleri Yükle →</Btn>}
          <Btn primary aria-pressed={watched} onClick={() => toggleWatch(ent)}>🔔 {watched ? "İzleniyor" : "İzle"}</Btn>
          {st.expert && <Btn className="btn-all" title="Tüm detay başlıklarını aç veya kapat" onClick={() => { st.openCards = new Set(allOpen ? [] : ["c1", "c2", "c3"]); bump(); }}>{allOpen ? "Tümünü Kapat" : "Tümünü Aç"}</Btn>}
          <Btn title="Paneli büyüt/küçült" aria-label="Paneli büyüt veya küçült" className="btn-expand" onClick={() => { st.drawerExpanded = !st.drawerExpanded; bump(); }}>⇕</Btn>
          <a className="btn sm" href={waLink(messageFor(ent, "sms", PLAIN))} target="_blank" rel="noopener">WhatsApp'ta paylaş</a>
          <Btn className="btn-print" onClick={() => window.print()}>Yazdır</Btn>
        </div>
      </div>
      <div className="drawer-body">
        <Summary ent={ent} ev={ev} hz={hz} pr={pr} hzR={hzR} sev={sev} />
        {st.expert && <TechCards ent={ent} ev={ev} sev={sev} />}
      </div>
    </section>
  );
}
