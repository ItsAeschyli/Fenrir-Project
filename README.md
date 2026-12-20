# Aiolus

**Yaşadığın yerin önümüzdeki 24 saatteki hava riski, sana göre hesaplanmış bir puan ve ne yapman gerektiği.**

Hava durumu uygulamaları "40 mm yağacak" der. Aiolus o yağışın *bu ilçede*, *bu eğimde*, *bodrum katta oturan 75 yaşındaki biri* için ne anlama geldiğini söyler.

![Bozkurt seli: olaydan bir gün önceki tahminle puan ve yapılacaklar](gorseller/bozkurt-2021.png)

Hazır paket: [Releases](https://github.com/ItsAeschyli/Fenrir-Project/releases/latest)

## Çözdüğümüz sorun

8 Ocak 2026'da Manisa'da sağanak, kent merkezindeki yolları göle çevirdi; araçlar yolda kaldı, bazı yollar trafiğe kısmen kapandı ([Manisa Haberleri](https://www.manisahaberleri.com/manisayi-saganak-esir-aldi-sokaklar-gole-dondu-araclar-kaldirimdan-ilerledi)). Böyle bir günde zemin katta kalan öğrenci ile beşinci katta oturan komşusu aynı uyarıyı alıyor. Uyarının eksik yanı şu: **bu benim için ne demek ve şimdi ne yapmalıyım?**

Sorun Manisa ile sınırlı değil:

| Ölçek | Büyüklük | Kaynak |
|---|---|---|
| Dünya, sel | 1,81 milyar kişi, nüfusun **%23'ü** yüz yılda bir görülen selde 15 cm'den derin suya maruz | [Rentschler ve ark., Nature Communications 2022](https://www.nature.com/articles/s41467-022-30725-6) |
| Dünya, sıcak | Nüfusun **yaklaşık yarısı** yüksek sıcaklığın zararını görüyor | [DSÖ ve WMO, 2025](https://wmo.int/media/press-release/who-wmo-issue-new-report-and-guidance-protect-workers-from-increasing-heat-stress) |
| Dünya, hava kirliliği | Nüfusun **%99'u** DSÖ kılavuz değerlerinin aşıldığı yerlerde yaşıyor (2019) | [DSÖ](https://www.who.int/news-room/fact-sheets/detail/ambient-(outdoor)-air-quality-and-health) |
| Dünya, kayıp | 1970–2021 arasında 11.778 afet, 2 milyondan fazla ölüm, 4,3 trilyon dolar | [WMO, 2023](https://wmo.int/media/press-release/economic-costs-of-weather-related-disasters-soars-early-warnings-save-lives) |
| Türkiye | 2025'te 1.011 ekstrem hava olayı | [MGM 2025 İklim Raporu](https://www.mgm.gov.tr/FILES/iklim/yillikiklim/2025-iklim-raporu.pdf) |
| Manisa | Temmuzda ortalama en yüksek sıcaklık 35,1°C; bir günde en çok 163,5 mm yağış (23 Aralık 1986) | [MGM, 1930–2025](https://mgm.gov.tr/veridegerlendirme/il-ve-ilceler-istatistik.aspx?k=A&m=MANISA) |

Bu gruplar birbiriyle örtüşür, yüzdeler toplanmaz.

## Mevcut yollardan farkı

| | Hava durumu uygulaması | MGM MeteoUyarı | Aiolus |
|---|---|---|---|
| Ne verir? | Yağış, sıcaklık, rüzgâr | İlçe için renkli resmî uyarı | İlçe veya nokta için 0–100 puan ve nedeni |
| Kişiye göre değişir mi? | Hayır | Hayır | Yaş, sağlık ve konuta göre |
| Arazi ve yukarı havza | Göstermez | Ekranda ayrıca göstermez | Puana katar, "Neden?" bölümünde yazar |
| Ne yapmalı? | Genelde yok | Genel öneri | Tehlikeye ve kişiye göre liste |
| Resmî mi? | Hayır | **Evet** | Hayır; MGM'nin yerini tutmaz |

## Özellikler

![Türkiye haritası, canlı tahmin](gorseller/turkiye-canli.png)

- Türkçe ve İngilizce arayüz (üstteki **EN / TR** düğmesi).
- Telefon düzeni: alt menü, parmakla çekilen panel. İlk açılışta ilçe ve yaş sorulur; cevaplar yalnız tarayıcıda durur.
- Dünya verisi (7 MB) açılışı bekletmez: bilgisayarda açılıştan sonra arkada, telefonda yalnız istenince iner.
- Türkiye'nin 81 ili ve 973 ilçesi. Dünyanın geri kalanı için bölge düzeyinde görünüm.
- Haritada uzaktan ülke, ortadan il veya eyalet, yakından ilçe seçilir. Ülkenin puanı en riskli ilinin ya da bölgesinin puanıdır.
- Tek bir tehlike seçilince haritada ölçüsü yazar: uyarı veren yerlerde yağış, hamle, en düşük sıcaklık veya PM2.5; Sıcak haritasında her yerin sıcaklığı.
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

## Sistem mimarisi

```mermaid
flowchart LR
  OM[Open-Meteo ve CAMS<br>saatlik tahmin] --> C[collector.py<br>yer başına tek sorgu]
  C --> D[(data/*.json)]
  S[TÜİK nüfusu, MGM normalleri,<br>havza ve sınırlar] --> D
  D --> P[aiolus_server.py<br>yerel sunucu]
  M[MGM istasyonu] --> P
  P --> T[Tarayıcı: React ve Leaflet]
  T --> E[Risk motoru<br>puan cihazda hesaplanır]
  K[Yaş, sağlık, konut<br>tarayıcıdan çıkmaz] --> E
```

| Katman | Teknoloji | Neden bu? |
|---|---|---|
| Arayüz | React 19, Vite 8 | Aynı risk motorunu harita, kart ve doğrulama ekranı birlikte kullanır |
| Harita | Leaflet, canvas | Ücretsiz ve anahtarsız; ilçeler tek tek öğe yerine canvas'a çizilir |
| Sunucu ve toplayıcı | Python 3.10+, yalnız standart kütüphane | Kurulum gerekmez; kullanıcının Node.js yüklemesi de gerekmez |
| Veri | JSON dosyaları | Veri okunur ve toptan yenilenir; veritabanı yükü gereksiz |
| Puan | Açık formül, yapay zekâ modeli yok | Her puanın nedeni yazılabilir; özel donanım gerekmez |

**Verimlilik ve ölçek**

- Tahmin kişi başına değil, yer başına indirilir. 973 ilçe ve diğer Türkiye noktaları 1.008 hücrede, dünyanın 4.515 bölgesi 3.297 hücrede birleşir. Kullanıcı sayısı artınca tahmin sorgusu artmaz.
- Puan kullanıcının cihazında hesaplandığı için sunucu yalnız dosya verir. Bu bilgisayarda 50 eşzamanlı bağlantıyla Türkiye tahmini (2,8 MB) ortanca 114 ms'de indi, saniyede 325 istek karşılandı (20 Aralık 2026, aynı makinede ölçüm; internet gecikmesi yok).
- 50.000 kullanıcı **denenmedi**. O ölçekte aynı dosyalar sıkıştırılıp bir içerik dağıtım ağından (CDN) verilmelidir; uygulamanın mantığı değişmez.
- Veri ve harita için ödenen ücret 0 TL. Open-Meteo ticari kullanımda ücretli plan ister.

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
| Rüzgâr hamlesi (km/sa) | 50 | 70 | 90 | 130 | 50: DWD (Almanya); 70 / 90 / 130: AEMET (İspanya) sarı, turuncu ve kırmızı uyarı eşikleri |
| PM2.5, 24 saatlik ortalama (µg/m³) | 15 | 35 | 55 | 125 | DSÖ kılavuzu ve EPA sınıfları |

- **Sel:** Yerel yağış ile ilçeye su gönderen yukarı havzanın yağışından yüksek olanı alınır. Zeminin ıslaklığı ve betonlaşma, yağışın ne kadarının akışa geçeceğini belirler (SCS-CN yöntemi). Yağış ayrıca o yer için ne kadar olağan dışı olduğuna göre değerlendirilir.
- **Sıcak:** NOAA hissedilen sıcaklık formülü, mevsim normalinden sapma ve soğumayan geceler.
- **Don:** Puanın büyük bölümü ayın MGM normalinden sapmadan gelir. Ağrı'da −12°C ile Antalya'da −2°C aynı şey değildir.
- **İl puanı**, ilin en riskli ilçesinin puanıdır. Ekranda hangi ilçe olduğu ve kaç ilçede uyarı bulunduğu yazar; harita il il değil ilçe ilçe boyanır.
- **Bütün tehlikeler** görünümü: altı tehlikeden en yüksek puanlı olanı gösterir.

Nüfus ve kırılganlık puanı en çok %30 oynatır. İlk sürümde küçük nüfus tehlikeyi gizleyebiliyordu (Bozkurt 2021 seli "Çok Düşük" çıkıyordu); bu yapı onu engeller.

## Doğrulama

Uygulamadaki **Doğrulama** sekmesi, kaynağı belli 12 olayı haritadaki modelin aynısından geçirir. Hesap sizin bilgisayarınızda, birkaç saniyede yapılır.

Uyarı sayılan puan 40'tır. Sonuçlar 20 Aralık 2026 tarihlidir.

**Modelin hiç görmediği beş sel** (ayarlar dondurulduktan sonra eklendi):

| Sel | Uyarı çıkan etkilenen ilçe | Aynı bölgede, listede olmayan ilçelerden uyarı çıkanlar |
|---|---|---|
| Artvin, Temmuz 2021 | 3 / 3 | %29 |
| Kastamonu, Haziran 2022 | 2 / 2 | %40 |
| Bartın, Temmuz 2023 | 2 / 2 | %40 |
| Ereğli, Batman, Hani, Kasım 2023 | 1 / 3 | %67 |
| Antalya, Şubat 2024 | 3 / 3 | %25 |

Beş selin hepsinde en az bir etkilenen ilçeye, toplamda 13 ilçenin 11'ine uyarı çıkıyor. Bunun bir bedeli var: aynı gün, aynı bölgede zarar bildirilmemiş birçok ilçeye de uyarı gidiyor. Kasım 2023'te ilçeleri ayırt etme gücü yazı turadan farksız (%51).

**Model ayarlanırken bakılan 12 olay:**

- 12 olayın 8'inde etkilenen en az bir ilçeye uyarı çıkıyor. İlçe olarak 37 ilçenin 26'sı.
- Yalnız sellere bakılırsa 10 selin 6'sı. Kaçanlar: İğneada ve İstanbul 2023, Sürmene 2024, Fırtına Vadisi 2025, Foça 2025.
- Türkiye geneliyle karşılaştırılan beş olayda, etkilenen ilçe rastgele bir ilçeden %97,3 olasılıkla daha yüksek puan alıyor (yazı tura %50).
- Aynı gün etkilenenler listesinde olmayan ilçelere de uyarı çıkıyor: Bozkurt 2021'de ilçelerin %4,0'ı, Şanlıurfa 2023'te %3,6'sı, İstanbul 2026'da %14,1'i. Geniş alanlı lodosta bu oran %34, sıcak dalgasında %44.

İkinci grubun sonucu iyimser olabilir: modelin 25 km'lik yakın çevre payı bu 12 olaya bakılarak seçildi. Sıradan bir yılda (33 ilçe, 11.946 gün) ilçe başına uyarı çıkan gün sayısı: sel 3,5, don 1,2, rüzgâr 3,6; puan 60 ve üzeri için 0,6, 0,2 ve 0,5. Yıllık sayım canlı ekran gibi 24 saate, geçmiş olay sınavı 48 saate bakar (kayıt olaydan bir gün önce öğlen başlar). Bu günlerin kaçında gerçekten olay yaşandığı denetlenmedi.

Türkiye'de hamle 39 km/sa ve üzerindeyse beş modele birden sorulur ve tek modelin aşırı değeri modellerin ortancasıyla sınırlanır; ortalama rüzgâr da aynı modellerin ortancasıdır. Dünya bölgelerinde aynı karşılaştırma 62 km/sa'den (fırtına) başlar. Yukarıdaki yıllık rüzgâr sayısı ve geçmiş olay sınavı tek modelin arşiviyle yapıldı.

### Bilinen sınırlar

- Olay sayısı az. Oranlar kesin bir başarı yüzdesi değildir.
- Arşiv, o günlerin kısa vadeli tahmin çıktısıdır. Gerçekten 24 saat önce verilmiş tahmin biraz daha zayıf olabilir.
- Sıralama başarısının büyük bölümü hava tahmininden gelir. Tahmin modeli yağışı hiç görmediyse Aiolus da göremez (Sürmene 2024, Foça 2025).
- Kuvvetli rüzgâr dışında canlı puan tek bir tahmin karışımına dayanır. Özellikle yerel yağışta başka modeller farklı sonuç verebilir.
- Türkiye dışındaki bölge nüfuslarının çoğu tahminidir; ekranda öyle yazar ve toplamlara katılmaz.
- Rüzgâr basamakları İspanya'nın en yaygın hamle eşikleridir (rüzgârlı kıyılarda AEMET daha yüksek eşik kullanır). MGM'nin hamle için yayımlanmış bir eşik tablosunu bulamadık. İlk sürümler ortalama rüzgâr için tanımlı MGM sınıflarını hamleye uyguluyor, rüzgârı olduğundan ağır gösteriyordu; Aralık 2026'da değiştirildi.
- Havza yağışı bazı ilçelerde, tam o noktada tahmin bulunmadığı için en yakın tahmin noktasından (en çok 25 km) alınır.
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

## Yol haritası

1. Kurulumsuz web sayfası ve telefondan erişim
2. Kampüs denemesi: uyarının anlaşılıp anlaşılmadığını öğrencilerle ölçmek
3. MGM radar verisiyle ani yağışları yakalamak
4. Bir belediyeyle gerçek uyarı denemesi

## Süreç

| Zaman (2026) | Yapılan iş |
|---|---|
| 19 Aralık Cumartesi, yaklaşık 13.00 | Ekip başka bir bilgisayarda çalışmaya başladı (ekibin beyanı; ara adımlar commit edilmedi) |
| 19 Aralık 23.47 – 20 Aralık 00.08 | İlk sürüm depoya yüklendi |
| 20 Aralık 02.48 | v2.0: anahtarsız harita, canlı tahmin, yeni risk modeli |
| 20 Aralık 03.18 | v2.1: arayüz React ile yeniden yazıldı |
| 20 Aralık 08.07 | v2.2: telefon düzeni, İngilizce arayüz, hız |
| 20 Aralık 09.59 | v2.2.1: rüzgâr ve hava kirliliği düzeltmeleri |
| 20 Aralık 11.06 | v2.3: uzaklığa göre seçim, haritada ölçüler, yeni logo |

Sürüm saatleri [Releases](https://github.com/ItsAeschyli/Fenrir-Project/releases) sayfasındaki yayın saatleridir. Sürümlerin kodu `main` dalına sonradan, 20 Aralık'ta toplu olarak eklendi.

## Ekip

| Kişi | Rol |
|---|---|
| Kayra Altınoymak | _Programmer_ |
| Mehmet Kağan Soner | _Programmer_ |
| Onur Bilgen | _Data Collector, Tester, Debater_ |
| Muhammed Yusuf Şahin | _Designer, Data Collector_ |

Geliştirme sırasında yapay zekâ kodlama aracı (Claude Code) kullanıldı. Uygulamanın verdiği puanlarda yapay zekâ modeli yoktur.

## Dosyalar

| Dosya | İş |
|---|---|
| `react/src/engine/` | Risk motoru. Yalnız hesap yapar, ekranla bağı yoktur |
| `react/src/core/` | Yer kayıtları, puanlama, doğrulama, mesajlar, kullanıcı eylemleri |
| `react/src/state/` | Tek durum deposu |
| `react/src/map/`, `react/src/components/` | Harita (Leaflet) ve ekran bileşenleri |
| `react/public/harita/` | Ülke, il ve ilçe sınırları |
| `react/dist/` | Derlenmiş arayüz; sunucu bunu yayımlar |
| `aiolus_server.py` | Yerel sunucu, istasyon sorgusu, 15 dakikada bir güncelleme denetimi |
| `collector.py` | Tahmin toplayıcı |
| `araclar/` | Veri hazırlama: nüfus ve sınırlar, il sınırları, havza, iklim, ilçe merkezleri, olay arşivi |
| `data/` | Hazır veriler ve son tahmin |
| `test_aiolus.py` | Otomatik denetimler |
| `gorseller/` | Bu sayfadaki ekran görüntüleri |
