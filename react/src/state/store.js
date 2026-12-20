// Uygulamanın tek durum deposu. React bileşenleri useStore() ile dinler, eylemler st'yi değiştirip haber verir.
//   bump()    : paneller yeniden çizilir
//   changed() : paneller ve harita yeniden çizilir
import { useSyncExternalStore } from "react";
import { DEFAULT_CFG, normName } from "../engine/engine.js";

export const THEMES = [
  { id: "solar-aegean", name: "Güneşli Ege", mode: "light", dots: ["#fdf6ec", "#c96806", "#d94e14"] },
  { id: "storm-night", name: "Fırtına Gecesi", mode: "dark", dots: ["#0b131e", "#38bdf8", "#0ea5e9"] },
  { id: "aegean-breeze", name: "Ege İmbatı", mode: "light", dots: ["#eff7f9", "#0e7490", "#0284c7"] },
  { id: "terracotta-topo", name: "Topografik Terracotta", mode: "light", dots: ["#f7f1e8", "#b84214", "#b45309"] },
  { id: "radar-ops", name: "Kuzey Radarı", mode: "dark", dots: ["#0a0f14", "#10b981", "#2dd4bf"] },
  { id: "dusk-horizon", name: "Alacakaranlık", mode: "dark", dots: ["#16111d", "#f59e0b", "#fb923c"] }
];
export const emptyProfile = () => ({ age: "18-64", floodF: [], heatF: [], ch: "sms" });

const read = k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const readText = k => { try { return localStorage.getItem(k); } catch { return null; } };
export const save = (k, v) => { try { localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); } catch { /* özel pencere */ } };
export const forget = k => { try { localStorage.removeItem(k); } catch { /* özel pencere */ } };

const qs = new URLSearchParams(location.search);
const LAYER_IDS = ["flood", "composite", "rain", "twi", "slope", "heat", "wind", "frost", "vuln", "density", "aq"];
const pick = (v, ok, dflt) => ok(v) ? v : dflt;

export const st = {
  // görünüm
  theme: pick(qs.get("theme") || readText("aiolus_theme"), v => THEMES.some(t => t.id === v), "solar-aegean"),
  expert: (qs.get("mode") || readText("aiolus_mode")) === "uzman",
  tab: "map",
  sideCollapsed: false,
  sideMobileOpen: false,
  drawerOpen: true,
  drawerExpanded: false,
  openCards: new Set((qs.get("open") || "").split(",").map(s => s.trim()).filter(Boolean)),
  toast: "",
  sync: { mode: "ok", text: "İlk veri bekleniyor…" },
  srcStatus: "Tahminler okunuyor…",
  cacheText: "Hesaplanıyor…",
  updating: false,
  ready: false,
  bootError: "",
  // kapsam ve seçim
  scope: "world",
  activeCountry: null,
  activeProv: null,
  activeDist: null,
  selected: null,
  point: null,      // serbest nokta işareti
  gpsPos: null,
  distLoading: false,
  distMsg: "",
  // harita
  layer: pick(qs.get("layer"), v => LAYER_IDS.includes(v), "composite"),
  baseType: "roadmap",
  opacity: 0.72,
  hourIdx: -1,
  opts: { borders: true, flow: true, wind: true, front: true, labels: false },
  // veri ve model
  scenario: "live",
  rankSort: "score",
  cfg: Object.assign({}, DEFAULT_CFG, read("aiolus_cfg3")),
  profile: Object.assign(emptyProfile(), read("aiolus_profile")),
  watch: Object.assign({ thr: 40, list: [], sent: {} }, read("aiolus_watch")),
  proof: { running: false, status: "", result: null }
};

// Adres satırından gelen ilk istekler
const scen = qs.get("scen");
export const init = {
  country: qs.get("country") ? qs.get("country").toUpperCase() : qs.get("scope") === "turkey" ? "TR" : null,
  region: qs.get("region") ? normName(qs.get("region")) : null,
  district: qs.get("district") ? normName(qs.get("district")) : null,
  world: qs.get("scope") === "world",
  replay: scen && /^\d{4}-\d{2}-[a-z]+$/.test(scen) ? scen : null
};

export const isDarkTheme = () => THEMES.find(t => t.id === st.theme)?.mode === "dark";

let snap = { ui: 0, map: 0 };
const listeners = new Set();
const emit = () => listeners.forEach(f => f());
export function bump() { snap = { ui: snap.ui + 1, map: snap.map }; emit(); }
export function changed() { snap = { ui: snap.ui + 1, map: snap.map + 1 }; emit(); }
const subscribe = f => { listeners.add(f); return () => listeners.delete(f); };
export const useStore = () => useSyncExternalStore(subscribe, () => snap);

let toastTimer = null;
export function showToast(msg, ms = 0) {
  clearTimeout(toastTimer);
  st.toast = msg || "";
  bump();
  if (msg && ms) toastTimer = setTimeout(() => showToast(""), ms);
}

export const saveProfile = () => save("aiolus_profile", st.profile);
export const saveCfg = () => save("aiolus_cfg3", st.cfg);
export const saveWatch = () => save("aiolus_watch", st.watch);

export function applyAppearance() {
  const el = document.documentElement;
  el.dataset.theme = st.theme;
  el.dataset.mode = st.expert ? "uzman" : "sade";
}
