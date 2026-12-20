// İl sınırlarını ilçe sınırlarından üretir: bir ilde yalnız bir kez geçen kenarlar o ilin dış sınırıdır.
// Kullanım: node araclar/il_sinirlari.mjs
import fs from "node:fs";

const DIR = new URL("../react/public/harita/", import.meta.url);
const read = n => JSON.parse(fs.readFileSync(new URL(n, DIR), "utf8"));
const topo = read("tr_ilce.json"), izmir = read("izmir_ilce.json"), old = read("tr_il.json");
const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
const r5 = v => Math.round(v * 1e5) / 1e5;

const arcs = topo.arcs.map(a => { let x = 0, y = 0; return a.map(p => [x += p[0], y += p[1]].join()); });
const rings = new Map(); // il -> [[“x,y”, …], …]
const add = (k, r) => { if (!rings.has(k)) rings.set(k, []); rings.get(k).push(r); };
for (const g of Object.values(topo.objects)[0].geometries) {
  for (const poly of g.type === "Polygon" ? [g.arcs] : g.arcs) for (const refs of poly) {
    add(g.properties.provKey, refs.flatMap((ref, i) => { const a = ref < 0 ? [...arcs[~ref]].reverse() : arcs[ref]; return i ? a.slice(1) : a; }));
  }
}
for (const f of izmir.features) for (const poly of f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates) for (const r of poly) add("izmir", r.map(p => p.join()));

const area = r => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return Math.abs(s) / 2; };
const inside = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };

function outline(key) {
  const edges = new Map();
  for (const r of rings.get(key)) for (let i = 1; i < r.length; i++) {
    if (r[i] === r[i - 1]) continue;
    const id = r[i] < r[i - 1] ? r[i] + "|" + r[i - 1] : r[i - 1] + "|" + r[i];
    if (!edges.delete(id)) edges.set(id, [r[i - 1], r[i]]);
  }
  const next = new Map();
  for (const [a, b] of edges.values()) for (const [p, q] of [[a, b], [b, a]]) { if (!next.has(p)) next.set(p, new Set()); next.get(p).add(q); }
  const out = [];
  for (const start of next.keys()) while (next.get(start).size) {
    const ring = [start];
    for (let p = start; ;) {
      const q = next.get(p).values().next().value;
      next.get(p).delete(q); next.get(q).delete(p);
      ring.push(q); p = q;
      if (q === start) break;
    }
    const pts = ring.map(s => { const [x, y] = s.split(",").map(Number); return key === "izmir" ? [r5(x), r5(y)] : [r5(x * sx + tx), r5(y * sy + ty)]; });
    if (pts.length > 3 && area(pts) > 2e-6) out.push(pts);
  }
  out.sort((a, b) => area(b) - area(a));
  const polys = [];
  for (const r of out) { const host = polys.find(p => inside(r[0], p[0]) && inside(r[r.length >> 1], p[0])); if (host) host.push(r); else polys.push([r]); }
  return polys;
}

const norm = s => s.toLocaleLowerCase("tr").replace(/[çğıöşüâîû]/g, c => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" })[c]).replace(/[^a-z]/g, "");
const alias = { afyon: "afyonkarahisar", kmaras: "kahramanmaras", icel: "mersin" };
const left = new Set(rings.keys());
for (const f of old.features) {
  const n = norm(f.properties.name), key = rings.has(n) ? n : alias[n];
  if (!left.delete(key)) throw new Error(`ilçesi bulunamayan il: ${f.properties.name}`);
  f.geometry = { type: "MultiPolygon", coordinates: outline(key) };
}
if (left.size) throw new Error(`ili bulunamayan anahtar: ${[...left]}`);
fs.writeFileSync(new URL("tr_il.json", DIR), JSON.stringify(old));
console.log(old.features.length, "il yazıldı;", old.features.map(f => [f.properties.name, f.geometry.coordinates.length, f.geometry.coordinates.reduce((a, p) => a + p.length - 1, 0)]).filter(x => x[1] > 6 || x[2] > 1).join(" · "));
