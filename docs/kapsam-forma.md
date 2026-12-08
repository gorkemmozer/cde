# Kapsam: Autodesk Forma (ACC) eşdeğeri

Kullanıcı isteği (2026-11-30): Autodesk Forma'daki **Reviews, Files, RFIs, Meetings, Forms,
Issues, Transmittals** modüllerinin ve **yönetim (hub + proje admin)** özelliklerinin tamamı.
Bu dosya hedef kapsamı, bugünkü durumu ve fazlara dağılımı tutar. Özellik envanteri (Autodesk
yardım başlıkları): `docs/reference/forma-toc.md`.

Durum: ✅ var · 🟡 kısmen · ⏳ yok. Faz: hangi fazda yapılacağı (`docs/roadmap.md`).

> Not: "Forma Build Essentials" yardımında RFI, Meetings, Reviews, Transmittals yoktur; bunlar
> tam **Forma Build** (RFI, Meetings) ve **Forma Data Management** (Reviews, Transmittals)
> ürünlerindedir. Hedefimiz bu üçünün birleşimi.

---

## 1. Yönetim (Administration)

### 1.1 Hub (hesap) yönetimi – kurum geneli

| Özellik                                                                                        | Durum | Faz | Not                                                                     |
| ---------------------------------------------------------------------------------------------- | ----- | --- | ----------------------------------------------------------------------- |
| Projeleri oluşturma, listeleme, arşivleme                                                      | 🟡    | 1   | Oluşturma/arşiv var; hub admin proje listesi (tüm projeler, filtre) yok |
| Hesap üyeleri: davet, durum (aktif/beklemede/devre dışı), üye ayrıntısı, hub yöneticisi rolü   | ⏳    | 4   | Şimdi: Keycloak kullanıcısı + `project-creator` realm rolü              |
| Şirketler (firma, ticaret/branş, adres, üyeler)                                                | ⏳    | 2   | Issue/RFI'de "ball in court = şirket" için gerekli                      |
| Proje şablonları (klasör yapısı, üyeler, araç ayarları, form/issue tipleri) ve şablondan proje | ⏳    | 4   |                                                                         |
| Hub ayarları (ad, logo, varsayılanlar)                                                         | ⏳    | 4   |                                                                         |
| İki adımlı doğrulama                                                                           | ⏳    | 4   | Keycloak OTP ile                                                        |
| Araç görünürlüğü (hangi modüller açık)                                                         | ⏳    | 4   |                                                                         |
| Veri aktarımı (BIM 360/ACC'den taşıma)                                                         | ⏳    | 4   | Orijinal planda "ACC'den taşıma aracı"                                  |

### 1.2 Proje yönetimi

| Özellik                                                                      | Durum | Faz | Not                                                                                                                         |
| ---------------------------------------------------------------------------- | ----- | --- | --------------------------------------------------------------------------------------------------------------------------- |
| Proje ayarları: ad, numara, tür, adres, saat dilimi, başlangıç/bitiş, görsel | ✅    | 2   | 2.11b: kod, tür, adres, saat dilimi (işlem kaydı ve damgada), tarihler, görsel (ADR 0027)                                   |
| Üye yönetimi: ekle/çıkar, rol, şirket, **araç bazlı erişim seviyesi**        | ✅    | 2   | 1.7a yönetici/şirket/rol (ADR 0010); 2.2 araç yetkileri (ADR 0013, varsayılan yok)                                          |
| Roller (iş unvanı: Mimar, Şantiye Şefi…) ve rol bazlı varsayılan yetkiler    | 🟡    | 2   | 1.7a ✅: kurum rol listesi, role klasör yetkisi; Issue/RFI/Reviews atamalarında "rol" seçilebilir                           |
| Proje şirketleri                                                             | ⏳    | 2   |                                                                                                                             |
| İşlem kaydı (activity log) ekranı, filtre, dışa aktarım                      | ✅    | 2   | 2.11a: proje yöneticisi; kişi/kategori/tarih, sayfalama, CSV (ADR 0025)                                                     |
| Konumlar (locations): ağaç, içe/dışa aktarım, paftaya bağlama, QR            | ✅/⏳ | 2   | 2.11c (ADR 0028): ağaç, içe/dışa aktarım, Issue konumu ve süzgeç; paftaya bağlama ve QR sonra                               |
| E-posta bildirim ayarları (proje ve üye bazında)                             | ✅    | 2   | 2.2 zil + araç e-postası; 2.11b konu başına anında/günlük özet/kapalı, özet saati, proje geneli e-posta anahtarı (ADR 0027) |
| Proje şablonuna kaydetme                                                     | ⏳    | 4   |                                                                                                                             |

---

## 2. Files (Dosyalar)

| Özellik                                                                                                                                                                 | Durum | Faz | Not                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Klasörler, yükleme (büyük dosya, sürükle-bırak), sürümler, indirme                                                                                                      | ✅    | 1   | 1.2                                                                                                                                                                                                                                              |
| **Klasör yetki seviyeleri:** Yalnızca görüntüle / Görüntüle+İndir / Oluştur+Yükle / Düzenle / Yönet; üye, rol veya şirkete                                              | ✅    | 1   | 1.7a model, taşıma, görünmezlik (ADR 0010); 1.7b "Yetkiler" paneli                                                                                                                                                                               |
| Klasör yetki raporu                                                                                                                                                     | ✅    | 1   | 1.7b: klasör × üye etkin seviye, CSV                                                                                                                                                                                                             |
| Kopyala, taşı, yeniden adlandır, sil/geri yükle (çöp kutusu), klasör yükleme                                                                                            | ✅    | 1   | 1.7c (ADR 0011); klasör yükleme 1.7d                                                                                                                                                                                                             |
| Önceki sürümü güncel yap, sürüm geçmişi                                                                                                                                 | ✅    | 1   | 1.7c                                                                                                                                                                                                                                             |
| Dosya kilitleme                                                                                                                                                         | ✅    | 1   | 1.7c: kilitleyen veya Yönet açar                                                                                                                                                                                                                 |
| Dosya öznitelikleri (özel alanlar: liste/metin/tarih), sürüm/durum alanları                                                                                             | 🟡    | 2   | 2.10a: metin/tarih/liste, klasörde devralınan ayar, zorunlu ("Eksik"), toplu düzenleme ✅ (ADR 0020); sürüm/durum alanları ve öznitelikle arama sonra; Reviews'ta öznitelik güncelleme kullanır                                                  |
| Klasöre abone olma, dosya etkinlikleri, ayrıntılar paneli                                                                                                               | ✅    | 2   | 2.10a ayrıntılar paneli (U2a: ayrıntılar, sürümler, etkinlik tek inspector'da); 2.10b abonelik (bu klasör / alt klasörleriyle, birleştirilmiş bildirim + e-posta) ve etkinlikler (Düzenle+, süzgeç, CSV) (ADR 0021); e-postayla dışa aktarma yok |
| Arama/filtre (ad, öznitelik, silinmişler); kayıtlı aramalar                                                                                                             | 🟡    | 1–2 | 1.6: ad (Türkçe/aksansız), tür, yükleyen, tarih ✅; öznitelik (Faz 2), silinmişler (1.7b), kayıtlı aramalar sonra                                                                                                                                |
| Paylaşım: proje üyelerine, **bağlantı ile herkese** (süreli), başka projeye                                                                                             | ⏳    | 3   | Transmittals ile birlikte                                                                                                                                                                                                                        |
| Dışa aktarma (toplu indirme ZIP, PDF'leri işaretlemelerle)                                                                                                              | ✅    | 2   | 2.10c ZIP (ADR 0022); 2.10d PDF'e işaretleme ve Issue pinleri (yayımlanmış/taslak seçenekleri, ad biçimi) (ADR 0023); DWG/RVT 2B görünümleri 2.8 sonrası                                                                                         |
| Görüntüleyici: 3D (gezinme, kategoriler, seçim, kesit, ölçü ✅ 1.4), 2D PDF (sayfa, zoom, metin arama – **ölçü yok**), DWG (ölçü hedef), bakış noktaları, karşılaştırma | 🟡    | 1–2 | Kullanıcı kararı: ölçü yalnızca DWG ve 3B modellerde; 2.9: PDF karşılaştırma (üst üste/yan yana, hizalama) ✅, DWG ve 3B karşılaştırma sonra                                                                                                     |
| İşaretlemeler (markup), damgalar (stamps), işaretlemeden Issue                                                                                                          | ✅    | 2   | 2.5: PDF işaretleme (7 tür), yayımlama, yeni sürüme aktarma, liste/süzgeç, işaretlemeden Issue; 2.10e damgalar (şablon, yerleştirme, değişmez) (ADR 0024); DWG'de işaretleme 2.8 ile                                                             |
| Desteklenen türler: PDF, IFC, DWG, RVT, SKP, Office, görsel                                                                                                             | 🟡    | 1–3 |                                                                                                                                                                                                                                                  |
| Zararlı dosya taraması                                                                                                                                                  | ⏳    | 4   | ClamAV vb.                                                                                                                                                                                                                                       |

## 3. Reviews (İnceleme ve onay iş akışları)

Proje yöneticisinin tanımladığı **onay iş akışları** ile dosyaların incelenip onaylanması.

| Özellik                                                                                                    | Durum | Faz |
| ---------------------------------------------------------------------------------------------------------- | ----- | --- |
| İş akışı tanımı: hazır şablonlar (1–6 adım, grup onayı), taslak/yayında                                    | ⏳    | 3   |
| Adımlar: inceleme/onay adımı, adım başına atananlar (üye/rol/şirket), süre (gün), "herhangi biri / hepsi"  | ⏳    | 3   |
| Onay durum seçenekleri (ör. Onaylandı / Yorumlarla onaylandı / Revize et / Reddedildi; özelleştirilebilir) | ⏳    | 3   |
| Bitişte: onaylanan dosyaları klasöre kopyalama, dosya özniteliğini güncelleme, bildirim                    | ⏳    | 3   |
| İnceleme başlatma (dosya seç, akış seç), görüntüleyicide işaretleme ile inceleme                           | ⏳    | 3   |
| Önceki adıma / başlatana geri gönderme, adım atlama, iptal (void), arşivleme                               | ⏳    | 3   |
| Kapanan incelemeden transmittal oluşturma, rapor dışa aktarma, etkinlik kaydı                              | ⏳    | 3   |
| Dosyada inceleme durumu rozeti                                                                             | ⏳    | 3   |

## 4. Transmittals (Resmi gönderim)

| Özellik                                                                                         | Durum | Faz |
| ----------------------------------------------------------------------------------------------- | ----- | --- |
| Dosya sürümlerini proje üyelerine ve **üye olmayanlara** (e-posta + bağlantı) resmi gönderme    | ⏳    | 3   |
| Transmittal no (otomatik), başlık, mesaj, alıcılar, durum, dosya sayısı listesi                 | ⏳    | 3   |
| Alıcı ayarları: diğer alıcıları görme, üye alıcıların başka üye eklemesi; öznitelik görünürlüğü | ⏳    | 3   |
| Alıcı görüntüleme/indirme takibi, sonradan alıcı ekleme                                         | ⏳    | 3   |
| Ayarlar: üye olmayanlara gönderime izin, numaralandırma                                         | ⏳    | 3   |

## 5. RFIs

| Özellik                                                                                                                          | Durum | Faz     |
| -------------------------------------------------------------------------------------------------------------------------------- | ----- | ------- |
| Roller: Oluşturan, **RFI Yöneticisi**, Koordinatör, İnceleyenler (≤10), İzleyiciler; "ball in court"                             | 🟡    | 3       |
| Durumlar: Taslak → Açık (gönderim bekliyor / yöneticide / koordinatörde / incelemede / cevaplandı) → Kapalı; yeniden açma; iptal | 🟡    | 3       |
| **RFI tipleri** ve tip başına iş akışı (yönetici/koordinatör/inceleme yolu), özel alanlar                                        | 🟡    | 3       |
| Resmi cevap, inceleyen cevapları, yorumlar, ekler, referanslar (dosya/pafta pin)                                                 | 🟡    | 3       |
| Termin, maliyet/süre etkisi, öncelik, disiplin, konum                                                                            | 🟡    | 3       |
| Kapanınca dağıtım ve RFI raporunu (PDF) klasöre kaydetme; dışa aktarma; arama/filtre                                             | 🟡    | 3       |
| E-posta bildirimleri ve **e-postayla cevap**                                                                                     | ⏳    | 3       |
| Projeler arası paylaşım (Bridge)                                                                                                 | ⏳    | sonrası |

> 3.1a–b (2026-12-08): 🟡 satırlar API ve arayüzde hazır (ADR 0030; iki iş akışı, ball in
> court, resmi yanıt, alanlar; liste, oluşturma, ayrıntı paneli). 3.1c: tip ve ayar ekranları,
> ekler, dosya referansları. 3.1e: tip başına özel/zorunlu alanlar, XLSX/PDF raporlar (dışa
> aktarma; klasöre kaydetme yok). Pafta pini 3.1f'de, e-postayla yanıt 3.1d'de (canlıya alırken).

## 6. Meetings (Toplantılar)

| Özellik                                                                                 | Durum | Faz |
| --------------------------------------------------------------------------------------- | ----- | --- |
| Toplantı oluşturma (sıfırdan / yönetici şablonundan), seri toplantılar                  | ⏳    | 4   |
| Gündem: konular ve maddeler; madde durumu, açık maddelerin sonraki toplantıya taşınması | ⏳    | 4   |
| Davetliler, katılım takibi, video konferans bağlantısı (Teams/Zoom alanı)               | ⏳    | 4   |
| Kararlar, aksiyon maddeleri (sorumlu, termin)                                           | ⏳    | 4   |
| Tutanak (minutes) oluşturma, yayınlama, PDF, dağıtım; takip toplantısı oluşturma        | ⏳    | 4   |
| Referanslar: dosya, RFI, Issue vb.                                                      | ⏳    | 4   |

## 7. Forms (Formlar)

| Özellik                                                                                      | Durum | Faz |
| -------------------------------------------------------------------------------------------- | ----- | --- |
| Şablon oluşturucu: bölümler, soru türleri, tablo bölümleri ve hesaplamalar, bölüm atananları | ⏳    | 4   |
| Akıllı PDF'ten şablon (PDF form alanları)                                                    | ⏳    | 4   |
| Şablon yönetimi: kopyala, klasörle düzenle, arşivle                                          | ⏳    | 4   |
| Durumlar: Devam ediyor → İncelemede (şablonda inceleyen varsa) → Kapalı; Arşiv; yeniden açma | ⏳    | 4   |
| Doldurma/gönderme, imza, yorumlar, ekler, referanslar, hava durumu, takvim görünümü          | ⏳    | 4   |
| Formdan Issue; PDF dışa aktarma; QR koddan form (mobil)                                      | ⏳    | 4   |
| Yetkiler (şablon bazlı)                                                                      | ⏳    | 4   |

## 8. Issues (Sorunlar)

| Özellik                                                                                                                  | Durum | Faz |
| ------------------------------------------------------------------------------------------------------------------------ | ----- | --- |
| Kategori ve tipler (yönetici tanımlı), tip başına alanlar, özel alanlar, kök nedenler                                    | ✅    | 2   | 2.3: kategori/tip; 2.6a: kök nedenler (Türkçe varsayılan), özel alanlar (6 tür), tip başına zorunlu/gizli/özel alan                                                         |
| Durumlar (yönetici seçer): Taslak, Açık, Beklemede, Devam ediyor, Tamamlandı, İncelemede, Onaylanmadı, İhtilaflı, Kapalı | ✅    | 2   | 2.6a: yönetici etkinleştirir; Taslak/Açık/Kapalı her zaman etkin                                                                                                            |
| Atanan (üye/rol/şirket), izleyiciler, termin, konum, GPS, fotoğraflar, yorumlar, ekler, referanslar                      | 🟡    | 2   | 2.3: atanan, izleyici, termin, fotoğraf/ek, yorum; konum 2.11, referans 2.4                                                                                                 |
| Pafta/modelde pin, işaretlemeden Issue, diğer görünümlerde bağlı pinler                                                  | 🟡    | 2   | 2.4–2.5: PDF ve IFC pinleri, kayıtlı görünüm, sürüme taşıma, işaretlemeden Issue                                                                                            |
| Tip bazlı görünürlük ve yetkiler; Issue şablonları                                                                       | ✅    | 2   | 2.6b: yetki girdisi başına görünen tipler; şablonlar (etkin/pasif, çoğalt)                                                                                                  |
| Kayıtlı/hızlı filtreler, dışa aktarma (Excel/PDF rapor), içe aktarma, **BCF** içe/dışa                                   | 🟡    | 2   | 2.6c: süzgeçler, kayıtlı/hızlı süzgeçler, toplu işlemler, XLSX/PDF rapor; 2.7: BCF 2.1/3.0 dışa ve görüntüleyicide içe aktarma; Excel içe aktarma kullanıcı kararıyla sonra |
| Silme/geri yükleme, yayınlama/yayından kaldırma (taslak görünürlüğü)                                                     | ✅    | 2   | 2.3: taslak/yayımla; 2.6b: silme (neden), Silinenler, geri yükleme; toplu işlem 2.6c                                                                                        |

---

## Bu kapsamın mimariye etkisi (karar bekleyenler)

1. **Yetki modeli:** Bugün tek proje rolü + klasör yükseltmesi (ADR 0008). Forma'da
   (a) araç bazlı erişim (Files, Issues, RFIs… için ayrı seviye), (b) klasörde 5 seviye
   (görüntüle → yönet) ve kısıtlama, (c) yetkinin üye, **rol (iş unvanı)** veya **şirkete**
   verilebilmesi var. → **Karar verildi: ADR 0010; 1.7a'da uygulandı** (araç seviyeleri ilk araçla).
2. **Şirketler ve roller** birçok modülün önkoşulu (atama, ball in court, yetki) → Faz 2 başı.
3. **Ortak iş akışı/durum altyapısı:** Issues, RFIs, Reviews, Forms, Meetings hepsinde durum
   makinesi + atanan + yorum + ek + referans + etkinlik + bildirim var → `packages/shared`'de
   ortak "kayıt" yapı taşları (Faz 2'de Issues ile birlikte tasarlanır, diğerleri yeniden kullanır).
4. **Bildirim altyapısı** (uygulama içi + e-posta, üye tercihleri, e-postayla cevap) erken
   gerekir → Faz 2.
5. **Üye olmayanlarla paylaşım** (Transmittals, paylaşım bağlantısı): kimliksiz, süreli,
   imzalı bağlantılar → güvenlik gözden geçirmesi ile Faz 3.
6. Takvim: orijinal 34 hafta bu kapsam için yetmez; faz sonlarında yeniden tahmin edilir.
