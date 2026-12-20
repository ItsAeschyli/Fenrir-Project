// Paylaşım ve bildirim metinleri, izlenen yerlerin uyarıları.
import * as E from "../engine/engine.js";
import { st, bump, showToast, saveWatch } from "../state/store.js";
import { REPLAY } from "./places.js";
import { evalOf, srcOf, currentHazard, personalBest, activeEntities } from "./evaluate.js";
import { hazardName } from "./layers.js";

export const PLAIN = { age: "18-64", floodF: [], heatF: [] };

// prof = PLAIN: herkese uyan genel mesaj (sağlık bilgisi başkasına gitmesin); st.profile: kişiye özel
export function messageFor(ent, ch, prof = st.profile) {
  const ev = evalOf(ent), hz = currentHazard(ev), hzR = ev.missing ? null : ev.R[hz];
  if (hzR == null) return `Aiolus [${ent.name}]: ${E.buildActions(hz, null, prof, !!ent.isTurkey)[0]}`;
  const lbl = hazardName(hz), pr = E.personalRisk(hzR, prof, hz);
  const num = pr.mult > 1 ? `kişiye özel ${Math.round(pr.r)}/100, genel ${Math.round(hzR)}` : `${Math.round(pr.r)}/100`;
  const acts = E.buildActions(hz, pr.lv, prof, !!ent.isTurkey);
  const tag = REPLAY ? `[GEÇMİŞ OLAY ${REPLAY.ev.gun}] ` : "";
  const why = E.describeHazard(srcOf(ev, hz), hz), where = ent.level === "district" && ent.provName ? `${ent.name}, ${ent.provName}` : ent.name;
  if (ch === "push") return `${tag}${where}: ${lbl} riski ${pr.cls.n} (${num}). ${acts[0]}`;
  if (ch === "sms") return `${tag}${where}: önümüzdeki 48 saatte ${lbl.toLocaleLowerCase("tr")} riski ${pr.cls.n.toLocaleLowerCase("tr")} (${num}). ${why}. ${acts[0]}${pr.lv && ent.isTurkey ? " Acil: 112." : ""} Aiolus model tahmini, resmî uyarı değildir.`;
  return `${tag}${where}: ${lbl} riski\n\nPuan: ${Math.round(hzR)}/100${pr.mult > 1 ? `, kişiye özel ${Math.round(pr.r)}/100` : ""} (${pr.cls.n})\nNeden: ${why}\n\nNe yapmalı?\n${acts.map(a => "• " + a).join("\n")}`;
}
export const waLink = msg => "https://wa.me/?text=" + encodeURIComponent(msg);
export const smsLink = msg => "sms:?body=" + encodeURIComponent(msg);

// Kurumlar için: etkin kapsamda puanı 40+ olan ilk 20 yer
export function bulkMessage() {
  const highs = activeEntities().map(ent => {
    const ev = evalOf(ent), hz = currentHazard(ev);
    return { ent, ev, hz, r: ev.missing ? null : ev.R[hz] };
  }).filter(x => x.r != null && x.r >= 40).sort((a, b) => b.r - a.r);
  if (!highs.length) return "Aktif kapsamda Orta/Yüksek risk eşiği (≥40) üzerinde bölge bulunmuyor.";
  return `=== AIOLUS TOPLU UYARI TASLAĞI${REPLAY ? ` — GEÇMİŞ OLAY (${REPLAY.ev.gun})` : ""} (${highs.length} bölge) ===\n` +
    highs.slice(0, 20).map(x => `[${E.riskClass(x.r).n.toUpperCase()}] ${x.ent.name}${x.ev.at && x.ev.at[x.hz] ? ` (en riskli ilçe ${x.ev.at[x.hz].name})` : ""}: ${hazardName(x.hz)} riski ${Math.round(x.r)}. ${E.describeHazard(srcOf(x.ev, x.hz), x.hz)}. ${E.buildActions(x.hz, E.riskLevel4(x.r), {}, !!x.ent.isTurkey)[0]}${x.ent.isTurkey ? " Acil: 112" : ""}`).join("\n") +
    "\n\nModel tahminidir; yayımlamadan önce resmî uyarılarla karşılaştırın.";
}

// ---------- İzleme ----------
export const isWatched = id => st.watch.list.some(x => x.id === id);
const canNotify = () => "Notification" in window;

export async function notify(title, body, tag) {
  if (!canNotify()) { showToast("Bu tarayıcı bildirim desteklemiyor.", 5000); return false; }
  if (Notification.permission === "default") await Notification.requestPermission();
  if (Notification.permission !== "granted") {
    showToast("Bildirim izni kapalı. Tarayıcının site ayarlarından açabilirsiniz.", 5000);
    return false;
  }
  const n = new Notification(title, { body, tag, lang: "tr" });
  n.onclick = () => { window.focus(); n.close(); };
  return true;
}

export function unwatch(id) {
  st.watch.list = st.watch.list.filter(x => x.id !== id);
  saveWatch(); bump();
}
export function toggleWatch(ent) {
  if (isWatched(ent.id)) return unwatch(ent.id);
  const copy = Object.assign({}, ent);
  delete copy.feature; delete copy.bbox;
  st.watch.list.push(copy);
  saveWatch();
  if (canNotify() && Notification.permission === "default") Notification.requestPermission().then(checkWatch);
  showToast(`${ent.name} izleniyor. Puan ${st.watch.thr} ve üzerine çıkınca bildirim gelir.`, 4000);
  checkWatch();
}

// Yeni tahmin gelince ve 5 dakikada bir bakılır; aynı uyarı 12 saatte bir kez gönderilir
export function checkWatch() {
  if (REPLAY || st.hourIdx >= 0 || !canNotify() || Notification.permission !== "granted") return;
  for (const w of st.watch.list) {
    const ev = evalOf(w);
    if (ev.missing) continue;
    const p = personalBest(ev), key = `${w.id}|${p.hz}|${p.lv}`;
    if (p.r < st.watch.thr || Date.now() - (st.watch.sent[key] || 0) < 12 * 3600e3) continue;
    st.watch.sent[key] = Date.now(); saveWatch();
    notify(`${w.name}: ${hazardName(p.hz)} riski ${p.cls.n} (${Math.round(p.r)})`,
      `${E.describeHazard(srcOf(ev, p.hz), p.hz)}. ${E.buildActions(p.hz, p.lv, st.profile, !!w.isTurkey)[0]}`, w.id);
  }
}
