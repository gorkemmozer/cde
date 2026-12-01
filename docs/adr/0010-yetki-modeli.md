# ADR 0010 – Yetki modeli: kim, hangi araçta, hangi klasörde, ne yapabilir

- Durum: **Kabul edildi** (2026-12-01, kullanıcı kararlarıyla – bkz. son bölüm)
- Tarih: 2026-12-01
- Yerine geçtiği: ADR 0008'in "Yetkilendirme" bölümü (veri modeli bölümü geçerli kalır)
- Kaynak: Autodesk Forma yardımı – Project Member Folder Permission Levels, Manage Project
  Members, Issue Permissions (`docs/reference/forma-toc.md`)

## Bağlam

Bugünkü model (ADR 0008): her üyenin projede tek rolü var (Yönetici / Düzenleyici /
Görüntüleyici) ve klasör yetkisi bu rolü yalnızca yükseltir. Hedef kapsam (`docs/kapsam-forma.md`)
Forma eşdeğeri istiyor; Forma'da:

1. Yetki **üyeye, role (iş unvanı) veya şirkete** verilebilir; kişinin yetkisi bunların en yükseğidir.
2. **Klasör yetki seviyeleri:** Yalnızca görüntüle, Görüntüle + İndir, Oluştur + Yayınla,
   Oluştur + Yükle, Düzenle, Yönet. Proje yöneticileri her klasörde Yönet'tir.
3. Her **araç** (Issues, RFIs, Forms…) kendi yetki seviyelerini tanımlar (ör. Issues: kendi
   şirketininkileri görme/oluşturma, hepsini görme, düzenleme ve atama, tam yetki).
4. Klasöre yetkisi olmayan kişi o klasörü görmez.

## Karar

### 1. Kavramlar

| Kavram                | Açıklama                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Proje yöneticisi**  | Projedeki her araçta ve her klasörde tam yetki; üye ve yetki yönetir. Üyelikte bir bayrak.                               |
| **Proje üyesi**       | Projeye eklenmiş kişi. Kendi başına hiçbir klasörü görmez; erişimi yetki girdilerinden gelir.                            |
| **Şirket**            | Kurum düzeyinde (hub) firma kaydı (ad, branş, adres). Üyenin projede **tek** şirketi olur.                               |
| **Rol**               | Kurum düzeyinde iş unvanı listesi (Mimar, Statik Mühendisi, Şantiye Şefi…). Üyenin projede **birden çok** rolü olabilir. |
| **Hedef (principal)** | Yetki girdisinin verildiği: `member` (kişi), `role`, `company` veya `all` (tüm proje üyeleri).                           |

Kişinin bir yerdeki **etkin yetkisi = kendisine, rollerinden birine, şirketine veya `all`'a
verilmiş girdilerin en yükseği.** Proje yöneticisi için her zaman en yüksek seviye.

### 2. Klasör yetki seviyeleri (Files)

| Seviye             | Kod        | İzin verdikleri (öncekilere ek olarak)                                                                     |
| ------------------ | ---------- | ---------------------------------------------------------------------------------------------------------- |
| Yok                | `none`     | Klasörü göremez (yalnızca erişebildiği alt klasöre giden yolda adını görür)                                |
| Yalnızca görüntüle | `view`     | Listeleme, tarayıcıda görüntüleme, sürüm geçmişi, arama — **indirme yok**                                  |
| Görüntüle + İndir  | `download` | Orijinal dosya ve sürümleri indirme                                                                        |
| Oluştur + Yükle    | `upload`   | Dosya/sürüm yükleme, alt klasör oluşturma; **kendi** yüklediklerini yeniden adlandırma/silme               |
| Düzenle            | `edit`     | Herkesin dosyalarını yeniden adlandırma, taşıma, silme/geri yükleme, kilitleme, önceki sürümü güncel yapma |
| Yönet              | `manage`   | Klasör yetkilerini verme/değiştirme, alt klasörleri yeniden adlandırma/silme, klasör öznitelikleri         |

- Forma'daki **Oluştur + Yayınla** seviyesi Sheets (pafta yayınlama) aracına aittir; Sheets kapsamda
  olmadığı için alınmadı.
- Seviyeler sıralıdır (`none < view < download < upload < edit < manage`); her işlem tek bir
  **en düşük seviye** ister (`packages/shared/src/permissions.ts` tablosu bu seviyelere geçer).

### 3. Kalıtım

- Bir klasöre verilen yetki **tüm alt klasörlere iner.**
- Alt klasörde aynı hedefe **daha yüksek** seviye verilebilir, **düşük verilemez** (Forma davranışı).
  Böylece "üst klasörde Görüntüle, `Statik/Çelik` alt klasöründe Düzenle" mümkündür; "her yerde
  Düzenle ama şu klasörde göremesin" için yetki üst klasörde değil ilgili alt klasörlerde verilir.
- Etkin seviye = kökten klasöre kadar zincirdeki tüm girdilerin (kişinin hedefleri için) en yükseği.
- Yetkisiz klasörler listelerde, aramada (dilim 1.6 notu) ve doğrudan bağlantıda görünmez (404).

### 4. Araç erişimi

- Her araç için üyenin **araç seviyesi** olur: en az `none` / `member` / `admin`; araç kendi
  ara seviyelerini kendi ADR'sinde tanımlar (ör. Issues dilimi: "kendi şirketi", "tümünü görme",
  "düzenle ve ata"). Hedefler aynıdır (kişi / rol / şirket / tümü).
- Files için araç seviyesi yalnızca aracın açık/kapalı olmasıdır; ayrıntı klasör yetkileridir.
- Bu ADR araç çerçevesini (tablo + `can(tool, level)`) kurar; araçlara özgü seviyeler o araçların
  dilimlerinde eklenir.

### 5. Varsayılanlar

- Proje açan kişi proje yöneticisidir.
- **Yeni üye yetki verilene kadar hiçbir klasörü görmez** (Forma davranışı, kullanıcı kararı).
  Yeni projede varsayılan klasör yetkisi yoktur; yönetici kişiye, role, şirkete veya "tüm üyeler"e
  açıkça verir. Üye eklerken aynı ekranda kök klasör için seviye seçmek kolaylık olarak sunulur.
- Yeni üye eklenirken yönetici şirketini ve rollerini seçer.

### 6. Veri modeli (özet)

```
Company(id, name, trade?, address?)                     -- kurum düzeyi
Role(id, name)                                          -- kurum düzeyi iş unvanları
ProjectMember(projectId, userId, isAdmin, companyId?)   -- `role` sütunu kalkar
ProjectMemberRole(projectId, userId, roleId)            -- çoklu rol
FolderPermission(folderId, principalType, principalId?, level)   -- principalId null ⇔ all
ToolPermission(projectId, tool, principalType, principalId?, level)
```

### 7. Mevcut verinin taşınması

| Bugün                                        | Yeni model                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------- |
| Üye rolü `admin`                             | `isAdmin = true`                                                                      |
| Üye rolü `editor`                            | kök klasörde kişiye `edit`                                                            |
| Üye rolü `viewer`                            | kök klasörde kişiye `download` (bugünkü erişim korunur; "tüm üyeler" varsayılanı yok) |
| `FolderGrant(role=viewer/editor/admin)`      | `FolderPermission(member, download/edit/manage)`                                      |
| Proje oluşturma realm rolü `project-creator` | aynen kalır (kurum yönetimi Faz 4)                                                    |

### 8. Uygulama

- `effectiveFolderLevel(subject, chain, permissions)` saf fonksiyon (`packages/shared`), tablo
  tabanlı birim testleri; API'de klasör zinciri + girdiler **tek sorguda** (özyinelemeli CTE veya
  proje klasörlerinin tamamı) okunur.
- `requireFolderAccess(…, action)` aynı imzayla kalır; içi yeni hesaplamaya geçer. Liste, arama ve
  "yol" yanıtları görünmeyen klasörleri süzer.
- Arayüz: klasör menüsünde **"Yetkiler"** paneli (hedef ekle: kişi/rol/şirket/tüm üyeler, seviye
  seç; üstten gelen yetki "devralındı" olarak gösterilir), **yetki raporu** (kim hangi klasörde ne
  seviyede), üyeler ekranında şirket ve roller.
- Testler: seviye × işlem matrisi, kalıtım ve "düşürülemez" kuralı, kişi/rol/şirket/tümü
  birleşimi, görünmezlik (liste/arama/doğrudan bağlantı = 404), mutasyon kontrolü.

### 9. Dilimlere bölünmesi (öneri)

- **1.7a** Şirketler, roller, üye ekranında şirket/rol; veri modeli + taşıma migration'ı;
  `effectiveFolderLevel` ve tüm mevcut uç noktaların yeni seviyelere geçmesi (davranış korunur).
- **1.7b** Klasör yetkileri paneli, yetki raporu.
- Uygulama notu (1.7a): görünmezlik (liste/arama/doğrudan bağlantı = 404, yolda kalan üst
  klasörün yalnızca adı) 1.7a'da yapıldı; "tüm üyeler" girdisi `principalId = 'all'` ile saklanır
  (tekillik kısıtı NULL'da çalışmadığı için); `ToolPermission` ilk araçla (Issues) eklenecek.
- **1.7c** Dosya işlemleri (yeniden adlandır, taşı, kopyala, sil/geri yükle, kilitle, sürümü güncel
  yap) yeni seviyelerle.

## Sonuçlar

- (+) Forma ile birebir kavramlar; dış firmalar şirket düzeyinde yönetilir; ileride Issues/RFI
  atamaları ("ball in court" = şirket/rol) aynı hedef modelini kullanır.
- (+) Kalıtım "yalnızca yükseltir" olduğu için hesap basit ve önbelleklenebilir.
- (−) "Düzenleyici/Görüntüleyici" proje rolleri kalkar; arayüz ve testler buna göre değişir.
- (−) Her istekte klasör zinciri + girdiler okunur; ölçek büyürse istek başına önbellek.

## Kullanıcı kararları (2026-12-01)

1. **Varsayılan görünürlük:** yeni üye hiçbir şey görmez; yönetici açıkça yetki verir (Forma gibi).
   Mevcut projelerde erişim kaybı olmaması için taşıma, bugünkü üyelere kök klasörde kişisel
   yetki yazar.
2. **Rol listesi:** kurum genelinde ortak liste; projede üyeye bu listeden rol atanır.
3. **Şirket:** üyenin projede tek şirketi olur.

## Ek – Dilim 1.8a güvenlik gözden geçirmesi (2026-12-01, kullanıcı kararlarıyla)

1. **"Yalnızca görüntüle" ve orijinal baytlar.** `GET /versions/:id/view-url` yalnızca tarayıcıda
   görüntülenen türde (bugün PDF, `isBrowserViewable`) adres verir; diğer türlerde **403
   `not_viewable`**. 3B modeller orijinalden değil türevden (Fragments) gösterilir.
   **Bilinen kısıt:** PDF'i tarayıcıda göstermek için baytlar tarayıcıya gider; `view` seviyesindeki
   kişi kısa ömürlü (5 dk) adresi kullanarak PDF'i kaydedebilir. Kesin çözüm sunucuda
   rasterleştirme/döşeme (ileri faz). Türev (Fragments) de geometri içerir; aynı kısıt geçerlidir.
2. **Dosya görünürlüğü.** Dosyaya bağlı her uç nokta (sürümler, indirme, görüntüleme, türev, dosya
   işlemleri) `requireDocumentAccess` kullanır: kişi dosyanın klasörünü yalnızca yolda görüyorsa
   (seviye `none`) **404**, dosyayı görüp seviyesi yetmiyorsa 403.
3. **Üye ekleme** yalnızca Keycloak'ta **doğrulanmış** e-postayla eşleşir (`users.email_verified`,
   token'daki `email_verified`); aynı e-postada birden çok doğrulanmış kullanıcı varsa 409. Realm'de
   `verifyEmail` açık (pilotta SMTP gerekir, dilim 1.8b).
4. Reddedilen erişim (403) API günlüğüne `access denied` olarak yazılır; audit tablosu yalnızca
   değişiklikleri ve görüntüleme/indirmeyi tutar.
