#!/usr/bin/env python3
"""Aiolus Local HTTP Server + Secure Weather/AQ Proxy (MGM Primary for TR + AccuWeather + OWM).

Serves static files from c:\\Users\\Kağan\\Code (Aiolus.html, aiolus_risk.json,
aiolus_metrics.json, districts/*.topo.json) and exposes:
  GET /api/detail?lat=<lat>&lon=<lon>&iso=<ISO2>&name=<name>&prov=<prov>&force=0

Secrets are read strictly from Windows User environment variables:
  - AIOLUS_ACCUWEATHER_API_KEY
  - AIOLUS_OWM_API_KEY
Zero API keys are ever exposed to browser code.
"""

from __future__ import annotations

import functools
import http.server
import json
import os
from pathlib import Path
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser

try:
    import winreg  # type: ignore[import-not-found]
except ImportError:
    winreg = None  # type: ignore[assignment]

ROOT_DIR = Path(__file__).resolve().parent
CACHE_DIR = Path(
    r"C:\Users\Kağan\.gemini\antigravity\brain\f630190f-03ec-4e12-a430-c56b50f9c071\scratch\collector_state"
)
DETAIL_CACHE_PATH = CACHE_DIR / "detail_cache.json"
DETAIL_TTL_SEC = 3600  # 60 minutes

MGM_HEADERS = {
    "Origin": "https://www.mgm.gov.tr",
    "Referer": "https://www.mgm.gov.tr/",
    "User-Agent": "Aiolus/2.0",
    "Accept": "application/json",
}

MGM_EVENT_TR = {
    "A": "Açık",
    "AB": "Az Bulutlu",
    "PB": "Parçalı Bulutlu",
    "CB": "Çok Bulutlu",
    "HY": "Hafif Yağmurlu",
    "Y": "Yağmurlu",
    "KY": "Kuvvetli Yağmurlu",
    "KKY": "Karla Karışık Yağmurlu",
    "HKY": "Hafif Kar Yağışlı",
    "K": "Kar Yağışlı",
    "YKY": "Yoğun Kar Yağışlı",
    "HSY": "Hafif Sağanak Yağışlı",
    "SY": "Sağanak Yağışlı",
    "KSY": "Kuvvetli Sağanak Yağışlı",
    "MSY": "Mevzi Sağanak Yağışlı",
    "DY": "Dolu",
    "GSY": "Gökgürültülü Sağanak",
    "KGY": "Kuvvetli Gökgürültülü Sağanak",
    "SIS": "Sisli",
    "PUS": "Puslu",
    "DMN": "Dumanlı",
    "R": "Rüzgârlı",
    "GKR": "Güneyli Kuvvetli Rüzgâr",
    "KKR": "Kuzeyli Kuvvetli Rüzgâr",
    "SCK": "Sıcak",
    "SGK": "Soğuk",
}

MGM_EVENT_RAIN_MM = {
    "HY": 0.8,
    "Y": 2.5,
    "KY": 8.0,
    "KKY": 2.0,
    "HSY": 1.2,
    "SY": 3.5,
    "MSY": 2.0,
    "KSY": 10.0,
    "GSY": 6.0,
    "KGY": 14.0,
    "DY": 8.0,
}

_CACHE_LOCK = threading.Lock()
_MEM_CACHE: dict = {"loc_keys": {}, "details": {}, "mgm_stations": {}}


def _read_env_secret(name: str) -> str:
    val = os.environ.get(name, "").strip()
    if val:
        return val
    if winreg is not None:
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Environment") as k:
                v, _ = winreg.QueryValueEx(k, name)
                if isinstance(v, str) and v.strip():
                    return v.strip()
        except OSError:
            pass
    return ""


def _load_disk_cache() -> None:
    try:
        if DETAIL_CACHE_PATH.exists():
            data = json.loads(DETAIL_CACHE_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                _MEM_CACHE["loc_keys"].update(data.get("loc_keys") or {})
                _MEM_CACHE["details"].update(data.get("details") or {})
                _MEM_CACHE["mgm_stations"].update(data.get("mgm_stations") or {})
    except Exception:
        pass


def _save_disk_cache() -> None:
    try:
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        now = time.time()
        fresh_details = {
            k: v
            for k, v in _MEM_CACHE["details"].items()
            if isinstance(v, dict) and (now - float(v.get("_ts", 0))) < DETAIL_TTL_SEC * 2
        }
        payload = {
            "loc_keys": _MEM_CACHE["loc_keys"],
            "details": fresh_details,
            "mgm_stations": _MEM_CACHE["mgm_stations"],
        }
        tmp = DETAIL_CACHE_PATH.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        os.replace(tmp, DETAIL_CACHE_PATH)
    except Exception:
        pass


def _http_get_json(url: str, headers: dict[str, str] | None = None, timeout: float = 12.0):
    hdrs = {"User-Agent": "Aiolus/2.0", "Accept": "application/json"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def _norm_tr(s: str) -> str:
    s = str(s or "").lower()
    for a, b in [
        ("ç", "c"), ("ğ", "g"), ("ı", "i"), ("İ", "i"),
        ("ö", "o"), ("ş", "s"), ("ü", "u"), ("â", "a"),
        ("î", "i"), ("û", "u"),
    ]:
        s = s.replace(a, b)
    return re.sub(r"[^a-z0-9]", "", s)


def _clean_mgm_num(v, allow_zero: bool = True):
    if v is None:
        return None
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    if n <= -999:
        return None
    if not allow_zero and n == 0:
        return None
    return round(n, 2)


# ---------- 1. MGM (Türkiye Birincil İstasyon + Saatlik Tahmin) ----------
def fetch_mgm_detail(lat: float, lon: float, prov: str, name: str) -> dict | None:
    il_query = (prov or name or "").strip()
    if not il_query:
        return None
    il_key = _norm_tr(il_query)

    with _CACHE_LOCK:
        stations = _MEM_CACHE["mgm_stations"].get(il_key)

    if not stations:
        # Try Turkish name first, then ASCII-normalized fallback
        for cand in [il_query, il_key]:
            try:
                url = "https://servis.mgm.gov.tr/web/merkezler?il=" + urllib.parse.quote(cand)
                arr = _http_get_json(url, headers=MGM_HEADERS, timeout=10.0)
                if isinstance(arr, list) and arr:
                    stations = arr
                    with _CACHE_LOCK:
                        _MEM_CACHE["mgm_stations"][il_key] = stations
                        _save_disk_cache()
                    break
            except Exception:
                continue

    if not stations:
        return None

    # Match exact district name if given, else nearest station by lat/lon
    target_norm = _norm_tr(name)
    best = None
    if target_norm:
        for st in stations:
            if _norm_tr(st.get("ilce", "")) == target_norm:
                best = st
                break
    if best is None:
        best = min(
            stations,
            key=lambda st: (float(st.get("enlem") or lat) - lat) ** 2 + (float(st.get("boylam") or lon) - lon) ** 2,
        )

    merkez_id = best.get("merkezId")
    saatlik_no = best.get("saatlikTahminIstNo") or best.get("sondurumIstNo")

    sd = None
    if merkez_id:
        try:
            arr = _http_get_json(
                f"https://servis.mgm.gov.tr/web/sondurumlar?merkezid={merkez_id}",
                headers=MGM_HEADERS,
                timeout=10.0,
            )
            if isinstance(arr, list) and arr:
                sd = arr[0]
        except Exception:
            sd = None

    saatlik = None
    if saatlik_no:
        try:
            arr = _http_get_json(
                f"https://servis.mgm.gov.tr/web/tahminler/saatlik?istno={saatlik_no}",
                headers=MGM_HEADERS,
                timeout=10.0,
            )
            if isinstance(arr, list) and arr:
                saatlik = arr[0]
        except Exception:
            saatlik = None

    if not sd and not saatlik:
        return None

    sd = sd or {}
    hadise = str(sd.get("hadiseKodu") or "").strip()
    rain1h = _clean_mgm_num(sd.get("yagis1Saat"))
    rain6h = _clean_mgm_num(sd.get("yagis6Saat"))
    rain24h = _clean_mgm_num(sd.get("yagis24Saat"))
    rain_now = _clean_mgm_num(sd.get("yagis00Now"))
    if rain1h is None:
        rain1h = rain_now if rain_now is not None else 0.0

    current = {
        "temp": _clean_mgm_num(sd.get("sicaklik")),
        "rh": _clean_mgm_num(sd.get("nem")),
        "wind": _clean_mgm_num(sd.get("ruzgarHiz")),
        "gust": None,
        "wd": _clean_mgm_num(sd.get("ruzgarYon")),
        "rain1h": rain1h,
        "rain6h": rain6h,
        "rain24h": rain24h,
        "desc": MGM_EVENT_TR.get(hadise, hadise or "MGM İstasyonu"),
        "station": f"{best.get('il', '')} / {best.get('ilce', '')}".strip(" /"),
        "obsTime": sd.get("veriZamani"),
    }

    hourly = []
    if saatlik and isinstance(saatlik.get("tahmin"), list):
        for item in saatlik["tahmin"][:12]:
            ev_code = str(item.get("hadise") or "").strip()
            est_mm = MGM_EVENT_RAIN_MM.get(ev_code, 0.0)
            hourly.append(
                {
                    "time": item.get("tarih"),
                    "rainMm": round(est_mm, 2),
                    "rainEst": True,
                    "prob": 75 if est_mm >= 2.0 else (45 if est_mm > 0 else 5),
                    "temp": _clean_mgm_num(item.get("sicaklik")),
                    "rh": _clean_mgm_num(item.get("nem")),
                    "wind": _clean_mgm_num(item.get("ruzgarHizi")),
                    "gust": _clean_mgm_num(item.get("maksimumRuzgarHizi")),
                    "wd": _clean_mgm_num(item.get("ruzgarYonu")),
                    "desc": MGM_EVENT_TR.get(ev_code, ev_code),
                }
            )
        if hourly and current["gust"] is None:
            current["gust"] = hourly[0].get("gust")
        if hourly and current["temp"] is None:
            current["temp"] = hourly[0].get("temp")

    return {"source": "MGM", "current": current, "hourly": hourly}


# ---------- 2. AccuWeather (Hava Kalitesi + Küresel Birincil / TR Yedek) ----------
def _aw_get_location_key(lat: float, lon: float, api_key: str) -> str | None:
    coord_key = f"{round(lat, 1):.1f},{round(lon, 1):.1f}"
    with _CACHE_LOCK:
        cached = _MEM_CACHE["loc_keys"].get(coord_key)
    if cached:
        return cached
    url = (
        "https://dataservice.accuweather.com/locations/v1/cities/geoposition/search?"
        + urllib.parse.urlencode({"q": f"{lat:.4f},{lon:.4f}", "language": "tr-tr"})
    )
    data = _http_get_json(url, headers={"Authorization": f"Bearer {api_key}"}, timeout=12.0)
    loc_key = str(data.get("Key") or "").strip() if isinstance(data, dict) else ""
    if loc_key:
        with _CACHE_LOCK:
            _MEM_CACHE["loc_keys"][coord_key] = loc_key
            _save_disk_cache()
        return loc_key
    return None


def fetch_accuweather_detail(
    lat: float, lon: float, api_key: str, aq_only: bool = False
) -> dict | None:
    if not api_key:
        return None
    auth_h = {"Authorization": f"Bearer {api_key}"}
    loc_key = _aw_get_location_key(lat, lon, api_key)
    if not loc_key:
        return None

    out: dict = {"source": "AccuWeather", "current": None, "hourly": [], "aq": None}

    # Daily 1-day gives AirAndPollen (AirQuality + UVIndex)
    try:
        d1_url = f"https://dataservice.accuweather.com/forecasts/v1/daily/1day/{loc_key}?details=true&metric=true&language=tr-tr"
        d1 = _http_get_json(d1_url, headers=auth_h, timeout=12.0)
        dfs = d1.get("DailyForecasts") if isinstance(d1, dict) else None
        if isinstance(dfs, list) and dfs:
            ap_list = dfs[0].get("AirAndPollen") or []
            aq_item = next((x for x in ap_list if x.get("Name") == "AirQuality"), None)
            uv_item = next((x for x in ap_list if x.get("Name") == "UVIndex"), None)
            if aq_item or uv_item:
                out["aq"] = {
                    "category": aq_item.get("Category") if aq_item else None,
                    "categoryVal": aq_item.get("CategoryValue") if aq_item else None,
                    "index": aq_item.get("Value") if aq_item else None,
                    "type": aq_item.get("Type") if aq_item else None,
                    "uv": uv_item.get("Value") if uv_item else None,
                    "uvCategory": uv_item.get("Category") if uv_item else None,
                    "headline": (d1.get("Headline") or {}).get("Text"),
                }
    except Exception:
        pass

    if not aq_only:
        h12_url = f"https://dataservice.accuweather.com/forecasts/v1/hourly/12hour/{loc_key}?details=true&metric=true&language=tr-tr"
        h12 = _http_get_json(h12_url, headers=auth_h, timeout=12.0)
        if isinstance(h12, list) and h12:
            hourly = []
            for h in h12[:12]:
                rain_mm = ((h.get("Rain") or {}).get("Value"))
                if rain_mm is None:
                    rain_mm = ((h.get("TotalLiquid") or {}).get("Value")) or 0.0
                wind_spd = ((h.get("Wind") or {}).get("Speed") or {}).get("Value")
                wind_deg = ((h.get("Wind") or {}).get("Direction") or {}).get("Degrees")
                gust_spd = ((h.get("WindGust") or {}).get("Speed") or {}).get("Value")
                temp_v = (h.get("Temperature") or {}).get("Value")
                hourly.append(
                    {
                        "time": h.get("DateTime"),
                        "rainMm": round(float(rain_mm or 0.0), 2),
                        "rainEst": False,
                        "prob": int(h.get("PrecipitationProbability") or 0),
                        "temp": round(float(temp_v), 1) if temp_v is not None else None,
                        "rh": h.get("RelativeHumidity"),
                        "wind": round(float(wind_spd), 1) if wind_spd is not None else None,
                        "gust": round(float(gust_spd), 1) if gust_spd is not None else None,
                        "wd": wind_deg,
                        "desc": h.get("IconPhrase") or "",
                    }
                )
            out["hourly"] = hourly
            first = hourly[0]
            out["current"] = {
                "temp": first["temp"],
                "rh": first["rh"],
                "wind": first["wind"],
                "gust": first["gust"],
                "wd": first["wd"],
                "rain1h": first["rainMm"],
                "desc": first["desc"],
            }

    return out


# ---------- 3. OpenWeatherMap (PM2.5 µg/m³ Zenginleştirme + Küresel Yedek) ----------
def fetch_owm_pm25(lat: float, lon: float, owm_key: str) -> dict | None:
    if not owm_key:
        return None
    try:
        url = (
            "https://api.openweathermap.org/data/2.5/air_pollution?"
            + urllib.parse.urlencode({"lat": f"{lat:.4f}", "lon": f"{lon:.4f}", "appid": owm_key})
        )
        data = _http_get_json(url, timeout=10.0)
        lst = data.get("list") if isinstance(data, dict) else None
        if isinstance(lst, list) and lst:
            comp = lst[0].get("components") or {}
            main_aqi = (lst[0].get("main") or {}).get("aqi")
            pm25 = comp.get("pm2_5")
            return {
                "pm25": round(float(pm25), 1) if pm25 is not None else None,
                "pm10": round(float(comp["pm10"]), 1) if comp.get("pm10") is not None else None,
                "owmAqi": main_aqi,
            }
    except Exception:
        pass
    return None


def fetch_owm_hourly_fallback(lat: float, lon: float, owm_key: str) -> dict | None:
    if not owm_key:
        return None
    try:
        url = (
            "https://api.openweathermap.org/data/2.5/forecast?"
            + urllib.parse.urlencode(
                {"lat": f"{lat:.4f}", "lon": f"{lon:.4f}", "cnt": "8", "units": "metric", "lang": "tr", "appid": owm_key}
            )
        )
        data = _http_get_json(url, timeout=12.0)
        lst = data.get("list") if isinstance(data, dict) else None
        if not isinstance(lst, list) or not lst:
            return None
        hourly = []
        for item in lst[:6]:
            rain3h = float((item.get("rain") or {}).get("3h") or 0.0)
            mm_h = round(rain3h / 3.0, 2)
            w_ms = float((item.get("wind") or {}).get("speed") or 0.0)
            g_ms = float((item.get("wind") or {}).get("gust") or w_ms)
            main_d = item.get("main") or {}
            w_arr = item.get("weather") or [{}]
            hourly.append(
                {
                    "time": item.get("dt_txt"),
                    "rainMm": mm_h,
                    "rainEst": False,
                    "prob": int(round(float(item.get("pop") or 0.0) * 100)),
                    "temp": round(float(main_d["temp"]), 1) if main_d.get("temp") is not None else None,
                    "rh": main_d.get("humidity"),
                    "wind": round(w_ms * 3.6, 1),
                    "gust": round(g_ms * 3.6, 1),
                    "wd": (item.get("wind") or {}).get("deg"),
                    "desc": w_arr[0].get("description", ""),
                }
            )
        f0 = hourly[0]
        return {
            "source": "OpenWeatherMap",
            "current": {
                "temp": f0["temp"],
                "rh": f0["rh"],
                "wind": f0["wind"],
                "gust": f0["gust"],
                "wd": f0["wd"],
                "rain1h": f0["rainMm"],
                "desc": f0["desc"],
            },
            "hourly": hourly,
        }
    except Exception:
        return None


# ---------- Birleşik Detay Orkestratörü ----------
def resolve_location_detail(
    lat: float,
    lon: float,
    iso: str = "",
    name: str = "",
    prov: str = "",
    force: bool = False,
) -> dict:
    iso_u = (iso or "").strip().upper()
    is_tr = iso_u == "TR" or (not iso_u and 35.5 <= lat <= 42.5 and 25.5 <= lon <= 45.0)
    cache_key = f"{'TR' if is_tr else (iso_u or 'GL')}|{round(lat, 2):.2f},{round(lon, 2):.2f}|{_norm_tr(name)}"
    now = time.time()

    if not force:
        with _CACHE_LOCK:
            cached = _MEM_CACHE["details"].get(cache_key)
        if cached and (now - float(cached.get("_ts", 0))) < DETAIL_TTL_SEC:
            out = dict(cached)
            out["cached"] = True
            return out

    aw_key = _read_env_secret("AIOLUS_ACCUWEATHER_API_KEY")
    owm_key = _read_env_secret("AIOLUS_OWM_API_KEY")

    weather_part = None
    aq_part = None
    sources: list[str] = []

    if is_tr:
        # Türkiye için BİRİNCİL: MGM (AccuWeather kotasından yemez, gerçek istasyon gözlemi!)
        mgm = fetch_mgm_detail(lat, lon, prov, name)
        if mgm:
            weather_part = mgm
            sources.append("MGM")

        # Hava kalitesi (ve MGM başarısızsa yedek saatlik tahmin) için AccuWeather
        try:
            aw = fetch_accuweather_detail(lat, lon, aw_key, aq_only=bool(weather_part))
            if aw:
                if not weather_part and aw.get("hourly"):
                    weather_part = aw
                    sources.append("AccuWeather")
                if aw.get("aq"):
                    aq_part = aw["aq"]
                    if "AccuWeather" not in sources:
                        sources.append("AccuWeather")
        except Exception:
            pass
    else:
        # Dünya geneli için BİRİNCİL: AccuWeather (12sa mm yağış + hava kalitesi)
        try:
            aw = fetch_accuweather_detail(lat, lon, aw_key, aq_only=False)
            if aw:
                if aw.get("hourly") or aw.get("current"):
                    weather_part = aw
                    sources.append("AccuWeather")
                if aw.get("aq"):
                    aq_part = aw["aq"]
        except Exception:
            pass

    # Yedek: weather_part hâlâ yoksa OWM forecast
    if not weather_part:
        owm_fb = fetch_owm_hourly_fallback(lat, lon, owm_key)
        if owm_fb:
            weather_part = owm_fb
            sources.append("OpenWeatherMap")

    # Kesin sayısal PM2.5 (µg/m³) için OWM air_pollution zenginleştirmesi
    owm_aq = fetch_owm_pm25(lat, lon, owm_key)
    if owm_aq:
        if aq_part is None:
            aq_part = {}
        aq_part["pm25"] = owm_aq.get("pm25")
        aq_part["pm10"] = owm_aq.get("pm10")
        aq_part["owmAqi"] = owm_aq.get("owmAqi")
        if not aq_part.get("category") and owm_aq.get("owmAqi"):
            aqi_map = {1: "İyi", 2: "Makul", 3: "Orta", 4: "Kötü", 5: "Çok Kötü"}
            aq_part["category"] = aqi_map.get(owm_aq["owmAqi"])

    result = {
        "ok": bool(weather_part or aq_part),
        "source": " + ".join(sources) if sources else "Veri yok",
        "sources": sources,
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)),
        "cached": False,
        "current": weather_part.get("current") if weather_part else None,
        "hourly": weather_part.get("hourly", []) if weather_part else [],
        "aq": aq_part,
        "_ts": now,
    }

    if result["ok"]:
        with _CACHE_LOCK:
            _MEM_CACHE["details"][cache_key] = result
            _save_disk_cache()

    return result


class AiolusHTTPHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path in ("", "/"):
            self.send_response(302)
            self.send_header("Location", "/Aiolus.html")
            self.end_headers()
            return

        if parsed.path == "/api/detail":
            qs = urllib.parse.parse_qs(parsed.query)
            try:
                lat = float(qs.get("lat", [""])[0])
                lon = float(qs.get("lon", [""])[0])
            except (TypeError, ValueError):
                self._send_json(400, {"ok": False, "error": "Geçersiz lat/lon parametresi"})
                return
            iso = qs.get("iso", [""])[0]
            name = qs.get("name", [""])[0]
            prov = qs.get("prov", [""])[0]
            force = qs.get("force", ["0"])[0] in ("1", "true", "yes")
            try:
                payload = resolve_location_detail(lat, lon, iso=iso, name=name, prov=prov, force=force)
                payload_out = {k: v for k, v in payload.items() if k != "_ts"}
                self._send_json(200, payload_out)
            except Exception as exc:
                self._send_json(502, {"ok": False, "error": str(exc)})
            return

        super().do_GET()

    def _send_json(self, code: int, obj: dict) -> None:
        raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def log_message(self, fmt, *args):
        pass


def main() -> int:
    _load_disk_cache()
    port = int(os.environ.get("AIOLUS_PORT", "0") or "0")
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), AiolusHTTPHandler)
    actual_port = srv.server_address[1]
    url = f"http://127.0.0.1:{actual_port}/Aiolus.html"
    print(f"Aiolus hazir: {url}", flush=True)
    print(f"Klasor: {ROOT_DIR}", flush=True)
    print("Proxy aktif: /api/detail (TR Birincil: MGM + Hava Kalitesi: AccuWeather/OWM | Dunya: AccuWeather)", flush=True)
    print("Kapatmak icin Ctrl+C veya bu pencereyi kapatin.", flush=True)
    if not os.environ.get("AIOLUS_NO_BROWSER"):
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
