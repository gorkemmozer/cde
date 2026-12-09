# ADR 0031 – Ahen Project Center: ürün adı, arayüz dili ve Tasarım Sistemi 2

- Durum: **Kabul edildi** (2026-12-08, dilim U1)
- Kaynak: _Ahen Project Center Design System 2_ (claude.ai tasarım sistemi; README, `tokens.json`,
  bileşen yönergeleri, Brand/Logos/Icons varlık grupları)
- Etkiler: CLAUDE.md arayüz kuralları, `apps/web` teması ve kabuğu, Keycloak giriş teması (U4)

## Bağlam

Arayüz Mantine varsayılanlarıyla, Türkçe metinlerle ve koyu bir üst barla büyüdü. Ürünün bir adı
ve kendine ait bir görünümü yoktu; kapsam Forma eşdeğeri olduğu için görünümün de bir satıcının
(ACC/Forma) düzenine benzeme riski vardı (koyu üst bar + modül değiştirici, altı çizili sekmeler,
sık kenarlıklı tablo, sağda tam boy çekmece). Tasarım Sistemi 2 bu benzerliği bilinçli olarak
kırmak için hazırlandı.

## Karar

1. **Ad.** Ürün **Ahen Project Center**; kısa adı **APC** yalnızca tarayıcı sekmesi
   (`Plans · BGK-24 — APC`), e-posta konusu (`[APC]`) ve konuşmada. Arayüzde ad **Wordmark** ile
   yazılır ("Ahen" 700 + "Project Center" 400 `ink-muted` + `brand-cyan` nokta), asla büyük harfle.
   Kod adı `cde` / `@cde/*` değişmez.
2. **Arayüz dili İngilizce** (İngiliz yazımı: _colour, authorised, cancelled_), cümle düzeni
   (sentence case) her yerde. Tarih gün/ay/yıl: `08/12/2026`, `08/12/2026 14:20`; son 24 saat göreli
   ("today 14:20"). Düğmeler fiille başlar; onaylar nesneyi adlandırır (_Delete 3 files?_); hata
   iletileri ne olduğunu ve ne yapılacağını söyler.
3. **Kullanıcı verisi Türkçe kalır.** Ad, klasör ve dosya adları Türkçe karakterleriyle; sıralama
   `sortByName`/`trCollator`, arama `searchKey` (değişmez). **Büyük harfe çevirme yok**
   (`text-transform: uppercase` Türkçede i → I yapar): Mantine teması Badge vb. için kapatır.
4. **Tema: Tasarım Sistemi 2.** Taş renkli zemin (`canvas`), sayfa içe çekilmiş beyaz "sheet"
   üzerinde (8 px boşluk, 14 px köşe); üst bar yok; tek kenar çubuğu (Wordmark, proje kartı,
   "Search or jump to" Ctrl K, gruplu modüller, kullanıcı; 248/64 px daraltılabilir). Renkler
   Ahen kurumsal lacivert/camgöbeği + kil vurgu; açık ve koyu tema. Token'lar `tokens.json`'dan CSS
   değişkenlerine (`apps/web/src/theme/tokens.css`), Mantine'e README'deki `apcTheme` ile.
5. **Yazı tipi IBM Plex Sans / IBM Plex Mono** (SIL OFL), **yerelde barındırılır**
   (`@fontsource/*` paketleri, Vite ile paketlenir). Tasarım sistemindeki Google Fonts bağlantısı
   kullanılmaz: ürün tamamen yerel sunucuda çalışır, dış servise bağımlılık eklenmez.
6. **Satıcıdan hiçbir şey kopyalanmaz** (README "Things never to copy"): Autodesk/Forma/ACC/BIM 360
   ya da başka satıcının adları, logoları, simgeleri, çizimleri, ekran görüntüleri, yardım metinleri,
   yazı tipleri (ör. Artifakt) ve renk şemaları; menü/diyalog metinleri genel sektör terimlerinin
   ötesinde; sayfa düzenleri birebir, karşılama akışları ve boş durum çizimleri. _Issues, RFIs,
   Submittals, Transmittals, Meetings, Forms, Markups_ genel terimlerdir, kullanılabilir.
   `docs/reference/` altındaki Forma yardım başlıkları yalnızca kapsam referansıdır; arayüz metni
   oradan alınmaz.
7. **Simgeler** APC'nin kendi çizgi simgeleri (20 × 20, 1.6 çizgi, `currentColor`); Brand grubundaki
   uygulama simgesi favicon ve manifest'tir. Ahen Maden logosu yalnızca beyaz zeminde (giriş kartı,
   rapor başlıkları, e-posta), arayüzde değil.

## Geçiş

Çeviri ve yeniden düzen dilim dilim yapılır; her dilim kendi sayfalarının metinlerini İngilizceye
çevirir ve ilgili birim/e2e testlerini günceller. Henüz çevrilmemiş sayfalar geçici olarak Türkçe
kalır.

| Dilim | İçerik                                                                                                                                                               |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U1    | Bu ADR; token'lar (açık/koyu), IBM Plex, Mantine teması; koyu üst bar yerine Sidebar + sheet kabuğu (proje kartı, Ctrl K araması, daraltma); favicon'lar ve manifest |
| U2a   | Ortak sayfa bileşenleri ve Files (PageHeader, DataList, FolderTree, Inspector, BulkBar)                                                                              |
| U2b   | Issues sayfası (FilterChips dahil)                                                                                                                                   |
| U2c   | RFI sayfası                                                                                                                                                          |
| U2d   | Proje yönetim sayfaları: People, proje ayarları (Issue/RFI ayarları, araç yetkileri, konumlar), yetki raporu, işlem kaydı                                            |
| U3a   | Görüntüleyici kabuğu (ViewerHeader, ViewerDock, Issue Inspector) ve görüntüleyici sayfalarının metinleri                                                             |
| U3b   | İşaretleme araçları, damgalar, BCF içe aktarma, IssueMarker                                                                                                          |
| U4    | Keycloak giriş teması (SignInPage; geliştirme ve üretim realm'i birlikte)                                                                                            |
| U5    | CommandPalette (Ctrl K: dosya, Issue, RFI, kişi)                                                                                                                     |
| U6    | API ve paylaşılan şema iletileri, bildirim cümleleri ve e-postalar, ana sayfa (proje listesi, yeni proje) İngilizce                                                  |

API hata iletileri (`HttpError`) arayüzde gösterildiği için arayüz metnidir. `notFound`/`forbidden`
gibi yardımcılar tüm modüllerde ortak olduğundan sayfa sayfa değil, ayrı bir dilimde (**U6 – API
iletileri**: API, paylaşılan şema doğrulama iletileri ve entegrasyon testleri) topluca çevrilir;
o zamana kadar sayfalar İngilizce, API iletileri Türkçe görünebilir (2026-12-08, U2a).
Paylaşılan etiketler (ör. Issue durumları, alan adları) modülün diliminde çevrilir; onları kullanan
henüz çevrilmemiş sayfalarda (proje ayarları U2d'ye kadar, görüntüleyiciler U3'e kadar) geçici
olarak karışık metin görünür (2026-12-08, U2b). E-posta bildirimleri ve raporlar (PDF/XLSX) da arayüz dilini izler;
çevirileri kendi dilimlerinde yapılır.

U5 (2026-12-09): komut paleti yeni bir arama uç noktası eklemez; dosyalar proje araması, Issue ve
RFI'lar mevcut liste uç noktalarıyla (görünürlük oralarda) gelir, eşleşme istemcide `searchKey`
ile. Tam sonuç her zaman arama sayfasındadır.

U6 (2026-12-09): ürünün kendiliğinden oluşturduğu veriler (yeni projenin kök klasörü "Project
Files", varsayılan Issue tipleri ve kök nedenler, RFI tipi "General", ZIP adı) arayüz metni
sayılır ve İngilizcedir; yönetici değiştirebilir. Var olan projelerdeki bu kayıtlar kullanıcı verisi
gibi korunur, geçişte yeniden adlandırılmaz. Kayıt bildirim cümlesi tek yerde
(`recordNotificationText`).

## Sonuçlar

- Yeni arayüz öğesi tasarım sisteminin bileşenine göre kurulur (Mantine üzerinde, `apc-` sınıfları
  ya da tema); renk ve ölçüler doğrudan değer değil token ile.
- e2e ve birim testleri İngilizce metinlerle arar; Türkçe veri (ör. kişi adları) değişmez.
- Tasarım sistemi `apps/web` dışında bir pakete dönüştürülmez; ihtiyaç olursa ayrı ADR.
- Bu bir tasarım önlemidir, hukuki görüş değildir: APC Ahen dışına sunulursa bir avukat incelemeli.
