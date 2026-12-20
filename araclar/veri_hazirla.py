"""Aiolus durağan verilerini üretir (bir kez çalıştırılır, uygulama çalışırken gerekmez).

Çıktılar (data/):
  tr_population.json   il/ilçe nüfusu  - TÜİK ADNKS 2025 (turkiyeapi.dev üzerinden)
  mahalle/<il>.json    mahalle sınırı + nüfusu - OpenStreetMap (ODbL) + TÜİK
  points.json          tahmin toplayıcının nokta listesi

Kullanım: python araclar/veri_hazirla.py [serin_atlas.db yolu]
"""
import json, re, sqlite3, sys, urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DB = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / "serin-nokta-tr" / "data" / "serin_atlas.db"
# Haritadaki ad -> TÜİK'teki ilçe adı
ALIAS = {
    ("kirikkale", "karakeceli"): "karakecili", ("giresun", "giresundistrict"): "merkez",
    ("rize", "rizemerkezi"): "merkez", ("afyonkarahisar", "afyonkarahisarmerkezilce"): "merkez",
    ("ardahan", "ardahan"): "merkez", ("canakkale", "imbros"): "gokceada",
    ("istanbul", "princeislands"): "adalar",
}


def norm(s):
    s = str(s or "").replace("İ", "i").replace("I", "ı").lower()
    for a, b in zip("çğıöşüâîû", "cgiosuaiu"):
        s = s.replace(a, b)
    return re.sub(r"[^a-z0-9]", "", s)


def norm_mah(s):
    return re.sub(r"(mahallesi|mahalle|mah|koyu|koy)$", "", norm(s))


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    return json.load(urllib.request.urlopen(req, timeout=90))


def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def simplify(pts, tol):
    """Douglas-Peucker (özyinelemesiz)."""
    if len(pts) < 5:
        return pts
    keep = {0, len(pts) - 1}
    far = max(range(len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2)
    keep.add(far)
    stack = [(0, far), (far, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = pts[a], pts[b]
        dx, dy = x2 - x1, y2 - y1
        L = (dx * dx + dy * dy) ** 0.5 or 1e-12
        best, bi = 0, None
        for i in range(a + 1, b):
            dist = abs(dy * (pts[i][0] - x1) - dx * (pts[i][1] - y1)) / L
            if dist > best:
                best, bi = dist, i
        if bi is not None and best > tol:
            keep.add(bi)
            stack += [(a, bi), (bi, b)]
    return [pts[i] for i in sorted(keep)]


def encode(geom):
    """GeoJSON -> mahData ile aynı delta kodlaması (1e-5 derece)."""
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    out = []
    for poly in polys:
        rings = []
        for ring in poly:
            pts = [(p[0], p[1]) for p in ring]
            if len(pts) > 1 and pts[0] == pts[-1]:
                pts = pts[:-1]
            pts = simplify(pts, 0.00008)
            if len(pts) < 3:
                continue
            q = [(round(x * 1e5), round(y * 1e5)) for x, y in pts]
            fl = list(q[0])
            for a, b in zip(q, q[1:]):
                fl += [b[0] - a[0], b[1] - a[1]]
            rings.append(fl)
        if rings:
            out.append(rings)
    return out


def main():
    html = (ROOT / "Aiolus.html").read_text(encoding="utf-8")

    def emb(i):
        return json.loads(re.search(rf'id="{i}">(.*?)</script>', html, re.S).group(1))

    dists = [dict(g["properties"]) for o in emb("trDistTopo")["objects"].values() for g in o["geometries"]]
    dists = [d for d in dists if d["provKey"] != "izmir"]
    seed = re.findall(r'^\s*\["([^"]+)",\s*([\d.]+),\s*([\d.]+),\s*\d+,\s*\d+,\s*\d+,\s*"[a-z]+"', html, re.M)
    assert len(seed) == 30, len(seed)
    for n, la, lo in seed:
        dists.append({"id": "dist:izmir:" + norm(n), "name": n, "key": norm(n), "provKey": "izmir",
                      "repLat": float(la), "repLon": float(lo)})

    api = get("https://api.turkiyeapi.dev/v1/districts?limit=1000")["data"]
    provs = get("https://api.turkiyeapi.dev/v1/provinces?limit=100")["data"]
    by = {(norm(x["province"]), norm(x["name"])): x for x in api}
    total = sum(x["population"] for x in api)
    assert len(api) == 973 and total == sum(p["population"] for p in provs), "nüfus tablosu tutarsız"

    pop, api_of, used = {}, {}, set()
    for d in dists:
        pk, k = d["provKey"], norm(d["name"])
        bare = k[:-6] if k.endswith("merkez") else None  # "Gediz merkez" -> gediz, "Bolu merkez" -> merkez
        for cand in (k, ALIAS.get((pk, d["key"])), "merkez" if bare == pk else bare):
            if cand and (pk, cand) in by:
                pop[f"{pk}|{d['key']}"] = by[(pk, cand)]["population"]
                api_of[(pk, cand)] = d
                used.add((pk, cand))
                break
        else:
            raise SystemExit(f"Nüfusu bulunamayan ilçe: {pk} / {d['name']}")
    absent = [k for k in by if k not in used]
    print("Haritada olmayan ilçeler:", absent)
    assert len(used) == len(dists), "iki harita ilçesi aynı nüfusa bağlandı"

    con = sqlite3.connect(f"file:{DB.as_posix()}?mode=ro&immutable=1", uri=True)
    plate = {p["id"]: norm(p["name"]) for p in provs}
    mpop = {}
    for k, x in by.items():
        mpop[k] = {norm_mah(y["name"]): y["population"] for f in ("neighborhoods", "villages")
                   for y in x.get(f, []) if y.get("population")}
    elev = {}
    for pl, name, el in con.execute("select province_plate,name,elev_m from districts where elev_m is not null"):
        k = norm(name)
        bare = k[:-6] if k.endswith("merkez") else k
        d = api_of.get((plate[pl], k)) or api_of.get((plate[pl], bare)) or (
            api_of.get((plate[pl], "merkez")) if bare in ("", plate[pl]) else None)
        if not d:
            print("  rakım eşleşmedi:", plate[pl], name)
        if d:
            elev[f"{d['provKey']}|{d['key']}"] = round(el)
    print("Rakımı olan ilçe:", len(elev))
    dump(DATA / "tr_population.json", {
        "elevSrc": "Yerleşim alanlarının ortanca rakımı (AWS Terrain Tiles)", "elev": elev,
        "src": "TÜİK ADNKS 2025 (turkiyeapi.dev üzerinden)", "total": total,
        "provinces": {norm(p["name"]): p["population"] for p in provs},
        "districts": pop,
        # Görünen ad: TÜİK'in resmî ilçe adı ("Prince Islands" değil "Adalar")
        "names": {f"{d['provKey']}|{d['key']}": (by[k]["province"] + " Merkez" if k[1] == "merkez" else by[k]["name"])
                  for k, d in api_of.items()},
        "missing": [f"{a}|{b}" for a, b in absent],
        "izmirMah": {api_of[k]["key"]: v for k, v in mpop.items() if k[0] == "izmir"},
    })

    files = defaultdict(lambda: defaultdict(list))
    n = hit = skip = 0
    for pl, dname, name, la, lo, elev, slope, rel, coast, gj in con.execute(
            "select n.province_plate,d.name,n.name,n.lat,n.lon,n.elev_m,n.slope_pct,n.rel_elev_m,n.coast_km,n.geojson "
            "from neighborhoods n join districts d on d.id=n.district_id where n.geojson is not null and n.province_plate<>35"):
        pk, dk = plate[pl], norm(dname)
        if pk == dk or dk.endswith("merkez"):
            dk = dk if (pk, dk) in by else "merkez"
        d = api_of.get((pk, dk))
        g = encode(json.loads(gj)) if d else None
        if not g:
            skip += 1
            continue
        rec = {"n": name, "c": [round(la, 5), round(lo, 5)], "g": g}
        p = mpop.get((pk, dk), {}).get(norm_mah(name))
        if p:
            rec["p"] = p
            hit += 1
        files[pk][d["key"]].append(rec)
        n += 1
    for pk, v in files.items():
        dump(DATA / "mahalle" / f"{pk}.json", {"src": "OpenStreetMap (ODbL) + TÜİK ADNKS 2025", "q": 1e5, "d": v})
    print(f"Mahalle: {n} yazıldı, {hit} tanesinin nüfusu TÜİK'ten, {skip} atlandı, {len(files)} il")

    pts = [[d["id"], round(d["repLat"], 3), round(d["repLon"], 3)] for d in dists]
    for m in re.finditer(r'^\s*\[(\d+),\s*"[^"]+",\s*([\d.]+),\s*([\d.]+),', html, re.M):
        pts.append([f"prov:{m[1]}", float(m[2]), float(m[3])])
    world = []
    for o in emb("neAdmin1Topo")["objects"].values():
        for g in o["geometries"]:
            p = g["properties"]
            if p.get("adm0_a3") == "TUR" or p.get("iso_a2") == "TR":
                continue
            rid = g.get("id") or p.get("id") or "ne:" + p.get("adm1_code", "")
            world.append([rid, round(float(p["repLat"]), 3), round(float(p["repLon"]), 3)])
    dump(DATA / "points.json", {"tr": pts, "world": world})
    print("Nokta:", len(pts), "Türkiye,", len(world), "dünya")


if __name__ == "__main__":
    main()
