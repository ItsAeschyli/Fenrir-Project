# Aiolus

**Yaşadığın yerin önümüzdeki 24 saatteki hava riski, sana göre hesaplanmış bir puan ve ne yapman gerektiği.**

Hava durumu uygulamaları "40 mm yağacak" der. Aiolus o yağışın *bu ilçede*, *bu eğimde*, *bodrum katta oturan 75 yaşındaki biri* için ne anlama geldiğini söyler.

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
