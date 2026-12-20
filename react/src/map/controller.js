// Leaflet haritasına dışarıdan verilen komutlar (odaklan, yakınlaştır). Harita nesnesini MapView kaydeder.
import { st, isPhone } from "../state/store.js";

let map = null, firstFit = true, waiting = null, last = null; // last: son odak ve anı
let resizeRaf = 0, resizeTimer = 0;
export const setMap = m => {
  map = m; firstFit = true; waiting = null;
  if (resizeRaf) { cancelAnimationFrame(resizeRaf); resizeRaf = 0; }
  if (resizeTimer) { clearTimeout(resizeTimer); resizeTimer = 0; }
};
// Sekme arka planda açıldıysa haritanın boyutu sıfırdır; odaklama, harita görünür olunca yapılır
const noSize = () => { if (!map) return true; const s = map.getSize(); return s.x < 40 || s.y < 40; };
function applyResize() {
  if (!map) return;
  map.invalidateSize({ pan: false, animate: false, debounceMoveend: true });
  if (noSize()) return;
  // Panel yerleşirken boyut değişirse az önceki odak yeni boyuta göre yinelenir
  if (waiting || (last && Date.now() - last.at < 2000)) { const f = waiting || (() => fitBox(last.bb, false)); waiting = null; f(); }
}
export function mapResized() {
  if (!map) return;
  // Pencere ya da panel büyütülüp küçültülürken her karede tam yeniden çizim yerine birleştirilir
  if (!resizeRaf) {
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      if (map) map.invalidateSize({ pan: false, animate: false, debounceMoveend: true });
    });
  }
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { resizeTimer = 0; applyResize(); }, 110);
}
export const getZoom = () => map ? map.getZoom() || 3 : 3;
export const zoomBy = d => map && map.setZoom(map.getZoom() + d);

// Telefonda alt panelin üç boyu (piksel). Harita panelin altında da sürer, boyutu değişmez
const sideways = () => window.innerHeight <= 500 && window.innerWidth >= 560; // yan çevrilmiş telefonda panel solda durur
export function sheetPx(v = st.sheet) {
  const sec = document.querySelector(".loc-drawer"), H = sec?.parentElement.clientHeight || 0;
  const peek = document.querySelector(".drawer-grab")?.offsetHeight || 84;
  if (v === "peek") return peek;
  if (sideways()) return H - 8;
  const half = Math.max(peek + 60, Math.round(H * 0.5));
  return v === "full" ? Math.max(half, H - 66) : half;
}
// Aramanın ve panelin örttüğü kenarlar: odak, haritanın görünen parçasına yapılır
function covered() {
  const open = st.sheet !== "peek", legend = open && window.innerHeight <= 700 ? 34 : 108;
  if (sideways()) return { top: 116, bottom: legend, left: open ? document.querySelector(".loc-drawer").offsetWidth + 10 : 10, right: 64 };
  return { top: st.scenario === "live" ? 112 : 136, bottom: sheetPx(open ? "half" : "peek") + legend, left: 10, right: 10 };
}

export function flyTo(lat, lon, zoom) {
  waiting = last = null;
  if (!map) return;
  if (!isPhone()) return map.setView([lat, lon], zoom);
  const c = covered(), p = map.project([lat, lon], zoom);
  map.setView(map.unproject(p.add([(c.right - c.left) / 2, (c.bottom - c.top) / 2]), zoom), zoom);
}

// Yerin ekrana sığdığı yakınlık
export function fitZoom(ent) {
  if (!map || noSize() || !ent?.bbox) return 99;
  const [x0, y0, x1, y1] = ent.bbox, c = isPhone() && covered();
  return map.getBoundsZoom([[y0, x0], [y1, x1]], false, c ? [c.left + c.right, c.top + c.bottom] : [84, 96]);
}

function fitBox(bb, fresh = true) {
  if (noSize()) { waiting = () => fitBox(bb); return; }
  waiting = null;
  if (fresh) last = { bb, at: Date.now() };
  const c = isPhone() && covered();
  map.fitBounds([[bb[1], bb[0]], [bb[3], bb[2]]], c
    ? { paddingTopLeft: [c.left, c.top], paddingBottomRight: [c.right, c.bottom], animate: fresh && !firstFit }
    : { paddingTopLeft: [28, 68], paddingBottomRight: [56, 28], animate: fresh && !firstFit });
  firstFit = false;
}
export function fitEntity(ent) {
  if (!map || !ent) return;
  if (ent.bbox && ent.bbox.length === 4) fitBox(ent.bbox);
  else if (ent.lat != null && ent.lon != null) flyTo(ent.lat, ent.lon, ent.level === "point" ? 13 : 10);
}
export function fitCountry(c) {
  if (!map || !c) return;
  if (c.bbox && c.bbox.length === 4) fitBox(c.bbox);
  else flyTo(c.lat, c.lon, c.zoom || 5);
}
export function focusSelected() {
  if (st.selected) return fitEntity(st.selected);
  if (st.gpsPos) return flyTo(st.gpsPos.lat, st.gpsPos.lng, 12);
  if (st.activeProv) return fitEntity(st.activeProv);
  if (st.activeCountry) return fitCountry(st.activeCountry);
  flyTo(28, 22, 3);
}
