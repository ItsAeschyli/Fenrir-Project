"""Aiolus durağan verilerini üretir (bir kez çalıştırılır, uygulama çalışırken gerekmez).

Çıktılar (data/):
  tr_population.json   il/ilçe nüfusu  - TÜİK ADNKS 2025 (turkiyeapi.dev üzerinden)
  points.json          tahmin toplayıcının nokta listesi

Kullanım: python araclar/veri_hazirla.py [serin_atlas.db yolu]
"""
import json, re, sqlite3, sys, urllib.request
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


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    return json.load(urllib.request.urlopen(req, timeout=90))


def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def main():
    regions = (ROOT / "react/src/data/regions.js").read_text(encoding="utf-8")

    def emb(n):
        return json.loads((ROOT / f"react/public/harita/{n}.json").read_text(encoding="utf-8"))

    dists = [dict(g["properties"]) for o in emb("tr_ilce")["objects"].values() for g in o["geometries"]]
    dists = [d for d in dists if d["provKey"] != "izmir"]
    seed = re.findall(r'^\s*\["([^"]+)",\s*([\d.]+),\s*([\d.]+),\s*\d+,\s*\d+,\s*\d+,\s*"[a-z]+"', regions, re.M)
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
    })

    pts = [[d["id"], round(d["repLat"], 3), round(d["repLon"], 3)] for d in dists]
    for m in re.finditer(r'^\s*\[(\d+),\s*"[^"]+",\s*([\d.]+),\s*([\d.]+),', regions, re.M):
        pts.append([f"prov:{m[1]}", float(m[2]), float(m[3])])
    world = []
    for o in emb("dunya")["objects"].values():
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
