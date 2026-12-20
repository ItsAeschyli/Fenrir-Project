// Risk motoru: yalnız hesap, ekranla bağı yok. Eşikler MGM, NOAA, EPA ve DSÖ sınıflarıdır.
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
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
  gust: [[30, 0], [39, 0.2], [62, 0.4], [75, 0.6], [89, 0.8], [103, 1]],                    // MGM rüzgâr sınıfları (km/sa)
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
  { k: "flood", n: "Yağış & Sel Riski", short: "Sel" },
  { k: "heat",  n: "Aşırı Sıcak / Sağlık", short: "Sıcak" },
  { k: "wind",  n: "Fırtına / Rüzgâr", short: "Rüzgâr" },
  { k: "frost", n: "Don / Buzlanma", short: "Don" },
  { k: "aq",    n: "Hava Kirliliği (PM2.5)", short: "Hava kirliliği" },
  { k: "hail",  n: "Dolu / Konvektif", short: "Dolu" }
];

const MISSING_COLOR = "#9ca3af";
const MISSING_CLASS = { t: null, n: "Veri yok", short: "Veri yok", c: MISSING_COLOR, txt: "#1f2937" };

const RISK_CLASSES = [
  { t: 0,  n: "Çok Düşük", short: "Normal",    c: "#5eb07a", txt: "#0d2917" },
  { t: 20, n: "Düşük",     short: "Dikkat",    c: "#eab308", txt: "#2b2000" },
  { t: 40, n: "Orta",      short: "Hazırlık",  c: "#f97316", txt: "#2e1000" },
  { t: 60, n: "Yüksek",    short: "Yüksek",    c: "#dc2626", txt: "#ffffff" },
  { t: 80, n: "Çok Yüksek",short: "Acil",      c: "#881337", txt: "#ffffff" }
];

const riskClass = r => {
  if (r == null || !Number.isFinite(r)) return MISSING_CLASS;
  let c = RISK_CLASSES[0];
  for (const x of RISK_CLASSES) if (r >= x.t) c = x;
  return c;
};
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
  const p = Math.max(100, Number(pop) || 1000);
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
    return { val: clamp(v), src: "CSV/Kesin" };
  }
  const e = exposureE(entity.pop, entity.area);
  const areaFactor = 1 - nrm(Math.log10(Math.max(entity.area || 50, 0.05)), -1, 3.2);
  const val = clamp(0.10 + 0.58 * e + 0.22 * areaFactor);
  return { val, src: "Vekil (yoğunluk)" };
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
    src: entity.vSrc || "Kaynak belirtilmedi"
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

// --- 4. SCS-CN Sel & Yüzey Akışı Modeli (48 saatlik saatlik seri) ---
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

  const end = Math.min(pArr.length - 1, ni + 47);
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
    const fi = +(h * 100).toFixed(1), k = t - ni;
    const pt = { t, k, p: +p.toFixed(1), h, fi, r12: +l12.toFixed(1), r24: +l24.toFixed(1), n12: +nb12.toFixed(1), u12: +roll(cU, t, 12).toFixed(1), rel: rec ? l24 / rec : null, c: +c.toFixed(2), urban: hUrban > hBasin };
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
      TT.push(+Tm.toFixed(1));
      HI.push(+heatIndexC(Tm, RH).toFixed(1));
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
    // Saatlik tehlike; özet değer, geçmiş saatleri değil önümüzdeki 48 saati kapsar
    const hourH = HI.map((v, h) => {
      const d = daily[Math.floor(h / 24)];
      return heatH(v, d.tmin, v >= 32 ? d.anom : 0, d.persist);
    });
    const h0 = Math.min(wx.hNow || 0, n - 1), h1 = Math.min(n, h0 + 48);
    return { daily, HI, TT, hourH, h0, h: Math.max(...hourH.slice(h0, h1)), himax: Math.max(...HI.slice(h0, h1)), tmin: Math.min(...TT.slice(h0, h1)) };
  }
  const tmax = wx.atmax ?? wx.tmax ?? wx.t;
  if (tmax == null) return null;
  const tmin = wx.tmin ?? (tmax - 10);
  const H_day = heatH(tmax, tmin, 0, 0.9);
  return { daily: [{ himax: +tmax.toFixed(1), tmin: +tmin.toFixed(1), hh: 15, streak: 0, h: H_day }], HI: null, TT: null, h: H_day, himax: +tmax.toFixed(1), tmin: +tmin.toFixed(1) };
}

// --- 6. Tam Risk Değerlendirmesi (Aiolus v2.0) ---
function evaluateEntity(entity, wx, rainObj, cfg = DEFAULT_CFG, hourIdx = null) {
  const E = exposureE(entity.pop, entity.area);
  const vFlood = vulnerabilityV(entity, "flood");
  const vHeat  = vulnerabilityV(entity, "heat");
  const vGen   = vulnerabilityV(entity, "general");
  const topo   = computeTWI(entity.slope, entity.rel, entity.acc, entity.basin);

  const flood = computeFloodSeries(entity, rainObj, cfg);
  const heat  = computeHeat(entity, wx, cfg);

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
    return +Math.min(100, 100 * clamp(hVal) * (1 + cfg.alpha * (2 * ev - 1))).toFixed(1);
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

  return { E, V: vGen, vFlood, vHeat, topo, H, R, composite, dominant, flood, heat };
}

// Bileşik risk: en yüksek tehlike + ikinci tehlike için küçük pay
function combine(R) {
  const order = Object.keys(R).filter(k => R[k] != null).sort((a, b) => R[b] - R[a]);
  if (!order.length) return { composite: null, dominant: "flood" };
  const a = R[order[0]], b = order.length > 1 ? R[order[1]] : 0;
  return { composite: +(a + 0.15 * (100 - a) * b / 100).toFixed(1), dominant: order[0] };
}

// --- 7. Kişisel Risk Profili & Eylem Planı ---
// Artışlar yayımlanmış bir ölçek değil, ekibin varsayımıdır (README: "Bilinen sınırlar").
const AGE_FACTORS = [
  { k: "0-4",   l: "0–4 yaş (bebek / küçük çocuk)", d: { flood: 0.20, heat: 0.25, frost: 0.25, aq: 0.30, wind: 0.10 } },
  { k: "5-17",  l: "5–17 yaş (çocuk / genç)",       d: { flood: 0.10, heat: 0.05, frost: 0.05, aq: 0.15, wind: 0.05 } },
  { k: "18-64", l: "18–64 yaş (yetişkin)",          d: {} },
  { k: "65-74", l: "65–74 yaş",                     d: { flood: 0.20, heat: 0.25, frost: 0.25, aq: 0.25, wind: 0.15 } },
  { k: "75+",   l: "75 yaş ve üzeri",               d: { flood: 0.35, heat: 0.45, frost: 0.40, aq: 0.35, wind: 0.25 } }
];

const FLOOD_FLAGS = [
  { k: "base",   d: { flood: 0.40 }, icon: "🏠", l: "Bodrum veya zemin katta oturuyorum", desc: "Su baskını ve elektrik kaçağı riski yüksek" },
  { k: "stream", d: { flood: 0.40 }, icon: "🌊", l: "Dere, kanal veya taşkın yatağına yakınım", desc: "Ani taşkın ve sel akışı güzergâhı" },
  { k: "car",    d: { flood: 0.20, wind: 0.10, frost: 0.15 }, icon: "🚗", l: "Her gün araç veya motosiklet kullanıyorum", desc: "Su basan alt geçit, buzlanma ve yan rüzgâr" },
  { k: "stove",  d: { frost: 0.30, wind: 0.20 }, icon: "🔥", l: "Soba veya bacalı ısıtıcı kullanıyorum", desc: "Soğukta ve lodosta karbonmonoksit zehirlenmesi riski" },
  { k: "mob",    d: { flood: 0.30, heat: 0.15, frost: 0.15, wind: 0.15 }, icon: "♿", l: "Hareket kısıtlılığı / bakım gereksinimi var", desc: "Tahliye için önceden destek planı gerekir" },
  { k: "kids",   d: { flood: 0.15, aq: 0.10 }, icon: "👶", l: "Evde bebek, çocuk veya yaşlı birey var", desc: "Hızlı hazırlık ve ek takip gerekir" },
  { k: "alone",  d: { flood: 0.15, heat: 0.15, frost: 0.15, wind: 0.05 }, icon: "👤", l: "Yalnız yaşıyorum", desc: "Acil durumda haberleşme desteği kritik" }
];

const HEAT_FLAGS = [
  { k: "chr",    d: { heat: 0.30, aq: 0.40, frost: 0.25 }, icon: "❤️", l: "Kronik hastalık (kalp, solunum, böbrek, diyabet)", desc: "Sıcağa, soğuğa ve hava kirliliğine yüksek duyarlılık" },
  { k: "nocool", d: { heat: 0.30 }, icon: "❄️", l: "Evde klima veya etkin serinletme yok", desc: "İç ortam sıcaklığı gece düşmeyebilir" },
  { k: "out",    d: { heat: 0.35, aq: 0.25, frost: 0.25, wind: 0.25 }, icon: "☀️", l: "Açık havada çalışıyor veya spor yapıyorum", desc: "Hava koşullarına uzun süre doğrudan maruz kalma" },
  { k: "meds",   d: { heat: 0.15 }, icon: "💊", l: "Tansiyon, idrar söktürücü veya düzenli ilaç", desc: "Sıvı dengesi bozulmasına yatkınlık" },
  { k: "preg",   d: { heat: 0.20, aq: 0.20 }, icon: "🤰", l: "Gebelik durumu", desc: "Aşırı sıcakta erken yorgunluk ve sıvı kaybı" },
  { k: "top",    d: { heat: 0.15, wind: 0.10 }, icon: "🏢", l: "Çatı katı / yalıtımsız üst kat", desc: "Gündüz ısınma, gece ısı tutma; fırtınada çatı hasarı" }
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
  flood: "Tahmin modeline göre önümüzdeki 48 saatte bu konum için belirgin sel riski görünmüyor.",
  heat: "Tahmin modeline göre önümüzdeki 48 saatte belirgin sıcak riski görünmüyor. Düzenli su tüketin.",
  wind: "Tahmin modeline göre önümüzdeki 48 saatte belirgin fırtına riski görünmüyor.",
  frost: "Tahmin modeline göre önümüzdeki 48 saatte belirgin don riski görünmüyor.",
  aq: "Hava kirliliği tahmini belirgin bir risk göstermiyor.",
  hail: "Tahmin modelinde belirgin dolu veya gök gürültülü fırtına riski görünmüyor."
};
const OFFICIAL_TXT = "Bu bir model tahminidir. Resmî uyarılar için MGM ve AFAD duyurularını izleyin.";

// Türkiye dışında MGM/AFAD ve 112 yerine yerel kurum ve numara
function buildActions(hazardKey, lv, profile, inTR = true) {
  const acts = actionsFor(hazardKey, lv, profile);
  return inTR ? acts : acts.map(a => a.replace("MGM ve AFAD duyurularını", "yerel resmî kurumların duyurularını").replace("112'yi arayın", "yerel acil numarayı arayın"));
}

function actionsFor(hazardKey, lv, profile) {
  if (lv == null) return ["Bu konum için risk hesaplanamadı; MGM ve AFAD duyurularını izleyin."];
  const fF = new Set(profile.floodF || []), hF = new Set(profile.heatF || []);
  const elderly = profile.age === "65-74" || profile.age === "75+";
  if (lv === 0) return [LOW_TXT[hazardKey] || LOW_TXT.flood, OFFICIAL_TXT];
  const A = [];
  if (hazardKey === "heat") {
    A.push("11.00–17.00 arasında doğrudan güneşten kaçının; açık renkli, bol giysiler tercih edin.");
    A.push("Susamayı beklemeden düzenli su için; aşırı kafein ve şekerli içecekleri sınırlayın.");
    if (hF.has("chr") || hF.has("meds")) A.push("Düzenli ilaçlarınızı hekiminize danışmadan değiştirmeyin; serin ortamda dinlenin.");
    if (hF.has("nocool") || hF.has("top")) A.push("En sıcak saatlerde klimalı kamu binası, kütüphane veya serin bir mekânda bulunun.");
    if (hF.has("out")) A.push("Açık hava işlerini sabah erken saatlere kaydırın; saatte bir gölgede mola verin.");
    if (elderly || fF.has("alone")) A.push("Gün içinde bir yakınınızın sizi telefonla aramasını veya kontrol etmesini sağlayın.");
  } else if (hazardKey === "wind") {
    A.push("Balkon ve çatıdaki sabit olmayan eşyaları içeri alın veya bağlayın; kapı ve pencereleri kapatın.");
    A.push("Ağaç, direk ve duvarların yanında durmayın; kopmuş veya sallanan elektrik kablolarına dokunmayın.");
    A.push("Baca gazı zehirlenmesine karşı, özellikle lodosta soba ve bacalı ısıtıcı yakmayın.");
    if (fF.has("mob") || elderly) A.push("Zorunlu değilse dışarı çıkmayın; bir yakınınızla haberleşme planı yapın.");
  } else if (hazardKey === "frost") {
    A.push("Yol ve kaldırımlarda buzlanmaya dikkat edin; zorunlu değilse gece ve sabah erken yola çıkmayın.");
    if (elderly || hF.has("chr")) A.push("Evi sıcak tutun; kalp veya akciğer hastasıysanız soğuk saatlerde dışarı çıkmayın.");
    A.push("Soba ve bacalı ısıtıcı kullanılan odada havalandırmayı kapatmayın; yatmadan önce sobaya yakıt eklemeyin.");
    A.push("Baş ağrısı, baş dönmesi veya bulantı olursa ortamı havalandırıp dışarı çıkın ve 112'yi arayın.");
    if (fF.has("alone")) A.push("Gün içinde bir yakınınızın sizi aramasını sağlayın.");
  } else if (hazardKey === "aq") {
    A.push("Açık havada yoğun fiziksel aktiviteyi azaltın; trafiğin yoğun olduğu yerlerden uzak durun.");
    if (hF.has("chr")) A.push("Astım, KOAH veya kalp hastasıysanız mümkünse dışarı çıkmayın; ilaçlarınızı yanınızda bulundurun.");
    A.push("Nefes darlığı veya göğüs ağrısı olursa 112'yi arayın.");
  } else if (hazardKey === "hail") {
    A.push("Gök gürültülü fırtınada açık alanda ve ağaç altında beklemeyin; kapalı bir yere girin.");
    A.push("Aracınızı mümkünse kapalı alana alın; balkondaki eşyaları toplayın.");
  } else {
    A.push("Su birikmiş alt geçitlere, dere yataklarına ve akan suya kesinlikle girmeyin (30 cm akan su aracı sürükleyebilir).");
    A.push("Önemli belge, ilaç ve elektronik cihazları yüksek raflara veya üst kata alın; telefonunuzu tam şarj edin.");
    if (fF.has("base")) A.push("Bodrum veya zemin katta su yükselirse beklemeden üst kata çıkın; su basan yerde elektrik panosuna dokunmayın.");
    if (fF.has("stream")) A.push("Dere ve kanal kenarındaki araçlarınızı yüksek bir alana çekin; yağış sırasında kıyıda beklemeyin.");
    if (fF.has("car")) A.push("Kuvvetli yağış sırasında yolculuğunuzu erteleyin; alt geçitsiz alternatif rota kullanın.");
    if (fF.has("mob") || fF.has("kids")) A.push("Tahliye gereksinimine karşı bir yakınınız veya komşunuzla şimdiden iletişim planı oluşturun.");
    if (fF.has("alone")) A.push("Acil durum bilgisini paylaşacağınız bir yakınınıza konumunuzu bildirin.");
  }
  A.push(OFFICIAL_TXT);
  return A;
}

// MGM sınıf adları
const rainClass = mm => mm > 100 ? "Aşırı yağış" : mm > 75 ? "Şiddetli yağış" : mm > 50 ? "Çok kuvvetli yağış" : mm > 20 ? "Kuvvetli yağış" : mm > 5 ? "Orta kuvvette yağış" : "Hafif yağış";
const gustClass = g => g >= 89 ? "Tam fırtına" : g >= 75 ? "Kuvvetli fırtına" : g >= 62 ? "Fırtına" : g >= 39 ? "Kuvvetli rüzgâr" : "Rüzgâr";

// Puanın gerekçesi: kullanıcıya gösterilen kısa maddeler
function whyHazard(ev, hz) {
  const n1 = v => (+v).toLocaleString("tr-TR", { maximumFractionDigits: 1 });
  const wx = ev.wx || {}, out = [];
  if (hz === "flood" && ev.flood) {
    const m = ev.flood.mx;
    out.push(`12 saatte ${n1(m.r12)} mm yağış: ${m.r12 < 1 ? "MGM'nin en düşük sınıfının altında" : `MGM sınıfı “${rainClass(m.r12).toLocaleLowerCase("tr")}”`}`);
    if (m.rel >= 0.25) out.push(`24 saatlik yağış, ilin ölçülmüş günlük rekorunun %${Math.round(m.rel * 100)}'i kadar`);
    if (m.u12 >= 5 && ev.entity && ev.entity.hv && ev.entity.hv[1] >= 50) out.push(`Suyun toplandığı yukarı havzada (${n1(ev.entity.hv[1])} km²) 12 saatte ${n1(m.u12)} mm`);
    if (m.n12 >= 10 && m.n12 > 1.25 * m.r12) out.push(`25 km çevrede 12 saatte ${n1(m.n12)} mm bekleniyor; yağış buraya kayabilir`);
    if (m.r12 >= 5) out.push(m.c >= 0.45 ? "Zemin ıslak veya betonlaşmış: yağışın çoğu akışa geçiyor" : "Zemin suyun bir bölümünü emebiliyor");
    if (m.urban && m.fi >= 20) out.push("Kısa süreli yağış kent drenajını zorluyor");
  } else if (hz === "frost" && wx.tmin != null) {
    out.push(`En düşük sıcaklık ${n1(wx.tmin)}°C`);
    if (wx.nMin != null) { const d = wx.nMin - wx.tmin; out.push(Math.abs(d) < 2 ? "Bu ayın normaline yakın" : `Bu ayın normalinden ${n1(Math.abs(d))}°C daha ${d > 0 ? "soğuk" : "ılık"}`); }
  } else if (hz === "heat" && ev.heat) {
    out.push(`Hissedilen en yüksek ${n1(ev.heat.himax)}°C, gece en düşük ${n1(ev.heat.tmin)}°C`);
  } else if (hz === "wind" && wx.gust != null) {
    out.push(`Hamle ${n1(wx.gust)} km/sa: MGM sınıfı “${gustClass(wx.gust).toLocaleLowerCase("tr")}”`);
  } else if (hz === "aq" && wx.pm25 != null) {
    out.push(`Günlük ortalama PM2.5 ${n1(wx.pm25)} µg/m³; Dünya Sağlık Örgütü'nün günlük sınırı 15`);
  }
  return out;
}

// Baskın tehlikenin kısa açıklaması
function describeHazard(ev, hz) {
  const n1 = v => (+v).toLocaleString("tr-TR", { maximumFractionDigits: 1 });
  const wx = ev.wx || {};
  if (hz === "flood") {
    if (!ev.flood) return "Yağış";
    const m = ev.flood.mx;
    return m.urban && m.r12 < 51 ? `Kısa süreli yoğun yağış (en yüksek ${n1(ev.flood.pk.p)} mm/sa)` : m.r24 > 2 * m.r12 && m.r24 >= 10 ? `Biriken yağış (24 saatte ${n1(m.r24)} mm)` : `${m.r12 >= 1 ? rainClass(m.r12) : "Yağış"} (12 saatte ${n1(m.r12)} mm)`;
  }
  if (hz === "heat") return ev.heat ? `Sıcak (hissedilen en yüksek ${n1(ev.heat.himax)}°C)` : "Sıcak";
  if (hz === "wind") return `${gustClass(wx.gust)} (hamle ${n1(wx.gust)} km/sa)`;
  if (hz === "frost") return `Don (en düşük ${n1(wx.tmin)}°C${wx.nMin != null ? `, bu ayın normali ${n1(wx.nMin)}°C` : ""})`;
  if (hz === "aq") return `Hava kirliliği (günlük ort. PM2.5 ${n1(wx.pm25)} µg/m³)`;
  return "Gök gürültülü fırtına / dolu olasılığı";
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
    for (let t = ni; t < Math.min(pt.rain.p.length, ni + 48); t++) {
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
  HAZARDS, RISK_CLASSES, MISSING_COLOR, MISSING_CLASS, riskClass, riskLevel4, DEFAULT_CFG,
  AGE_FACTORS, FLOOD_FLAGS, HEAT_FLAGS,
  exposureE, imperviousness, vulnerabilityV, computeTWI,
  cnFor, scsQ, detectAMC, computeFloodSeries, heatIndexC, computeHeat,
  evaluateEntity, combine, interp, SCALE, personalMultiplier, personalRisk, buildActions, describeHazard,
  buildD8Flow, frontMotion, whyHazard, rainClass, gustClass
};
