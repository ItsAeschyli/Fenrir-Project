"""Aiolus kontrolleri. Çalıştırma: python test_aiolus.py   (İnternet gerektiren testler bağlantı yoksa atlanır.)"""
import json
import os
import re
import threading
import time
import unittest
from datetime import date
import urllib.error
import urllib.parse
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import aiolus_server as srv
import collector

ROOT = Path(__file__).resolve().parent
SITE = ROOT / "react" / "dist"
SRC = "\n".join(p.read_text(encoding="utf-8") for p in sorted((ROOT / "react" / "src").rglob("*")) if p.suffix in (".js", ".jsx", ".css"))


def load(name):
    return json.loads((ROOT / "data" / name).read_text(encoding="utf-8"))


class Nufus(unittest.TestCase):
    def setUp(self):
        self.pop = load("tr_population.json")

    def test_toplam_tuik_2025(self):
        self.assertEqual(sum(self.pop["districts"].values()), 86092168)
        self.assertEqual(sum(self.pop["provinces"].values()), 86092168)
        self.assertEqual((len(self.pop["provinces"]), len(self.pop["districts"])), (81, 973))

    def test_ilce_siralamasi(self):
        d = self.pop["districts"]
        self.assertLess(d["istanbul|sile"], d["istanbul|kadikoy"])
        self.assertEqual(d["istanbul|esenyurt"], 1003905)

    def test_mahalle_dosyalari(self):
        files = list((ROOT / "data" / "mahalle").glob("*.json"))
        self.assertEqual(len(files), 80)  # İzmir: react/public/harita/izmir_mahalle.json
        for f in files:
            data = json.loads(f.read_text(encoding="utf-8"))
            for dist, recs in data["d"].items():
                self.assertIn(f"{f.stem}|{dist}", self.pop["districts"])
                for r in recs:
                    self.assertTrue(35 < r["c"][0] < 43 and 25 < r["c"][1] < 45, (f.stem, r["n"]))


class Tahmin(unittest.TestCase):
    def test_sema(self):
        f = load("forecast_tr.json")
        self.assertEqual(f["schema"], 1)
        self.assertGreaterEqual(len([i for i in f["ids"] if i[:5] in ("dist:", "prov:")]), 973 + 81)
        for c in f["cells"].values():
            if not c.get("ts"):
                continue
            self.assertEqual({len(c[k]) for k in ("pp", "T", "RH", "w", "g", "wd", "wc")}, {c["n"]})
            self.assertTrue(all(-60 < t < 60 for t in c["T"]))
            self.assertTrue(all(0 <= v < 300 for v in c["ps"][1::2]))


class Sure(unittest.TestCase):
    def test_yenilenene_kadar_48_saat_dolu(self):
        """En kötü durum: kayıt yerel saat 23'te alınır ve süresi dolana kadar yenilenmez."""
        p = collector.wx_params()
        for ttl in collector.TTL.values():
            self.assertGreaterEqual((p["past_days"] + p["forecast_days"]) * 24 - (24 + 23) - ttl // 3600, 48)


class HavaKirliligi(unittest.TestCase):
    def test_48_saatin_hepsinde_deger_var(self):
        t0 = int(time.time()) // 86400 * 86400 - 86400
        out = collector.pack_aq({"hourly": {"time": [t0 + 3600 * i for i in range(120)], "pm2_5": [10] * 72 + [34] * 48, "pm10": [20] * 120}})
        son = (time.time() + 47 * 3600 - out["aq0"]) / 21600  # 48. saatin düştüğü aralık
        self.assertTrue(all(v is not None for v in out["pma"][4:int(son) + 2]))
        self.assertEqual((out["pma"][4], out["pma"][12], out["pma"][14]), (10, 22, 34))


class Hamle(unittest.TestCase):
    """Tek modelin aşırı hamlesi sınırlanır, modellerin hemfikir olduğu fırtına korunur."""
    def kontrol(self, g, modeller, st=1):
        t0 = int(time.time()) // 3600 * 3600
        hour = {"time": [t0 + 3600 * i for i in range(72)]}
        for i, m in enumerate(modeller):
            hour[f"wind_gusts_10m_m{i}"] = m
            hour[f"wind_speed_10m_m{i}"] = [x / 2 for x in m]
        return collector.check_gust({"t0": t0, "g": g, "w": [40] * len(g), "st": st}, {"hourly": hour})

    def test_tek_model_sinirlanir(self):
        tek, sakin = [20] * 72, [20] * 72
        tek[30] = 92
        out = self.kontrol(tek, [tek, sakin, sakin, sakin, sakin])
        self.assertEqual((max(out["g"]), out["gr"]), (20, [20, 92, 5]))
        self.assertEqual(set(out["w"]), {10})  # ortalama rüzgâr da tek modelden değil, ortancadan gelir

    def test_gercek_firtina_saati_kaysa_da_korunur(self):
        def f(saat):
            a = [20] * 72
            a[saat] = 92
            return a
        out = self.kontrol(f(30), [f(27), f(29), f(30), f(32), f(35)])
        self.assertEqual(out["g"][30], 92)

    def test_dunya_uc_saatlik(self):
        saat = [20] * 72
        saat[31] = 92
        out = self.kontrol([max(saat[i:i + 3]) for i in range(0, 72, 3)], [saat] * 3, st=3)
        self.assertEqual((len(out["g"]), out["g"][10]), (24, 92))


class Olaylar(unittest.TestCase):
    """Doğrulama ekranının dayandığı veriler."""
    def test_olay_kaynakli_ve_verisi_tam(self):
        basin = load("havza.json")["d"]
        for e in load("olaylar.json"):
            self.assertTrue(e["kaynak"] and all(u.startswith("https://") for u in e["kaynak"]), e["id"])
            if e.get("sinav") and not (ROOT / f"data/olay/{e['id']}.json").exists():
                continue  # arşivi henüz indirilmemiş sınav olayı
            f = load(f"olay/{e['id']}.json")
            day = (f["now"] + 3 * 3600) // 86400
            want = (date.fromisoformat(e["gun"]) - date(1970, 1, 1)).days
            self.assertEqual(day, want - 1, e["id"])  # ekran olaydan önceki günü gösterir
            for k in e["ilce"]:
                self.assertIn(k, basin)
                self.assertTrue(f["ids"]["dist:" + k.replace("|", ":")] in f["cells"], (e["id"], k))

    def test_havza_ve_normaller(self):
        basin, nrm = load("havza.json")["d"], load("iklim_normal.json")["il"]
        self.assertEqual((len(basin), len(nrm)), (973, 81))
        for k, (egim, km2, hegim, w) in basin.items():
            self.assertTrue(0 <= egim < 120 and 0 <= km2 <= 1500 and 0.75 < sum(x[1] for x in w) < 1.05, k)
        for k, n in nrm.items():
            self.assertLess(n["tmin"][0], n["tmin"][6], k)
            self.assertGreater(n["rain24"], 30, k)

    def test_ilce_noktalari_yerlesim_yerinde(self):
        p = {x[0]: x[1:] for x in load("points.json")["tr"]}
        self.assertAlmostEqual(p["dist:trabzon:hayrat"][0], 40.89, delta=0.05)  # dağ değil, ilçe merkezi


class Sayfa(unittest.TestCase):
    def test_eski_kalintilar_yok(self):
        for bad in (r"AIza[\w-]{20}", r"google\.maps", r"accuweather", r"openweathermap", r"aiolus_risk\.json",
                    r"kumi\.systems", r"\bkm/s\b"):
            self.assertIsNone(re.search(bad, SRC, re.I), bad)
        code = "".join((ROOT / n).read_text(encoding="utf-8") for n in ("aiolus_server.py", "collector.py"))
        self.assertNotIn("C:\\Users", code)
        self.assertNotIn("MGM_EVENT_RAIN_MM", code)

    def test_derlenmis_arayuz_tam(self):
        html = (SITE / "index.html").read_text(encoding="utf-8")
        files = re.findall(r'(?:src|href)="/(assets/[^"]+|simge\.svg)"', html)
        self.assertGreaterEqual(len(files), 3)
        for f in files:
            self.assertTrue((SITE / f).is_file(), f)
        for f in (ROOT / "react/public/harita").glob("*.json"):
            copy = SITE / "harita" / f.name  # paket bu kopyayı içermez; sunucu react/public'ten verir
            if copy.exists():
                self.assertEqual(f.read_bytes(), copy.read_bytes(), f.name)


class Sunucu(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.s = ThreadingHTTPServer(("127.0.0.1", 0), srv.Handler)
        cls.url = f"http://127.0.0.1:{cls.s.server_port}"
        threading.Thread(target=cls.s.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.s.shutdown()
        cls.s.server_close()

    def get(self, path):
        try:
            with urllib.request.urlopen(self.url + path, timeout=60) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            e.close()
            return e.code, b""

    def test_yalniz_izinli_dosyalar(self):
        js = next((SITE / "assets").glob("*.js")).name
        for p in ("/", "/?mode=uzman", "/assets/" + js, "/harita/tr_il.json", "/simge.svg", "/data/forecast_tr.json", "/data/mahalle/van.json", "/data/olaylar.json",
                  "/data/olay/2021-08-karadeniz.json", "/data/havza.json", "/data/iklim_normal.json"):
            self.assertEqual(self.get(p)[0], 200, p)
        for p in ("/aiolus_server.py", "/collector.py", "/data/aiolus.log", "/data/quota.json", "/data/%2e%2e/collector.py",
                  "/data/points.json", "/data/olay/../quota.json", "/assets/../../../aiolus_server.py", "/react/package.json", "/yedek-2026-12-20/Aiolus.html"):
            self.assertEqual(self.get(p)[0], 404, p)

    def test_mgm_dogru_istasyon(self):
        for il, ilce, lat, lon in (("İzmir", "Bergama", 39.12, 27.18), ("İstanbul", "Şile", 41.17, 29.61)):
            q = urllib.parse.urlencode({"lat": lat, "lon": lon, "iso": "TR", "prov": il, "dist": ilce, "fx": 0})
            code, body = self.get("/api/detail?" + q)
            self.assertEqual(code, 200)
            m = json.loads(body)["mgm"]
            if not m:
                self.skipTest("MGM'ye ulaşılamadı")
            self.assertIn(ilce, m["station"])
            self.assertLess(m["distKm"], 25)


if __name__ == "__main__":
    unittest.main(verbosity=1)
