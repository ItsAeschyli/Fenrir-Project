# Aiolus

**Yaşadığın yerin önümüzdeki 48 saatteki hava riski, sana göre hesaplanmış bir puan ve ne yapman gerektiği.**

Hava durumu uygulamaları "40 mm yağacak" der. Aiolus o yağışın *bu ilçede*, *bu eğimde*, *bodrum katta oturan 75 yaşındaki biri* için ne anlama geldiğini söyler.

- Türkiye'nin 81 ili, 973 ilçesi ve yaklaşık 13.800 mahallesi. Dünyanın geri kalanı için bölge düzeyinde görünüm.
- Beş tehlike: sel, sıcak, fırtına, don, hava kirliliği (ayrıca dolu ve gök gürültülü fırtına).
- Yaş, sağlık ve konut bilgisine göre kişisel puan. Bilgiler tarayıcıdan çıkmaz.
- İzlenen yerin puanı eşiği geçince tarayıcı bildirimi, WhatsApp ve SMS ile paylaşma.
- Geçmiş olayları tekrar oynatma: Bozkurt 2021 veya İstanbul 2026 selinden önceki güne dönülür.
- API anahtarı, hesap veya kurulum gerekmez.

## Çalıştırma

1. Bilgisayarda Python 3.10 veya üstü olmalı. Ek paket gerekmez.
2. Windows'ta `Aiolus_Baslat.bat` dosyasına çift tıklayın. Diğer sistemlerde: `python aiolus_server.py`
3. Tarayıcı açılmazsa <http://localhost:8777> adresine gidin.

İnternet yoksa uygulama son indirilen tahminle açılır ve verinin yaşını yazar. Geçmiş olay tekrarı ve doğrulama ekranı internetsiz de çalışır (yalnızca harita altlığı gelmez).

Testler: `python test_aiolus.py`

### Arayüzü geliştirmek

Arayüz React ile yazıldı ve derlenmiş hâli `react/dist` içinde hazır gelir. Yalnızca kodu değiştirecekseniz Node.js 22 veya üstü gerekir:

```
cd react
npm install
npm run dev      # http://localhost:5173, veriler çalışan aiolus_server.py'den gelir
npm run build    # react/dist klasörünü yeniler
```

## Puan nasıl hesaplanıyor?

```
Risk   = 100 · H · (1 + 0,30 · (2·Y − 1))     sonuç 0–100 arasında tutulur
H      = tehlikenin şiddeti (0–1)
Y      = 0,40 · nüfus + 0,35 · kırılganlık + 0,25 · arazi
Kişisel = Risk × kişisel çarpan (en çok ×2)
```

Puanın basamakları bizim seçtiğimiz sayılar değil, yayımlanmış sınıf sınırlarıdır:

| Puan (nüfus ve arazi etkisi öncesi) | 20 | 40 | 60 | 80 | Kaynak |
|---|---|---|---|---|---|
| Yağış, 12 saat (mm) | 21 | 51 | 76 | 101 | MGM yağış sınıfları |
| Rüzgâr hamlesi (km/sa) | 39 | 62 | 75 | 89 | MGM rüzgâr sınıfları |
| PM2.5, günlük (µg/m³) | 15 | 35 | 55 | 125 | DSÖ kılavuzu ve EPA sınıfları |

- **Sel:** Yerel yağış ile ilçeye su gönderen yukarı havzanın yağışından yüksek olanı alınır. Zeminin ıslaklığı ve betonlaşma, yağışın ne kadarının akışa geçeceğini belirler (SCS-CN yöntemi). Yağış ayrıca o yer için ne kadar olağan dışı olduğuna göre değerlendirilir.
- **Sıcak:** NOAA hissedilen sıcaklık formülü, mevsim normalinden sapma ve soğumayan geceler.
- **Don:** Puanın büyük bölümü ayın MGM normalinden sapmadan gelir. Ağrı'da −12°C ile Antalya'da −2°C aynı şey değildir.
- **İl puanı**, ilin en riskli ilçesinin puanıdır. Ekranda hangi ilçe olduğu yazar.
- **Bütün tehlikeler** görünümü: en yüksek puan ve ikinci tehlike için küçük bir ek.

Nüfus ve kırılganlık puanı en çok %30 oynatır. İlk sürümde küçük nüfus tehlikeyi gizleyebiliyordu (Bozkurt 2021 seli "Çok Düşük" çıkıyordu); bu yapı onu engeller.

## Doğrulama

Uygulamadaki **Doğrulama** sekmesi, kaynağı belli 12 olayı haritadaki modelin aynısından geçirir. Hesap sizin bilgisayarınızda, birkaç saniyede yapılır.

Uyarı sayılan puan 40'tır. 20 Aralık 2026'daki sonuç:

- 12 olayın 8'inde etkilenen en az bir ilçeye uyarı çıkıyor. İlçe olarak 37 ilçenin 24'ü.
- Yalnız sellere bakılırsa 10 selin 6'sı. Kaçanlar: İğneada ve İstanbul 2023, Sürmene 2024, Fırtına Vadisi 2025, Foça 2025.
- Türkiye geneliyle karşılaştırılan beş olayda, etkilenen ilçe rastgele bir ilçeden %96,5 olasılıkla daha yüksek puan alıyor (yazı tura %50).
- Aynı gün etkilenenler listesinde olmayan ilçelere de uyarı çıkıyor: Bozkurt 2021'de ilçelerin %3,6'sı, Şanlıurfa 2023'te %3,9'u, İstanbul 2026'da %13,5'i. Geniş alanlı lodosta bu oran %52, sıcak dalgasında %39.

Bu sonuç iyimser olabilir: modelin 25 km'lik yakın çevre payı aynı 12 olaya bakılarak seçildi. Modelin hiç görmediği beş selle sınama ve sıradan bir yılda kaç kez boşuna alarm verdiği **henüz ölçülmedi**.

### Bilinen sınırlar

- Olay sayısı az. Oranlar kesin bir başarı yüzdesi değildir.
- Arşiv, o günlerin kısa vadeli tahmin çıktısıdır. Gerçekten 24 saat önce verilmiş tahmin biraz daha zayıf olabilir.
- Sıralama başarısının büyük bölümü hava tahmininden gelir. Tahmin modeli yağışı hiç görmediyse Aiolus da göremez (Sürmene 2024, Foça 2025).
- Ağırlıklar (0,40 / 0,35 / 0,25) ve kişisel çarpanlar ekip varsayımıdır; yayımlanmış bir ölçek değildir. Doğrulama sekmesi ağırlıklar değişince sıralamanın ne kadar değiştiğini de gösterir.
- 65 yaş üstü, hane büyüklüğü ve gelişmişlik değerleri il düzeyindedir. 0–4 yaş ve SEGE sütunları resmî tabloyla satır satır karşılaştırılmadı.
- Bildirimler yalnızca uygulama açıkken gelir. Gerçek SMS gönderimi yoktur.
- Aiolus resmî bir uyarı sistemi değildir. MGM ve AFAD uyarılarının yerini tutmaz.

## Veri kaynakları

| Veri | Kaynak | Not |
|---|---|---|
| Saatlik tahmin | Open-Meteo | Anahtarsız; günde 10.000 sorgu sınırı, sunucu sınırı kendisi izler |
| Hava kirliliği | Copernicus CAMS (Open-Meteo üzerinden) | |
| Geçmiş olay tahminleri | Open-Meteo Historical Forecast | 2021'den bugüne |
| İklim normalleri ve rekorlar | MGM | Aylık ortalamalar, en yüksek günlük yağış |
| İstasyon ölçümü | MGM | Resmî bir açık API değildir; yanıt vermezse yalnız tahmin gösterilir |
| Nüfus | TÜİK ADNKS 2025 | Toplam 86.092.168, testte denetlenir |
| Rakım ve havza | AWS Terrain Tiles | Havza hesabı `araclar/arazi.py` |
| Sınırlar ve harita | OpenStreetMap (ODbL), Natural Earth, Esri, OpenTopoMap | |
| Olaylar | `data/olaylar.json` | Her olayın haber veya kurum bağlantısı dosyada |

## Dosyalar

| Dosya | İş |
|---|---|
| `react/src/engine/` | Risk motoru. Yalnız hesap yapar, ekranla bağı yoktur |
| `react/src/core/` | Yer kayıtları, puanlama, doğrulama, mesajlar, kullanıcı eylemleri |
| `react/src/state/` | Tek durum deposu |
| `react/src/map/`, `react/src/components/` | Harita (Leaflet) ve ekran bileşenleri |
| `react/public/harita/` | Ülke, il, ilçe ve İzmir mahalle sınırları |
| `react/dist/` | Derlenmiş arayüz; sunucu bunu yayımlar |
| `aiolus_server.py` | Yerel sunucu, istasyon sorgusu, 15 dakikada bir güncelleme denetimi |
| `collector.py` | Tahmin toplayıcı |
| `araclar/` | Veri hazırlama: nüfus ve sınırlar, havza, iklim, ilçe merkezleri, olay arşivi |
| `data/` | Hazır veriler ve son tahmin |
| `test_aiolus.py` | Otomatik denetimler |
