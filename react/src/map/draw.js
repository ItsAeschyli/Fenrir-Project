// Bölgeleri 256×256 tuval karolarına boyar ve bir noktadaki bölgeyi bulur.
import * as S from "../services/services.js";
import { st, isDarkTheme } from "../state/store.js";
import { MAHALLE_BY_DIST, DISTRICTS_BY_REGION, WORLD_SPATIAL_IDX, TR_PROV_SPATIAL_IDX, getDistrictSpatialIndex } from "../core/places.js";
import { layerMetric } from "../core/layers.js";

export function getEntitiesForTile(minLon, minLat, maxLon, maxLat, zoom) {
  const hitsTR = maxLon >= 25.5 && minLon <= 45.0 && maxLat >= 35.5 && minLat <= 42.5;
  if (st.scope === "district" && st.activeProv && st.activeDist) {
    const iso = st.activeCountry ? st.activeCountry.iso2 : "TR";
    const mahs = MAHALLE_BY_DIST.get(`${iso}|${st.activeProv.key}|${st.activeDist.key}`) || [];
    return mahs.filter(m => m.bbox && m.bbox[2] >= minLon && m.bbox[0] <= maxLon && m.bbox[3] >= minLat && m.bbox[1] <= maxLat).map(ent => ({ ent, dim: false, outlineOnly: false }));
  }

  const baseCands = WORLD_SPATIAL_IDX ? WORLD_SPATIAL_IDX.queryBbox(minLon, minLat, maxLon, maxLat) : [];
  const trDistrictLod = (zoom >= 7 && hitsTR) || (st.scope === "province" && st.activeCountry && st.activeCountry.iso2 === "TR");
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

export function renderTileCanvas(canvas, coord, zoom) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 256, 256);

  const n = Math.pow(2, zoom);
  if (coord.y < 0 || coord.y >= n) return;
  const tx = ((coord.x % n) + n) % n;

  const minLon = (tx / n) * 360 - 180;
  const maxLon = ((tx + 1) / n) * 360 - 180;
  const tileLat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
  const maxLat = tileLat(coord.y);
  const minLat = tileLat(coord.y + 1);

  const items = getEntitiesForTile(minLon, minLat, maxLon, maxLat, zoom);
  if (!items.length) return;

  const isDark = isDarkTheme();
  const borderCol = isDark ? "rgba(226, 232, 240, 0.55)" : "rgba(30, 41, 59, 0.55)";
  const provOutlineCol = isDark ? "rgba(248, 250, 252, 0.78)" : "rgba(15, 23, 42, 0.75)";
  const stride = zoom <= 2 ? 4 : zoom <= 4 ? 2 : 1;

  const deg2pxX = lon => ((lon + 180) / 360 * n - tx) * 256;
  const deg2pxY = lat => {
    const clat = lat < -85.05112878 ? -85.05112878 : (lat > 85.05112878 ? 85.05112878 : lat);
    const rad = clat * Math.PI / 180;
    const wy = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
    return (wy * n - coord.y) * 256;
  };

  for (let i = 0; i < items.length; i++) {
    const { ent, dim, outlineOnly } = items[i];
    const geom = ent.feature && ent.feature.geometry;
    if (!geom) continue;
    const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : null;
    if (!polys || !polys.length) continue;

    const cbs = geom._compBboxes;
    const m = outlineOnly ? null : layerMetric(ent);

    ctx.beginPath();
    let drewAny = false;
    for (let pIdx = 0; pIdx < polys.length; pIdx++) {
      const cb = cbs && cbs[pIdx];
      if (cb && (cb[2] < minLon || cb[0] > maxLon || cb[3] < minLat || cb[1] > maxLat)) continue;
      const rings = polys[pIdx];
      for (let rIdx = 0; rIdx < rings.length; rIdx++) {
        const ring = rings[rIdx];
        const rLen = ring.length;
        if (rLen < 3) continue;
        const step = rLen > 24 ? stride : 1;
        ctx.moveTo(deg2pxX(ring[0][0]), deg2pxY(ring[0][1]));
        for (let k = step; k < rLen - 1; k += step) {
          ctx.lineTo(deg2pxX(ring[k][0]), deg2pxY(ring[k][1]));
        }
        ctx.lineTo(deg2pxX(ring[rLen - 1][0]), deg2pxY(ring[rLen - 1][1]));
        ctx.closePath();
        drewAny = true;
      }
    }
    if (!drewAny) continue;

    if (!outlineOnly && m) {
      ctx.globalAlpha = dim ? st.opacity * 0.28 : st.opacity;
      ctx.fillStyle = m.color;
      ctx.fill("evenodd");
    }
    if (st.opts.borders || outlineOnly) {
      ctx.globalAlpha = outlineOnly ? 0.85 : (dim ? 0.25 : 0.75);
      ctx.strokeStyle = outlineOnly ? provOutlineCol : borderCol;
      ctx.lineWidth = outlineOnly ? 1.5 : (ent.level === "district" ? 1.15 : ent.level === "mahalle" ? 0.8 : 0.85);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

export function findEntityAtLatLng(lat, lon, zoom = 3) {
  const inTR = lon >= 25.5 && lon <= 45.0 && lat >= 35.5 && lat <= 42.5;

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

  if ((zoom >= 7 && inTR) || (st.scope === "province" && st.activeCountry && st.activeCountry.iso2 === "TR")) {
    const pCands = TR_PROV_SPATIAL_IDX ? TR_PROV_SPATIAL_IDX.queryPoint(lon, lat) : [];
    for (let i = 0; i < pCands.length; i++) {
      const prov = pCands[i];
      if (prov.feature && S.pointInGeometry(lon, lat, prov.feature.geometry)) {
        const rKey = `TR|${prov.key}`;
        const dists = DISTRICTS_BY_REGION.get(rKey);
        if (dists && dists.length) {
          const dIdx = getDistrictSpatialIndex(rKey, dists);
          const dCands = dIdx ? dIdx.queryPoint(lon, lat) : dists;
          for (let j = 0; j < dCands.length; j++) {
            const d = dCands[j];
            if (d.feature && S.pointInGeometry(lon, lat, d.feature.geometry)) return d;
          }
        }
        return prov;
      }
    }
  }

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
