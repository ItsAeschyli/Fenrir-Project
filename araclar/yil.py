"""Alarm sıklığını ölçmek için rastgele 16 bölgenin bir yıllık tahmin arşivini indirir -> data/yil_ornek.json

Soru: "Model gerçek selde yüksek puan veriyor" tek başına yetmez; sıradan günlerde kaç kez boşuna alarm verir?
Her bölgede bir ilçe sabit tohumla (seed=2026) seçilir ve çevresindeki ~35 km'lik hücreler birlikte alınır;
böylece modelin yukarı havza ve yakın çevre terimleri de canlıdaki gibi çalışır.
"""
import json, math, random, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import collector as c

URL = "https://historical-forecast-api.open-meteo.com/v1/forecast"
D0, D1, REGIONS, R = "2025-12-01", "2026-11-30", 16, 3.3


def dist(a, b):
    (x, y), (p, q) = (map(int, k.split("_")) for k in (a, b))
    return math.hypot(x - p, (y - q) * 0.77)


def main():
    cells, ids = c.build_cells("tr")
    basin = json.loads((c.DATA / "havza.json").read_text(encoding="utf-8"))["d"]
    cell = {k: ids["dist:" + k.replace("|", ":")] for k in basin}
    want, ilce = {}, []
    for seed in random.Random(2026).sample(sorted(basin), REGIONS):
        want.update((k, 1) for k in cells if dist(k, cell[seed]) <= R)
        ilce += [k for k in sorted(basin) if dist(cell[k], cell[seed]) <= 1.5 and k not in ilce]
    path = c.DATA / "yil_ornek.json"
    out = c.read_json(path, {}) or {"src": "Open-Meteo Historical Forecast", "gun": [D0, D1], "cells": {}}
    out["ilce"], out["ids"] = ilce, {"dist:" + k.replace("|", ":"): cell[k] for k in ilce}
    print(len(want), "hücre,", len(ilce), "ilçe,", len(out["cells"]), "hazır", flush=True)
    q = {"hourly": "precipitation,temperature_2m,wind_gusts_10m,soil_moisture_0_to_7cm",
         "start_date": D0, "end_date": D1, "timeformat": "unixtime", "timezone": "auto"}
    for k in [k for k in want if k not in out["cells"]]:
        r = c.fetch_many(URL, [cells[k]], q, reserve=0)[0]
        h, n = r["hourly"], len(r["hourly"]["time"])
        day = lambda name, fn: [(lambda v: round(fn(v), 2) if v else None)([x for x in h[name][i:i + 24] if x is not None]) for i in range(0, n, 24)]
        out["cells"][k] = {"t0": h["time"][0], "n": n, "el": round(r["elevation"]),
                           "ps": [x for i, v in enumerate(h["precipitation"]) if v for x in (i, round(v, 1))],
                           "tmin": day("temperature_2m", min), "g": day("wind_gusts_10m", max),
                           "sm": day("soil_moisture_0_to_7cm", lambda v: v[-1])}
        c.write_json(path, out)
        time.sleep(2.5)
    print("bitti", flush=True)


if __name__ == "__main__":
    main()
