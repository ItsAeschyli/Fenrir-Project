// Paylaşım ve bildirim metinleri, izlenen yerlerin uyarıları.
import * as E from "../engine/engine.js";
import { EN, L, low, clock } from "./i18n.js";
import { st, bump, showToast, saveWatch } from "../state/store.js";
import { REPLAY } from "./places.js";
import { evalOf, nowSec, srcOf, overIn, currentHazard, personalBest, activeEntities, ALARM } from "./evaluate.js";
import { hazardName, hourLabel } from "./layers.js";

export const PLAIN = { age: "18-64", floodF: [], heatF: [] };

// prof = PLAIN: herkese uyan genel mesaj (sağlık bilgisi başkasına gitmesin); st.profile: kişiye özel
export function messageFor(ent, ch, prof = st.profile) {
  const ev = evalOf(ent), hz = currentHazard(ev, prof), hzR = ev.missing ? null : ev.R[hz], oneHour = st.hourIdx >= 0;
  if (hzR == null) return `Aiolus [${ent.name}]: ${E.buildActions(hz, null, prof, !!ent.isTurkey)[0]}`;
  const lbl = hazardName(hz), pr = E.personalRisk(hzR, prof, hz);
  const num = pr.mult > 1 ? L(`kişiye özel ${E.shown(pr.r)}/100, genel ${E.shown(hzR)}`, `personal ${E.shown(pr.r)}/100, general ${E.shown(hzR)}`) : `${E.shown(pr.r)}/100`;
  const acts = E.buildActions(hz, pr.lv, prof, !!ent.isTurkey, oneHour), worst = ev.at && ev.at[hz], ov = overIn(ev, hz);
  const tag = REPLAY ? `[${L("GEÇMİŞ OLAY", "PAST EVENT")} ${REPLAY.ev.gun}] ` : "";
  const why = E.describeHazard(srcOf(ev, hz), hz), where = ent.level === "district" && ent.provName ? `${ent.name}, ${ent.provName}`
    : worst ? L(`${ent.name} (en riskli ilçe ${worst.name}; uyarı olan ilçe ${ov.n}/${ov.of})`, `${ent.name} (riskiest district ${worst.name}; districts with a warning ${ov.n}/${ov.of})`) : ent.name;
  if (EN) {
    const risk = `${low(lbl)} risk is ${low(pr.cls.n)}`, when = oneHour ? `at ${hourLabel()}` : `in the next ${E.HOURS} hours`;
    if (ch === "push") return `${tag}${where}: ${risk} (${num}). ${acts[0]}`;
    if (ch === "sms") return `${tag}${where}: ${risk} ${when} (${num}). ${why}. ${acts[0]}${pr.lv >= 2 && ent.isTurkey ? " Emergency: 112." : ""} Aiolus model forecast, not an official warning.`;
    return `${tag}${where}: ${lbl} risk\n\nScore: ${E.shown(hzR)}/100${pr.mult > 1 ? `, personal ${E.shown(pr.r)}/100` : ""} (${pr.cls.n})\nWhy: ${why}\n\nWhat to do\n${acts.map(a => "• " + a).join("\n")}`;
  }
  if (ch === "push") return `${tag}${where}: ${lbl} riski ${pr.cls.n} (${num}). ${acts[0]}`;
  if (ch === "sms") return `${tag}${where}: ${oneHour ? `${hourLabel()} için` : `önümüzdeki ${E.HOURS} saatte`} ${low(lbl)} riski ${low(pr.cls.n)} (${num}). ${why}. ${acts[0]}${pr.lv >= 2 && ent.isTurkey ? " Acil: 112." : ""} Aiolus model tahmini, resmî uyarı değildir.`;
  return `${tag}${where}: ${lbl} riski\n\nPuan: ${E.shown(hzR)}/100${pr.mult > 1 ? `, kişiye özel ${E.shown(pr.r)}/100` : ""} (${pr.cls.n})\nNeden: ${why}\n\nNe yapmalı?\n${acts.map(a => "• " + a).join("\n")}`;
}
export const waLink = msg => "https://wa.me/?text=" + encodeURIComponent(msg);
export const smsLink = msg => "sms:?body=" + encodeURIComponent(msg);

// Kurumlar için: etkin kapsamda puanı 40+ olan ilk 20 yer
export function bulkMessage() {
  const highs = activeEntities().map(ent => {
    const ev = evalOf(ent), hz = currentHazard(ev, PLAIN); // kullanıcının sağlık bilgisi kurum metnini etkilemez
    return { ent, ev, hz, r: ev.missing ? null : ev.R[hz] };
  }).filter(x => x.r != null && x.r >= ALARM).sort((a, b) => b.r - a.r);
  if (!highs.length) return L("Bu görünümde puanı 40 ve üzeri olan yer yok.", "No place in this view scores 40 or above.");
  const h0 = Math.floor(nowSec() / 3600) * 3600;
  const span = st.hourIdx >= 0 ? hourLabel() : `${clock(h0)} – ${clock(h0 + E.HOURS * 3600)}`; // metin tek başına okunur: hangi saatler için olduğu yazmalı
  return `=== ${L("AIOLUS TOPLU UYARI TASLAĞI", "AIOLUS BULK WARNING DRAFT")}${REPLAY ? ` · ${L("GEÇMİŞ OLAY", "PAST EVENT")} (${REPLAY.ev.gun})` : ""} · ${span} (${highs.length} ${L("yer", "places")}${highs.length > 20 ? L(", ilk 20'si", ", first 20") : ""}) ===\n` +
    highs.slice(0, 20).map(x => `[${E.riskClass(x.r).n.toUpperCase()}] ${x.ent.name}${x.ev.at && x.ev.at[x.hz] ? ` (${L("en riskli ilçe", "riskiest district")} ${x.ev.at[x.hz].name}; ${L("uyarı olan ilçe", "districts with a warning")} ${overIn(x.ev, x.hz).n}/${overIn(x.ev, x.hz).of})` : ""}: ${hazardName(x.hz)} ${L("riski", "risk")} ${E.shown(x.r)}. ${E.describeHazard(srcOf(x.ev, x.hz), x.hz)}. ${E.buildActions(x.hz, E.riskLevel4(x.r), {}, !!x.ent.isTurkey, st.hourIdx >= 0)[0]}${x.ent.isTurkey ? L(" Acil: 112", " Emergency: 112") : ""}`).join("\n") +
    L("\n\nModel tahminidir; yayımlamadan önce resmî uyarılarla karşılaştırın.", "\n\nModel forecast; compare with official warnings before publishing.");
}

// ---------- İzleme ----------
export const isWatched = id => st.watch.list.some(x => x.id === id);
const canNotify = () => "Notification" in window;

export async function notify(title, body, tag) {
  if (!canNotify()) { showToast(L("Bu tarayıcı bildirim desteklemiyor.", "This browser does not support notifications."), 5000); return false; }
  if (Notification.permission === "default") await Notification.requestPermission();
  if (Notification.permission !== "granted") {
    showToast(L("Bildirim izni kapalı. Tarayıcının site ayarlarından açabilirsiniz.", "Notifications are blocked. You can allow them in the browser's site settings."), 5000);
    return false;
  }
  const n = new Notification(title, { body, tag, lang: L("tr", "en") });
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
  showToast(L(`${ent.name} izleniyor. Puan ${st.watch.thr} ve üzerine çıkınca bildirim gelir.`, `Watching ${ent.name}. You will be notified when the score reaches ${st.watch.thr}.`), 4000);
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
    notify(`${w.name}: ${hazardName(p.hz)} ${L("riski", "risk")} ${p.cls.n} (${E.shown(p.r)})`,
      `${E.describeHazard(srcOf(ev, p.hz), p.hz)}. ${E.buildActions(p.hz, p.lv, st.profile, !!w.isTurkey)[0]}`, w.id);
  }
}
