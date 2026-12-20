// Bölgeleri 256×256 tuval karolarına boyar ve bir noktadaki bölgeyi bulur.
import * as S from "../services/services.js";
import { st, isDarkTheme } from "../state/store.js";
import { MAHALLE_BY_DIST, DISTRICTS_BY_REGION, PROV_BY_KEY, WORLD_SPATIAL_IDX, getDistrictSpatialIndex, trDistrictAt } from "../core/places.js";
import { evalVersion } from "../core/evaluate.js";
import { layerMetric } from "../core/layers.js";

// Aynı boyama durumu için her yerin rengi yalnızca bir kez hesaplanır (karo başına tekrarlanmaz)
let colorCacheKey = "";
const colorCache = new Map();
function metricColor(ent) {
  const key = `${evalVersion}|${st.layer}|${st.hourIdx}`;
  if (key !== colorCacheKey) { colorCacheKey = key; colorCache.clear(); }
  let col = colorCache.get(ent.id);
  if (col === undefined) {
    const m = layerMetric(ent);
    col = m ? m.color : null;
    colorCache.set(ent.id, col);
  }
  return col;
}

export function getEntitiesForTile(minLon, minLat, maxLon, maxLat, zoom) {
  const hitsTR = maxLon >= 25.5 && minLon <= 45.0 && maxLat >= 35.5 && minLat <= 42.5;
  if (st.scope === "district" && st.activeProv && st.activeDist) {
    const iso = st.activeCountry ? st.activeCountry.iso2 : "TR";
    const mahs = MAHALLE_BY_DIST.get(`${iso}|${st.activeProv.key}|${st.activeDist.key}`) || [];
    return mahs.filter(m => m.bbox && m.bbox[2] >= minLon && m.bbox[0] <= maxLon && m.bbox[3] >= minLat && m.bbox[1] <= maxLat).map(ent => ({ ent, dim: false, outlineOnly: false }));
  }

  const baseCands = WORLD_SPATIAL_IDX ? WORLD_SPATIAL_IDX.queryBbox(minLon, minLat, maxLon, maxLat) : [];
  const trDistrictLod = (zoom >= (st.scope === "country" && st.activeCountry?.iso2 === "TR" ? 4 : 6) && hitsTR) || (st.scope === "province" && st.activeCountry && st.activeCountry.iso2 === "TR");
  const nonTrDistrictLod = (st.scope === "province" && st.activeProv && st.activeCountry && st.activeCountry.iso2 !== "TR");
  const activeIso = (st.scope === "country" && st.activeCountry) ? st.activeCountry.iso2 : null;

  const out = [];
  for (let i = 0; i < baseCands.length; i++) {
    const ent = baseCands[i];
    if (trDistrictLod && ent.isTurkey) {
      const rKey = `TR|${ent.key}`;
      const dists = DISTRICTS_BY_REGION.get(rKey);
      if (dists && dists.length) {
        const dIdx = getDistrictSpatialIndex(rKey, dists);
        const dHits = dIdx ? dIdx.queryBbox(minLon, minLat, maxLon, maxLat) : dists;
        for (let j = 0; j < dHits.length; j++) {
          out.push({ ent: dHits[j], dim: false, outlineOnly: false });
        }
        out.push({ ent, dim: false, outlineOnly: true });
        continue;
      }
    }
    if (nonTrDistrictLod && ent.id === st.activeProv.id) {
      const rKey = `${st.activeCountry.iso2}|${ent.key}`;
      const dists = DISTRICTS_BY_REGION.get(rKey);
      if (dists && dists.length) {
        const dIdx = getDistrictSpatialIndex(rKey, dists);
        const dHits = dIdx ? dIdx.queryBbox(minLon, minLat, maxLon, maxLat) : dists;
        for (let j = 0; j < dHits.length; j++) {
          out.push({ ent: dHits[j], dim: false, outlineOnly: false });
        }
        out.push({ ent, dim: false, outlineOnly: true });
        continue;
      }
    }
    const dim = activeIso ? (ent.countryIso !== activeIso) : false;
    out.push({ ent, dim, outlineOnly: false });
  }
  return out;
}

// Uzak yakınlaştırmalar (z <= 5) için hafif sadeleştirilmiş halka (~0.00016 Mercator ≈ z=5'te 1.3px)
const LOW_TOL = 0.00016;
function simplifyRing(xy) {
  const n = xy.length;
  if (n <= 12) return xy;
  const tmp = [xy[0], xy[1]];
  let lx = xy[0], ly = xy[1];
  for (let i = 2; i < n - 2; i += 2) {
    const x = xy[i], y = xy[i + 1];
    if (Math.abs(x - lx) >= LOW_TOL || Math.abs(y - ly) >= LOW_TOL) {
      tmp.push(x, y);
      lx = x; ly = y;
    }
  }
  tmp.push(xy[n - 2], xy[n - 1]);
  return tmp.length < 6 ? xy : new Float64Array(tmp);
}

// Köşeler bir kez web haritası düzlemine (0–1) çevrilir; bileşen kutuları ve uzak seviye kopyası da saklanır
function projected(geom, polys) {
  if (geom._proj) return geom._proj;
  const full = new Array(polys.length);
  const low = new Array(polys.length);
  const bboxes = new Array(polys.length);
  for (let p = 0; p < polys.length; p++) {
    const rings = polys[p];
    const fRings = new Array(rings.length);
    const lRings = new Array(rings.length);
    let minX = 2, minY = 2, maxX = -1, maxY = -1;
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      const out = new Float64Array(ring.length * 2);
      for (let i = 0; i < ring.length; i++) {
        const lat = Math.max(-85.05112878, Math.min(85.05112878, ring[i][1])) * Math.PI / 180;
        const x = (ring[i][0] + 180) / 360;
        const y = (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2;
        out[2 * i] = x;
        out[2 * i + 1] = y;
        if (r === 0) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
      fRings[r] = out;
      lRings[r] = simplifyRing(out);
    }
    full[p] = fRings;
    low[p] = lRings;
    bboxes[p] = minX <= maxX ? [minX, minY, maxX, maxY] : null;
  }
  return geom._proj = { full, low, bboxes };
}

function tracePolys(target, flat, bboxes, tMinX, tMaxX, tMinY, tMaxY, k, ox, oy, gap, minSpan) {
  let drew = false;
  for (let pIdx = 0; pIdx < flat.length; pIdx++) {
    const bb = bboxes[pIdx];
    if (bb) {
      if (bb[2] < tMinX || bb[0] > tMaxX || bb[3] < tMinY || bb[1] > tMaxY) continue;
      if (bb[2] - bb[0] < minSpan && bb[3] - bb[1] < minSpan) continue;
    }
    const rings = flat[pIdx];
    for (let rIdx = 0; rIdx < rings.length; rIdx++) {
      const xy = rings[rIdx], m2 = xy.length;
      if (m2 < 6) continue;
      let px = xy[0] * k - ox, py = xy[1] * k - oy;
      target.moveTo(px, py);
      for (let q = 2; q < m2 - 2; q += 2) {
        const x = xy[q] * k - ox, y = xy[q + 1] * k - oy;
        if (x - px < gap && px - x < gap && y - py < gap && py - y < gap) continue;
        target.lineTo(x, y); px = x; py = y;
      }
      target.closePath();
      drew = true;
    }
  }
  return drew;
}

export function renderTileCanvas(canvas, coord, zoom) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 256, 256);

  const n = Math.pow(2, zoom);
  if (coord.y < 0 || coord.y >= n) return;
  const tx = ((coord.x % n) + n) % n;

  const tMinX = tx / n, tMaxX = (tx + 1) / n;
  const tMinY = coord.y / n, tMaxY = (coord.y + 1) / n;
  const minLon = tMinX * 360 - 180;
  const maxLon = tMaxX * 360 - 180;
  const tileLat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
  const maxLat = tileLat(coord.y);
  const minLat = tileLat(coord.y + 1);

  const items = getEntitiesForTile(minLon, minLat, maxLon, maxLat, zoom);
  if (!items.length) return;

  const isDark = isDarkTheme();
  const borderCol = isDark ? "rgba(226, 232, 240, 0.55)" : "rgba(30, 41, 59, 0.55)";
  const provOutlineCol = isDark ? "rgba(248, 250, 252, 0.78)" : "rgba(15, 23, 42, 0.75)";
  const k = n * 256, ox = tx * 256, oy = coord.y * 256;
  const gap = zoom <= 5 ? 1.15 : 0.75; // bu kadar pikselden yakın köşeler atlanır
  const minSpan = (zoom <= 5 ? 1.0 : 0.65) / k; // 1 pikselden küçük adacıklar çizilmez
  const useLow = zoom <= 5;
  const drawBorders = !!st.opts.borders;

  // Sınır çizgileri türlerine göre tek Path2D'de toplanır (yüzlerce stroke çağrısı yerine en çok 4 çağrı)
  const usePath2D = typeof Path2D !== "undefined";
  let pOutline = null, pDist = null, pNorm = null, pDim = null;
  let lastFillAlpha = -1, lastFillColor = "";

  for (let i = 0; i < items.length; i++) {
    const { ent, dim, outlineOnly } = items[i];
    const geom = ent.feature && ent.feature.geometry;
    if (!geom) continue;
    const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : null;
    if (!polys || !polys.length) continue;

    const proj = projected(geom, polys);
    const flat = useLow ? proj.low : proj.full;
    const bboxes = proj.bboxes;

    if (outlineOnly) {
      if (usePath2D) {
        if (!pOutline) pOutline = new Path2D();
        tracePolys(pOutline, flat, bboxes, tMinX, tMaxX, tMinY, tMaxY, k, ox, oy, gap, minSpan);
      } else {
        ctx.beginPath();
        if (tracePolys(ctx, flat, bboxes, tMinX, tMaxX, tMinY, tMaxY, k, ox, oy, gap, minSpan)) {
          ctx.globalAlpha = 0.85; ctx.strokeStyle = provOutlineCol; ctx.lineWidth = 1.5; ctx.stroke();
          lastFillAlpha = -1;
        }
      }
      continue;
    }

    const color = metricColor(ent);
    if (!color && !drawBorders) continue;

    if (usePath2D) {
      const path = new Path2D();
      if (!tracePolys(path, flat, bboxes, tMinX, tMaxX, tMinY, tMaxY, k, ox, oy, gap, minSpan)) continue;
      if (color) {
        const a = dim ? st.opacity * 0.28 : st.opacity;
        if (a !== lastFillAlpha) { ctx.globalAlpha = a; lastFillAlpha = a; }
        if (color !== lastFillColor) { ctx.fillStyle = color; lastFillColor = color; }
        ctx.fill(path, "evenodd");
      }
      if (drawBorders) {
        if (dim) { if (!pDim) pDim = new Path2D(); pDim.addPath(path); }
        else if (ent.level === "district") { if (!pDist) pDist = new Path2D(); pDist.addPath(path); }
        else { if (!pNorm) pNorm = new Path2D(); pNorm.addPath(path); }
      }
    } else {
      ctx.beginPath();
      if (!tracePolys(ctx, flat, bboxes, tMinX, tMaxX, tMinY, tMaxY, k, ox, oy, gap, minSpan)) continue;
      if (color) {
        ctx.globalAlpha = dim ? st.opacity * 0.28 : st.opacity;
        ctx.fillStyle = color;
        ctx.fill("evenodd");
      }
      if (drawBorders) {
        ctx.globalAlpha = dim ? 0.25 : 0.75;
        ctx.strokeStyle = borderCol;
        ctx.lineWidth = ent.level === "district" ? 1.15 : ent.level === "mahalle" ? 0.8 : 0.85;
        ctx.stroke();
      }
    }
  }

  if (usePath2D) {
    if (pDim) { ctx.globalAlpha = 0.25; ctx.strokeStyle = borderCol; ctx.lineWidth = 0.85; ctx.stroke(pDim); }
    if (pNorm) { ctx.globalAlpha = 0.75; ctx.strokeStyle = borderCol; ctx.lineWidth = st.scope === "district" ? 0.8 : 0.85; ctx.stroke(pNorm); }
    if (pDist) { ctx.globalAlpha = 0.75; ctx.strokeStyle = borderCol; ctx.lineWidth = 1.15; ctx.stroke(pDist); }
    if (pOutline) { ctx.globalAlpha = 0.85; ctx.strokeStyle = provOutlineCol; ctx.lineWidth = 1.5; ctx.stroke(pOutline); }
  }
  ctx.globalAlpha = 1;
}

export function findEntityAtLatLng(lat, lon, zoom = 3) {
  if (st.scope === "district" && st.activeProv && st.activeDist) {
    const iso = st.activeCountry ? st.activeCountry.iso2 : "TR";
    const mahs = MAHALLE_BY_DIST.get(`${iso}|${st.activeProv.key}|${st.activeDist.key}`) || [];
    for (let i = 0; i < mahs.length; i++) {
      const m = mahs[i];
      const bb = m.bbox;
      if (bb && lon >= bb[0] && lon <= bb[2] && lat >= bb[1] && lat <= bb[3]) {
        if (m.feature && S.pointInGeometry(lon, lat, m.feature.geometry)) return m;
      }
    }
  }

  // Türkiye'de önce ilçe bulunur; uzak görünümde onun ili seçilir
  const dist = trDistrictAt(lon, lat);
  if (dist) return zoom >= 7 || (st.scope === "province" && st.activeCountry?.iso2 === "TR") ? dist : PROV_BY_KEY.get(dist.provKey);

  if (st.scope === "province" && st.activeProv && st.activeCountry && st.activeCountry.iso2 !== "TR") {
    const rKey = `${st.activeCountry.iso2}|${st.activeProv.key}`;
    const dists = DISTRICTS_BY_REGION.get(rKey);
    if (dists && dists.length) {
      const dIdx = getDistrictSpatialIndex(rKey, dists);
      const dCands = dIdx ? dIdx.queryPoint(lon, lat) : dists;
      for (let j = 0; j < dCands.length; j++) {
        const d = dCands[j];
        if (d.feature && S.pointInGeometry(lon, lat, d.feature.geometry)) return d;
      }
    }
  }

  const wCands = WORLD_SPATIAL_IDX ? WORLD_SPATIAL_IDX.queryPoint(lon, lat) : [];
  for (let i = 0; i < wCands.length; i++) {
    const ent = wCands[i];
    if (ent.feature && S.pointInGeometry(lon, lat, ent.feature.geometry)) return ent;
  }
  return null;
}
