// Dil: metinler L("Türkçe", "English") çiftiyle yazılır. Dil değişince sayfa yeniden açılır; böylece hiçbir metin eski dilde kalmaz.
const stored = () => { try { return localStorage.getItem("aiolus_lang"); } catch { return null; } };
const asked = new URLSearchParams(location.search).get("lang");
export const LANG = (asked || stored()) === "en" ? "en" : "tr";
export const EN = LANG === "en";
export const L = (tr, en) => EN ? en : tr;
export const LOC = EN ? "en-GB" : "tr-TR";
export const low = s => EN ? s.toLowerCase() : s.toLocaleLowerCase("tr");
export const pct = x => EN ? `${x}%` : `%${x}`;

// Biçimlendiriciler bir kez kurulur: her sayı için yeniden kurmak zaman çizelgesini yavaşlatıyordu
const int = new Intl.NumberFormat(LOC), one = new Intl.NumberFormat(LOC, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const upTo1 = new Intl.NumberFormat(LOC, { maximumFractionDigits: 1 }), two = new Intl.NumberFormat(LOC, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const bad = n => n == null || isNaN(n);
export const fmt = n => bad(n) ? "–" : int.format(Math.round(n));
export const fmt1 = n => bad(n) ? "–" : one.format(+n);
export const fmt2 = n => bad(n) ? "–" : two.format(+n);
export const n1 = v => upTo1.format(+v);
const shortT = new Intl.DateTimeFormat(LOC, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const numT = new Intl.DateTimeFormat(LOC, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const clock = sec => bad(sec) ? "–" : shortT.format(new Date(sec * 1000));
// Yabancı ülkede saat iki türlü yazılır: önce sizin saatiniz, ayraçta oranın saati
export const clockAt = (sec, off) => bad(sec) || off == null || off === -60 * new Date(sec * 1000).getTimezoneOffset() ? clock(sec)
  : `${clock(sec)} (${L("orada", "local")} ${new Date((sec + off) * 1000).toISOString().slice(11, 16)})`;
export const hm = sec => bad(sec) ? "–" : numT.format(new Date(sec * 1000));
const order = new Intl.Collator(EN ? "en" : "tr");
export const byName = (a, b) => order.compare(a.name, b.name);

export function switchLang() {
  try { localStorage.setItem("aiolus_lang", EN ? "tr" : "en"); } catch { /* özel pencere */ }
  const u = new URL(location.href);
  u.searchParams.delete("lang");
  location.replace(u);
}

// Yerel sunucudan Türkçe gelen kısa metinler
const SERVER = {
  "Açık": "Clear", "Az Bulutlu": "Mostly clear", "Parçalı Bulutlu": "Partly cloudy", "Çok Bulutlu": "Cloudy",
  "Hafif Yağmurlu": "Light rain", "Yağmurlu": "Rain", "Kuvvetli Yağmurlu": "Heavy rain", "Karla Karışık Yağmurlu": "Sleet",
  "Hafif Kar Yağışlı": "Light snow", "Kar Yağışlı": "Snow", "Yoğun Kar Yağışlı": "Heavy snow",
  "Hafif Sağanak Yağışlı": "Light showers", "Sağanak Yağışlı": "Showers", "Kuvvetli Sağanak Yağışlı": "Heavy showers",
  "Mevzi Sağanak Yağışlı": "Scattered showers", "Dolu": "Hail", "Gökgürültülü Sağanak": "Thundershowers",
  "Kuvvetli Gökgürültülü Sağanak": "Severe thundershowers", "Sisli": "Fog", "Puslu": "Haze", "Dumanlı": "Smoke",
  "Rüzgârlı": "Windy", "Güneyli Kuvvetli Rüzgâr": "Strong southerly wind", "Kuzeyli Kuvvetli Rüzgâr": "Strong northerly wind",
  "Sıcak": "Hot", "Soğuk": "Cold",
  "MGM istasyonuna ulaşılamadı": "MGM station could not be reached", "Open-Meteo tahminine ulaşılamadı": "Open-Meteo forecast could not be reached",
  "Open-Meteo günlük ücretsiz hakkı doldu; 03:00'te yenilenir, o zamana dek son veri gösterilir": "Open-Meteo's free daily quota is used up; it renews at 03:00. The latest data is shown until then",
  "Open-Meteo saatlik sınırı doldu": "Open-Meteo hourly limit reached", "Open-Meteo dakikalık sınırı doldu, birazdan yeniden deneyin": "Open-Meteo minute limit reached, try again shortly",
  "Open-Meteo'ya ulaşılamadı (internet bağlantısını kontrol edin); son veri gösterilir": "Open-Meteo could not be reached (check your internet connection); the latest data is shown",
  "Open-Meteo yanıt vermedi": "Open-Meteo did not respond"
};
export const srv = s => !EN || !s ? s : s.split(" · ").map(x => SERVER[x] || x.replace("Türkiye", "Turkey").replace("Dünya", "World").replace("hava tahmini", "weather forecast").replace("hava kalitesi", "air quality").replace("rüzgâr karşılaştırması", "wind check")).join(" · ");

// Ülke kayıtlarındaki bölge türleri
const KIND = {
  "Mahalle": "Neighbourhood", "İl": "Province", "İlçe": "District", "Eyalet": "State", "İl / Eyalet": "Province / State", "İlçe / Alt Bölge": "District / Subregion", "Bölge": "Region", "Vilayet": "Governorate", "Valilik": "Governorate", "Voyvodalık": "Voivodeship", "Emirlik": "Emirate",
  "Özerk Bölge": "Autonomous region", "Ülke": "Country", "Şehir": "City", "Belediye": "Municipality", "Alt İlçe": "Subdistrict", "Alt Bölge": "Subregion"
};
export const kind = s => EN ? [...new Set(s.split(" / ").map(w => KIND[w] || w))].join(" / ") : s;
// Sayının yanındaki tür adı: İngilizcede çoğul yazılır
export const kinds = (n, s) => !EN || n === 1 ? kind(s) : kind(s).split(" / ")[0].replace(/y$/, "ie") + "s";
