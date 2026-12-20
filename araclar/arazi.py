"""Her ilçenin gerçek arazi ve havza özelliklerini rakım verisinden çıkarır -> data/havza.json

Gerekenler: numpy, pillow (yalnızca bu araç için; uygulama bunlara ihtiyaç duymaz)
Kaynak: AWS Terrain Tiles (Terrarium), z8, ~475 m çözünürlük

Yöntem
1. Türkiye ve çevresinin rakımı tek ızgarada birleştirilir; çukurlar doldurulur (priority flood).
2. Her hücrenin suyu en dik komşusuna akar (D8); yukarısında biriken alan hesaplanır.
3. İlçe içindeki en büyük akarsu çıkışı bulunur (en çok MAX_KM2: büyük nehirlerin barajlı ana kolları hariç).
4. O noktaya su gönderen bütün hücreler toplanır: havza alanı, havza eğimi ve üzerine düştüğü tahmin hücreleri.

Çıktı: {ilçe: [eğim %, havza km², havza eğimi %, [[tahmin hücresi, pay], ...]]}
"""
import heapq, io, json, math, re, sys, time, urllib.request
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).parent))
from veri_hazirla import DATA, ROOT, dump

Z, X0, X1, Y0, Y1 = 8, 145, 160, 94, 101
CACHE = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "araclar" / "_karo"
MAX_KM2 = 1500
CELL = 0.1  # tahmin hücresi (collector.CELL["tr"])


def tile(x, y):
    f = CACHE / f"{Z}_{x}_{y}.png"
    if not f.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        f.write_bytes(urllib.request.urlopen(
            f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png", timeout=60).read())
    a = np.asarray(Image.open(io.BytesIO(f.read_bytes())).convert("RGB")).astype(np.float32)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


def lon(px):
    return (X0 + px / 256) / 2 ** Z * 360 - 180


def lat(py):
    n = math.pi * (1 - 2 * (Y0 + py / 256) / 2 ** Z)
    return math.degrees(math.atan(math.sinh(n)))


def to_px(lo, la):
    r = math.radians(la)
    return ((lo + 180) / 360 * 2 ** Z - X0) * 256, ((1 - math.asinh(math.tan(r)) / math.pi) / 2 * 2 ** Z - Y0) * 256


def polygons():
    h = (ROOT / "Aiolus.html").read_text(encoding="utf-8")
    emb = lambda i: json.loads(re.search(rf'id="{i}">(.*?)</script>', h, re.S).group(1))
    t = emb("trDistTopo")
    (sx, sy), (tx, ty) = t["transform"]["scale"], t["transform"]["translate"]
    arcs = []
    for arc in t["arcs"]:
        x = y = 0
        pts = []
        for dx, dy in arc:
            x += dx
            y += dy
            pts.append((x * sx + tx, y * sy + ty))
        arcs.append(pts)

    def ring(idx):
        out = []
        for i in idx:
            pts = arcs[i] if i >= 0 else arcs[~i][::-1]
            out += pts[1:] if out else pts
        return out
    from veri_hazirla import norm
    for o in t["objects"].values():
        for g in o["geometries"]:
            p = g["properties"]
            if p["provKey"] == "izmir":
                continue
            polys = [g["arcs"]] if g["type"] == "Polygon" else g["arcs"]
            yield f"{p['provKey']}|{p['key']}", [[ring(r) for r in poly] for poly in polys]
    for f in emb("osmIlce")["features"]:
        c = f["geometry"]["coordinates"]
        yield "izmir|" + norm(f["properties"]["ilce"]), [c] if f["geometry"]["type"] == "Polygon" else c


def main():
    t0 = time.time()
    dem = np.vstack([np.hstack([tile(x, y) for x in range(X0, X1 + 1)]) for y in range(Y0, Y1 + 1)])
    H, W = dem.shape
    print("ızgara", H, W, f"{time.time()-t0:.0f}s")
    res = np.array([156543.034 * math.cos(math.radians(lat(y + .5))) / 2 ** Z for y in range(H)])  # m
    gy, gx = np.gradient(dem)
    slope = np.hypot(gx, gy) / res[:, None] * 100
    slope[dem <= 0] = 0

    # priority flood: deniz ve ızgara kenarı çıkış kabul edilir
    z = dem.ravel().tolist()
    N = H * W
    down = [-1] * N
    seen = bytearray(N)
    order = []
    heap = []
    sea = dem <= 0
    edge = np.zeros_like(sea)
    edge[[0, -1], :] = True
    edge[:, [0, -1]] = True
    landn = ~sea
    near = np.zeros_like(sea)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            near |= np.roll(np.roll(landn, dy, 0), dx, 1)
    for i in np.flatnonzero(sea.ravel()):
        seen[i] = 1
    for i in np.flatnonzero(((sea & near) | edge).ravel()):
        seen[i] = 1
        heap.append((z[i], int(i)))
    heapq.heapify(heap)
    nb = [(-W, 1), (W, 1), (-1, 1), (1, 1), (-W - 1, 1.414), (-W + 1, 1.414), (W - 1, 1.414), (W + 1, 1.414)]
    push, pop = heapq.heappush, heapq.heappop
    while heap:
        e, i = pop(heap)
        order.append(i)
        c = i % W
        if i < W or i >= N - W or c == 0 or c == W - 1:
            rng = [j for j, _ in nb if 0 <= i + j < N and abs((i + j) % W - c) <= 1]
        else:
            rng = [j for j, _ in nb]
        for d in rng:
            j = i + d
            if not seen[j]:
                seen[j] = 1
                down[j] = i
                push(heap, (max(z[j], e + 1e-3), j))
    print("akış yönleri", f"{time.time()-t0:.0f}s", len(order))
    cell_km2 = (res ** 2 / 1e6).tolist()
    acc = [0.0] * N
    for i in reversed(order):
        acc[i] += cell_km2[i // W]
        if down[i] >= 0:
            acc[down[i]] += acc[i]
    A = np.array(acc).reshape(H, W)
    ups = defaultdict(list)
    for j, i in enumerate(down):
        if i >= 0:
            ups[i].append(j)
    print("akış birikimi", f"{time.time()-t0:.0f}s")

    sl = slope.ravel()
    seaf = sea.ravel()
    out = {}
    for key, polys in polygons():
        im = Image.new("1", (W, H))
        dr = ImageDraw.Draw(im)
        xs, ys = [], []
        for poly in polys:
            for k, r in enumerate(poly):
                pts = [to_px(x, y) for x, y, *_ in r]
                if len(pts) > 2:
                    dr.polygon(pts, fill=0 if k else 1)
                    if not k:
                        xs += [p[0] for p in pts]
                        ys += [p[1] for p in pts]
        x0, x1, y0, y1 = int(min(xs)), int(max(xs)) + 2, int(min(ys)), int(max(ys)) + 2
        m = np.asarray(im)[y0:y1, x0:x1] & ~sea[y0:y1, x0:x1]
        if not m.any():
            print("  arazi hücresi yok:", key)
            continue
        own = float(slope[y0:y1, x0:x1][m].mean())
        a = np.where(m & (A[y0:y1, x0:x1] <= MAX_KM2), A[y0:y1, x0:x1], 0)
        iy, ix = np.unravel_index(a.argmax(), a.shape)
        root = (iy + y0) * W + ix + x0
        stack, w, n, s = [root], defaultdict(float), 0, 0.0
        while stack:
            i = stack.pop()
            if not seaf[i]:
                n += 1
                s += sl[i]
                w[f"{round(lat(i // W + .5) / CELL)}_{round(lon(i % W + .5) / CELL)}"] += cell_km2[i // W]
            stack += ups.get(i, ())
        tot = sum(w.values()) or 1
        top = sorted(w.items(), key=lambda kv: -kv[1])
        out[key] = [round(own, 1), round(tot), round(s / max(n, 1), 1), [[k, round(v / tot, 3)] for k, v in top if v / tot >= .02]]
    print(len(out), "ilçe", f"{time.time()-t0:.0f}s")
    for k in ("kastamonu|bozkurt", "rize|guneysu", "istanbul|esenyurt", "ankara|cankaya", "konya|cumra", "izmir|konak"):
        print(k, out.get(k))
    dump(DATA / "havza.json", {"src": f"AWS Terrain Tiles (Terrarium z8) üzerinden D8 akış analizi; en çok {MAX_KM2} km²", "d": snap(out)})


def snap(out):
    """Havza paylarını, tahmini indirilen en yakın hücrelerde toplar."""
    pts = json.loads((DATA / "points.json").read_text(encoding="utf-8"))["tr"]
    have = sorted({(round(p[1] / CELL), round(p[2] / CELL)) for p in pts})
    for v in out.values():
        w = defaultdict(float)
        for k, share in v[3]:
            a, o = map(int, k.split("_"))
            b = min(have, key=lambda c: (c[0] - a) ** 2 + ((c[1] - o) * .77) ** 2)
            w[f"{b[0]}_{b[1]}"] += share
        tot = sum(w.values())
        v[3] = [[k, round(x / tot, 2)] for k, x in sorted(w.items(), key=lambda kv: -kv[1]) if x / tot >= .03]
    return out


if __name__ == "__main__":
    main()
