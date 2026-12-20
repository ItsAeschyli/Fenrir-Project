#!/usr/bin/env python3
"""Aiolus tahmin toplayıcı: Open-Meteo (anahtarsız) -> data/forecast_tr.json, data/forecast_world.json

Ücretsiz sınır IP başına günde 10.000, saatte 5.000, dakikada 600 çağrıdır; her konum ayrı sayılır ve
aynı bilgisayardaki başka uygulamalar da aynı haktan yer. Kalan hak servisin yanıt başlığından okunur;
hak bitince durulur, yetişmeyen noktalar eski değerini kendi saatiyle korur.

Kullanım:  python collector.py            (süresi dolanları günceller)
           python collector.py --force    (Türkiye'yi hemen günceller)
"""
from __future__ import annotations

import json
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
WX_URL = "https://api.open-meteo.com/v1/forecast"
AQ_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
HOURLY = ("precipitation", "precipitation_probability", "temperature_2m", "relative_humidity_2m",
          "wind_speed_10m", "wind_gusts_10m", "wind_direction_10m", "weather_code", "soil_moisture_0_to_7cm")
# Hamle tek modelde bir hücreye özgü aşırı değer verebilir; kuvvetli rüzgâr çıkan yerde beş bağımsız modele de sorulur
GUST_MODELS = ("icon_seamless", "ecmwf_ifs025", "gfs_seamless", "meteofrance_seamless", "metno_seamless")
GUST_CHECK = {"tr": 39, "world": 62}  # km/sa; MGM "kuvvetli rüzgâr" ve "fırtına" sınıflarının başı (dünyada hak yetsin diye yalnız fırtına)
AQ_PARAMS = {"hourly": "pm2_5,pm10", "past_days": 1, "forecast_days": 5, "timeformat": "unixtime", "timezone": "GMT"}
RESERVE = 500  # tıklanan konumların anlık sorguları için ayrılan hak
CHUNK = 100
TTL = {"tr": 8 * 3600, "world": 24 * 3600}
CELL = {"tr": 0.1, "world": 0.5}

STATUS = {"running": False, "phase": "", "done": 0, "total": 0, "error": None, "lastRun": None}
_LOCK = threading.Lock()


class ServiceError(Exception):
    """Kullanıcıya olduğu gibi gösterilen servis sorunu (kota, bağlantı)."""


def log(msg: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    print(line, flush=True)
    try:
        path = DATA / "aiolus.log"
        if path.exists() and path.stat().st_size > 500_000:
            os.replace(path, path.with_suffix(".eski.log"))
        with path.open("a", encoding="utf-8") as f:
            f.write(line + "\n")
    except OSError:
        pass


def write_json(path: Path, obj) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for i in range(6):  # OneDrive dosyayı anlık kilitleyebilir
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            time.sleep(0.4 * (i + 1))
    os.replace(tmp, path)


def read_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default
    except (OSError, ValueError) as exc:
        log(f"{path.name} okunamadı: {exc}")
        return default


def quota_left(url: str) -> int | None:
    """Servisin son yanıtında bildirdiği kalan günlük hak; bilinmiyorsa None."""
    q = read_json(DATA / "quota.json", {}).get(urllib.parse.urlsplit(url).netloc)
    return q["left"] if q and time.time() < q["reset"] else None


def note_quota(url: str, headers) -> None:
    try:
        left, reset, window = (float(headers.get("X-RateLimit-" + k, "nan")) for k in ("Remaining", "Reset", "Window"))
    except (TypeError, ValueError):
        return
    if window != 86400 or left != left or reset != reset:
        return
    q = read_json(DATA / "quota.json", {})
    q[urllib.parse.urlsplit(url).netloc] = {"left": int(left), "reset": int(reset)}
    write_json(DATA / "quota.json", q)


def http_json(url: str, params: dict, timeout: float = 60):
    req = urllib.request.Request(url + "?" + urllib.parse.urlencode(params, safe=","),
                                 headers={"User-Agent": "Aiolus/2.1", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        note_quota(url, r.headers)
        return json.loads(r.read().decode("utf-8"))


def fetch_many(url: str, pts: list, params: dict, reserve: int = RESERVE) -> list:
    """pts = [(lat, lon)]; her nokta için bir yanıt. Dakika/saat sınırında bekler, günlük sınırda durur."""
    left = quota_left(url)
    if left is not None and left < len(pts) + reserve:
        raise ServiceError("Open-Meteo günlük ücretsiz hakkı doldu; 03:00'te yenilenir, o zamana dek son veri gösterilir")
    q = dict(params, latitude=",".join(str(p[0]) for p in pts), longitude=",".join(str(p[1]) for p in pts))
    for attempt in range(5):
        try:
            res = http_json(url, q)
            return res if isinstance(res, list) else [res]
        except urllib.error.HTTPError as exc:
            note_quota(url, exc.headers)
            body = exc.read().decode("utf-8", "replace")[:200]
            if exc.code == 429:
                if "aily" in body:
                    raise ServiceError("Open-Meteo günlük ücretsiz hakkı doldu; 03:00'te yenilenir, o zamana dek son veri gösterilir") from exc
                if "ourly" in body:
                    raise ServiceError("Open-Meteo saatlik sınırı doldu") from exc
                if reserve == 0:  # kullanıcı bekliyor
                    raise ServiceError("Open-Meteo dakikalık sınırı doldu, birazdan yeniden deneyin") from exc
                time.sleep(61)
                continue
            if exc.code < 500:
                raise RuntimeError(f"HTTP {exc.code}: {body}") from exc
            time.sleep(3 * (attempt + 1))
        except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError) as exc:
            if attempt >= 2:
                raise ServiceError("Open-Meteo'ya ulaşılamadı (internet bağlantısını kontrol edin); son veri gösterilir") from exc
            time.sleep(3 * (attempt + 1))
    raise RuntimeError("Open-Meteo yanıt vermedi")


def wx_params() -> dict:
    # 4 gün: gün yerel gece yarısında biter; 3 günde, yarın yenilenecek kayıt 48. saate yetmiyordu
    return {"hourly": ",".join(HOURLY), "past_days": 1, "forecast_days": 4, "timeformat": "unixtime", "timezone": "auto"}


def rnd(a, d=1):
    return [None if v is None else (round(v, d) if d else round(v)) for v in a]


def pack_wx(r: dict) -> dict:
    """Saatlik seriler. t0 = ilk saatin UTC zamanı (s), off = yerel saat farkı (s)."""
    h = r["hourly"]
    if len(h["time"]) < 72 or all(v is None for v in h["temperature_2m"]):
        raise ValueError("eksik saatlik seri")
    now_i = min(range(len(h["time"])), key=lambda j: abs(h["time"][j] - time.time()))
    sm = h["soil_moisture_0_to_7cm"][now_i]
    return {"t0": h["time"][0], "off": r.get("utc_offset_seconds", 0), "n": len(h["time"]), "st": 1,
            "ps": [x for i, v in enumerate(h["precipitation"]) if v for x in (i, round(v, 1))], "pp": rnd(h["precipitation_probability"], 0),
            "T": rnd(h["temperature_2m"]), "RH": rnd(h["relative_humidity_2m"], 0),
            "w": rnd(h["wind_speed_10m"], 0), "g": rnd(h["wind_gusts_10m"], 0),
            "wd": rnd(h["wind_direction_10m"], 0), "wc": h["weather_code"],
            "sm": None if sm is None else round(sm, 2),
            "el": None if r.get("elevation") is None else round(r["elevation"])}


def median(v: list) -> float:
    v = sorted(v)
    m = len(v) // 2
    return v[m] if len(v) % 2 else (v[m - 1] + v[m]) / 2


def peak_gust(c: dict) -> float:
    st = c.get("st", 1)
    a = max(0, int((time.time() - c["t0"]) // 3600)) // st
    return max((v for v in c["g"][a:a + 48 // st] if v is not None), default=0)


def check_gust(c: dict, r: dict) -> dict:
    """Her saatin hamlesini, modellerin ±6 saatteki en yüksek hamlelerinin ortancasıyla sınırlar.

    Saat kayması payı bilerek bırakılır: modeller fırtınada hemfikir, saatinde değilse hamle düşürülmez.
    gr = [en düşük, en yüksek, model sayısı]: modellerin önümüzdeki 48 saatteki en yüksek hamleleri.
    w = ortalama rüzgâr: aynı saatlerde modellerin ortancası (tek modelden alınınca hamleyle çelişiyordu).
    """
    h = r["hourly"]
    if h["time"][0] != c["t0"]:
        raise ValueError("saatler uyuşmuyor")
    runs = [v for k, v in h.items() if k.startswith("wind_gusts_10m") and sum(x is not None for x in v) >= 60]
    if len(runs) < 3:
        raise ValueError("en az üç model gerekir")
    g, st = [], c.get("st", 1)  # dünya kaydında her değer 3 saatin en yükseğidir
    for i, v in enumerate(c["g"]):
        near = [max(w) for w in ([x for x in m[max(0, i * st - 6):i * st + st + 6] if x is not None] for m in runs) if w]
        g.append(v if v is None or len(near) < 3 else round(min(v, median(near))))
    a = max(0, int((time.time() - c["t0"]) // 3600))
    tops = [max((x for x in m[a:a + 48] if x is not None), default=0) for m in runs]
    mean, w = [v for k, v in h.items() if k.startswith("wind_speed_10m")], []
    for i, v in enumerate(c["w"]):
        avg = [sum(x) / len(x) for x in ([x for x in m[i * st:i * st + st] if x is not None] for m in mean) if x]
        w.append(v if len(avg) < 3 else round(median(avg)))
    return {"g": g, "w": w, "gr": [round(min(tops)), round(max(tops)), len(tops)]}


def gust_params() -> dict:
    return dict(wx_params(), hourly="wind_gusts_10m,wind_speed_10m", models=",".join(GUST_MODELS))


def slim_world(c: dict) -> dict:
    """Dünya kaydını küçültür: yağış saatlik kalır, diğerleri 3 saatlik olur (hamle ve olasılıkta en yüksek)."""
    n = len(c["T"]) // 3 * 3
    tri = range(0, n, 3)
    s = dict(c)
    s["st"] = 3
    s["pp"] = [max((v or 0) for v in c["pp"][i:i + 3]) for i in tri]
    s["g"] = [max((v or 0) for v in c["g"][i:i + 3]) for i in tri]
    s["wc"] = [max((v or 0) for v in c["wc"][i:i + 3]) for i in tri]
    for k in ("T", "RH", "w", "wd"):
        s[k] = [c[k][i + 1] if c[k][i + 1] is not None else c[k][i] for i in tri]
    return s


def cell_key(lat: float, lon: float, deg: float) -> str:
    return f"{round(lat / deg)}_{round(lon / deg)}"


def build_cells(scope: str) -> tuple[dict, dict]:
    """(hücre -> temsilî nokta, bölge kimliği -> hücre)"""
    cells: dict = {}
    ids: dict = {}
    # Hak yetmezse önce il merkezleri dolsun
    pts = sorted(read_json(DATA / "points.json", {})[scope], key=lambda p: not p[0].startswith("prov:"))
    for rid, lat, lon in pts:
        k = cell_key(lat, lon, CELL[scope])
        cells.setdefault(k, (lat, lon))
        ids[rid] = k
    return cells, ids


def update_scope(scope: str, force: bool = False) -> None:
    path = DATA / f"forecast_{scope}.json"
    cells, ids = build_cells(scope)
    old = read_json(path, {})
    if old.get("schema") != 1:
        old = {"cells": {}}
    out = {"schema": 1, "src": "Open-Meteo", "deg": CELL[scope], "ids": ids,
           # Noktalar değişirse eski hücreler 24 saat daha durur; uygulama en yakın olanı kullanır
           "cells": {k: v for k, v in old["cells"].items() if k in cells or time.time() - v.get("ts", 0) < 24 * 3600}}
    now = time.time()

    def due(field: str, ttl: float) -> list:
        ttl = min(ttl, 3600) if force else ttl  # elle yenileme bile bir saatten yeni veriyi tekrar çekmez
        ks = [k for k in cells if now - out["cells"].get(k, {}).get(field, 0) > ttl
              or (field == "ts" and "el" not in out["cells"].get(k, {}))
              or (field == "aqTs" and "pma" not in out["cells"].get(k, {}))]  # eski, tek günlük kayıt
        return sorted(ks, key=lambda k: out["cells"].get(k, {}).get(field, 0))

    def save():
        out["updated"] = int(time.time())
        write_json(path, out)

    def run(label, field, ttl, url, params, apply):
        if apply is check_gust:  # her yeni tahminde bir kez, yalnız rüzgârlı yerlerde
            todo = [k for k in cells if (c := out["cells"].get(k, {})).get("g") and c.get("gts", 0) < c["ts"] and peak_gust(c) >= GUST_CHECK[scope]]
        else:
            todo = due(field, ttl)
        STATUS.update(phase=label, done=0, total=len(todo))
        for i in range(0, len(todo), CHUNK):
            part = todo[i:i + CHUNK]
            res = fetch_many(url, [cells[k] for k in part], params)
            if len(res) != len(part):
                raise RuntimeError(f"{label}: {len(part)} nokta istendi, {len(res)} geldi")
            ts = int(time.time())
            for k, r in zip(part, res):
                c = out["cells"].get(k, {})
                try:
                    val = check_gust(c, r) if apply is check_gust else apply(r)
                except (KeyError, ValueError, TypeError, IndexError):
                    if apply is check_gust:
                        c[field] = ts  # aynı tahmin için yeniden sorup hakkı tüketme
                    continue
                if field == "ts":
                    c.pop("gr", None)  # yeni tahminin hamlesi henüz karşılaştırılmadı
                c.update(val)
                c[field] = ts
                out["cells"][k] = c
            STATUS["done"] = min(len(todo), i + CHUNK)
            if i % (CHUNK * 8) == 0:
                save()
            time.sleep(11)  # dakikada en çok ~550 konum
        save()

    name = "Türkiye" if scope == "tr" else "Dünya"
    errors = []
    jobs = [
        (f"{name} hava tahmini", "ts", TTL[scope], WX_URL, wx_params(),
         pack_wx if scope == "tr" else lambda r: slim_world(pack_wx(r))),
        (f"{name} rüzgâr karşılaştırması", "gts", 0, WX_URL, gust_params(), check_gust),
        (f"{name} hava kalitesi", "aqTs", 24 * 3600, AQ_URL,
         AQ_PARAMS, pack_aq)]
    for job in jobs:  # iki servisin hakkı ayrı: biri dolsa da öteki denenir
        try:
            run(*job)
        except ServiceError as exc:
            errors.append(str(exc))
            if out["cells"]:
                save()
        except Exception as exc:
            errors.append(f"{job[0]}: {exc}")
            if out["cells"]:
                save()
    if errors:
        raise RuntimeError(" · ".join(dict.fromkeys(errors)))


def pack_aq(r: dict) -> dict:
    """pma = 6 saatte bir, o anı ortalayan 24 saatlik PM2.5 ortalaması (aq0'dan başlar).

    Sağlık sınırları 24 saatlik ortalamaya göredir; saatlik değer kullanılmaz.
    """
    h = r["hourly"]
    i = min(range(len(h["time"])), key=lambda j: abs(h["time"][j] - time.time()))
    pm, pma = h["pm2_5"], []
    for j in range(0, len(pm) + 1, 6):
        day = [v for v in pm[max(0, j - 12):j + 12] if v is not None]
        pma.append(round(sum(day) / len(day), 1) if len(day) >= 18 else None)
    if not any(v is not None for v in pma):
        raise ValueError("PM2.5 yok")
    return {"pm": pm[i], "pm10": h["pm10"][i], "aq0": h["time"][0], "pma": pma}


def run_update(force: bool = False, scopes=("tr", "world")) -> bool:
    """Güncelleme çalıştırır; zaten çalışıyorsa False döner."""
    if not _LOCK.acquire(blocking=False):
        return False
    STATUS.update(running=True, error=None)
    try:
        errors = []
        for scope in scopes:
            try:
                update_scope(scope, force=force and scope == "tr")
            except RuntimeError as exc:
                errors.append(str(exc))
        if errors:
            raise RuntimeError(" · ".join(dict.fromkeys(" · ".join(errors).split(" · "))))
        log(f"Güncelleme bitti, kalan hak: {quota_left(WX_URL)} hava / {quota_left(AQ_URL)} hava kalitesi")
    except Exception as exc:  # durum ekranda gösterilir, eski veri korunur
        STATUS["error"] = str(exc)
        log(f"Güncelleme durdu: {exc}")
    finally:
        STATUS.update(running=False, phase="", lastRun=int(time.time()))
        _LOCK.release()
    return True


if __name__ == "__main__":
    DATA.mkdir(exist_ok=True)
    run_update(force="--force" in sys.argv, scopes=("tr",) if "--tr" in sys.argv else ("tr", "world"))
    sys.exit(1 if STATUS["error"] else 0)
