// Leaflet haritasına dışarıdan verilen komutlar (odaklan, yakınlaştır). Harita nesnesini MapView kaydeder.
import { st } from "../state/store.js";

let map = null, firstFit = true;
export const setMap = m => { map = m; firstFit = true; };
export const getZoom = () => map ? map.getZoom() || 3 : 3;
export const zoomBy = d => map && map.setZoom(map.getZoom() + d);
export const flyTo = (lat, lon, zoom) => { if (map) map.setView([lat, lon], zoom); };

function fitBox(bb) {
  const legend = document.querySelector(".map-legend");
  map.fitBounds([[bb[1], bb[0]], [bb[3], bb[2]]], window.innerWidth <= 820
    ? { paddingTopLeft: [8, 60], paddingBottomRight: [50, 24 + (legend ? legend.offsetHeight : 0)], animate: !firstFit }
    : { paddingTopLeft: [28, 68], paddingBottomRight: [56, 28], animate: !firstFit });
  firstFit = false;
}
export function fitEntity(ent) {
  if (!map || !ent) return;
  if (ent.bbox && ent.bbox.length === 4) fitBox(ent.bbox);
  else if (ent.lat != null && ent.lon != null) flyTo(ent.lat, ent.lon, ent.level === "point" ? 13 : ent.level === "mahalle" ? 14 : 10);
}
export function fitCountry(c) {
  if (!map || !c) return;
  if (c.bbox && c.bbox.length === 4) fitBox(c.bbox);
  else flyTo(c.lat, c.lon, c.zoom || 5);
}
export function focusSelected() {
  if (st.selected) return fitEntity(st.selected);
  if (st.gpsPos) return flyTo(st.gpsPos.lat, st.gpsPos.lng, 12);
  if (st.activeDist) return fitEntity(st.activeDist);
  if (st.activeProv) return fitEntity(st.activeProv);
  if (st.activeCountry) return fitCountry(st.activeCountry);
  flyTo(28, 22, 3);
}
