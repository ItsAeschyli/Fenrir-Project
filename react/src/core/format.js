import { L, LOC, EN, fmt, fmt1, fmt2, hm } from "./i18n.js";
export { fmt, fmt1, fmt2, hm };

export function windDirName(deg) {
  if (deg == null || isNaN(deg)) return L("Bilinmiyor", "Unknown");
  if (EN) return `From ${["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][Math.round((((deg % 360) + 360) % 360) / 45) % 8]} (${Math.round(deg)}°)`;
  const names = ["Kuzeyden", "Kuzeydoğudan (Poyraz)", "Doğudan", "Güneydoğudan", "Güneyden", "Güneybatıdan (Lodos)", "Batıdan", "Kuzeybatıdan"];
  const toNames = ["Güneye", "Güneybatıya", "Batıya", "Kuzeybatıya", "Kuzeye", "Kuzeydoğuya", "Doğuya", "Güneydoğuya"];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return `${names[idx]} → ${toNames[idx]} (${Math.round(deg)}°)`;
}
export function fmtIsoTr(ts) {
  if (!ts) return L("Veri yok", "No data");
  const d = new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  return d.toLocaleString(LOC, { dateStyle: "short", timeStyle: "short" });
}
export const shortPop = n => n >= 1e6 ? fmt1(n / 1e6) + L(" milyon", " million") : n >= 1e4 ? fmt(Math.round(n / 1000)) + L(" bin", " thousand") : fmt(n);
export const trDate = iso => new Date(iso + "T12:00:00").toLocaleDateString(LOC, { day: "numeric", month: "long", year: "numeric" });
