"""Geçmiş olayların o günkü hava tahminlerini indirir -> data/olay/<id>.json

Kaynak: Open-Meteo Historical Forecast API (o günkü tahmin modellerinin arşivlenmiş, kısa vadeli çıktıları).
Biçim data/forecast_tr.json ile aynıdır; ek olarak now = "olaydan önceki gün 12:00" (uygulama bu ana geri döner).
"tekrar" işaretli olaylarda bütün Türkiye, diğerlerinde olay bölgesi ve aynı ilin diğer ilçeleri alınır.
"""
import json, sys, time
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import collector as c

URL = "https://historical-forecast-api.open-meteo.com/v1/forecast"


def params(d0, d1):
    return {"hourly": ",".join(c.HOURLY), "start_date": str(d0), "end_date": str(d1), "timeformat": "unixtime", "timezone": "auto"}


def nearest(k, cells):
    """Havza hücresinde tahmin noktası yoksa en yakın nokta (uygulamadaki cellNear ile aynı düşünce)."""
    if k in cells:
        return k
    a, b = map(int, k.split("_"))
    return min(cells, key=lambda q: (int(q.split("_")[0]) - a) ** 2 + ((int(q.split("_")[1]) - b) * 0.77) ** 2)


def main():
    cells, ids = c.build_cells("tr")
    basin = json.loads((c.DATA / "havza.json").read_text(encoding="utf-8"))["d"]
    plates = {}
    evs = json.loads((c.DATA / "olaylar.json").read_text(encoding="utf-8"))
    for ev in sorted(evs, key=lambda e: not e.get("sinav")):  # önce eksik olan sınav olayları
        for k in ev["ilce"]:
            assert k in basin, k
        path = c.DATA / "olay" / f"{ev['id']}.json"
        path.parent.mkdir(exist_ok=True)
        day = date.fromisoformat(ev["gun"])
        out = c.read_json(path, {}) or {"schema": 1, "src": "Open-Meteo Historical Forecast", "cells": {}}
        if ev.get("tekrar"):
            want = list(cells)
            new = ids
        else:
            pk = {k.split("|")[0] for k in ev["ilce"]}
            near = [k for k in basin if k.split("|")[0] in pk]
            want = list(dict.fromkeys([ids["dist:" + k.replace("|", ":")] for k in near] + [nearest(x[0], cells) for k in near for x in basin[k][3]]))
            new = {i: k for i, k in ids.items() if k in set(want)}
        todo = [k for k in want if k not in out["cells"]]
        if "ids" not in out or not todo:
            out["ids"] = new  # yarım inen dosya eski nokta listesiyle eksiksiz kalır
        print(ev["id"], len(want), "nokta,", len(todo), "eksik", flush=True)
        for i in range(0, len(todo), c.CHUNK):
            part = todo[i:i + c.CHUNK]
            res = c.fetch_many(URL, [cells[k] for k in part], params(day - timedelta(2), day + timedelta(1)), reserve=0)
            for k, r in zip(part, res):
                x = c.slim_world(c.pack_wx(r))
                x["ts"] = int(time.time())
                x["pp"] = [0]  # arşivde olasılık yok
                sm = [v for v in r["hourly"]["soil_moisture_0_to_7cm"][24:37] if v is not None]
                x["sm"] = round(sm[-1], 2) if sm else None
                out["cells"][k] = x
                out["now"] = x["t0"] + 36 * 3600
            if i + c.CHUNK >= len(todo):
                out["ids"] = new
            c.write_json(path, out)
            time.sleep(11)
    print("bitti", flush=True)


if __name__ == "__main__":
    main()
