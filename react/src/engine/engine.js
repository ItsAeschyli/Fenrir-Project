// Risk motoru: yalnız hesap, ekranla bağı yok. Eşikler MGM, NOAA, EPA ve DSÖ sınıflarıdır.
import { EN, L, low, n1, clockAt } from "../core/i18n.js";

// Bakılan süre (saat). Olay tekrarında 48: kayıt olaydan bir gün önce öğlen başlar, olay gününün sonu 36 saat ileridedir
export let HOURS = 24;
export const setHours = n => { HOURS = n; };

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const r1 = v => Math.round(v * 10) / 10; // toFixed'ten çok daha hızlı
const nrm = (v, a, b) => clamp((v - a) / (b - a || 1));
// Eşik tablosunda doğrusal ara değer: [[x, y], …]
const interp = (tb, x) => {
  if (x == null || !Number.isFinite(x)) return 0;
  if (x <= tb[0][0]) return tb[0][1];
  for (let i = 1; i < tb.length; i++) {
    if (x <= tb[i][0]) return tb[i - 1][1] + (tb[i][1] - tb[i - 1][1]) * (x - tb[i - 1][0]) / (tb[i][0] - tb[i - 1][0]);
  }
  return tb[tb.length - 1][1];
};

// Tehlike puanının basamakları (0,2 / 0,4 / 0,6 / 0,8) resmî sınıf sınırlarına oturur:
const SCALE = {
  rain12: [[0, 0], [6, 0.08], [21, 0.20], [51, 0.40], [76, 0.60], [101, 0.80], [150, 1]], // MGM 12 saatlik yağış sınıfları (mm)
  rainRec: [[0.25, 0], [0.5, 0.35], [0.75, 0.6], [1, 0.85], [1.4, 1]],                      // ilin günlük yağış rekoruna oran
  drain: [[0.25, 0], [0.5, 0.2], [1, 0.6], [1.5, 0.8], [2.2, 1]],                           // kısa süreli yağış / drenaj kapasitesi
  gust: [[35, 0], [50, 0.2], [70, 0.4], [90, 0.6], [130, 0.8], [160, 1]],                   // hamle uyarı eşikleri (km/sa): 50 DWD; 70 / 90 / 130 AEMET sarı, turuncu, kırmızı
  heat: [[26, 0], [27, 0.1], [32, 0.3], [41, 0.6], [54, 0.9], [60, 1]],                     // NOAA hissedilen sıcaklık (°C)
  heatAnom: [[0, 0], [3, 0.2], [5, 0.4], [10, 0.8], [13, 1]],                               // MGM sıcak dalgası: normalin üstü (°C)
  coldAnom: [[2, 0], [5, 0.2], [9, 0.45], [12, 0.65], [16, 0.9], [20, 1]],                  // tek gecelik normalden sapma (°C)
  coldAbs: [[-40, 1], [-30, 0.7], [-20, 0.35], [-10, 0]],                                   // donma tehlikesi (°C)
  pm25: [[5, 0], [9, 0.1], [15, 0.2], [35.4, 0.4], [55.4, 0.6], [125.4, 0.8], [225, 1]]     // DSÖ 24 sa kılavuzu (15) ve EPA 2024 sınıfları (µg/m³)
};

const normName = s => String(s || "")
  .toLocaleLowerCase("tr")
  .replace(/[çğıöşüâîû]/g, c => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" }[c] || c))
  .replace(/i̇/g, "i")
  .replace(/[^a-z0-9]/g, "");

const PROV_ALIAS = { afyon: "afyonkarahisar", icel: "mersin", hakkari: "hakkari", kahramanmaras: "kahramanmaras", sanliurfa: "sanliurfa" };
const normProv = s => { const k = normName(s).replace(/ili$|il$|province$/, ""); return PROV_ALIAS[k] || k; };
const normMah = s => normName(s).replace(/(mahallesi|mahalle|mah|koyu|koy)$/, "");

const HAZARDS = [
  { k: "flood", n: L("Yağış & Sel Riski", "Rain & flood risk"), short: L("Sel", "Flood") },
  { k: "heat",  n: L("Aşırı Sıcak / Sağlık", "Extreme heat / health"), short: L("Sıcak", "Heat") },
  { k: "wind",  n: L("Fırtına / Rüzgâr", "Storm / wind"), short: L("Rüzgâr", "Wind") },
  { k: "frost", n: L("Don / Buzlanma", "Frost / ice"), short: L("Don", "Frost") },
  { k: "aq",    n: L("Hava Kirliliği (PM2.5)", "Air pollution (PM2.5)"), short: L("Hava kirliliği", "Air pollution") },
  { k: "hail",  n: L("Gök gürültülü fırtına / dolu", "Thunderstorm / hail"), short: L("Yıldırım", "Lightning") }
];

const MISSING_COLOR = "#9ca3af";
const MISSING_CLASS = { t: null, n: L("Veri yok", "No data"), short: L("Veri yok", "No data"), c: MISSING_COLOR, txt: "#1f2937" };

const RISK_CLASSES = [
  { t: 0,  n: L("Çok Düşük", "Very Low"), short: L("Normal", "Normal"),    c: "#5eb07a", txt: "#0d2917" },
  { t: 20, n: L("Düşük", "Low"),     short: L("Dikkat", "Watch"),    c: "#eab308", txt: "#2b2000" },
  { t: 40, n: L("Orta", "Moderate"),      short: L("Hazırlık", "Prepare"),  c: "#f97316", txt: "#2e1000" },
  { t: 60, n: L("Yüksek", "High"),    short: L("Yüksek", "High"),    c: "#dc2626", txt: "#ffffff" },
  { t: 80, n: L("Çok Yüksek", "Very High"),short: L("Acil", "Emergency"),      c: "#881337", txt: "#ffffff" }
];

const riskClass = r => {
  if (r == null || !Number.isFinite(r)) return MISSING_CLASS;
  let c = RISK_CLASSES[0];
  for (const x of RISK_CLASSES) if (r >= x.t) c = x;
  return c;
};
// Ekranda görünen tam sayı: yuvarlama puanı bir üst sınıfa taşımaz (79,6 L("Yüksek", "High")tir, 80 diye yazılmaz)
const shown = r => r == null || !Number.isFinite(r) ? null : riskClass(Math.round(r)) === riskClass(r) ? Math.round(r) : Math.floor(r);
const riskLevel4 = r => r >= 60 ? 3 : r >= 40 ? 2 : r >= 20 ? 1 : 0;

// Varsayılan Aiolus v2.0 parametreleri (Algoritma sekmesinden canlı değiştirilebilir)
const DEFAULT_CFG = {
  alpha: 0.30,  // Yer etkisi: nüfus/kırılganlık/arazi puanı en çok bu oranda değiştirir
  wE: 40,       // Maruziyet ağırlığı
  wV: 35,       // TÜİK Kırılganlık ağırlığı
  wT: 25,       // Topografik duyarlılık ağırlığı
  nb: 0.85,     // Yakın çevre (25 km) payı: yağışın yer hatası
  dcap: 20,     // Kentsel drenaj kapasitesi (mm/sa)
  amc: "oto",   // Zemin nemi: oto | I | II | III
  ant24: 20,    // AMC III 24 saatlik yağış eşiği (mm)
  smThr: 0.35,  // AMC III toprak nemi eşiği
  breeze: 1.0   // Kıyı serinletme katsayısı
};

// --- 1. Ulusal Sabit Ölçekli Maruziyet E in [0,1] (TÜİK ADNKS) ---
function exposureE(pop, areaKm2) {
  const p = Math.max(100, pop == null || isNaN(pop) ? 1000 : Number(pop));
  const a = Math.max(0.05, Number(areaKm2) || 10);
  const dens = p / a;
  const eDens = clamp((Math.log10(Math.max(dens, 10)) - 1) / 3.602); // 10 -> 40,000 kişi/km²
  const ePop  = clamp((Math.log10(Math.max(p, 1000)) - 3) / 3.5);    // 1k -> 3.16M kişi
  return clamp(0.70 * eDens + 0.30 * ePop);
}

// --- Geçirimsizlik g in [0,1] ---
function imperviousness(entity) {
  if (entity.impOverride != null && !isNaN(entity.impOverride)) {
    const v = entity.impOverride > 1 ? entity.impOverride / 100 : entity.impOverride;
    return { val: clamp(v), src: L("Yüklenen CSV", "Uploaded CSV") };
  }
  const e = exposureE(entity.pop, entity.area);
  const areaFactor = 1 - nrm(Math.log10(Math.max(entity.area || 50, 0.05)), -1, 3.2);
  const val = clamp(0.10 + 0.58 * e + 0.22 * areaFactor);
  return { val, src: L("Vekil (yoğunluk)", "Proxy (density)") };
}

// --- 2. Türkiye Geneli TÜİK Demografik & Sosyoekonomik Kırılganlık V_h in [0,1] ---
const VULN_WEIGHTS = {
  general: { p65: 0.26, p04: 0.10, hh: 0.14, sege: 0.24, yapi: 0.14, saglik: 0.12 },
  flood:   { p65: 0.16, p04: 0.10, hh: 0.14, sege: 0.24, yapi: 0.26, saglik: 0.10 },
  heat:    { p65: 0.32, p04: 0.12, hh: 0.16, sege: 0.18, yapi: 0.10, saglik: 0.12 }
};

function vulnerabilityV(entity, hazardKey = "general") {
  const wt = VULN_WEIGHTS[hazardKey] || VULN_WEIGHTS.general;
  const imp = imperviousness(entity).val;

  // 65+ (TR: %3.8 Şırnak -> %21.7 Sinop)
  const v65 = entity.p65 != null ? nrm(entity.p65, 3, 23) : null;
  // 0-4 (TR: %3.6 -> %13.5)
  const v04 = entity.p04 != null ? nrm(entity.p04, 3, 14) : null;
  // Hanehalkı: çift yönlü — <=2.65 yalnız yaşlı izolasyonu, >=3.8 kalabalık hane bağımlılık yükü
  let vHH = null;
  if (entity.hh != null) {
    const iso = nrm(2.85 - entity.hh, 0, 0.45);    // 2.85 -> 2.40 arttıkça izolasyon
    const crowd = nrm(entity.hh, 3.2, 4.9);        // 3.2 -> 4.9 arttıkça kalabalık hane
    vHH = hazardKey === "heat"
      ? clamp(0.65 * iso + 0.35 * crowd)
      : clamp(0.35 * iso + 0.65 * crowd);
  }
  // SEGE-2022 (1 en gelişmiş -> 0.10, 6 en kırılgan -> 1.00)
  const vSege = entity.sege != null ? clamp((entity.sege - 1) / 5 * 0.9 + 0.10) : null;
  // Yapı / geçirimsizlik (+ opsiyonel eski bina oranı CSV)
  const vYapi = entity.binaEski != null
    ? clamp(0.55 * nrm(entity.binaEski, 10, 80) + 0.45 * imp)
    : clamp(0.65 * imp + 0.35 * (vSege ?? 0.5));
  // Sağlık / kronik / klima / yeşil alan
  let vSag = null;
  if (entity.kronik != null || entity.klimasiz != null || entity.yesil != null) {
    let s = 0, c = 0;
    if (entity.kronik != null)   { s += nrm(entity.kronik, 6, 30); c++; }
    if (entity.klimasiz != null) { s += nrm(entity.klimasiz, 5, 75); c++; }
    if (entity.yesil != null)    { s += 1 - nrm(entity.yesil, 0.5, 15); c++; }
    vSag = s / c;
  } else if (vSege != null) {
    vSag = clamp(0.6 * vSege + 0.4 * (v65 ?? 0.45));
  }

  const parts = { p65: v65, p04: v04, hh: vHH, sege: vSege, yapi: vYapi, saglik: vSag };
  let num = 0, den = 0;
  for (const k in wt) {
    if (parts[k] != null && !isNaN(parts[k])) { num += wt[k] * parts[k]; den += wt[k]; }
  }
  const val = den > 0 ? clamp(num / den) : 0.5;
  return {
    val,
    parts,
    src: entity.vSrc || L("Kaynak belirtilmedi", "Source not given")
  };
}

// --- 3. Topolojik Duyarlılık ve Islaklık İndeksi (TWI) ---
function computeTWI(slopePct, relElevM, accCount, basinRisk = 0.65) {
  const sl = slopePct != null ? Math.max(0, slopePct) : 6.0;
  const rel = relElevM != null ? relElevM : 0;
  const acc = Math.max(1, accCount || 1);
  const accTerm = acc > 1 ? clamp(Math.log(acc + 1) / Math.log(50)) : 0.15;
  const depTerm = clamp(-rel / 12, -0.4, 1);
  const flatTerm = 1 - clamp(sl / 20);
  const twi = clamp(0.32 + 0.28 * accTerm + 0.22 * depTerm + 0.18 * flatTerm);
  const topoFlood = clamp(0.55 * twi + 0.25 * (basinRisk ?? 0.65) + 0.20 * flatTerm);
  return { twi, topoFlood, flat: flatTerm };
}

// Sel için arazi payı: dik havza (ani sel), yukarı havzanın büyüklüğü (dere taşkını), düz taban (göllenme)
function floodTerrain(entity, topo) {
  if (!entity.hv) return topo.topoFlood;
  const [own, area, basinSlope] = entity.hv;
  return clamp(0.5 * nrm(basinSlope, 3, 25) + 0.3 * nrm(Math.log10(Math.max(10, area)), 1, 3.2) + 0.2 * (1 - nrm(entity.slope ?? own, 1, 12)));
}

// --- 4. SCS-CN Sel & Yüzey Akışı Modeli (saatlik seri) ---
function cnFor(imp, slopePct, amc) {
  const cnp = 68 + 0.35 * Math.min(30, Math.max(0, slopePct || 0));
  let cn = 98 * imp + cnp * (1 - imp);
  if (amc === "I") cn = cn / (2.281 - 0.01281 * cn);
  else if (amc === "III") cn = cn / (0.427 + 0.00573 * cn);
  return clamp(cn, 35, 98.8);
}

const scsQ = (P, S) => { const Ia = 0.2 * S; return P > Ia ? ((P - Ia) ** 2) / (P - Ia + S) : 0; };

function detectAMC(past24mm, soilMoisture, cfg, rainObj = null) {
  if (cfg.amc && cfg.amc !== "oto") return cfg.amc;
  const p24 = past24mm || 0;
  if (soilMoisture != null) {
    if (p24 >= cfg.ant24 || soilMoisture >= cfg.smThr) return "III";
    if (p24 < 5 && soilMoisture < 0.15) return "I";
    return "II";
  }
  const rh = rainObj && rainObj.rh != null ? rainObj.rh : null;
  const clouds = rainObj && rainObj.clouds != null ? rainObj.clouds : null;
  if (p24 >= cfg.ant24 || (rh != null && clouds != null && rh >= 85 && clouds >= 75 && p24 >= 2)) return "III";
  if (p24 < 2 && rh != null && rh < 38) return "I";
  return "II";
}

// p: yerel saatlik yağış, u: yukarı havzanın ağırlıklı ortalama yağışı, rec: ilin günlük yağış rekoru
function computeFloodSeries(entity, rainObj, cfg = DEFAULT_CFG) {
  if (!rainObj || !Array.isArray(rainObj.p) || !rainObj.p.length) return null;
  const pArr = rainObj.p, uArr = rainObj.u || null, nb = rainObj.nb || null, rec = rainObj.rec || null;
  const ni = Math.max(0, Math.min(pArr.length - 1, rainObj.ni || 0));
  let past24 = 0;
  for (let k = Math.max(0, ni - 24); k < ni; k++) past24 += (pArr[k] || 0);

  const imp = imperviousness(entity).val;
  const slope = entity.slope != null ? entity.slope : 6.0;
  const amc = detectAMC(past24, rainObj.sm, cfg, rainObj);
  const cn = cnFor(imp, slope, amc);
  const S = 25400 / cn - 254;
  const { twi, flat } = computeTWI(slope, entity.rel ?? 0, entity.acc || 1, entity.basin);

  const cumOf = a => { const c = [0]; for (let i = 0; i < pArr.length; i++) c.push(c[i] + Math.max(0, a[i] || 0)); return c; };
  const cP = cumOf(pArr), cU = uArr ? cumOf(uArr) : cP;
  const roll = (c, t, h) => c[t + 1] - c[Math.max(0, t + 1 - h)];

  const end = Math.min(pArr.length - 1, ni + HOURS - 1);
  const ser = [];
  let mx = null, pk = { p: 0, t: ni, k: 0 };
  let lWarn = null, lPrep = null, lEmerg = null;
  for (let t = ni; t <= end; t++) {
    const p = Math.max(0, pArr[t] || 0);
    // Yakın çevre: yağış kütlesi tahminde çoğu kez 10-25 km yana kayar; farkın bir payı eklenir
    const l12 = Math.max(roll(cP, t, 12), roll(cU, t, 12)), l24 = Math.max(roll(cP, t, 24), roll(cU, t, 24));
    const nb12 = nb ? nb.r12[t] : 0, nb24 = nb ? nb.r24[t] : 0;
    const r12 = l12 + cfg.nb * Math.max(0, nb12 - l12), r24 = l24 + cfg.nb * Math.max(0, nb24 - l24);
    // 1) Havza seli: 12 saatlik sınıf (24 saatlik toplamın 12 saatlik karşılığı /1,5) ve ilin rekoruna oran
    const abs = interp(SCALE.rain12, Math.max(r12, r24 / 1.5));
    const rel = rec ? interp(SCALE.rainRec, r24 / rec) : 0;
    const base = rel > abs ? (abs + rel) / 2 : abs;
    // Yağışın akışa geçen payı: ıslak zemin, betonlaşma ve eğim artırır (SCS-CN)
    const c = r24 > 0 ? scsQ(r24, S) / r24 : 0;
    const hBasin = clamp(base * (0.8 + 0.6 * c));
    // 2) Kent seli: kısa süreli şiddet drenajı aşarsa
    const hUrban = imp * interp(SCALE.drain, Math.max(p / cfg.dcap, roll(cP, t, 3) / (2 * cfg.dcap)));
    const h = clamp(Math.max(hBasin, hUrban) + 0.25 * Math.min(hBasin, hUrban));
    const fi = r1(h * 100), k = t - ni;
    const pt = { t, k, p: r1(p), h, fi, r12: r1(l12), r24: r1(l24), n12: r1(nb12), u12: r1(roll(cU, t, 12)), rel: rec ? l24 / rec : null, c: Math.round(c * 100) / 100, urban: hUrban > hBasin };
    ser.push(pt);
    if (!mx || h > mx.h) mx = pt;
    if (p > pk.p) pk = { p: pt.p, t, k };
    if (lWarn == null && fi >= 20) lWarn = k;
    if (lPrep == null && fi >= 40) lPrep = k;
    if (lEmerg == null && fi >= 60) lEmerg = k;
  }
  return {
    amc, cn: Math.round(cn), S: +S.toFixed(1), twi, flat, imp, past24: +past24.toFixed(1),
    ser, mx, pk, lead: { warn: lWarn, prep: lPrep, emerg: lEmerg }, t0: rainObj.t0, ni
  };
}

// --- 5. NOAA Rothfusz Isı İndeksi (°C) & Aşırı Sıcak Tehlikesi ---
function heatIndexC(T, RH) {
  const F = T * 9 / 5 + 32;
  let HI = 0.5 * (F + 61 + (F - 68) * 1.2 + RH * 0.094);
  if ((HI + F) / 2 >= 80) {
    HI = -42.379 + 2.04901523 * F + 10.14333127 * RH - 0.22475541 * F * RH
      - 0.00683783 * F * F - 0.05481717 * RH * RH
      + 0.00122874 * F * F * RH + 0.00085282 * F * RH * RH - 0.00000199 * F * F * RH * RH;
    if (RH < 13 && F >= 80 && F <= 112) HI -= ((13 - RH) / 4) * Math.sqrt((17 - Math.abs(F - 95)) / 17);
    else if (RH > 85 && F >= 80 && F <= 87) HI += ((RH - 85) / 10) * ((87 - F) / 5);
  }
  return (HI - 32) * 5 / 9;
}

// Hissedilen sıcaklık sınıfı + mevsim normalinin ne kadar üstünde olduğu + soğumayan geceler
function heatH(hi, tmin, anom, persist) {
  const a = interp(SCALE.heat, hi);
  return clamp((Math.max(a, 0.6 * a + 0.4 * anom) + (a > 0.25 ? 0.12 * nrm(tmin, 20, 29) : 0)) * persist);
}

// Don: yalnızca 1°C altında. Buzlanma payı sınırlı; asıl puan o yerin o aydaki normalinden sapmadan gelir
function frostH(tmin, nMin) {
  if (tmin == null || tmin >= 1) return 0;
  const ice = 0.22 * nrm(1 - tmin, 0, 6);
  const cold = Math.max(interp(SCALE.coldAnom, nMin != null ? nMin - tmin : 0), interp(SCALE.coldAbs, tmin));
  return clamp(ice + (1 - ice) * cold);
}

function computeHeat(entity, wx, cfg = DEFAULT_CFG) {
  if (!wx) return null;
  const imp = imperviousness(entity).val;
  const cst = entity.coast != null ? entity.coast : 25;
  const dz = entity.dz || 0;
  if (Array.isArray(wx.hT) && Array.isArray(wx.hRH) && wx.hT.length >= 24) {
    const n = Math.min(72, wx.hT.length);
    const HI = [], TT = [];
    for (let h = 0; h < n; h++) {
      const t = h % 24;
      const night = (Math.cos(2 * Math.PI * (t - 3) / 24) + 1) / 2;
      const dayw = Math.max(0, Math.cos(2 * Math.PI * (t - 15) / 24));
      const uhi = imp * (1.0 + 1.8 * night);
      const br = cfg.breeze * 2.0 * Math.exp(-cst / 2.2) * dayw;
      const Tm = wx.hT[h] - 0.0065 * dz + uhi - br;
      const RH = clamp(wx.hRH[h] - 5 * imp + 8 * Math.exp(-cst / 2.2) * dayw, 8, 98);
      TT.push(r1(Tm));
      HI.push(r1(heatIndexC(Tm, RH)));
    }
    const daily = [];
    let streak = 0;
    for (let dd = 0; dd * 24 < n; dd++) {
      let himax = -99, tmin = 99, hh = 15;
      for (let h = dd * 24; h < Math.min(n, dd * 24 + 24); h++) {
        if (HI[h] > himax) { himax = HI[h]; hh = h % 24; }
        if (TT[h] < tmin) tmin = TT[h];
      }
      streak = himax >= 32 ? streak + 1 : 0;
      const persist = streak === 0 ? 0.9 : [0.92, 0.97, 1.0][Math.min(streak, 3) - 1];
      const tDay = Math.max(...TT.slice(dd * 24, Math.min(n, dd * 24 + 24)));
      const anom = wx.nMax != null && himax >= 32 ? interp(SCALE.heatAnom, tDay - wx.nMax) : 0;
      const H_day = heatH(himax, tmin, anom, persist);
      daily.push({ himax: +himax.toFixed(1), tmin: +tmin.toFixed(1), hh, streak, persist, anom, h: H_day });
    }
    // Saatlik tehlike; özet değer, geçmiş saatleri değil önümüzdeki süreyi (HOURS) kapsar
    const hourH = HI.map((v, h) => {
      const d = daily[Math.floor(h / 24)];
      return heatH(v, d.tmin, v >= 32 ? d.anom : 0, d.persist);
    });
    const h0 = Math.min(wx.hNow || 0, n - 1), h1 = Math.min(n, h0 + HOURS);
    return { daily, HI, TT, hourH, h0, h: Math.max(...hourH.slice(h0, h1)), himax: Math.max(...HI.slice(h0, h1)), tmin: Math.min(...TT.slice(h0, h1)) };
  }
  const tmax = wx.atmax ?? wx.tmax ?? wx.t;
  if (tmax == null) return null;
  const tmin = wx.tmin ?? (tmax - 10);
  const H_day = heatH(tmax, tmin, 0, 0.9);
  return { daily: [{ himax: +tmax.toFixed(1), tmin: +tmin.toFixed(1), hh: 15, streak: 0, h: H_day }], HI: null, TT: null, h: H_day, himax: +tmax.toFixed(1), tmin: +tmin.toFixed(1) };
}

// --- 6. Tam Risk Değerlendirmesi (Aiolus v2.0) ---
// base: aynı yerin bütün süreye ait sonucu. Saat değişince yağış ve sıcaklık serileri yeniden hesaplanmaz.
function evaluateEntity(entity, wx, rainObj, cfg = DEFAULT_CFG, hourIdx = null, base = null) {
  const E = base ? base.E : exposureE(entity.pop, entity.area);
  const vFlood = base ? base.vFlood : vulnerabilityV(entity, "flood");
  const vHeat  = base ? base.vHeat : vulnerabilityV(entity, "heat");
  const vGen   = base ? base.V : vulnerabilityV(entity, "general");
  const topo   = base ? base.topo : computeTWI(entity.slope, entity.rel, entity.acc, entity.basin);

  let flood = base ? base.flood : computeFloodSeries(entity, rainObj, cfg);
  let heat  = base ? base.heat : computeHeat(entity, wx, cfg);
  // Tek bir saat seçiliyse gerekçe de o saatin değerlerini anlatır
  if (hourIdx != null) {
    if (flood) flood = Object.assign({}, flood, { now: flood.ser[Math.min(hourIdx, flood.ser.length - 1)] });
    if (heat && heat.HI) heat = Object.assign({}, heat, { hiNow: heat.HI[Math.min(heat.h0 + hourIdx, heat.HI.length - 1)] });
  }

  // Sürekli Tehlike Şiddetleri H in [0, 1]
  const H = {
    flood: flood
      ? (hourIdx != null ? flood.ser[Math.min(hourIdx, flood.ser.length - 1)].h : flood.mx.h)
      : 0,
    heat:  !heat ? 0 : (hourIdx != null && heat.hourH ? (heat.hourH[Math.min(heat.h0 + hourIdx, heat.hourH.length - 1)]) : heat.h),
    wind:  wx && (wx.gust != null || wx.w != null) ? interp(SCALE.gust, wx.gust ?? (wx.w * 1.6)) : 0,
    frost: wx ? frostH(wx.tmin, wx.nMin) : 0,
    aq:    wx && wx.pm25 != null ? interp(SCALE.pm25, wx.pm25) : 0,
    hail:  wx && wx.wc != null ? (
      wx.wc === 99 || wx.wc === 212 || wx.wc === 221 || wx.wc === 232 ? 0.90 :
      wx.wc === 96 || wx.wc === 202 || wx.wc === 211 ? 0.68 :
      wx.wc === 95 || (wx.wc >= 200 && wx.wc < 233) ? 0.42 : 0
    ) : 0
  };

  // Risk = tehlike × (0,7…1,3): nüfus, kırılganlık ve arazi puanı en çok %30 oynatır, tehlikeyi gizleyemez
  const wSum = (cfg.wE + cfg.wV + cfg.wT) || 1;
  const calcR = (hVal, vVal, tVal) => {
    if (hVal <= 0.001) return 0;
    const ev = clamp((cfg.wE * E + cfg.wV * vVal + cfg.wT * tVal) / wSum);
    return r1(Math.min(100, 100 * clamp(hVal) * (1 + cfg.alpha * (2 * ev - 1))));
  };

  const R = {
    flood: calcR(H.flood, vFlood.val, floodTerrain(entity, topo)),
    heat:  calcR(H.heat,  vHeat.val,  clamp(1 - (entity.elev || 0) / 2200)),
    wind:  calcR(H.wind,  vGen.val,   clamp(0.4 + 0.4 * (entity.coast === 0 ? 1 : 0.3) + 0.2 * clamp((entity.slope || 0) / 25))),
    frost: calcR(H.frost, vGen.val,   clamp((entity.elev || 0) / 1800)),
    aq:    calcR(H.aq,    vHeat.val,  clamp(0.4 + 0.6 * imperviousness(entity).val)),
    hail:  calcR(H.hail,  vGen.val,   0.55)
  };

  const { composite, dominant } = combine(R);

  return { E, V: vGen, vFlood, vHeat, topo, H, R, composite, dominant, flood, heat, hour: hourIdx };
}

// Bütün tehlikeler görünümü: en yüksek tehlikenin puanı (başka ek yok; harita ile kart aynı sınıfı gösterir)
function combine(R) {
  const order = Object.keys(R).filter(k => R[k] != null).sort((a, b) => R[b] - R[a]);
  if (!order.length) return { composite: null, dominant: "flood" };
  return { composite: R[order[0]], dominant: order[0] };
}

// --- 7. Kişisel Risk Profili & Eylem Planı ---
// Artışlar yayımlanmış bir ölçek değil, ekibin varsayımıdır (README: "Bilinen sınırlar").
const AGE_FACTORS = [
  { k: "0-4",   l: L("0–4 yaş (bebek / küçük çocuk)", "Age 0–4 (infant / toddler)"), d: { flood: 0.20, heat: 0.25, frost: 0.25, aq: 0.30, wind: 0.10 } },
  { k: "5-17",  l: L("5–17 yaş (çocuk / genç)", "Age 5–17 (child / teen)"),       d: { flood: 0.10, heat: 0.05, frost: 0.05, aq: 0.15, wind: 0.05 } },
  { k: "18-64", l: L("18–64 yaş (yetişkin)", "Age 18–64 (adult)"),          d: {} },
  { k: "65-74", l: L("65–74 yaş", "Age 65–74"),                     d: { flood: 0.20, heat: 0.25, frost: 0.25, aq: 0.25, wind: 0.15 } },
  { k: "75+",   l: L("75 yaş ve üzeri", "Age 75 and over"),               d: { flood: 0.35, heat: 0.45, frost: 0.40, aq: 0.35, wind: 0.25 } }
];

const FLOOD_FLAGS = [
  { k: "base",   d: { flood: 0.40 }, icon: "🏠", l: L("Bodrum veya zemin katta oturuyorum", "I live in a basement or on the ground floor"), desc: L("Su baskını ve elektrik kaçağı riski yüksek", "Higher risk of flooding and electric shock") },
  { k: "stream", d: { flood: 0.40 }, icon: "🌊", l: L("Dere, kanal veya taşkın yatağına yakınım", "I am near a stream, canal or floodplain"), desc: L("Ani taşkın ve sel akışı güzergâhı", "Path of flash floods") },
  { k: "car",    d: { flood: 0.20, wind: 0.10, frost: 0.15 }, icon: "🚗", l: L("Her gün araç veya motosiklet kullanıyorum", "I drive or ride a motorcycle every day"), desc: L("Su basan alt geçit, buzlanma ve yan rüzgâr", "Flooded underpasses, ice and crosswinds") },
  { k: "stove",  d: { frost: 0.30, wind: 0.20 }, icon: "🔥", l: L("Soba veya bacalı ısıtıcı kullanıyorum", "I use a stove or flued heater"), desc: L("Soğukta ve lodosta karbonmonoksit zehirlenmesi riski", "Carbon monoxide risk in cold and strong southerly wind") },
  { k: "mob",    d: { flood: 0.30, heat: 0.15, frost: 0.15, wind: 0.15 }, icon: "♿", l: L("Hareket kısıtlılığı / bakım gereksinimi var", "Limited mobility / needs care"), desc: L("Tahliye için önceden destek planı gerekir", "Needs an evacuation support plan") },
  { k: "kids",   d: { flood: 0.15, aq: 0.10 }, icon: "👶", l: L("Evde bebek, çocuk veya yaşlı birey var", "There is a baby, child or older person at home"), desc: L("Hızlı hazırlık ve ek takip gerekir", "Needs quick preparation and extra care") },
  { k: "alone",  d: { flood: 0.15, heat: 0.15, frost: 0.15, wind: 0.05 }, icon: "👤", l: L("Yalnız yaşıyorum", "I live alone"), desc: L("Acil durumda haberleşme desteği kritik", "Someone to contact in an emergency is critical") }
];

const HEAT_FLAGS = [
  { k: "chr",    d: { heat: 0.30, aq: 0.40, frost: 0.25 }, icon: "❤️", l: L("Kronik hastalık (kalp, solunum, böbrek, diyabet)", "Chronic illness (heart, lung, kidney, diabetes)"), desc: L("Sıcağa, soğuğa ve hava kirliliğine yüksek duyarlılık", "High sensitivity to heat, cold and air pollution") },
  { k: "nocool", d: { heat: 0.30 }, icon: "❄️", l: L("Evde klima veya etkin serinletme yok", "No air conditioning or effective cooling at home"), desc: L("İç ortam sıcaklığı gece düşmeyebilir", "Indoor temperature may not drop at night") },
  { k: "out",    d: { heat: 0.35, aq: 0.25, frost: 0.25, wind: 0.25 }, icon: "☀️", l: L("Açık havada çalışıyor veya spor yapıyorum", "I work or exercise outdoors"), desc: L("Hava koşullarına uzun süre doğrudan maruz kalma", "Long direct exposure to the weather") },
  { k: "meds",   d: { heat: 0.15 }, icon: "💊", l: L("Tansiyon, idrar söktürücü veya düzenli ilaç", "Blood pressure, diuretic or regular medication"), desc: L("Sıvı dengesi bozulmasına yatkınlık", "More prone to dehydration") },
  { k: "preg",   d: { heat: 0.20, aq: 0.20 }, icon: "🤰", l: L("Gebelik durumu", "Pregnant"), desc: L("Aşırı sıcakta erken yorgunluk ve sıvı kaybı", "Early fatigue and fluid loss in extreme heat") },
  { k: "top",    d: { heat: 0.15, wind: 0.10 }, icon: "🏢", l: L("Çatı katı / yalıtımsız üst kat", "Attic / uninsulated top floor"), desc: L("Gündüz ısınma, gece ısı tutma; fırtınada çatı hasarı", "Heats up by day, holds heat at night; roof damage in storms") }
];

function personalMultiplier(profile, hazardKey = "flood") {
  const hz = hazardKey === "hail" ? "wind" : hazardKey;
  const age = AGE_FACTORS.find(a => a.k === (profile.age || "18-64")) || AGE_FACTORS[2];
  let delta = age.d[hz] || 0;
  for (const [list, on] of [[FLOOD_FLAGS, profile.floodF], [HEAT_FLAGS, profile.heatF]])
    for (const f of list) if ((on || []).includes(f.k)) delta += f.d[hz] || 0;
  return { mult: +(1 + Math.min(1.0, delta)).toFixed(2), delta: +delta.toFixed(2) };
}

function personalRisk(baseRisk, profile, hazardKey = "flood") {
  const mult = personalMultiplier(profile, hazardKey).mult;
  const r = +Math.min(100, baseRisk * mult).toFixed(1);
  return { r, mult, cls: riskClass(r), lv: riskLevel4(r) };
}

// Sel/sıcak maddeleri özgün metindir. Rüzgâr: MGM ve AFAD'ın basında yer alan fırtına uyarıları;
// don: İl Sağlık Müdürlüklerinin soba-baca uyarıları; hava kirliliği: göğüs hastalıkları hekimlerinin önerileri.
const LOW_TXT = {
  flood: L("Tahmin modeline göre önümüzdeki 24 saatte bu konum için belirgin sel riski görünmüyor.", "The forecast shows no significant flood risk here in the next 24 hours."),
  heat: L("Tahmin modeline göre önümüzdeki 24 saatte belirgin sıcak riski görünmüyor. Düzenli su tüketin.", "The forecast shows no significant heat risk in the next 24 hours. Drink water regularly."),
  wind: L("Tahmin modeline göre önümüzdeki 24 saatte belirgin fırtına riski görünmüyor.", "The forecast shows no significant storm risk in the next 24 hours."),
  frost: L("Tahmin modeline göre önümüzdeki 24 saatte belirgin don riski görünmüyor.", "The forecast shows no significant frost risk in the next 24 hours."),
  aq: L("Hava kirliliği tahmini belirgin bir risk göstermiyor.", "The air quality forecast shows no significant risk."),
  hail: L("Tahmin modelinde belirgin gök gürültülü fırtına veya dolu riski görünmüyor.", "The forecast shows no significant thunderstorm or hail risk.")
};
const OFFICIAL_TXT = L("Bu bir tahmindir; yer, saat ve şiddet değişebilir. Resmî uyarılar için MGM ve AFAD duyurularını izleyin.", "This is a forecast; place, time and severity can change. For official warnings, follow MGM and AFAD announcements.");

// Türkiye dışında MGM/AFAD ve 112 yerine yerel kurum ve numara
function buildActions(hazardKey, lv, profile, inTR = true, oneHour = false) {
  let acts = actionsFor(hazardKey, lv, profile);
  const span = L("önümüzdeki 24 saatte", "in the next 24 hours");
  if (oneHour || HOURS !== 24) acts = acts.map(a => a.replace(span, oneHour ? L("seçilen saatte", "at the selected hour") : span.replace("24", HOURS)));
  return inTR ? acts : acts.map(a => EN ? a.replace("MGM and AFAD announcements", "your local authorities").replace("call 112", "call your local emergency number").replace("strong southerly wind", "strong wind")
    : a.replace("MGM ve AFAD duyurularını", "yerel kurumların duyurularını").replace("112'yi arayın", "yerel acil numarayı arayın").replace("özellikle lodosta", "kuvvetli rüzgârda"));
}

function actionsFor(hazardKey, lv, profile) {
  if (lv == null) return [L("Bu konum için risk hesaplanamadı; MGM ve AFAD duyurularını izleyin.", "Risk could not be calculated for this place; follow MGM and AFAD announcements.")];
  const fF = new Set(profile.floodF || []), hF = new Set(profile.heatF || []);
  const elderly = profile.age === "65-74" || profile.age === "75+";
  if (lv === 0) return [LOW_TXT[hazardKey] || LOW_TXT.flood, OFFICIAL_TXT];
  const A = [];
  if (hazardKey === "heat") {
    A.push(L("11.00–17.00 arasında doğrudan güneşten kaçının; açık renkli, bol giysiler tercih edin.", "Stay out of direct sun between 11:00 and 17:00; wear light, loose clothing."));
    A.push(L("Susamayı beklemeden düzenli su için; aşırı kafein ve şekerli içecekleri sınırlayın.", "Drink water regularly before you feel thirsty; limit caffeine and sugary drinks."));
    if (hF.has("chr") || hF.has("meds")) A.push(L("Düzenli ilaçlarınızı hekiminize danışmadan değiştirmeyin; serin ortamda dinlenin.", "Do not change regular medication without asking your doctor; rest somewhere cool."));
    if (hF.has("nocool") || hF.has("top")) A.push(L("En sıcak saatlerde klimalı kamu binası, kütüphane veya serin bir mekânda bulunun.", "Spend the hottest hours in an air-conditioned public building, library or cool place."));
    if (hF.has("out")) A.push(L("Açık hava işlerini sabah erken saatlere kaydırın; saatte bir gölgede mola verin.", "Move outdoor work to early morning; take a break in the shade every hour."));
    if (elderly || fF.has("alone")) A.push(L("Gün içinde bir yakınınızın sizi telefonla aramasını veya kontrol etmesini sağlayın.", "Ask someone close to call or check on you during the day."));
  } else if (hazardKey === "wind") {
    A.push(L("Balkon ve çatıdaki sabit olmayan eşyaları içeri alın veya bağlayın; kapı ve pencereleri kapatın.", "Bring in or tie down loose items on balconies and roofs; close doors and windows."));
    A.push(L("Ağaç, direk ve duvarların yanında durmayın; kopmuş veya sallanan elektrik kablolarına dokunmayın.", "Stay away from trees, poles and walls; do not touch fallen or swinging power lines."));
    A.push(L("Baca gazı zehirlenmesine karşı, özellikle lodosta soba ve bacalı ısıtıcı yakmayın.", "To avoid carbon monoxide poisoning, do not light stoves or flued heaters, especially in strong southerly wind."));
    if (fF.has("mob") || elderly) A.push(L("Zorunlu değilse dışarı çıkmayın; bir yakınınızla haberleşme planı yapın.", "Stay indoors unless you must go out; agree on a contact plan with someone close."));
  } else if (hazardKey === "frost") {
    A.push(L("Yol ve kaldırımlarda buzlanmaya dikkat edin; zorunlu değilse gece ve sabah erken yola çıkmayın.", "Watch for ice on roads and pavements; avoid travelling at night and early morning unless necessary."));
    if (elderly || hF.has("chr")) A.push(L("Evi sıcak tutun; kalp veya akciğer hastasıysanız soğuk saatlerde dışarı çıkmayın.", "Keep your home warm; if you have heart or lung disease, stay in during the cold hours."));
    A.push(L("Soba ve bacalı ısıtıcı kullanılan odada havalandırmayı kapatmayın; yatmadan önce sobaya yakıt eklemeyin.", "Keep ventilation open in rooms with a stove or flued heater; do not add fuel before going to bed."));
    A.push(L("Baş ağrısı, baş dönmesi veya bulantı olursa ortamı havalandırıp dışarı çıkın ve 112'yi arayın.", "If you get a headache, dizziness or nausea, air the room, go outside and call 112."));
    if (fF.has("alone")) A.push(L("Gün içinde bir yakınınızın sizi aramasını sağlayın.", "Ask someone close to call you during the day."));
  } else if (hazardKey === "aq") {
    A.push(L("Açık havada yoğun fiziksel aktiviteyi azaltın; trafiğin yoğun olduğu yerlerden uzak durun.", "Cut down on intense outdoor activity; stay away from heavy traffic."));
    if (hF.has("chr")) A.push(L("Astım, KOAH veya kalp hastasıysanız mümkünse dışarı çıkmayın; ilaçlarınızı yanınızda bulundurun.", "If you have asthma, COPD or heart disease, stay in if you can; keep your medication with you."));
    A.push(L("Nefes darlığı veya göğüs ağrısı olursa 112'yi arayın.", "If you have trouble breathing or chest pain, call 112."));
  } else if (hazardKey === "hail") {
    A.push(L("Gök gürültülü fırtınada açık alanda ve ağaç altında beklemeyin; kapalı bir yere girin.", "Do not wait in the open or under trees in a thunderstorm; go indoors."));
    A.push(L("Aracınızı mümkünse kapalı alana alın; balkondaki eşyaları toplayın.", "Park under cover if you can; clear items from the balcony."));
  } else {
    A.push(L("Su birikmiş alt geçitlere, dere yataklarına ve akan suya kesinlikle girmeyin (30 cm akan su aracı sürükleyebilir).", "Never enter flooded underpasses, stream beds or moving water (30 cm of moving water can carry a car)."));
    A.push(L("Önemli belge, ilaç ve elektronik cihazları yüksek raflara veya üst kata alın; telefonunuzu tam şarj edin.", "Move important documents, medicine and electronics to high shelves or upstairs; fully charge your phone."));
    if (fF.has("base")) A.push(L("Bodrum veya zemin katta su yükselirse beklemeden üst kata çıkın; su basan yerde elektrik panosuna dokunmayın.", "If water rises in a basement or ground floor, go upstairs at once; do not touch the electrical panel in a flooded area."));
    if (fF.has("stream")) A.push(L("Dere ve kanal kenarındaki araçlarınızı yüksek bir alana çekin; yağış sırasında kıyıda beklemeyin.", "Move vehicles parked near streams and canals to higher ground; do not wait on the banks while it rains."));
    if (fF.has("car")) A.push(L("Kuvvetli yağış sırasında yolculuğunuzu erteleyin; alt geçitsiz alternatif rota kullanın.", "Postpone travel during heavy rain; choose a route without underpasses."));
    if (fF.has("mob") || fF.has("kids")) A.push(L("Tahliye gereksinimine karşı bir yakınınız veya komşunuzla şimdiden iletişim planı oluşturun.", "Agree on a contact plan now with a relative or neighbour in case you need to evacuate."));
    if (fF.has("alone")) A.push(L("Acil durum bilgisini paylaşacağınız bir yakınınıza konumunuzu bildirin.", "Tell someone close where you are and how to reach you in an emergency."));
  }
  A.push(OFFICIAL_TXT);
  return A;
}

// MGM sınıf adları
const rainClass = mm => mm > 100 ? L("Aşırı yağış", "Extreme rain") : mm > 75 ? L("Şiddetli yağış", "Violent rain") : mm > 50 ? L("Çok kuvvetli yağış", "Very heavy rain") : mm > 20 ? L("Kuvvetli yağış", "Heavy rain") : mm > 5 ? L("Orta kuvvette yağış", "Moderate rain") : L("Hafif yağış", "Light rain");
// Hamle birkaç saniyelik esintidir; "fırtına" sınıfının kendisi ortalama rüzgâra göre tanımlıdır, bu yüzden "gücünde esinti" denir
const gustName = g => g >= 70 ? L("Fırtına gücünde esinti", "Gale-force gusts") : g >= 50 ? L("Kuvvetli esinti", "Strong gusts") : L("Rüzgâr", "Wind");

const stormName = wc => wc >= 96 && wc < 100 ? L("Dolu yağabilecek gök gürültülü fırtına", "Thunderstorm with possible hail") : L("Gök gürültülü fırtına", "Thunderstorm");

// Puanın gerekçesi: kullanıcıya gösterilen kısa maddeler
function whyHazard(ev, hz) {
  const wx = ev.wx || {}, out = [], win = ev.hour == null, clock = sec => clockAt(sec, wx.off);
  if (hz === "flood" && ev.flood) {
    const m = ev.flood.now || ev.flood.mx;
    out.push(L(`12 saatte ${n1(m.r12)} mm yağış: `, `${n1(m.r12)} mm of rain in 12 hours: `) + (m.r12 < 1 ? L("MGM'nin en düşük sınıfının altında", "below MGM's lowest class") : `${L("MGM sınıfı", "MGM class")} “${low(rainClass(m.r12))}”`));
    if (m.rel >= 0.25) out.push(L(`24 saatlik yağışın, ilde ölçülmüş günlük rekora oranı: %${Math.round(m.rel * 100)}`, `24-hour rain compared with the province's daily record: ${Math.round(m.rel * 100)}%`));
    if (m.u12 >= 5 && ev.entity && ev.entity.hv && ev.entity.hv[1] >= 50) out.push(L(`Suyun toplandığı yukarı havzada (${n1(ev.entity.hv[1])} km²) 12 saatte ${n1(m.u12)} mm`, `${n1(m.u12)} mm in 12 hours over the upstream basin (${n1(ev.entity.hv[1])} km²)`));
    if (m.n12 >= 10 && m.n12 > 1.25 * m.r12) out.push(L(`25 km çevrede 12 saatte ${n1(m.n12)} mm bekleniyor; yağış buraya kayabilir`, `${n1(m.n12)} mm expected in 12 hours within 25 km; the rain may shift here`));
    if (m.r12 >= 5) out.push(m.c >= 0.45 ? L("Zemin ıslak veya betonlaşmış: yağışın çoğu akışa geçiyor", "Ground is wet or paved: most of the rain runs off") : L("Zemin suyun bir bölümünü emebiliyor", "The ground can absorb part of the water"));
    if (m.urban && m.fi >= 20) out.push(L("Kısa süreli yağış kent drenajını zorluyor", "Short bursts of rain are straining city drainage"));
    if (win && m.fi >= 20 && ev.flood.t0) out.push(L(`En riskli an: ${clock(ev.flood.t0 / 1000 + m.t * 3600)}`, `Most risky time: ${clock(ev.flood.t0 / 1000 + m.t * 3600)}`));
  } else if (hz === "frost" && wx.tmin != null) {
    out.push(`${win ? L("En düşük sıcaklık", "Lowest temperature") : L("Bu saatteki sıcaklık", "Temperature at this hour")} ${n1(wx.tmin)}°C${win && wx.tminT ? ` (${clock(wx.tminT)})` : ""}`);
    if (wx.nMin != null) { const d = wx.nMin - wx.tmin; out.push(Math.abs(d) < 2 ? L("Bu ayın normaline yakın", "Close to normal for this month") : L(`Bu ayın normalinden ${n1(Math.abs(d))}°C daha ${d > 0 ? "soğuk" : "ılık"}`, `${n1(Math.abs(d))}°C ${d > 0 ? "colder" : "milder"} than normal for this month`)); }
  } else if (hz === "heat" && ev.heat) {
    out.push(ev.heat.hiNow != null ? L(`Bu saatte hissedilen ${n1(ev.heat.hiNow)}°C`, `Feels like ${n1(ev.heat.hiNow)}°C at this hour`) : L(`Hissedilen en yüksek ${n1(ev.heat.himax)}°C, gece en düşük ${n1(ev.heat.tmin)}°C`, `Feels like up to ${n1(ev.heat.himax)}°C, night low ${n1(ev.heat.tmin)}°C`));
  } else if (hz === "wind" && wx.gust != null) {
    out.push(win && wx.gustT && wx.gust >= 39
      ? L(`En kuvvetli esinti (hamle) ${n1(wx.gust)} km/sa, ${clock(wx.gustT)}; birkaç saniye sürer`, `Strongest gust ${n1(wx.gust)} km/h, ${clock(wx.gustT)}; lasts a few seconds`)
      : L(`Birkaç saniyelik en kuvvetli esinti (hamle) ${n1(wx.gust)} km/sa`, `Strongest gust, lasting a few seconds: ${n1(wx.gust)} km/h`));
    if (wx.gustW != null) out.push(L(`O saatlerde ortalama rüzgâr yaklaşık ${Math.round(wx.gustW)} km/sa`, `Average wind around that time: about ${Math.round(wx.gustW)} km/h`));
    if (win && wx.gustModels) { const [lo, hi, n] = wx.gustModels; out.push(L(`${n} hava modelinin en yüksek hamlesi ${lo}–${hi} km/sa; ortadaki değerin üstünü kullanmıyoruz`, `Peak gusts in ${n} weather models: ${lo}–${hi} km/h; we never go above the middle value`)); }
    if (ev.entity && !ev.entity.isTurkey && ev.entity.level === "province") out.push(L("Değer, bölgenin tek bir noktası içindir; başka yerleri daha sakin olabilir", "The value is for one point in the region; other parts may be calmer"));
  } else if (hz === "aq" && wx.pm25 != null) {
    out.push(L(`24 saatlik ortalama PM2.5 ${wx.pmT ? "en yüksek " : ""}${n1(wx.pm25)} µg/m³${wx.pmT ? ` (${clock(wx.pmT)} dolayları)` : ""}; Dünya Sağlık Örgütü'nün sınırı 15`, `24-hour average PM2.5 ${wx.pmT ? "peaks at " : ""}${n1(wx.pm25)} µg/m³${wx.pmT ? ` (around ${clock(wx.pmT)})` : ""}; the World Health Organization's limit is 15`));
  } else if (hz === "hail") {
    out.push(wx.wc >= 95 ? L(`Tahminde ${low(stormName(wx.wc))} var`, `${stormName(wx.wc)} in the forecast`) : L("Tahminde gök gürültülü fırtına yok", "No thunderstorm in the forecast"));
  }
  return out;
}

// Baskın tehlikenin kısa açıklaması
function describeHazard(ev, hz) {
  const wx = ev.wx || {};
  if (hz === "flood") {
    if (!ev.flood) return L("Yağış", "Rain");
    const m = ev.flood.now || ev.flood.mx;
    return m.urban && m.r12 < 51 ? `${L("Kısa süreli yoğun yağış", "Short, intense rain")} (${ev.flood.now ? n1(m.p) : `${L("en yüksek", "up to")} ${n1(ev.flood.pk.p)}`} ${L("mm/sa", "mm/h")})` : m.r24 > 2 * m.r12 && m.r24 >= 10 ? L(`Biriken yağış (24 saatte ${n1(m.r24)} mm)`, `Accumulated rain (${n1(m.r24)} mm in 24 hours)`) : `${m.r12 >= 1 ? rainClass(m.r12) : L("Yağış", "Rain")} (${L(`12 saatte ${n1(m.r12)} mm`, `${n1(m.r12)} mm in 12 hours`)})`;
  }
  if (hz === "heat") return ev.heat ? `${L("Sıcak (hissedilen", "Heat (feels like")} ${ev.heat.hiNow != null ? n1(ev.heat.hiNow) : `${L("en yüksek", "up to")} ${n1(ev.heat.himax)}`}°C)` : L("Sıcak", "Heat");
  if (hz === "wind") return wx.gustW != null ? L(`${gustName(wx.gust)} (hamle ${n1(wx.gust)}, ortalama ${Math.round(wx.gustW)} km/sa)`, `${gustName(wx.gust)} (gusts ${n1(wx.gust)}, average ${Math.round(wx.gustW)} km/h)`)
    : L(`${gustName(wx.gust)} (hamle ${n1(wx.gust)} km/sa)`, `${gustName(wx.gust)} (gusts ${n1(wx.gust)} km/h)`);
  if (hz === "frost") return `${L("Don", "Frost")} (${ev.hour == null ? L("en düşük ", "low of ") : ""}${n1(wx.tmin)}°C${wx.nMin != null ? `, ${L("bu ayın normali", "normal for this month")} ${n1(wx.nMin)}°C` : ""})`;
  if (hz === "aq") return L(`Hava kirliliği (24 saatlik ort. PM2.5 ${n1(wx.pm25)} µg/m³)`, `Air pollution (24-hour avg. PM2.5 ${n1(wx.pm25)} µg/m³)`);
  return stormName(wx.wc);
}

// --- 8. D8 Komşuluk Akış Ağı (Mahalle veya Poligon Ağı İçin) ---
function buildD8Flow(items, getElev, getNeighbors) {
  const n = items.length;
  const e = items.map(getElev);
  const down = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (e[i] == null) continue;
    let best = -1, be = e[i];
    for (const j of (getNeighbors(items[i], i) || [])) {
      if (j >= 0 && j < n && e[j] != null && e[j] < be) { be = e[j]; best = j; }
    }
    down[i] = best;
  }
  const order = items.map((_, i) => i).filter(i => e[i] != null).sort((a, b) => e[b] - e[a]);
  const acc = new Float64Array(n).fill(1);
  for (const i of order) { if (down[i] >= 0) acc[down[i]] += acc[i]; }
  return { down, acc, order, e };
}

// --- 9. Yağış Cephesi Hareketi (En Küçük Kareler Düzlemi) ---
function frontMotion(points) {
  const pts = [];
  for (const pt of points) {
    if (!pt.rain || !Array.isArray(pt.rain.p)) continue;
    const ni = pt.rain.ni || 0;
    let k = null;
    for (let t = ni; t < Math.min(pt.rain.p.length, ni + HOURS); t++) {
      if ((pt.rain.p[t] || 0) >= 2.0) { k = t - ni; break; }
    }
    if (k != null) pts.push({ id: pt.id, k, x: pt.lon * 88, y: pt.lat * 111.3 });
  }
  if (pts.length < 4) return null;
  const n = pts.length;
  const mx = pts.reduce((a, p) => a + p.x, 0) / n;
  const my = pts.reduce((a, p) => a + p.y, 0) / n;
  const mk = pts.reduce((a, p) => a + p.k, 0) / n;
  let sxx = 0, syy = 0, sxy = 0, sxk = 0, syk = 0, skk = 0;
  for (const p of pts) {
    const X = p.x - mx, Y = p.y - my, K = p.k - mk;
    sxx += X * X; syy += Y * Y; sxy += X * Y; sxk += X * K; syk += Y * K; skk += K * K;
  }
  const det = sxx * syy - sxy * sxy;
  if (Math.abs(det) < 1e-9) return null;
  const bx = (sxk * syy - syk * sxy) / det;
  const by = (syk * sxx - sxk * sxy) / det;
  const r2 = skk > 0 ? (bx * sxk + by * syk) / skk : 0;
  const g = Math.hypot(bx, by);
  if (g < 0.004 || r2 < 0.25) return null;
  const bearing = (90 - Math.atan2(by, bx) * 180 / Math.PI + 360) % 360;
  const DFROM = ["kuzeyden", "kuzeydoğudan", "doğudan", "güneydoğudan", "güneyden", "güneybatıdan", "batıdan", "kuzeybatıdan"];
  const DTO   = ["kuzeye", "kuzeydoğuya", "doğuya", "güneydoğuya", "güneye", "güneybatıya", "batıya", "kuzeybatıya"];
  const s = Math.round(((bearing % 360) + 360) % 360 / 45) % 8;
  return { speed: 1 / g, bearing, mx, my, from: DFROM[(s + 4) % 8], to: DTO[s] };
}

export {
  clamp, nrm, normName, normProv, normMah,
  HAZARDS, RISK_CLASSES, MISSING_COLOR, MISSING_CLASS, riskClass, riskLevel4, shown, DEFAULT_CFG,
  AGE_FACTORS, FLOOD_FLAGS, HEAT_FLAGS,
  exposureE, imperviousness, vulnerabilityV, computeTWI,
  cnFor, scsQ, detectAMC, computeFloodSeries, heatIndexC, computeHeat,
  evaluateEntity, combine, interp, SCALE, personalMultiplier, personalRisk, buildActions, describeHazard,
  buildD8Flow, frontMotion, whyHazard, rainClass, gustName
};
