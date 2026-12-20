export const fmt = n => (n == null || isNaN(n)) ? "–" : Math.round(n).toLocaleString("tr-TR");
export const fmt1 = n => (n == null || isNaN(n)) ? "–" : (+n).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export function windDirName(deg) {
  if (deg == null || isNaN(deg)) return "Bilinmiyor";
  const names = ["Kuzeyden", "Kuzeydoğudan (Poyraz)", "Doğudan", "Güneydoğudan", "Güneyden", "Güneybatıdan (Lodos)", "Batıdan", "Kuzeybatıdan"];
  const toNames = ["Güneye", "Güneybatıya", "Batıya", "Kuzeybatıya", "Kuzeye", "Kuzeydoğuya", "Doğuya", "Güneydoğuya"];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return `${names[idx]} → ${toNames[idx]} (${Math.round(deg)}°)`;
}
export function fmtIsoTr(ts) {
  if (!ts) return "Veri yok";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  return d.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });
}
export const hm = ts => new Date(ts * 1000).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const shortPop = n => n >= 1e6 ? fmt1(n / 1e6) + " milyon" : n >= 1e4 ? fmt(Math.round(n / 1000)) + " bin" : fmt(n);
export const trDate = iso => new Date(iso + "T12:00:00").toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
