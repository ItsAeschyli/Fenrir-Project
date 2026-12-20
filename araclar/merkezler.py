"""data/points.json içindeki ilçe noktalarını MGM'nin ilçe merkezi koordinatlarına taşır.

Poligonun ortası çoğu dağlık ilçede insan yaşamayan bir zirveye düşer (ör. Hayrat: 2.461 m).
Merkezi bulunamayan ilçe eski noktasında kalır ve ekrana yazılır. Aynı zamanda havza.json içindeki
hücre ağırlıkları değişmez: hücre adı zaten koordinat taşır, uygulama en yakın hücreyi bulur.
"""
import json, math, sys, time, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import collector as c

URL = "https://servis.mgm.gov.tr/web/merkezler/ililcesi?il="
H = {"Origin": "https://www.mgm.gov.tr", "User-Agent": "Aiolus/3.0", "Accept": "application/json"}
TR = str.maketrans("çğıöşüâîûÇĞİIÖŞÜ", "cgiosuaiucgiiosu")


ALIAS = {"giresundistrict": "merkez", "rizemerkezi": "merkez", "afyonkarahisarmerkezilce": "merkez", "gedizmerkez": "gediz",
         "imbros": "gokceada", "princeislands": "adalar", "19mayis": "ondokuzmayis", "karakeceli": "karakecili",
         "tusba": "tusbayuzuncuyiluniversitesi"}


def norm(s):
    return "".join(ch for ch in s.translate(TR).lower() if ch.isascii() and ch.isalnum())


def main():
    src = json.loads((ROOT / "Aiolus.html").read_text(encoding="utf-8").split('id="trProvGeo">', 1)[1].split("</script>", 1)[0])
    names = sorted({f["properties"].get("name") or f["properties"].get("il") for f in src["features"]})
    pts = json.loads((c.DATA / "points.json").read_text(encoding="utf-8"))
    rows = {}
    for n in names:
        q = {"Afyon": "Afyonkarahisar", "K. Maras": "Kahramanmaraş"}.get(n, n)
        with urllib.request.urlopen(urllib.request.Request(URL + urllib.parse.quote(q), headers=H), timeout=30) as r:
            for m in json.load(r):
                rows[(norm(m["il"]), norm(m["ilce"]))] = (round(m["enlem"], 4), round(m["boylam"], 4))
        time.sleep(0.4)
    left, moved = [], 0
    for p in pts["tr"]:
        if not p[0].startswith("dist:"):
            continue
        _, il, ilce = p[0].split(":")
        ilce = ALIAS.get(ilce, ilce)
        m = rows.get((il, ilce)) or rows.get((il, il + ilce)) or (rows.get((il, "merkez")) if ilce in ("merkez", il, il + "merkez") else None)
        if not m or math.hypot(m[0] - p[1], (m[1] - p[2]) * 0.77) > 0.6:
            left.append(p[0])
            continue
        moved += 1
        p[1], p[2] = m
    for x in left:
        il = x.split(':')[1]
        print(x, [k[1] for k in rows if k[0] == il])
    print(len(rows), "merkez;", moved, "ilçe taşındı; kalan:", left)
    # Yukarı havzada yağışı gereken ama yakınında (bir hücre) ilçe merkezi bulunmayan yerler ayrıca eklenir
    deg = c.CELL["tr"]
    pts["tr"] = [p for p in pts["tr"] if not p[0].startswith("hv:")]
    have = [tuple(round(v / deg) for v in p[1:]) for p in pts["tr"]]
    basin = json.loads((c.DATA / "havza.json").read_text(encoding="utf-8"))["d"]
    for k in sorted({w[0] for v in basin.values() for w in v[3]}):
        a, o = map(int, k.split("_"))
        if min(max(abs(a - x), abs(o - y)) for x, y in have) > 1:
            pts["tr"].append(["hv:" + k, round(a * deg, 2), round(o * deg, 2)])
    print(sum(p[0].startswith("hv:") for p in pts["tr"]), "havza noktası eklendi")
    c.write_json(c.DATA / "points.json", pts)


if __name__ == "__main__":
    main()
