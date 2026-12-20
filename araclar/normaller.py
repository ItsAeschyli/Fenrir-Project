"""MGM'nin resmî il istatistiklerini data/iklim_normal.json dosyasına çevirir (bir kez çalıştırılır).

Kaynak: https://www.mgm.gov.tr/veridegerlendirme/il-ve-ilceler-istatistik.aspx?k=A&m=<İL>
Alanlar: tmin/tmax = aylık ortalama en düşük / en yüksek sıcaklık, rmin = ay rekoru en düşük,
         rain24 = günlük en yüksek yağış rekoru (mm), gust = en hızlı rüzgâr rekoru (km/sa), yil = ölçüm dönemi
"""
import html, json, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from veri_hazirla import DATA, dump, norm

URL = "https://www.mgm.gov.tr/veridegerlendirme/il-ve-ilceler-istatistik.aspx?k=A&m="


def num(s):
    return float(s.replace(",", "."))


def main():
    page = None
    out = {}
    names = None
    queue = ["ANKARA"]
    while queue:
        il = queue.pop(0)
        req = urllib.request.Request(URL + urllib.parse.quote(il), headers={"User-Agent": "Mozilla/5.0"})
        t = urllib.request.urlopen(req, timeout=40).read().decode("utf-8", "replace")
        if names is None:
            names = sorted(set(re.findall(r'href="\?k=A&(?:amp;)?m=([^"&]+)"', t)))
            queue = [urllib.parse.unquote(html.unescape(n)) for n in names]
            print(len(queue), "il")
            assert len(queue) == 81, queue[:5]
            continue
        t = re.sub(r"<(script|style).*?</\1>", "", t, flags=re.S)
        t = html.unescape(re.sub(r"<[^>]+>", "|", t))
        t = re.sub(r"[\s|]*\|[\s|]*", "|", t)

        def row(label):
            m = re.search(re.escape(label) + r"\|((?:-?\d+,\d+\|){12})", t)
            return [num(x) for x in m[1].strip("|").split("|")] if m else None
        rain = re.search(r"\|([\d,]+) mm\|", t)
        wind = re.search(r"\|([\d,]+) m/sn\|", t)
        yil = re.search(r"Ölçüm Periyodu \( *(\d{4}) *- *(\d{4})\)", t)
        out[norm(il)] = {"tmin": row("Ortalama En Düşük Sıcaklık (°C)"), "tmax": row("Ortalama En Yüksek Sıcaklık (°C)"),
                         "rmin": row("En Düşük Sıcaklık (°C)"), "rain24": num(rain[1]) if rain else None,
                         "gust": round(num(wind[1]) * 3.6) if wind else None, "yil": f"{yil[1]}-{yil[2]}" if yil else None}
        time.sleep(0.6)
    eksik = [k for k, v in out.items() if not v["tmin"] or not v["tmax"]]
    print(len(out), "il okundu, eksik:", eksik, "| yağış rekoru olmayan:", [k for k, v in out.items() if not v["rain24"]])
    dump(DATA / "iklim_normal.json", {"src": "MGM Resmî İklim İstatistikleri", "url": URL, "il": out})


if __name__ == "__main__":
    main()
