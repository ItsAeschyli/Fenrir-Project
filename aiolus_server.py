#!/usr/bin/env python3
"""Aiolus yerel sunucusu. Anahtar gerektirmez, yalnızca bu bilgisayardan erişilir.

  GET  /, /assets/*, /harita/*, /data/*    arayüz (react/dist) ve izin verilen veri dosyaları
  GET  /api/detail?lat=&lon=&iso=&prov=&dist=&fx=0|1
         MGM istasyon ölçümü (Türkiye) + fx=1 ise Open-Meteo nokta tahmini
  GET  /api/status                          tahmin güncellemesinin durumu
  POST /api/refresh                         güncellemeyi başlatır

Ölçüm MGM istasyonundan, tahmin Open-Meteo modelinden gelir; ikisi ayrı alanlarda döner.
Not: servis.mgm.gov.tr belgelenmiş bir açık API değildir; yanıt vermezse yalnızca tahmin gösterilir.
"""
from __future__ import annotations

import http.server
import json
import math
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from datetime import datetime, timezone
from pathlib import Path

import collector
from collector import DATA, log

ROOT_DIR = Path(__file__).resolve().parent
PORT = int(os.environ.get("AIOLUS_PORT") or 8777)
DETAIL_TTL = 20 * 60
FX_TTL = 3600
STATIC_OK = re.compile(
    r"^/(|index\.html|simge\.svg|assets/[\w-]+\.(js|css|png)|harita/[a-z_]+\.json"
    r"|data/(tr_population|forecast_tr|forecast_world|iklim_normal|havza|olaylar|yil_ornek)\.json|data/olay/[0-9a-z-]+\.json|data/mahalle/[a-z]+\.json)$")
SITE = ROOT_DIR / "react" / "dist"  # derlenmiş arayüz

MGM = "https://servis.mgm.gov.tr/web/"
MGM_HEADERS = {"Origin": "https://www.mgm.gov.tr", "Referer": "https://www.mgm.gov.tr/",
               "User-Agent": "Aiolus/2.1", "Accept": "application/json"}
MGM_EVENT_TR = {
    "A": "Açık", "AB": "Az Bulutlu", "PB": "Parçalı Bulutlu", "CB": "Çok Bulutlu",
    "HY": "Hafif Yağmurlu", "Y": "Yağmurlu", "KY": "Kuvvetli Yağmurlu", "KKY": "Karla Karışık Yağmurlu",
    "HKY": "Hafif Kar Yağışlı", "K": "Kar Yağışlı", "YKY": "Yoğun Kar Yağışlı",
    "HSY": "Hafif Sağanak Yağışlı", "SY": "Sağanak Yağışlı", "KSY": "Kuvvetli Sağanak Yağışlı",
    "MSY": "Mevzi Sağanak Yağışlı", "DY": "Dolu", "GSY": "Gökgürültülü Sağanak",
    "KGY": "Kuvvetli Gökgürültülü Sağanak", "SIS": "Sisli", "PUS": "Puslu", "DMN": "Dumanlı",
    "R": "Rüzgârlı", "GKR": "Güneyli Kuvvetli Rüzgâr", "KKR": "Kuzeyli Kuvvetli Rüzgâr",
    "SCK": "Sıcak", "SGK": "Soğuk",
}

_lock = threading.Lock()
_stations: dict = {}
_cache: dict = {}


def mgm_get(path: str):
    req = urllib.request.Request(MGM + path, headers=MGM_HEADERS)
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read().decode("utf-8", errors="replace"))


def num(v):
    """MGM -9999 değeri 'ölçüm yok' demektir; 0'a çevrilmez."""
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    return round(n, 1) if n > -999 else None


def km(a_lat, a_lon, b_lat, b_lon) -> float:
    dy = (a_lat - b_lat) * 111.2
    dx = (a_lon - b_lon) * 111.2 * math.cos(math.radians(a_lat))
    return math.hypot(dx, dy)


def mgm_station(prov: str, dist: str) -> dict | None:
    """İlçenin kendi istasyonu; yoksa il merkezininki."""
    key = f"{prov}|{dist}"
    with _lock:
        if key in _stations:
            return _stations[key]
    found = None
    for q in ([{"il": prov, "ilce": dist}] if dist else []) + [{"il": prov}]:
        arr = mgm_get("merkezler?" + urllib.parse.urlencode(q))
        if isinstance(arr, list) and arr:
            found = dict(arr[0], _own="ilce" in q)
            break
    with _lock:
        _stations[key] = found
    return found


def mgm_detail(lat: float, lon: float, prov: str, dist: str) -> dict | None:
    s = mgm_station(prov, dist)
    if not s:
        return None
    arr = mgm_get(f"sondurumlar?merkezid={int(s['merkezId'])}")
    if not (isinstance(arr, list) and arr):
        return None
    sd = arr[0]
    ev = str(sd.get("hadiseKodu") or "").strip()
    out = {
        "station": " / ".join(x for x in (s.get("il"), s.get("ilce")) if x),
        "own": bool(s.get("_own")),
        "distKm": round(km(lat, lon, float(s["enlem"]), float(s["boylam"])), 1),
        "obsTime": sd.get("veriZamani"),
        "temp": num(sd.get("sicaklik")), "rh": num(sd.get("nem")),
        "wind": num(sd.get("ruzgarHiz")), "wd": num(sd.get("ruzgarYon")),
        "rain1h": num(sd.get("yagis1Saat")), "rain6h": num(sd.get("yagis6Saat")), "rain24h": num(sd.get("yagis24Saat")),
        "desc": MGM_EVENT_TR.get(ev) or None,
    }
    try:
        obs = datetime.fromisoformat(str(sd["veriZamani"]).replace("Z", "+00:00"))
        out["ageMin"] = round((datetime.now(timezone.utc) - obs).total_seconds() / 60)
    except (KeyError, ValueError, TypeError):
        out["ageMin"] = None
    if all(out[k] is None for k in ("temp", "rh", "wind", "rain1h")):
        return None
    return out


def point_forecast(lat: float, lon: float) -> dict:
    wx = collector.fetch_many(collector.WX_URL, [(lat, lon)], collector.wx_params(), reserve=0)[0]
    out = collector.pack_wx(wx)
    out["ts"] = int(time.time())
    if collector.peak_gust(out) >= collector.GUST_CHECK["tr"]:  # liste ile aynı kural; yoksa tıklanan yerin puanı değişir
        try:
            out.update(collector.check_gust(out, collector.fetch_many(collector.WX_URL, [(lat, lon)], collector.gust_params(), reserve=0)[0]))
        except Exception as exc:
            log(f"Nokta rüzgâr karşılaştırması yapılamadı: {exc}")
    try:
        out.update(collector.pack_aq(collector.fetch_many(collector.AQ_URL, [(lat, lon)], collector.AQ_PARAMS, reserve=0)[0]))
        out["aqTs"] = out["ts"]
    except Exception as exc:
        log(f"Nokta hava kalitesi alınamadı: {exc}")
    return out


def cached(key: str, ttl: float, fn):
    with _lock:
        c = _cache.get(key)
    if c and time.time() - c[0] < ttl:
        return c[1]
    val = fn()
    with _lock:
        if len(_cache) > 3000:
            _cache.clear()
        _cache[key] = (time.time(), val)
    return val


def detail(lat, lon, iso, prov, dist, fx) -> dict:
    res = {"ok": True, "mgm": None, "fx": None, "errors": []}
    if iso == "TR" and prov:
        try:
            res["mgm"] = cached(f"m|{prov}|{dist}|{lat:.2f},{lon:.2f}", DETAIL_TTL, lambda: mgm_detail(lat, lon, prov, dist))
        except Exception as exc:
            log(f"MGM {prov}/{dist}: {exc}")
            res["errors"].append("MGM istasyonuna ulaşılamadı")
    if fx:
        try:
            res["fx"] = cached(f"f|{lat:.2f},{lon:.2f}", FX_TTL, lambda: point_forecast(round(lat, 3), round(lon, 3)))
        except Exception as exc:
            log(f"Nokta tahmini {lat:.2f},{lon:.2f}: {exc}")
            res["errors"].append(str(exc) if isinstance(exc, collector.ServiceError) else "Open-Meteo tahminine ulaşılamadı")
    return res


def scheduler() -> None:
    """Süresi dolan tahminleri açılışta ve 15 dakikada bir günceller."""
    while True:
        collector.run_update()
        time.sleep(900)


class Handler(http.server.SimpleHTTPRequestHandler):
    # Windows kayıt defterindeki türlere güvenilmez; modül betikleri doğru türle gelmezse çalışmaz
    extensions_map = {"": "application/octet-stream", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                      ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png"}

    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(SITE), **k)

    def translate_path(self, path):
        # Harita dosyaları react/public içindedir; derlenmiş klasörde kopyası olmasa da bulunur (paket bu yüzden küçük)
        self.directory = str(ROOT_DIR if path.startswith("/data/") else ROOT_DIR / "react" / "public" if path.startswith("/harita/") else SITE)
        return super().translate_path(path)

    def _host_ok(self) -> bool:
        return (self.headers.get("Host") or "").split(":")[0] in ("127.0.0.1", "localhost")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def _json(self, code: int, obj) -> None:
        raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        if not self._host_ok():
            return self._json(403, {"ok": False})
        if u.path == "/Aiolus.html":  # eski bağlantılar
            self.send_response(302)
            self.send_header("Location", "/" + ("?" + u.query if u.query else ""))
            self.end_headers()
            return None
        if u.path == "/api/status":
            return self._json(200, dict(collector.STATUS, app="aiolus"))
        if u.path == "/api/detail":
            q = {k: v[0][:80] for k, v in urllib.parse.parse_qs(u.query).items()}
            try:
                lat, lon = float(q["lat"]), float(q["lon"])
                if not (abs(lat) <= 90 and abs(lon) <= 180):
                    raise ValueError
            except (KeyError, ValueError):
                return self._json(400, {"ok": False, "error": "Geçersiz koordinat"})
            return self._json(200, detail(lat, lon, q.get("iso", "").upper(), q.get("prov", ""), q.get("dist", ""), q.get("fx") == "1"))
        if not STATIC_OK.match(u.path):
            return self.send_error(404)
        return super().do_GET()

    def do_HEAD(self):
        if not self._host_ok() or not STATIC_OK.match(urllib.parse.urlsplit(self.path).path):
            return self.send_error(404)
        return super().do_HEAD()

    def do_POST(self):
        origin = self.headers.get("Origin")
        same = origin is None or urllib.parse.urlsplit(origin).netloc == self.headers.get("Host")
        if not self._host_ok() or not same or self.path != "/api/refresh":
            return self.send_error(404)
        started = not collector.STATUS["running"]
        if started:
            threading.Thread(target=collector.run_update, daemon=True).start()
        return self._json(200, {"ok": True, "started": started})

    def log_message(self, fmt, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = False  # Windows'ta aynı porta ikinci sunucu bağlanmasın


def already_running(url: str) -> bool:
    try:
        with urllib.request.urlopen(url + "api/status", timeout=3) as r:
            return json.loads(r.read()).get("app") == "aiolus"
    except (OSError, ValueError):
        return False


def main() -> int:
    DATA.mkdir(exist_ok=True)
    url = f"http://127.0.0.1:{PORT}/"
    browser = not os.environ.get("AIOLUS_NO_BROWSER")
    try:
        srv = Server(("127.0.0.1", PORT), Handler)
    except OSError:
        if already_running(url):
            print(f"Aiolus zaten açık: {url}")
            if browser:
                webbrowser.open(url)
            return 0
        print(f"{PORT} numaralı port başka bir programda. AIOLUS_PORT ile farklı port verin.")
        return 1
    print(f"Aiolus hazır: {url}\nKapatmak için bu pencereyi kapatın.", flush=True)
    if not os.environ.get("AIOLUS_NO_UPDATE"):
        threading.Thread(target=scheduler, daemon=True).start()
    if browser:
        threading.Timer(0.4, webbrowser.open, (url,)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
    return 0


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        if stream and hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    sys.exit(main())
