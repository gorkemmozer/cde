# Yol haritası ve proje günlüğü

Bu dosya projenin **tek durum kaynağıdır**: ne yapıldı, sırada ne var, hangi sorunla
karşılaşılıp nasıl çözüldü. Yeni bir oturum (veya bağlamı sıfırlanmış bir oturum) önce bu
dosyayı okur. Her dilim bittiğinde güncellenir.

- Orijinal plan: "Yerel CDE Projesi – Claude Code Yol Haritası" (PDF, 4 faz, ~8 ay)
- **Hedef kapsam (2026-11-30'da genişletildi):** Autodesk Forma'nın Files, Reviews,
  Transmittals, RFIs, Meetings, Forms, Issues ve hub/proje yönetimi özelliklerinin tamamı →
  `docs/kapsam-forma.md` (modül modül özellik, durum, faz). Özellik envanteri:
  `docs/reference/forma-toc.md`. **Her dilim planlanırken bu dosya ile karşılaştırılır.**
- Mimari kararlar: `docs/adr/` (0001–0008)
- Kurallar ve komutlar: `CLAUDE.md`
- Depo: https://github.com/gorkemmozer/cde (özel), ana dal `main`

---

## 1. Güncel durum

> Kapsam 2026-11-30'da Autodesk Forma eşdeğerine genişletildi: `docs/kapsam-forma.md`.

|                    |                                                                                                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Son güncelleme     | 2026-12-09                                                                                                                                                           |
| Faz                | **Faz 3** (RFI; Faz 2'de 2.1/2.8 bekliyor)                                                                                                                           |
| Tamamlanan         | Faz 0, Faz 1 (1.1a–1.8b), 2.2, 2.3a–b, 2.4a–b, 2.5a–b, 2.6a–c, 2.7, 2.9, 2.10a–e, 2.11a–c, 2.12a–b, 3.1a–c, 3.1e, U1, U2a–d, U3a–b, U4, U5, U6 (2.1 bekliyor)        |
| **Sıradaki dilim** | **3.1f** RFI pini, **3.1g** RFI kapanış dağıtımı, **3.2** Reviews (3.1d canlıya alırken). Açıklar: DWG kararı (ADR 0026) → 2.8, Revit BCF denemesi, 3B karşılaştırma |
| `main`             | CI yeşil; birim 309, entegrasyon 279, e2e 97 (+ prod yığınına karşı)                                                                                                 |

### Şu an çalışan özellikler

- Keycloak ile giriş/çıkış (PKCE), tüm sayfalar korumalı
- Proje oluşturma (yalnızca `project-creator` realm rolü), listeleme, arşivleme
- **Yetki modeli (ADR 0010):** proje yöneticisi (her klasörde Yönet) ve üyeler; üye eklerken şirket,
  roller ve kök klasör seviyesi; kurum düzeyi şirket ve rol listeleri (proje açabilen ekler);
  son yönetici korumalı. Klasör seviyeleri `none < view < download < upload < edit < manage`,
  kişi/rol/şirket/tüm üyeler hedefli, alt klasöre iner ve orada yalnızca yükselir
- Klasör ağacı: gezinme (breadcrumb), klasör oluşturma; yetkisiz klasör listede, aramada ve
  bağlantıda görünmez (404); "Yalnızca görüntüle" seviyesinde indirme yok
- **Klasör yetkileri paneli** ("Yetkiler", Yönet seviyesinde): kişi/rol/şirket/tüm üyeler için seviye
  verme, değiştirme, kaldırma; üstten gelen yetki "Devralındı: <klasör>" olarak görünür, altı
  seçilemez. **Yetki raporu** sekmesi (proje yöneticisi): klasör × üye etkin seviye tablosu, CSV
- **Dosya işlemleri** (satır menüsü "⋯"): yeniden adlandır, taşı, kopyala (klasör seçiciyle), kilitle /
  kilidi aç (🔒 simgesi), sil; her klasörde **Silinenler** çekmecesi ve geri yükleme; sürüm
  geçmişinde **Güncel yap** ("v1 sürümünden"). Klasörler için yeniden adlandır, taşı, sil, geri yükle
  (Yönet). Yetkiler ADR 0011 tablosuna göre (Oluştur + Yükle kendi dosyasını adlandırır/siler)
- **Dosya yükleme:** "Dosya yükle" / **"Klasör yükle"** düğmeleri ve sürükle-bırak (klasör de bırakılabilir, alt klasörler oluşur; aynı anda 3 dosya, gerisi "Sırada"); dosya başına ilerleme, iptal, parça
  başına 3 deneme; S3 presigned multipart (20 GB'a kadar, 2,1 GB denendi); aynı ad = yeni sürüm
  ("yeni sürüm" uyarısı); klasörde sürüm/boyut/yükleyen/dönüştürme durumu; sürüm geçmişi
  çekmecesi ve indirme (Türkçe ad). IFC için dönüştürme işi kuyruğa gider; worker işi alıyor
  ve dönüştürüyor (1.3)
- **Arama:** proje başlığındaki kutu ve "Arama" sekmesi; dosya/klasör adında Türkçe ve aksansız
  eşleşme ("celik" = "ÇELİK"), tür/yükleyen/tarih filtreleri, sonuçlarda klasör yolu ve "Görüntüle"
- **PDF görüntüleyici:** "Görüntüle" ile tarayıcıda; sayfa geçişi, tekerlekle imleçte zoom,
  sürükleyerek kaydırma, sığdır, döndür, tüm sayfalarda metin arama (döndürülmüş metinde de
  doğru vurgu); yalnızca görünen bölge çizilir. Görüntüleme ayrı audit kaydı (`version.view`)
- **3B görüntüleyici:** "Görüntüle" ile tarayıcıda IFC; kategori listesi ve görünürlük, tıklanan
  elemanın öznitelik ve özellik setleri, mesafe/alan/açı ölçüsü (snap, sahnede Türkçe etiket),
  kesit düzlemi, aykırı elemanları dışlayan sığdırma
- **IFC dönüştürme (worker):** IFC → Fragments, durum rozetleri (bekliyor/işleniyor/hazır/hata)
  canlı güncellenir; takılan işler yeniden kuyruklanır; hazır türev için indirme adresi (görüntüleyici 1.4'te)
- İşlem kaydı (audit log) her değişiklikte, indirmeler dahil
- **Pilot dağıtımı (1.8b):** üretim compose ve imajları, Let's Encrypt, kullanıcı açma, gecelik
  yedek ve geri yükleme (`docs/pilot-kurulum.md`)
- `/health`: DB, Redis, iki S3 bucket'ı
- **RFI (3.1a–b):** iki iş akışı (varsayılan, koordinatörlü), ball in court, inceleyen
  yanıtları ve kendiliğinden "cevaplandı", atlama, resmi yanıtla kapatma, yeniden açma ayarı,
  geçersiz sayma, tipler, görünürlük ayarları, bildirimler (ADR 0030); arayüzde RFI sekmesi
  (liste, arama, durum süzgeci, "top bende"), oluşturma/taslak, ayrıntı paneli (durum düğmeleri,
  yanıtlar, resmi yanıt, etkinlik, yorum), proje ayarlarında RFI yetki paneli

---

## 2. Yeni oturumda devam etmek için

### 2.1 Ortamı ayağa kaldırma

```bash
cd /home/user/cde
docker info >/dev/null 2>&1 || (dockerd > /tmp/dockerd.log 2>&1 &)   # bulut oturumunda daemon kapalı gelebilir
pnpm install                 # postinstall Prisma client'ı üretir
pnpm infra:up                # sağlıklı olana kadar bekler (~45 sn)
pnpm db:deploy
pnpm infra:smoke && pnpm test && pnpm test:int && pnpm e2e
```

### 2.2 Bu bulut ortamına özgü notlar

- **Docker daemon** konteyner yeniden başlayınca kapalı gelir; `dockerd &` ile başlatılır.
  Volume'lar kaybolmuş olabilir → `pnpm infra:up && pnpm db:deploy`.
- **İmajlar:** `quay.io` ağda engelli → Keycloak Docker Hub'dan (`keycloak/keycloak`).
  Docker Hub zaman zaman `429 Too Many Requests` verir → 20 sn bekleyip tekrar çek.
- **GitHub:** `gh` CLI'ın token'ı geçersiz. Bu deponun API'si `curl` ile çalışır (proxy kimlik
  ekler). CI sonucu:
  ```bash
  curl -s "https://api.github.com/repos/gorkemmozer/cde/actions/runs?head_sha=$(git rev-parse HEAD)"
  ```
  İş log'u: `.../actions/jobs/{job_id}/logs`. Push için `git -c push.negotiate=true push`.
  **Uzak dal silme proxy tarafından reddedilir** (eski dallar GitHub arayüzünden silinir).
- **Playwright:** önceden kurulu sürüm 1.63.0 (`/opt/pw-browsers`); `@playwright/test` aynı
  sürüme sabit. Tekrar `playwright install` yapılmaz.
- **GPU yok:** tarayıcı SwiftShader kullanır; FPS ölçümleri gerçek makineyi temsil etmez.
- Kullanıcının bilgisayarındaki dosyalara erişim yok; örnek dosyalar GitHub'a yüklenir (web
  arayüzü dosya başına 25 MB sınırlı).

### 2.3 Çalışma yöntemi (her dilim)

1. Dilim 1–3 saatlik olacak şekilde bölünür; büyükse ikiye ayrılır (ör. 1.1a / 1.1b).
2. Tasarım kararları kısaca kullanıcıya söylenir, onay alınır.
3. Dal: `feat/...`, `spike/...`. Kod + birim testleri + gerekiyorsa `*.int.test.ts` ve e2e.
4. **Doğrulama:** `pnpm format:check lint typecheck test test:int e2e`; kritik yetki
   kurallarında **mutasyon kontrolü** (kuralı bilerek boz → test kırılmalı → geri al).
   Yeni testler ilk seferde geçerse şüphelenilir.
5. Gerçek bileşenle doğrulama: gerçek Keycloak girişi, gerçek S3, ekran görüntüsü.
6. ADR (önemli karar varsa), `CLAUDE.md` (yeni kural), **bu dosya** güncellenir.
7. Push → CI yeşil → `main`'e fast-forward birleştirme (kullanıcı PR istemedi) → kullanıcıya
   özet → bir sonraki dilim için onay.

---

## 3. Fazlar

Durum işaretleri: ✅ bitti · 🔄 sürüyor · ⏳ bekliyor

### Faz 0 – Hazırlık ve iskelet ✅

**Bitti tanımı:** Temiz makinede `docker compose up -d && pnpm dev` sonrası giriş yapılabiliyor,
CI yeşil. → Sağlandı (CI her push'ta sıfırdan doğruluyor).

| Dilim  | İçerik                                                                                   | Sonuç / not                   |
| ------ | ---------------------------------------------------------------------------------------- | ----------------------------- |
| 0.1 ✅ | pnpm + Turborepo, web/api/worker/shared, TS strict, ESLint, Prettier, Vitest, CLAUDE.md  | TS 6.0'a sabit (ADR 0002)     |
| 0.2 ✅ | docker-compose: PostgreSQL 16, Redis 7, **SeaweedFS** (MinIO yerine), Keycloak 26, Caddy | ADR 0003, 0004; `infra:smoke` |
| 0.3 ✅ | Prisma 7, Keycloak JWT doğrulama (varsayılan korumalı), `/health`, `/me`                 | ADR 0005                      |
| 0.4 ✅ | oidc-client-ts girişi, korumalı rotalar, Playwright e2e                                  |                               |
| 0.5 ✅ | GitHub Actions: `checks` + `integration` (compose, migration, `db:check`, int, e2e)      | ~35 sn + ~2 dk                |

### Faz 1 – Files + PDF/IFC görüntüleme ve ölçü 🔄

**Hedef:** Ekip gerçek bir projede PDF ve IFC yükleyip revizyonlarıyla yönetir, tarayıcıda
açıp ölçü alır. Faz sonunda ilk pilot.

**Bitti tanımı:** 200 MB IFC 5 dk içinde görüntülenebilir; IFC'de ölçü alınabilir; PDF'ler
tarayıcıda açılır (ölçü gerekmez); Görüntüleyici rolü dosya yükleyemez.

> **Karar (2026-11-30, kullanıcı):** PDF'te ölçü alma zorunluluğu yok. Ölçü yalnızca **DWG ve 3B
> modellerde** (IFC, RVT, SKP) gerekir. PDF kalibrasyonu ve vektör snap kapsamdan çıktı; spike
> bulguları (ADR 0007) DWG ölçüsünde yeniden kullanılabilir.

#### Spike'lar ✅

- **That Open Engine** → ADR 0006. 3.6.x sabit. 15 MB Tekla IFC: dönüştürme 28 sn / 0,5 GB,
  tarayıcıda 1,6 sn; seçim, özellikler, snap, ölçü, kesit çalışıyor; geometri mm doğru.
- **PDF vektör snap** → ADR 0007. pdf.js 6.5 + Flatbush, tarayıcıda ~1 sn. Pafta sistematik
  %1 küçük; tek ölçüyle kalibrasyon sonrası 461/461 ölçü ±%0,5. (PDF ölçüsü sonradan kapsam
  dışı bırakıldı; bulgular DWG ölçüsü için referans.)

#### Kod dilimleri

| Dilim | Durum | İçerik                                                                                                                                                                                                          |
| ----- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1a  | ✅    | Veri modeli (8 tablo), `can`/`effectiveFolderRole`, proje/üye/klasör API'leri, audit (ADR 0008)                                                                                                                 |
| 1.1b  | ✅    | Web: proje listesi/oluşturma, klasör gezgini, üyeler, proje arşivleme; Türkçe sıralama                                                                                                                          |
| 1.2a  | ✅    | Yükleme/sürümleme/indirme API'si, S3 multipart, kuyruk, `uploads` tablosu (ADR 0009)                                                                                                                            |
| 1.2b  | ✅    | Web: sürükle-bırak yükleme, ilerleme, iptal, sürüm geçmişi, indirme + e2e                                                                                                                                       |
| 1.3   | ✅    | IFC worker: Fragments dönüştürme, türev durumu, tarama, türev URL'si; Prisma `packages/db`'ye taşındı                                                                                                           |
| 1.4   | ✅    | `packages/viewer3d` + görüntüleyici sayfası (ADR 0006 ek)                                                                                                                                                       |
| 1.5   | ✅    | `packages/viewer2d`: PDF görüntüleme (ölçü yok), `view-url` uç noktası                                                                                                                                          |
| 1.6   | ✅    | Arama: ad (Türkçe/aksansız), tür, yükleyen, tarih; klasör yolları                                                                                                                                               |
| 1.7a  | ✅    | Yetki modeli (ADR 0010): şirketler, kurum rolleri, üye şirket/rol, klasör seviyeleri (`none…manage`), taşıma migration'ı, mevcut uç noktaların yeni seviyelere geçmesi, görünmezlik                             |
| 1.7b  | ✅    | Klasör yetkileri paneli (kişi/rol/şirket/tüm üyeler; "devralındı" gösterimi), yetki raporu (CSV), yetki API'si                                                                                                  |
| 1.7c  | ✅    | Dosya işlemleri (ADR 0011): yeniden adlandır, taşı, kopyala, sil/geri yükle (Silinenler), önceki sürümü güncel yap, kilitleme; klasör adlandır/taşı/sil/geri yükle                                              |
| 1.7d  | ✅    | Klasör yükleme: "Klasör yükle" ve klasör sürükle-bırak; ağaç tek istekte (`POST /folders/:id/tree`), dosya kuyruğu (aynı anda 3)                                                                                |
| 1.8a  | ✅    | Faz sonu güvenlik/yetki gözden geçirmesi (bağımsız denetim, 16 bulgu) ve düzeltmeleri: bulgu 1–6, 8–14                                                                                                          |
| 1.8b  | ✅    | Pilot altyapısı (ADR 0012): üretim imajları ve compose, yalnızca 80/443, Let's Encrypt, Keycloak üretim modu + SMTP, hız sınırı, güvenlik başlıkları, yedek/geri yükleme, CI `production` işi, kurulum kılavuzu |

**1.2a ✅ (API) – yapılanlar:** ADR 0009'daki akış; 16 MiB'den başlayan dinamik parça
boyutu, URL'ler 100'lük partilerle; sürüm numarası tamamlanırken (eşzamanlı yarışta tekrar
deneme); tamamlarken yetki ve boyut kontrolü; yalnızca yükleyen kişi devam edebilir; Türkçe
adlı indirme; indirme audit'i; `S3_PUBLIC_ENDPOINT`. Kuyruk şeması `packages/shared/src/queues.ts`.
Testler: 13 entegrasyon testi (gerçek IFC, 17 MiB çok parçalı, sha256 ile indirme, boyut
uyuşmazlığı, iptal, başkasının yüklemesi, eşzamanlı sürüm, yükleme sırasında yetkinin
kaldırılması); 3 mutasyon kontrolü (boyut, yarış, yetki) yakalandı. Tek seferlik 2,1 GiB yük
testi (commit edilmedi): 10,4 sn, 206 MiB/sn.

**1.2b ✅ (Web) – yapılanlar:** aşağıdaki plan uygulandı. Yükleme çekirdeği
(`apps/web/src/upload/uploader.ts`) React'ten bağımsız, dış bağlantıları (`UploaderPorts`)
sahtelerle birim testinde (parçalama, URL partileri, yeniden deneme, iptal). E2E 7 test:
gerçek IFC+PDF, yeni sürüm, eski sürümü indirme (boyut), sürükle-bırak (DataTransfer),
Türkçe adla indirme, iptal (S3 istekleri geciktirilerek), viewer yükleyemez ama indirir.
Bilinen iyileştirme: yükleme paneli klasör değişince de görünür kalır (yüklemeler doğru
klasöre gider); ileride proje düzeyinde yükleme listesi.

**1.2b (Web) – plan:**

- Klasör listesinde dokümanlar: ad, son sürüm (v3), boyut (tr biçim), yükleyen, tarih,
  dönüştürme durumu rozeti (bekliyor / işleniyor / hazır / hata; türev yoksa boş).
- "Dosya yükle" düğmesi ve sürükle-bırak alanı (`can(role, 'document.upload')`).
- Yükleme yöneticisi: dosya başına ilerleme çubuğu (XHR `upload.onprogress`, fetch'te yok),
  parçalar 4 paralel, parça başına 3 deneme, iptal (DELETE), aynı ad uyarısı
  ("yeni sürüm olarak yüklenecek" – `existingDocumentId`). Sekme kapanırsa yarım kalır.
- Doküman satırına tıklayınca sürüm geçmişi (çekmece): sürümler, yükleyen, tarih, boyut, indir.
- E2E: editor gerçek küçük IFC ve PDF yükler, aynı IFC'yi tekrar yükler → v2, geçmişte 2
  sürüm, indirme (Playwright `download` olayı, ad doğru), viewer'da yükleme düğmesi yok.

**1.3 IFC worker:** `IfcImporter` → `.frag` → `cde-derivatives/derivatives/{versionId}/model.frag`
(üzerine yaz, ADR 0006), durum `processing → ready/failed`, deneme sayısı; eşzamanlılık 1,
bellek sınırı; `BULGARYBAR` ile int testi; küçük resim (thumbnail).

**1.4 viewer3d:** gezinme, model ağacı, seçim + özellik paneli, kesit, çoklu model, ölçü
(mesafe/alan/açı, köşe/kenar snap), `showLogo=false`, aykırı elemanları dışlayan sığdırma,
ölçü etiketi görünürlüğü. Fragments worker dosyası web build'ine kopyalanır.

**1.5 viewer2d (sadeleşti – ölçü yok):** pdf.js 6.5 ile PDF görüntüleme: sayfa gezinme ve küçük
resimler, zoom/kaydırma (fare tekerleği, sürükleme), ekrana sığdır, yakın zoom'da görünen bölgeyi
(tile) çizme, `/Rotate` ve elle döndürme, metin arama (vurgulama), çok sayfalı paftalar.
`packages/viewer2d` ileride DWG vektör görüntülemenin (Faz 2) de temeli olacak şekilde
tasarlanır (ölçü/snap orada eklenecek).

**1.7a ✅ yetki modeli – yapılanlar:** `packages/shared/src/permissions.ts` yeniden yazıldı:
`FOLDER_LEVELS`, işlem → en düşük seviye tablosu (`canFolder`), `canProject` (üye / yönetici),
`folderLevels(folders, entries, subject)` (kalıtım, yalnızca yükseltme, yönetici = `manage`).
Tablolar: `companies`, `roles` (kurum düzeyi, `nameSearch` tekil), `project_members.is_admin` +
`company_id`, `project_member_roles`, `folder_permissions` (`principal_id` metin; `all` için
`'all'`). `folder_grants` ve `ProjectRole` enum'u kalktı; taşıma migration'ı veriyi ADR 0010 §7'ye
göre aktarır. API: `requireFolderAccess` projenin klasörlerini ve özneye uyan girdileri iki
sorguda okur; "gezilebilir" klasör (seviyesi yok ama altında erişilebilir klasör var) adını
gösterir, içeriğini göstermez; diğer yetkisiz klasörler 404. Arama okunabilir klasörlere süzülür;
indirme `download` ister. Yeni uç noktalar: `GET/POST /companies`, `GET/POST /roles`; üye
uç noktaları `{isAdmin, companyId, roleIds, rootLevel}` alır. Web: üyeler ekranında şirket,
roller, yönetici anahtarı (iyimser), kök klasör seviyesi, şirket/rol ekleme; düğmeler `myLevel`
ve `isAdmin`'e göre; yetkisiz kökte bilgilendirme. Bilerek ertelenenler: `ToolPermission`
(ilk araçla, Faz 2 Issues), klasör yetkileri paneli (1.7b), kendi dosyasını düzenleme (1.7c).

**1.7b ✅ yetki paneli ve raporu – yapılanlar:** `GET/PUT /folders/:id/permissions`,
`DELETE /folders/:id/permissions/:principalType/:principalId` (klasörde `manage`), `GET
/projects/:id/permission-report` (proje yöneticisi). Saf hesaplar `apps/api/src/permissions/panel.ts`
(`panelRows`: hedef başına kendi/devralınan/etkin seviye ve kaynak klasör; `inheritedLevel`;
`permissionMatrix`: ağaç sırası × üye). Devralınandan düşük seviye 400 `below_inherited`; hedef
projede/kurumda yoksa 400 `invalid_principal`; yalnızca bu klasörün girdisi silinir. Web:
klasör başlığında "Yetkiler" çekmecesi (`FolderPermissionsDrawer`), "Yetki raporu" sekmesi
(`PermissionReportPage`, CSV: BOM + `;`). Kapsam dışı kalanlar: rol/şirket silme ve kurum yönetimi
(Faz 4), araç yetkileri (ilk araçla).

**1.7c ✅ dosya işlemleri – yapılanlar (ADR 0011):** kural `decideDocumentAction`
(`packages/shared/src/document-actions.ts`: seviye + sahiplik + kilit → `ok/forbidden/locked`),
API'de `assertDocumentAction` (403/423, `apps/api/src/files/guard.ts`). Uç noktalar
(`apps/api/src/routes/file-operations.ts`): `PATCH /documents/:id`, `POST …/move`, `…/copy`,
`DELETE /documents/:id`, `POST …/restore`, `PUT …/lock`, `POST /versions/:id/make-current`,
`PATCH/DELETE /folders/:id`, `POST /folders/:id/move`, `…/restore`, `GET /folders/:id/trash`.
Silme yumuşak; silinen klasörün altı `projectFolderLevels().hidden` ile görünmez (liste, arama,
bağlantı). Kopya ve "güncel yap" S3 nesnesini paylaşır (`versions.storage_key` tekil değil),
hazır türevler aynı anahtarla taşınır, diğerleri kuyruklanır. Aynı adla yükleme silinmiş dosyayı
geri getirir; kilitli dosyaya yükleme başlarken 423. Web: `FileActions.tsx` (menüler, ad
penceresi, klasör seçici, Silinenler), `VersionsDrawer` "Güncel yap". Klasör yükleme 1.7d'ye
ayrıldı; kalıcı silme ve çoklu seçim sonra.

**1.7d ✅ klasör yükleme – yapılanlar:** `POST /folders/:id/tree` (hedefte `upload`): yolların tüm
ön ekleri sığdan derine tek transaction'da bulunur/oluşturulur, silinmiş aynı adlı klasör 409 ve
hiçbir şey oluşmaz, eşzamanlı istekte P2002 → baştan dene (mutasyon testi 3/3 yakalıyor). Web:
`upload/folder-files.ts` (`fromInputFiles` – `webkitRelativePath`, `fromEntries` – sürüklenen
klasör ağacı, `planFolderUpload` – `.DS_Store`/`Thumbs.db`/`desktop.ini` ve geçersiz adlar
atlanır), `upload/queue.ts` (`createTaskQueue`, aynı anda 3 dosya), panelde "Sırada" ve
"n / toplam". Bilinen sınır: boş klasörler yüklenmez (tarayıcı yalnızca dosyaları verir).

**1.8a ✅ – güvenlik gözden geçirmesi:** kod bağımsız denetçi gözüyle okundu; 16 bulgu önem
sırasıyla raporlandı, kullanıcı kararlarıyla düzeltildi (ADR 0010 ek, ADR 0011 güncellendi):

| #   | Bulgu                                                                    | Düzeltme                                                                                         |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| 1   | "Yalnızca görüntüle" `view-url` ile her türün orijinalini alabiliyordu   | `view-url` yalnızca PDF (`isBrowserViewable`), diğerleri 403 `not_viewable`; PDF kısıtı ADR'de   |
| 2   | İstemcinin `Content-Type`'ı S3'te saklanıp satır içi sunuluyordu (XSS)   | `contentTypeFor` güvenli liste; presigned GET türü ve `inline`/`attachment`'ı sabitler           |
| 3   | Üye ekleme doğrulanmamış e-postaya güveniyordu                           | `users.email_verified` (migration), yalnızca doğrulanmış; çoklu eşleşme 409; realm `verifyEmail` |
| 4   | Sürüm uç noktaları yolda kalan klasörde 403 (varlık sızıntısı)           | `requireDocumentAccess`: 404, görünen dosyada yetersiz seviye 403                                |
| 5   | `upload` seviyesi başkasının silinmiş dosyasını yükleme/kopyayla getirir | `assertCanAddVersion`: yalnızca geri yükleyebilen (Düzenle+ veya sahibi), diğerleri 409          |
| 6   | Audit boşlukları                                                         | 3B görüntüleme `version.view`, `upload.start/abort/reject/expire`; 403'ler günlüğe               |
| 8   | Presigned GET 1 saat                                                     | 5 dk (parça adresleri 1 saat); web önbelleği 2 dk                                                |
| 9   | Parça adresi yetkiyi yeniden denetlemiyordu; yarım yüklemeler kalıyordu  | parça isteğinde klasör yetkisi; worker `sweepStaleUploads` (24 saat)                             |
| 10  | Kilit/silinme denetimi transaction dışında                               | `lockDocumentRow` (`FOR UPDATE`) + `recheck`                                                     |
| 11  | Klasör adında kontrol karakteri, `.`/`..`                                | `folderNameSchema` dosya adıyla aynı                                                             |
| 12  | Yetki raporu CSV'sinde formül enjeksiyonu                                | `neutralizeFormula` (`report-csv.ts`)                                                            |
| 13  | Klasör ağacı tek istekte 60.000 klasör                                   | `treePrefixes` ile toplam ≤ 2000 (şemada)                                                        |
| 14  | Kilit yanıt kodları tutarsız                                             | kendi kilidi idempotent 200; kilitsizin kilidini açmak 409 `not_locked`                          |

Açık bırakılanlar: 7 → 1.8b; 15 (çıkarılan üyenin kilitleri ve süren yüklemeleri kalıyor — yükleme
24 saatte temizleniyor, kilidi Yönet açar) ve 16 (yetkisiz üye de üye listesini e-postalarıyla görür;
tüm kullanıcılar şirket/rol listesini görür) tasarım kararı olarak risk tablosunda.

**1.8b ✅ – pilot altyapısı** (ADR 0012, kılavuz `docs/pilot-kurulum.md`). Kullanıcı kararları:
internete açık + Let's Encrypt, şirket SMTP'si, asgari yedek şimdi, CI'da ayrı iş.

- `Dockerfile` hedefleri `api`/`worker`/`migrate`/`web`; `docker-compose.prod.yml` (yalnızca Caddy
  80/443 yayımlar; Redis parolalı; Keycloak'a ayrı DB kullanıcısı; Keycloak `start`)
- Üç ad: `cde.` / `auth.` / `dosya.`; Caddy güvenlik başlıkları + CSP; dosya adında `sandbox`;
  Keycloak `/admin` yalnızca `ADMIN_ALLOW_CIDRS`; web yapılandırması çalışma anında `/config.js`
- API: üretim yapılandırma denetimi, `OIDC_JWKS_URL`, `TRUST_PROXY`, hız sınırı (auth `preParsing`)
- Betikler: `prod-init.sh` (sırlar), `kc-user.sh` (kullanıcı; politika hatasında geri alır),
  `backup.sh`/`restore.sh`, `prod-test-up.sh` + `prod-smoke.mjs` (10 kontrol)
- Doğrulama: prod yığınına karşı e2e 41 geçti / 2 atlandı (geliştirme kancası); yedek → tüm
  volume'lar silindi → geri yükleme: sayılar ve 22 S3 nesnesi bayt bayt aynı, e2e yine 41/41;
  Keycloak SMTP ile Türkçe e-posta Mailpit'e ulaştı; duman testi ve API kuralları bozularak denendi
- Kalan (kullanıcıda): sunucu, DNS kayıtları, SMTP bilgileri, kılavuzdaki kontrol listesi

**Spike takipleri:**

- [ ] 100 MB+ gerçek IFC ile dönüştürme süresi/bellek (hedef 200 MB < 5 dk) – büyük dosya
      GitHub web arayüzüyle yüklenemez; aktarım yolu kullanıcıyla konuşulacak
- [ ] Gerçek GPU'da FPS (`spikes/thatopen`, kullanıcının makinesinde)
- [x] ~~Farklı kaynaklı PDF'ler ile ADR 0007 testleri~~ → gereksiz (PDF'te ölçü yok)
- [ ] AUM-Steel modelinde ana yapıdan uzak elemanlar – Tekla'da kalmış nesneler mi?
      (kullanıcıya soruldu)

### Faz 2 – DWG, Issues, markup 🔄

**Hedef:** DWG açılıp ölçülebiliyor; PDF/IFC/DWG üzerinde işaretleme, konuma bağlı Issue; BCF.
**Bitti tanımı:** Örnek DWG'lerin en az %90'ı AutoCAD görünümüyle uyumlu; bir Issue BCF ile
Revit'e aktarılıp geri alınabiliyor.

**Plan kararları (2026-12-01, kullanıcı onayı):** DWG spike'ı en başta (en büyük teknik risk ve olası
satın alma kararı). **SKP ertelendi:** SketchUp C SDK yalnızca Windows/macOS, şu an indirilemiyor ve
geliştirici sözleşmesi istiyor; SketchUp kullanıcıları modeli IFC olarak yükler. ODA File Converter'ın
Linux sürümü olduğu için DWG için ayrı Windows makinesi gerekmiyor (lisans: ODA Community User
Agreement – kurum içi dönüştürme serbest görünüyor, ticari ürüne gömme yasak; hukuki teyit önerildi).

| Dilim | Durum                        | İçerik                                                                                                                                                                                                                                                   |
| ----- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.1   | 🟡 2. tur ✅, karar bekliyor | DWG spike: 2. turda AutoCAD PDF referansıyla F1 0,91 (±1 mm), pafta ~1 dk (`spikes/dwg/README.md`); ADR 0026 önerildi (LibreDWG + ezdxf → vektör PDF türevi; LibreDWG F1'i ODA ile aynı), kullanıcı denemesi bekleniyor                                  |
| 2.2   | ✅                           | Ortak kayıt altyapısı (ADR 0013): araç yetkileri (varsayılan yok) ve ayar ekranı, `records`/katılımcı/etkinlik, numara verme, görünürlük kuralları, bildirimler (zil + e-posta, Mailpit)                                                                 |
| 2.3a  | ✅                           | Issues çekirdeği – veri ve API: kategori/tip (Türkçe varsayılanlar, yönetici ayarı), durum kuralları, öncelik, atanan/izleyici (kendi şirketi kuralı), termin, yorum, ekler (yükleme akışıyla), etkinlik, liste süzgeçleri, bildirimler                  |
| 2.3b  | ✅                           | Issues arayüzü: "Issues" sekmesi (araç yetkisi olana), liste/süzgeç/arama, "Yeni Issue" (taslak/oluştur), ayrıntı paneli (durum, yayımla, düzenle, ekler ve görsel önizleme, yorum, etkinlik), Ayarlar'da kategori/tip; zil ve e-posta Issue'yu açar     |
| 2.4a  | ✅                           | PDF pinleri: Issue yerleşimi (sürüm, sayfa, sayfa oranı), görüntüleyicide pinler/"Issue ekle"/dosyanın Issue listesi, "Paftada göster", eski sürümde soluk pin + "Bu sürüme taşı", konumu değiştir/kaldır                                                |
| 2.4b  | ✅                           | IFC modelinde pinler: tıklanan nokta, kamera, IFC eleman kimliği; "Modelde göster"                                                                                                                                                                       |
| 2.5a  | ✅                           | 2B işaretleme (PDF, ADR 0014): kalem/çizgi/ok/dikdörtgen/elips/bulut/metin, seç/taşı/boyutlandır, stil, yayımla (önce yalnız oluşturan), yeni sürüme aktarma                                                                                             |
| 2.5b  | ✅                           | İşaretleme listesi ve süzgeç (yayımlanmış/benim, kişi, tür), hepsini gizle; işaretlemeden Issue (bağlı işaretleme); DWG'de işaretleme 2.8 ile                                                                                                            |
| 2.6a  | ✅                           | Issue ayarları: durum etkinliği, kök nedenler, özel alanlar (metin, paragraf, sayı, tarih, liste, çoklu liste), tip başına zorunlu/gizli alanlar                                                                                                         |
| 2.6b  | ✅                           | Issue şablonları (etkin/pasif, çoğalt), silme (neden) / geri yükleme, "Silinenler", tipe göre görünürlük (yetki girdisi başına)                                                                                                                          |
| 2.6c  | ✅                           | Süzgeç paneli (durum, tip, atanan, oluşturan, öncelik, kök neden, tarihler, yayım, liste özel alanları), hızlı ve kayıtlı süzgeçler (paylaşılan), sıralama, toplu silme/geri yükleme, XLSX ve PDF (özet/ayrıntılı) rapor; Excel içe aktarma şimdilik yok |
| 2.7   | ✅                           | BCF 2.1 ve 3.0 dışa aktarma (liste, kamera + seçili eleman, yorum, ek) ve görüntüleyicide içe aktarma (elemana otomatik yerleşim, yeniden alınca güncelleme)                                                                                             |
| 2.8   | ⏳ (en sona)                 | DWG görüntüleyici: katmanlar, layout seçimi, birimli ölçü ve snap (2.1 sonucuna göre)                                                                                                                                                                    |
| 2.9   | ✅                           | PDF karşılaştırma: üst üste (A mavi, B kırmızı, ortak koyu), katmanlar, renkler, hizalama, yan yana; sürüm/sayfa/başka PDF. DWG 2.8 ile, 3B karşılaştırma sona                                                                                           |
| 2.10a | ✅                           | Dosya öznitelikleri (metin/tarih/liste; proje tanımı, klasörde devralınan ayar, zorunlu → "Eksik"), listede sütunlar, toplu düzenleme, ayrıntılar paneli                                                                                                 |
| 2.10b | ✅                           | Klasör aboneliği (bu klasör / alt klasörleriyle; yükleme ve kopyada birleştirilmiş bildirim + e-posta), dosya etkinlikleri (Düzenle+; dönemler, süzgeç, CSV)                                                                                             |
| 2.10c | ✅                           | Toplu indirme (ZIP): dosya ve klasör seçimi, akışla ZIP (zip64), tek kullanımlık bilet, dosya adına öznitelik ekleme                                                                                                                                     |
| 2.10d | ✅                           | İşaretlemeli PDF dışa aktarma: işaretlemeler ve Issue pinleri (yayımlanmış/taslak seçenekleri), döndürülmüş sayfalar, tek dosya PDF / birden çoğu ZIP                                                                                                    |
| 2.10e | ✅                           | Damgalar: proje şablonları (öğeler, stil, önizleme), yerleştirme (içerik sunucuda çözülür, yayımlanmış, değişmez, yalnızca taşınır, yeni sürüme geçmez), PDF dışa aktarmada                                                                              |
| 2.11a | ✅                           | İşlem kaydı ekranı (proje yöneticisi; kişi/kategori/tarih süzgeci, sayfalama, CSV), çıkarılan üyenin kilitleri açılır                                                                                                                                    |
| 2.11b | ✅                           | Proje ayarları (kod, tür, adres, saat dilimi, tarihler, görsel, proje geneli e-posta), kişi e-posta ayarları (konu başına anında/günlük özet/kapalı, özet saati), günlük özet                                                                            |
| 2.11c | ✅                           | Konumlar: ağaç (ekle, adlandır, taşı, sırala, sil), içe/dışa aktarım (girinti/yol), Issue'da konum (zorunlu yapılabilir, alt konumları kapsayan süzgeç, raporda sütun)                                                                                   |
| 2.12a | ✅                           | Faz sonu güvenlik/yetki denetimi (ayrı oturum, 11 bulgu, `docs/denetim/2.12-guvenlik-denetimi.md`); ilk grup düzeltildi: 1, 2, 3, 5, 6, 8, 11, B-3                                                                                                       |
| 2.12b | ✅                           | Denetimin kalan bulguları: 4 ağır işlem kapısı (kişi 1, toplam 3; 429), BCF ekleri sıkıştırmasız, rapor fotoğrafı 150 MB; 7 e-posta gönderim anında erişim (`@cde/access`); 9 hız sınırı kovası imza doğrulanınca; 10 Caddy/API vekil güveni             |
| SKP   | ⏸️ ertelendi                 | SketchUp C SDK erişilebilir olunca Windows worker ile                                                                                                                                                                                                    |

**2.2 ✅ kayıt altyapısı – yapılanlar (ADR 0013):** `packages/shared/src/tools.ts` (araç seviyeleri,
`toolLevel`: girdilerin en yükseği, yönetici `admin`, girdiyle `admin` verilemez), `records.ts`
(`canViewRecord`, `canRecord`, `canAssignTo`; tablo tabanlı testler), `notifications.ts`. Tablolar:
`tool_permissions`, `records` (proje+araç başına numara), `record_participants`, `record_activity`,
`notifications`, `notification_preferences`. API: `GET /projects/:id/tools/me`,
`GET/PUT/DELETE /projects/:id/tools/:tool/permissions` (yönetici), `GET /notifications`,
`POST /notifications/:id/read`, `…/read-all`, `GET/PUT /me/notification-preferences`; servis
`apps/api/src/records/service.ts` (`createRecord`, `withRecordRetry`, `notifyRecord`, `queueEmails`).
Worker: `email` kuyruğu, `processEmail` (idempotent, doğrulanmamış adrese gitmez),
`sweepPendingEmails`; SMTP yoksa e-posta kapalı. Geliştirmede Mailpit (`localhost:8025`); üretimde
worker Keycloak ile aynı SMTP'yi kullanır. Web: "Ayarlar" sekmesi (araç yetkileri), üst çubukta zil.
Yorum/ek/referans tabloları Issues ile (2.3) gelir.

**2.3a ✅ Issues veri ve API – yapılanlar:** `packages/shared/src/issues.ts` (durumlar – 2.3'te etkin:
Taslak/Açık/Beklemede/İncelemede/Kapalı –, öncelikler, varsayılan Türkçe tipler, `canChangeIssueStatus`:
taslaktan çıkmak = yayımlamak, oluşturan veya yönet+; taslağa dönmek yönet+). Tablolar: `issues`,
`issue_categories`, `issue_types`, `record_comments`, `record_attachments`; `uploads` artık klasör
**ya da** kayıt hedefler (`record_id`, `attachment_id`). API (`apps/api/src/routes/issues.ts`,
`issues/service.ts`): `GET /projects/:id/issue-types` (yoksa varsayılanları kilitle kurar),
kategori/tip ekleme ve `PATCH` (araç yöneticisi), `POST/GET /projects/:id/issues` (süzgeçler:
durum, tip, bana atananlar, termini geçmiş, Türkçe/aksansız arama), `GET/PATCH /issues/:id`
(alan alan etkinlik, `can` bayrakları), `POST /issues/:id/comments`, ekler:
`POST /issues/:id/attachments/uploads` + mevcut `/uploads/:id/parts|complete` + `GET
/attachments/:id/download|view-url` (görseller) + `DELETE`. Bildirim türleri: oluşturuldu, atandı,
güncellendi, yorum, yayımlandı.

**2.3b ✅ Issues arayüzü – yapılanlar:** `apps/web/src/pages/project/issues/` (`IssuesPage` –
liste ve süzgeçler, ayrıntı `/projects/:id/issues/:issueId` rotasıyla açılan çekmece; `IssueForm` –
oluşturma ve düzenleme, `changedFields` yalnızca değişeni gönderir; `IssueDrawer` – durum/yayımla,
alanlar, ekler (yükleme çekirdeği `uploadFile<R>` ek bağlantılarıyla), etkinlik + yorum;
`activity.ts` Türkçe etkinlik metinleri). Sekme `GET /tools/me` ile yalnızca Issues yetkisi olana
görünür. Ayarlar'da kategori/tip ekleme ve etkin/pasif (iyimser). Zil ve e-posta bağlantısı
doğrudan Issue'yu açar.

**2.4a ✅ PDF pinleri – yapılanlar:** `issue_placements` (Issue başına bir; PDF: sürüm, sayfa,
sayfa oranı 0–1 sayfanın kendi yönünde – kullanıcı döndürmesi/zoom'dan bağımsız). Yerleşim yalnızca
dosyayı görebilene gösterilir (`placementHidden`), konulurken `resolvePlacement` dosya erişimi,
aynı proje ve PDF denetler. `GET /versions/:id/issues` dosyanın tüm sürümlerindeki görünür
Issue'lar + `canCreate`. `@cde/viewer2d`: `setPins`, `setPlacing` + `onPlace`, `focus`, `onPinClick`
(pinler tuval üstünde DOM düğmeleri, `rotateNorm`/`unrotateNorm`). Web: görüntüleyicide "Issue ekle",
"Issues (n)" listesi, Issue çekmecesi; Issue panelinde yerleşim satırı. Kullanıcı kararları: eski
sürümün pini soluk + "Bu sürüme taşı"; küçük resim şimdilik yok.

**2.4b ✅ Model pinleri – yapılanlar:** model yerleşimi `issue_placements.data` JSON'unda
(`point`, `camera {position, target}`, IFC `guid`); yalnızca `fragments` türevi olan dosyaya konur
(`not_placeable`). `@cde/viewer3d`: `place` aracı + `onPlace` (`castRay` + eleman GUID'i),
`setPins` (CSS2D, uç dünya noktasında), `getCamera`/`setCamera`, `onPinClick`. Web: 3B
görüntüleyicide "Issue ekle", "Issues (n)", "Pine git"/"Modelde göster" kayıtlı görünüme döner,
eski sürümün pini soluk + "Bu sürüme taşı". PATCH etkinliği kamera/nokta değişimini de yazar.

**2.5a ✅ 2B işaretleme – yapılanlar (ADR 0014):** `markups` tablosu (sürüm, sayfa, `shape`/`style`
JSON, `published`, `sourceId`); API `GET/POST /versions/:id/markups`, `PATCH/DELETE /markups/:id`,
yetki `canMarkup` (view: kendi; upload: yayımla; edit+: yayımlanmış herhangi biri; başkasının taslağı
yönetici dahil görünmez → 404). Yeni sürümde (yükleme, güncel yap, kopya) `promoteMarkups` bir önceki
sürümün işaretlemelerini kopyalar. `@cde/viewer2d`: SVG katmanı, `setMarkups`/`setMarkupTool`/
`setMarkupStyle`/`selectMarkup`, çizim, seç-taşı-boyutlandır (tutamaçlar), metin düzenleyici, kalınlık
ve yazı boyutu çizim ölçeğinde ekran pikseli (`styleForScale`). Web: "İşaretle" araç çubuğu (araç,
renk, kalınlık, yazı boyutu, dolgu; son stil tarayıcıda), seçili işaretleme paneli (yayımla,
yayımdan kaldır, sil; Delete tuşu), iyimser önbellek güncellemesi. Kullanıcı kararları: yeni sürüme
otomatik aktar; önce yalnız oluşturan görür.

**2.5b ✅ İşaretleme listesi ve işaretlemeden Issue – yapılanlar:** `markups.issue_id` (Issue
silinirse boşalır); `POST /projects/:id/issues` `markupIds` alır (`assertLinkableMarkups` +
aynı transaction'da `linkMarkups`, bağlanan yayımlanır; audit'te `markupIds`). İşaretleme yanıtında
`issue` yalnızca Issue'yu görebilene. Aktarılan kopya bağlantıyı korur. Web: seçili işaretleme
panelinde "Issue oluştur" (pin `markupAnchor` noktasında) ve bağlı Issue bağlantısı; "İşaretlemeler
(n)" listesi (tümü/yayımlanmış/taslaklarım, oluşturan, tür, paftada gizle — süzgeç paftaya da
uygulanır); Issue çekmecesinde "Bağlı işaretleme … Göster".

**2.6a ✅ Issue ayarları ve alanlar – yapılanlar (ADR 0015):** `issue_settings` (etkin durumlar,
kök neden tohumu), `issue_root_cause_categories/causes`, `issue_custom_fields`, `issue_types.fields`
(`{required, hidden, custom}`), `issues.root_cause_id` + `issues.custom`. API: `GET
/projects/:id/issue-config` (tek seferde tipler + durumlar + kök nedenler + özel alanlar; ilk
erişimde Türkçe kök nedenler kurulur), `PUT …/issue-statuses` (Taslak/Açık/Kapalı kapatılamaz),
kök neden ve özel alan CRUD (kullanılan silinmez 409, pasife alınır), `PATCH /issue-types/:id`
`fields` alır; hepsi araç yöneticisi + audit. Issue oluştur/güncelle: pasif durum/kök neden/alan
reddedilir, özel alan değeri türüne göre doğrulanır ve birleştirilir (null siler), zorunlu alan eksikse
yayımlanmaz (`required_fields`; taslak serbest; düzenleme yeni bir zorunlu alanı boşaltamaz, sonradan
gelen kuralda eski eksikler engellemez). Etkinlikte kök neden ve özel alan adıyla. Web: Ayarlar'da
durumlar, kök nedenler, özel alanlar ve tip başına "Alanlar" penceresi; form tipe göre gizler,
yıldızlar, özel alan girişleri ve kök neden; çekmece değerleri ve etkin durumları gösterir.

**2.6b ✅ Şablonlar, silme/geri yükleme, tipe göre görünürlük – yapılanlar (ADR 0016):**
`tool_permissions.all_issue_types/issue_type_ids` (girdi başına görünen tipler; kişiye uyanların
birleşimi, biri "tümü" ise hepsi — `visibleIssueTypes`); `issueAccess` görünen tipleri döner,
`issueState` kayıt durumuna `typeVisible` ekler: oluşturan/atanan/izleyici tipten bağımsız görür,
diğerleri görmediği tipin Issue'sunu göremez (404), o tiple açamaz ve tipi ona çeviremez.
`issue_templates` (ad, etkin, tip, `data`): yönetici CRUD, içerik doğrulanır (tip, kök neden, özel
alan, kişiler); üyeye etkin ve tipi görünen şablonlar `issue-config.templates`'te. Silme `POST
/issues/:id/delete {reason?}` (yönetenler hepsini, diğerleri kendi oluşturduğunu), geri yükleme
`POST /issues/:id/restore` (yönetenler); silineni oluşturan ve yönetenler görür, düzenlenemez
(409) ve yorumlanamaz; bağlı işaretlemeler Issue ile gizlenir/döner. Liste `deleted=true`. Web:
Ayarlar'da şablonlar (oluştur/düzenle/çoğalt/etkin/sil; form `IssueForm mode="template"`) ve
araç yetkisi satırında "Görünen tipler" penceresi; "Yeni Issue"da şablon seçimi; çekmecede "Sil"
(neden) ve silinmiş bandı + "Geri yükle"; listede "Silinenler"; görünür tip yoksa "Yeni Issue" kapalı.

**2.6c ✅ Liste, süzgeçler, toplu işlemler ve raporlar – yapılanlar (ADR 0017):** liste sorgusu
`packages/shared/src/issue-list.ts`'e taşındı ve genişledi (`typeIds`, `assignee` `none|tür:kimlik`,
`createdBy`, `rootCauseIds`, `priority` (`none` dahil), `published`, termin/oluşturma aralığı,
`custom` JSON, `createdByMe`, `sort`/`dir`); kural `matchIssue` + `sortIssues` (Türkçe sıra, boşlar
sonda) API ve arayüzde ortak. API `listIssues` (`apps/api/src/issues/list.ts`) liste ve dışa
aktarmada aynı görünürlüğü uygular. Kayıtlı süzgeçler `issue_saved_filters` (kişisel; paylaşmayı
ve paylaşılanı düzenlemeyi `manage`+ yapar; sorgu şemayla doğrulanır). Toplu `POST
/projects/:id/issues/bulk-delete|bulk-restore` (her Issue ayrı denetlenir, başarısızlar nedeniyle
döner; başka projenin Issue'su "bulunamadı"). Dışa aktarma `POST /projects/:id/issues/export`
(seçim ya da sorgu; XLSX ≤10 000, PDF özet ≤1000, ayrıntılı ≤500): XLSX exceljs (`neutralizeFormula`
artık `@cde/shared`'de), PDF pdfkit + Noto Sans (`@expo-google-fonts/noto-sans` TTF; kapak, alt
bilgi, ayrıntılıda özel alanlar, fotoğraflar (PNG/JPEG, Issue başına 6, toplam 300), yorumlar);
yanıt dosyanın kendisi, audit `issue.export`. `FileStorage.read` (küçük nesne). Web: süzgeç paneli,
hızlı süzgeç etiketleri, kayıtlı süzgeçler, sıralanabilir sütunlar, satır seçimi + toplu sil/geri
yükle (sonuç uyarısı), "Dışa aktar" penceresi (`apiDownload` + `saveBlob`).

**2.7 ✅ BCF – yapılanlar (ADR 0018):** koordinat ilişkisi ölçüldü: görüntüleyici = web-ifc + model
koordinatı (`getCoordinates()`), web-ifc = IFC (X, Z, −Y), metre (§5.32). Worker Fragments çıktısından
koordinatları `derivatives.meta` alanına yazar (`fragmentsMeta`, `SingleThreadedFragmentsModel`); eski
türevler `backfillDerivativeMeta` ile taramada tamamlanır. `packages/shared/src/bcf.ts`:
`viewerToIfc`/`ifcToViewer`, `cameraToBcf`/`cameraFromBcf`, durum/öncelik eşleme, API şemaları.
`apps/api/src/bcf/bcf.ts`: BCF 2.1/3.0 okuma-yazma (fflate, fast-xml-parser; DOCTYPE reddi, zip
sınırları, topic klasörü dışına çıkmayan belge yolu); yazılanlar buildingSMART XSD'lerine karşı
xmllint ile doğrulandı. Dışa aktarma: `issues/export` `format: 'bcf'`, `bcfVersion` (≤250): konu
kimliği Issue (BCF'den geldiyse özgün `bcf_guid`), kamera IFC dünyasında, seçili eleman, ilk görsel
anlık görüntü, diğer ekler belge, yorumlar, kişiler e-postayla. İçe aktarma (Sorunları yönet+):
`POST /versions/:id/bcf/preview` ve `/bcf/import` (dosya JSON'da base64, ≤50 MB; ≤100 konu):
eşleşen Issue güncellenir (başlık, açıklama, kapalı/açık, öncelik, termin, yerleşim; yorum
`bcf_guid` ile tekrar eklenmez), silinmişse hata; yeni konu varsayılan tip ve atananla (AssignedTo
e-postası üyeyle eşleşirse ona) açılır; anlık görüntü ve belgeler ek olur. Yerleşimi görüntüleyici
hesaplar (Forma auto-placement): seçili eleman modelde varsa kutusunun ortası, yoksa BCF kamerasının
görüntü merkezi. Web: dışa aktarmada BCF (2.1/3.0), görüntüleyicide "BCF içe aktar" sihirbazı.

**2.9 ✅ Sürüm karşılaştırma – yapılanlar (ADR 0019):** `@cde/viewer2d` `createPdfCompare`: iki
sayfa pdf.js ile ayrı tuvallere çizilir, tarayıcı birleştirme modlarıyla renklenir (gri ton →
"lighten" ile mavi/kırmızı → "multiply"); A'da olup B'de olmayan mavi, B'de olup A'da olmayan kırmızı,
ortak koyu. Katman görünürlüğü, renkleri kapatma, hizalama (B sürüklenir; kaydırma punto olarak
tutulur, sürüklerken önbellekteki çizim kaydırılır), yan yana (ortak yakınlaştırma/kaydırma, yarılara
kırpılmış). Web: `/projects/:id/compare/:versionId?b=&pa=&pb=` (PDF görüntüleyicide "Karşılaştır");
B varsayılan önceki sürüm, sürüm/sayfa ya da projedeki başka PDF. API: `GET /versions/:id` (belge,
sürüm no, sürüm sayısı; dosyayı görmeyene 404); PDF baytları `view-url` ile (`version.view`
denetim kaydı). Test örneği `samples/revizyon-A/B.pdf` (sentetik).

**2.10a ✅ Dosya öznitelikleri – yapılanlar (ADR 0020):** `packages/shared/src/file-attributes.ts`
(türler, sınırlar, `validateAttributeValue`, `missingAttributes`, şemalar), yeni dosya eylemi
`editAttributes` (Düzenle+ ya da Yükle + kendi dosyası). Tablolar `file_attributes`,
`folder_attributes`, `version_attribute_values`, `folders.own_attributes`. API
`routes/file-attributes.ts`: tanım CRUD (proje yöneticisi; değeri olan silinmez), klasör ayarı
(`GET/PUT /folders/:id/attributes`; ekleme Düzenle, çıkarma/zorunluluk/devral Yönet), değer
(`PUT /documents/:id/attributes`, toplu `PATCH /folders/:id/attribute-values` hepsi ya da hiçbiri),
`GET /documents/:id/details`. Değerler yeni sürüme, kopyaya ve "güncel yap"a aktarılır
(`files/attributes.ts`). Web `FileAttributes.tsx`: Ayarlar'da "Dosya öznitelikleri", klasörde
"Öznitelikler" penceresi, listede sütunlar ("Eksik"), seçim + "Öznitelikleri düzenle (n)", satır
menüsünde "Ayrıntılar" çekmecesi (sürüm, konum, kilit, işaretleme ve Issue sayıları, öznitelikler).

**2.10b ✅ Abonelik ve etkinlikler – yapılanlar (ADR 0021):** `packages/shared/src/file-activity.ts`
(abonelik şemaları, `file.added` bildirim verisi ve metni, etkinlik eylemleri/etiketleri, dönemler,
`matchFileActivity`). Tablo `folder_subscriptions`, `audit_logs` (`entity_type`, `entity_id`) indeksi.
API `routes/file-activity.ts`: `GET/PUT/DELETE /folders/:id/subscription`,
`GET /documents/:id/activities`; `files/subscriptions.ts` `notifyFolderSubscribers` yükleme
tamamlama ve kopyada transaction içinde (50 sn birleştirme, e-posta 60 sn gecikmeli:
`queueEmails(…, { delayMs })`). Worker e-postası dosya listesi ve klasör bağlantısıyla. Web
`FileActivity.tsx`: klasör başlığında "Abone ol" / "Abone olundu" / "Abone (üst klasör)" ve
pencere; dosya menüsünde "Etkinlikler" çekmecesi (süzgeç, dönem grupları, "Dışa aktar (CSV)"); zil
dosya bildirimini klasöre açar.

**2.10c ✅ Toplu indirme – yapılanlar (ADR 0022):** `packages/shared/src/file-download.ts`
(`createZipDownloadSchema`, `ZIP_LIMITS`, `safeFileName`, `appendToFileName`, `uniquePath`). Tablo
`download_tickets` (özet, 5 dk, tek kullanım). API `files/zip.ts` `planZip` (yetki, alt ağaç, yollar,
ad öznitelikleri) ve `routes/zip-download.ts`: `POST /projects/:id/zip-downloads` → bilet,
`GET /downloads/:bilet` (herkese açık) → `archiver` ile akış; `FileStorage.stream`. Web: klasör
satırlarında da seçim, başlıkta "İndir (n)" (yalnızca İndir seviyesindeki seçimler),
`ZipDownload.tsx` penceresi (öznitelik ekleme, ayraç, biçim önizlemesi); `openDownload` bileti
gezinmeyle açar.

**2.10d ✅ İşaretlemeli PDF – yapılanlar (ADR 0023):** `packages/shared/src/pdf-export.ts`
(seçenekler, sınırlar, `ISSUE_PIN_COLORS` — görüntüleyici de kullanır, `displayToPdf`,
`displayMatrix`). API `files/pdf-export.ts` (`exportPdf`: pdf-lib, tam gömülü Noto Sans, bulut/ok/
metin sarma görüntüleyiciyle aynı), `files/pdf-export-plan.ts` (`planPdfExport`, `overlayLoader`),
`POST /projects/:id/pdf-exports` + ortak bilet (`kind: 'pdf'`). Web: "Dışa aktar (n)" (seçili
PDF'ler), `PdfExport.tsx`; ad biçimi alanları ZIP ile ortak (`useNameFormat`, `NameFormatFields`).

**2.10e ✅ Damgalar – yapılanlar (ADR 0024):** `packages/shared/src/stamps.ts` (öğeler, stil,
şablon ve yerleştirme şemaları, `stampTextLines`, `stampBoxSize`, `approverLine` — Türkiye saati,
`canPlaceStamp`); işaretleme şekline `kind: 'stamp'` (dondurulmuş içerik). Tablo `stamp_templates`.
API `routes/stamps.ts`: şablon CRUD (oluşturan/yönetici), `POST /versions/:id/stamps`; işaretleme
rotasında damga yalnızca taşınır (`sameStampMove`), `promoteMarkups` atlar, `can.unpublish` yok.
`@cde/viewer2d`: damga çizimi (`stampView`), boyutlandırma tutamacı yok, `pageSize()`. PDF dışa
aktarmada `drawStamp`. Web `markups/StampModal.tsx` (liste, şablon formu, doldurma, önizleme),
araç çubuğunda "Damga", yerleştirme kipi (tıklanan nokta sol üst köşe).

**2.11a ✅ İşlem kaydı – yapılanlar (ADR 0025):** `packages/shared/src/activity-log.ts` (kategoriler
ve önekler, `activityCategoryFilter`, Türkçe eylem adları, `activityDetails`, sorgu/satır şemaları).
API `routes/activity-log.ts`: `GET /projects/:id/activity` (yönetici; süzgeç, imleç, hedef adları
toplu), `POST …/activity/export` (CSV). Üye çıkarılınca kilitleri açılır (`members.ts`). Web
"İşlem kaydı" sekmesi (`ActivityLogPage.tsx`, `useInfiniteQuery`, "Daha fazla göster").

**2.11b ✅ Proje ayarları ve bildirim tercihleri – yapılanlar (ADR 0027):**
`packages/shared/src/project-settings.ts` (türler, adres, `timeZoneSchema`, `zonedDayStart`,
`sniffImageType`, `updateProjectSchema`), `notifications.ts` (e-posta modları ve konuları,
`notificationSettingsSchema`). DB: `projects` yeni sütunlar (tür, adres, `time_zone`, tarihler,
`image_key`, `email_notifications`), `notification_settings`, `notifications.email_digest`. API:
`PATCH /projects/:id`, `PUT/DELETE /projects/:id/image`, `GET …/image-url`,
`GET/PUT /me/notification-settings`; `notifications/settings.ts` (`emailModes`, `emailFields`)
`notifyRecord` ve `notifyFolderSubscribers`'ta. Worker `sendDigests` (10 dk, özet saatinde) ve
`notificationLine`/`composeDigestMail`. İşlem kaydı gün sınırı ve damga saati projenin saat
diliminde. Web: Ayarlar'da "Proje bilgileri" (`ProjectInfo.tsx`), başlıkta proje görseli, zilde
"E-posta ayarları" penceresi.

**2.12a ✅ Güvenlik denetimi ve ilk grup düzeltmeler:** denetim ayrı bir oturumda bağımsız
yapıldı (rapor `docs/denetim/2.12-guvenlik-denetimi.md`: 1 yüksek, 2 orta, 8 düşük, 7 not; kritik
yok, 1.8a gerilemesi yok). Düzeltilenler: (1) BCF içe aktarma eşleşen Issue'yu görünürlük ve düzenleme
kurallarıyla denetler, görünmeyen eşleşmenin varlığını söylemez, taslağın durumunu değiştirmez,
güncellemeyi satır kilidiyle yapar; (2) BCF zip'i akışla, gerçek açılan bayt, oran (100×) ve toplam
(100 MB) sınırıyla açılır (`unzipLimited`); (3) yerleşim etkinliği dosya kimliğiyle yazılır, okumada
klasör yetkisine göre süzülür (`filterPlacementActivity`); (5) son yönetici denetimi proje satırı
kilidiyle; (6) yükleme tamamlama `claimUpload` ile tek sefer; (8) `issue-config`/`issue-types`
yalnızca görünen tipler; (11) BCF ek adları `cleanFileName`; B-3 `neutralizeFormula` baştaki boşluk
ve tam genişlikli işaretler. Regresyon testleri `apps/api/src/security-2-12.int.test.ts` (denetçinin
doğrulama testleri ters çevrildi), zip bombası birim testi `bcf/bcf.test.ts`.

**2.12b ✅ Denetimin kalan bulguları:** (4) `http/heavy.ts` ağır işlem kapısı (kişi başına 1, toplam
3; 429 `busy`) Issue raporu/BCF dışa aktarma, BCF önizleme/içe aktarma ve işaretlemeli PDF indirmede
(kapı bilet harcanmadan önce; akışla giden ZIP'te bağlantı kapanınca bırakılır); BCF ekleri
sıkıştırmasız; ayrıntılı rapor fotoğrafları toplam 150 MB. (7) Yeni paket `@cde/access` (API ve
worker ortak: `memberSubject`, `projectFolderLevels`, `recordState`, `involvedIn`, `canStillReceive`);
worker anında e-postada ve günlük özette gönderimden hemen önce üyelik, arşiv, ilgililik ve kayıt/
klasör görünürlüğünü yeniden denetler. (9) Hız sınırı kovası imza doğrulanınca `sub`, değilse IP;
doğrulama istek başına bir kez (`verifyRequest`, kimlik doğrulamayla ortak). (10) Caddy
`trusted_proxies` yalnızca `TRUSTED_PROXIES` (varsayılan 127.0.0.1), API `TRUST_PROXY` vekil sayısı
(üretimde `1`; `true` üretimde reddedilir).

**2.11c ✅ Konumlar – yapılanlar (ADR 0028):** `packages/shared/src/locations.ts` (sınırlar,
şemalar, `sortLocations`, `locationPath`, `locationSubtree`, `parseLocationOutline`). DB:
`locations` (öz-FK, `position`), `issues.location_id`. API `routes/locations.ts` (liste, ekle,
`PATCH` ad/üst/sıra, sil 409, içe aktarma birleştirerek); Issue `locationId` (aynı proje),
standart alan `location`, `toIssues` yol + `ids`, `issueListQuerySchema.locationIds`, raporlarda
"Konum". Web: Ayarlar'da "Konumlar" (`Locations.tsx`: ağaç, pencereler, içe/dışa aktarma), Issue
formunda yol etiketli "Konum", ayrıntıda yol, süzgeçte "Konum".

**Bekleyen kritik işler (kullanıcı kararı 2026-12-01: sonra yapılacak, unutulmamalı):**

1. **DWG kararı (2.1 → ADR 0026, 2.8'in önkoşulu).** 2026-12-07: LibreDWG 0.15 denendi, kalite
   ODA File Converter ile aynı, lisans sorunu yok → ADR 0026'da önerilen dönüştürücü LibreDWG;
   kullanıcının dosyalarıyla doğrulanacak. 2. tur (2026-12-04): kullanıcının yüklediği
   HSP örneği ve AutoCAD LT PDF'iyle F1 0,91 (±1 mm) ölçüldü; ADR 0026 ücretsiz yolu öneriyor
   (ODA File Converter + ezdxf → vektör PDF türevi, mevcut PDF görüntüleyici). Onay için: ODA File
   Converter'ın kurum içi sunucuda kullanımının lisans teyidi; xref/SHX ağırlıklı 2–3 DWG ve ilk
   örneğin "ceiling RCP", "MB_P", "L-P" layout'larının AutoCAD PDF'leri (ölçüm tekrarı).
   **Yöntem (kullanıcı kararı 2026-12-05):** karar konuları kullanıcının kendi makinesinde ayrı bir
   deneme uygulamasıyla denenir, karardan sonra ürüne entegre edilir. DWG için `spikes/dwg-app`
   (yükle → ODA/LibreDWG → ezdxf vektör PDF → pdf.js'te bakış, ölçü, AutoCAD PDF'iyle F1 ve fark
   resmi, sonuç özeti). Revit BCF denemesi Revit'te yapılır.
2. **3B karşılaştırma (ADR 0029 önerildi).** Deneme uygulaması `spikes/ifc-compare-app` (iki IFC →
   GUID ile eşleme, geometri imzası, bilgi farkı, GUID'i değişmiş yedek eşleme, three.js'te renkli
   gösterim, sonuç özeti). Kullanıcıdan: aynı modelin iki gerçek revizyonu ve değiştirmeden iki kez
   dışa aktarılmış hali (GUID kararlılığı), en büyük model.
3. **Pilot kurulumu** (1.8b hazır, uygulama sonuna bırakıldı) ve **100 MB+ IFC ölçümü** (Faz 1
   bitti tanımı).

<details><summary>Fazın ilk taslağı (kapsam genişlemesi öncesi)</summary>

**Hedef:** DWG ve SKP açılıp ölçülebiliyor; model ve paftalarda işaretleme, konuma bağlı Issue.

**Kapsam genişlemesiyle eklenenler (bkz. `docs/kapsam-forma.md`):**

- Faz başında ortak altyapı: **şirketler, roller (iş unvanı), proje ayarları, konumlar**,
  bildirim altyapısı (uygulama içi + e-posta, üye tercihleri), işlem kaydı ekranı ve dışa aktarım,
  dosya öznitelikleri. Issues/RFI/Reviews/Forms/Meetings için ortak "kayıt" yapı taşları
  (durum makinesi, atanan üye/rol/şirket, yorum, ek, referans, etkinlik) `packages/shared`'de.
- Issues tam kapsam: kategori/tip, tip bazlı alan ve görünürlük, özel alanlar, kök neden,
  yöneticinin seçtiği durumlar, izleyiciler, şablonlar, kayıtlı filtreler, içe/dışa aktarma.
- Files: dışa aktarma (ZIP, işaretlemeli PDF), klasöre abone olma, ayrıntılar paneli, damgalar.
  **Bitti tanımı:** Örnek DWG'lerin en az %90'ı AutoCAD görünümüyle uyumlu; bir Issue BCF ile
  Revit'e aktarılıp geri alınabiliyor.

- **Faz öncesi:** ODA File Converter ve SketchUp SDK lisans/kullanım şartları okunur.
- Windows worker makinesi: BullMQ'dan `dwg` ve `skp` kuyruklarını dinleyen Node servisi (ayrı VM).
- **DWG spike (1 hafta):** ODA File Converter → DXF → vektör JSON; gerçek paftalarla xref, SHX
  fontlar, layout/paper space, katmanlar test edilir. %90 altıysa ODA Drawings SDK fiyatı → ADR.
  (LibreDWG: GPL ve kalite düşük, değerlendirme dışı.)
- DWG görüntüleme: katman aç/kapa, layout seçimi, DWG birimleriyle doğrudan ölçü (kalibrasyon yok).
  Ölçü ve snap için Spike 2 (ADR 0007) bulguları kullanılır: Flatbush snap indeksi, eş doğrusal
  birleştirme, kesişim ve snap önceliği; `packages/viewer2d` üzerine.
- SKP dönüştürücü: SketchUp C SDK ile C++ CLI (CMake), SKP → glTF; gruplar ve bileşen
  örnekleri düğüm hiyerarşisi olarak, malzemeler.
- Markup: 2D ve 3D'de bulut, ok, metin, dikdörtgen, serbest çizim; revizyona bağlı kayıt.
- Revizyon karşılaştırma: iki PDF/DWG revizyonunu renkli üst üste gösterme.
- Issues: başlık, açıklama, tip, durum, öncelik, atanan, termin, fotoğraf, yorumlar; modelde /
  paftada pin ve kamera konumu. Liste: filtreler, Excel dışa aktarım. BCF 3.0 içe/dışa aktarım.
- Bildirimler: uygulama içi + e-posta (yerel SMTP).

</details>

### Faz 3 – Revit, RFI, Reviews, Transmittals 🔄

**Dilim planı (2026-12-07):**

| Dilim | İçerik                                                                                           | Durum |
| ----- | ------------------------------------------------------------------------------------------------ | ----- |
| 3.1a  | RFI çekirdeği: veri modeli, kurallar (`packages/shared/src/rfis.ts`), API, testler (ADR 0030)    | ✅    |
| 3.1b  | RFI arayüzü: liste, oluşturma/taslak, ayrıntı (durum düğmeleri, yanıtlar, resmi yanıt, etkinlik) | ✅    |
| 3.1c  | RFI ayarları (tipler, genel ayarlar), ekler, dosya referansları                                  | ✅    |
| 3.1d  | E-postayla yanıt (gelen posta altyapısı kararı canlıya alırken, kullanıcıyla)                    | ⏳    |
| 3.1e  | RFI özel/zorunlu alanlar (tip başına), PDF/Excel rapor                                           | ✅    |
| 3.1f  | RFI pafta/model pini (görüntüleyicide RFI pinleri)                                               | ⏳    |
| 3.1g  | RFI kapanış dağıtımı ve kapanışta PDF raporunu klasöre kaydetme                                  | ⏳    |
| 3.2   | Reviews (onay iş akışları)                                                                       | ⏳    |
| 3.3   | Transmittals                                                                                     | ⏳    |
| 3.4   | Revit eklentisi (+ BimRv denemesi)                                                               | ⏳    |

**RFI'ı bitirme planı (2026-12-09, kullanıcıyla):** 3.1f orta büyüklükte; Issue pin altyapısı
(2.4a–b, 2.5b: PDF'te sayfa + oran, modelde nokta + kamera + IFC GUID, `setPins`) RFI'ya taşınır:
RFI'ya yerleşim verisi ve API (pin yalnızca dosyayı görebilene), görüntüleyicide Issue'dan ayırt
edilen RFI pinleri, paftadan/modelden "bu noktaya RFI", inspector'da "konuma git", testler.
Gerekirse 3.1f-a (PDF) ve 3.1f-b (model) olarak bölünür. Ardından 3.1g: RFI kapanınca seçilen
kişilere dağıtım bildirimi ve PDF raporunun (3.1e raporu) bir klasöre kaydedilmesi. 3.1f ve 3.1g
ile RFI, e-postayla yanıt (3.1d, canlıya alırken) ve projeler arası paylaşım (Bridge, Faz 3
sonrası) dışında tamamlanır. 3.1f'nin belge adımında `docs/kapsam-forma.md` RFI tablosu güncel
duruma getirilir (biten satırlar hâlâ 🟡). Başlangıç kullanıcı onayıyla (kota yenilenince).

**3.1a notu:** RFI ortak kayıt altyapısında (`records` + `rfis`, `rfi_responses`, `rfi_types`,
`rfi_settings`). Seviyeler `none < creator < reviewer < coordinator < manager < admin` (araç
yetkisi, varsayılan yok). Geçişler Forma'nın iki tablosuyla birebir (`RFI_TRANSITIONS`);
koordinatörlü akışta durumun sahibi `holder`. Ball in court her yazışta `assignee`
katılımcısına yazılır (bildirim/görünürlük ortak altyapıdan). Geçiş, yanıt ve atlama satır
kilidi altında güncel durumla yeniden denetlenir (eşzamanlıda 409). API:
`apps/api/src/routes/rfis.ts`, `rfis/service.ts`; testler `rfis.int.test.ts` (12) ve
`packages/shared/src/rfis.test.ts` (18); mutasyon kontrolü 17 API + 22 kural mutantı, hepsi öldü.

**3.1b notu:** Arayüz `apps/web/src/pages/project/rfis/` (`RfisPage` liste + yeni RFI,
`RfiDrawer` ayrıntı, `RfiForm`, `labels.ts`); hook'lar `useRfis`/`useRfiDetail`/`useRfiConfig`/
`useRfiMutations`. Sekme `tools/me` içindeki `rfis` seviyesi `none` değilse görünür; düzenleme
yalnızca değişen alanları gönderir (`changedRfiFields`, etkinlikte doğru alanlar). Girdi isteyen
geçişler (kapatma, koordinatör yanıtı, geri gönderme, geçersiz sayma, yeniden açma) pencerede:
erken kapatmada resmi yanıt yazılır, sonra yanıtlardan seçilir (ayar açıksa yazılabilir).
Proje ayarlarında araç yetki panelleri `section` (erişilebilir bölge) oldu. RFI bildirimi RFI
sayfasını açar. Testler: web birim 9, e2e `rfis.spec.ts` (5, üç kullanıcıyla baştan sona);
mutasyon 13 web mutantı, hepsi öldü.

**3.1c notu:** Ekler Issue ile ortak: erişim `apps/api/src/records/attachments.ts`
(`attachmentAccess` kaydın aracına göre o aracın kuralını uygular; `/issues|rfis/:id/attachments/
uploads`, `/attachments/:id/*`), RFI kuralı `canAttachRfi` (kapanmamışken düzenleyebilen, yanıt
yazabilen ya da top kendisindeki koordinatör; başkasınınkini yönetici kaldırır, `can.manage`).
Dosya referansları `record_references` (kayıt + doküman, tekil): bağlama/kaldırma
`POST/DELETE /rfis/:id/references`, görmediği dosya 404; listede ve etkinlikte dosya adı yalnızca
klasörünü görebilene (etkinlikte kimlik yazılır, okumada ad eklenir — 2.12 deseni). Ayarlar
ekranı `RfiSettings` (genel ayarlar iyimser anahtarlar, tipler: iş akışı, varsayılan kişiler,
termin, etkin/varsayılan). Ortak web bileşeni `components/RecordAttachments.tsx`. Bölüm planı
değişti: özel alanlar, pafta pini ve raporlar 3.1e'ye. Mutasyon: 15 API mutantı, 1'i eşdeğer
(tekrar bağlama denetimi; benzersizlik kısıtı da 409 verir), diğerleri öldü.

**3.1e notu:** Özel alanlar `rfi_custom_fields` (proje düzeyi, silinmez/pasif), tip ayarı
`rfi_types.fields` (`rfiTypeFieldsSchema`: zorunlu standart alanlar + tipteki özel alanlar),
değerler `rfis.custom`. Doğrulayıcılar Issue ile ortak (`validateCustomValue`,
`mergeCustomValues`); zorunluluk `apps/api/src/rfis/fields.ts` (`missingFor`): gönderimde (oluşturup
göndermek ya da `submit`) hepsi, gönderilmiş RFI düzenlenirken yalnızca yeni eksik (taslak
serbest). Raporlar `POST /projects/:id/rfis/export` (`rfiExportSchema`; XLSX liste, PDF özet ve
ayrıntılı: resmi yanıt, yanıtlar, yorumlar, fotoğraflar), `apps/api/src/rfis/reports.ts`; ortak
yazı tipi/tarih/PDF tablo yardımcıları `apps/api/src/reports/common.ts`, fotoğraf sınırları
`reports/photos.ts` (Issue raporu da bunları kullanır). Ağır işlem kapısından geçer. Web: formda
tipin özel alanları ve `*`, ayarlarda özel alanlar ve tip alan ayarı, listede "Dışa aktar"
(süzülmüş liste). Pafta pini 3.1f'ye ayrıldı. Mutasyon: 13 API mutantı, 1'i eşdeğer (yanıtlar
rapor üreticisinde de ayarla atlanır), diğerleri öldü.

**Hedef:** Tasarımcılar Revit'ten tek tıkla yayınlıyor; RFI süreci sistem üzerinden.

**Kapsam genişlemesiyle eklenenler (bkz. `docs/kapsam-forma.md` §3–5):**

- **Reviews:** yönetici tanımlı onay iş akışları (1–6 adım, grup onayı), adım atananları ve
  süreleri, özelleştirilebilir onay durumları, geri gönderme/atlama/iptal/arşiv, bitişte
  klasöre kopyalama ve öznitelik güncelleme, kapanan incelemeden transmittal.
- **Transmittals:** dosya sürümlerini üyelere ve üye olmayanlara (e-posta + süreli bağlantı)
  resmi gönderme, otomatik numara, alıcı ayarları, görüntüleme/indirme takibi.
- **RFI (genişletilmiş):** Yönetici/Koordinatör/İnceleyen (≤10)/İzleyici rolleri, "ball in
  court", RFI tipleri ve tip başına iş akışı, özel alanlar, resmi cevap, e-postayla cevap.
- Paylaşım: proje üyelerine, bağlantı ile herkese, başka projeye.
  **Bitti tanımı:** Gerçek bir Revit projesi eklentiyle 10 dk içinde görüntülenebilir; bir RFI
  baştan sona sistemden yürütülebilir.

- Revit eklentisi (C#, `plugins/revit-publisher`): ribbon'da "CDE'ye yayınla", WPF'te
  proje/klasör seçimi, API token ile giriş; seçili 3D görünümleri sabit IFC exporter profiliyle
  IFC4 olarak dışa aktarıp presigned akışla yükleme; ElementId/UniqueId özelliklerde korunur;
  isteğe bağlı paftaları PDF yayınlama.
- Revit 2023–2024 (.NET Framework 4.8) ve 2025+ (.NET 8) için iki derleme.
- Paralel araştırma: ODA BimRv deneme lisansıyla RVT'yi sunucuda doğrudan dönüştürme;
  kalite/maliyet karşılaştırması → ADR.
- RFI: otomatik numara, konu, soru, ekler, model/pafta referansı, cevap verecek kişi, termin,
  ilgili kişiler. Akış: Taslak → Gönderildi → Cevaplandı → Kapatıldı (iade / yeniden açma);
  her adımda bildirim. Durum makinesi `packages/shared`'de testleriyle. RFI PDF (firma
  şablonu) ve gecikme raporu.

### Arayüz – Ahen Project Center Tasarım Sistemi 2 🔄

**Karar:** ADR 0031 (2026-12-08). Ürün adı Ahen Project Center (APC), arayüz dili İngilizce
(İngiliz yazımı, gün/ay/yıl), kullanıcı verisi Türkçe; tema Tasarım Sistemi 2 (taş zemin, içe
çekilmiş beyaz sayfa, tek kenar çubuğu; ACC/Forma görünümünden bilinçli ayrılış).

| Dilim | İçerik                                                                                                                                                                                 | Durum |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| U1    | ADR; token'lar (CSS değişkenleri, açık/koyu), IBM Plex (yerel), Mantine teması; Sidebar + sheet kabuğu (proje kartı, Ctrl K, daraltma), kabuk metinleri İngilizce; favicon ve manifest | ✅    |
| U2a   | Ortak sayfa bileşenleri (`components/apc`) ve Files: sayfa başlığı, klasör ağacı, liste, toplu işlem çubuğu, dosya inspector'ı; Files metinleri İngilizce                              | ✅    |
| U2b   | Issues sayfası (FilterChips, DataList, Inspector) ve metinleri                                                                                                                         | ✅    |
| U2c   | RFI sayfası ve metinleri                                                                                                                                                               | ✅    |
| U2d   | Proje yönetim sayfaları: People, proje ayarları (Issue/RFI ayarları, araç yetkileri, konumlar), yetki raporu, işlem kaydı                                                              | ✅    |
| U3a   | Görüntüleyici kabuğu: ince başlık (dosya, sürüm, sayfa/yakınlaştırma/arama), soldaki araç çubuğu (ViewerDock), Issue için Inspector; PDF, 3B ve karşılaştırma sayfalarının metinleri   | ✅    |
| U3b   | İşaretleme araç çubuğu, listesi ve paneli, damgalar, BCF içe aktarma; Issue pinleri (IssueMarker: sivri köşeli etiket, mono numara)                                                    | ✅    |
| U4    | Keycloak giriş teması (SignInPage; geliştirme ve üretim realm'i birlikte)                                                                                                              | ✅    |
| U5    | CommandPalette (Ctrl K: dosya, Issue, RFI, kişi)                                                                                                                                       | ✅    |
| U6    | API ve paylaşılan şema iletileri, bildirim cümleleri ve e-postalar, ana sayfa (proje listesi, yeni proje) İngilizce                                                                    | ✅    |

Her dilim kendi sayfalarının metinlerini İngilizceye çevirir, birim ve e2e testlerini günceller.

**U1 notu:** Token'lar `apps/web/src/theme/tokens.json` (tasarım sisteminden kopya) →
`tokens.css` (`pnpm --filter @cde/web tokens`, `scripts/gen-tokens.mjs`; açık `:root`, koyu
`data-mantine-color-scheme="dark"`; Prettier dışında, birim testi güncelliğini denetler). Mantine
`apcTheme` (`theme/theme.ts`; `defaultColorScheme="auto"`), Mantine değişkenleri token'lara
`theme/global.css`'te bağlı. IBM Plex `@fontsource` ile yerel (üretim CSP'si `font-src 'self'`).
Kabuk `layout/AppLayout.tsx` + `layout/Sidebar.tsx` (`theme/shell.css`, tasarım sistemi
`bundle.css`'ten): proje kartı (proje değiştirme menüsü), "Search or jump to" (Ctrl K; proje
içinde dosya aramasına, modüllere ve projelere atlar; tam komut paleti U5), modüller yetkiye göre
(`projectNav`), daraltma tercihi `localStorage` (`apc.sidebar.collapsed`), görüntüleyicide dar.
Proje sekmeleri ve üst bar kaldırıldı; testler modüllere `sidebarLink(page, ad)` ile gider. Kabuk
metinleri (kenar çubuğu, bildirim zili, proje başlığı, bulunamadı sayfası) İngilizce; bildirim
cümleleri ve e-posta konu etiketleri `packages/shared`'de, e-postayı da etkilediği için kendi
dilimlerinde. Favicon/uygulama simgeleri `apps/web/public` + `manifest.webmanifest`.

**U2a notu:** Ortak sayfa bileşenleri `apps/web/src/components/apc/` (`PageHeader`, `Segmented`,
`Inspector`, `PropertyList`, `EmptyState`, `StatusDot`, `FilterChips`, `BulkBar`; stiller
`theme/components.css`, tasarım sistemi `bundle.css`'ten). `.apc-page` sheet'i doldurur; liste ve
inspector kendi içinde kayar, toplu işlem çubuğu altta yapışık. Files (`FolderBrowser.tsx`):
başlıkta yol + klasör adı + sayaç, eylemler (abonelik, "Folder actions" menüsü: Deleted items /
Attributes / Permissions, yeni klasör, klasör/dosya yükleme), solda tembel yüklenen klasör ağacı
(`FolderTree.tsx`, `role="tree"`), satıra tıklayınca dosya inspector'ı (Details / Versions /
Activity; eski sürüm ve etkinlik çekmeceleri panele dönüştü: `VersionsPanel`,
`DocumentDetailsPanel`, `FileActivityPanel`). Proje başlığı kaldırıldı (ad kenar çubuğu
kartında); diğer sayfalar `ProjectLayout`'taki `TITLES` başlığını alır, "Archive project" proje
ayarlarında. Tarih `dd/mm/yyyy HH:MM` (`labels.ts`). Paylaşılan etiketler (klasör seviyeleri,
hedef türleri, etkinlik, öznitelik türleri, ZIP/PDF seçenekleri) İngilizce; Issues/RFI/yetki
raporu sayfalarındaki kendi metinleri kendi dilimlerinde. API iletileri U6'ya kadar Türkçe.
e2e yardımcıları `folderAction(page, öğe)` ve `openFile(page, ad, bölüm?)`.

**U2b notu:** Issues (`pages/project/issues/IssuesPage.tsx`) kendi `PageHeader`'ını çizer
(`ProjectLayout` `TITLES`'ta yok): görünümler `Segmented` (All issues / Deleted), arama, süzgeç
çipleri `FilterChips` (hızlı süzgeçler aç/kapa çip; paneldeki süzgeçler değeriyle, kaldırılabilir;
"Filter" paneli açar; kayıtlı süzgeçler). Çip mantığı saf fonksiyonlarda (`issueChips`,
`toggleQuick`, `removeChip`, `clearFilters`; birim testli), adlar `useFilterNames`. Liste
`apc-list` (durum `StatusDot`, renk `status-*` token'ı `issueStatusColor`), sıralama başlığı
`aria-sort` ile `th`'de. Seçilen Issue `IssueInspector` (Details / Activity); görüntüleyiciler
U3'e kadar aynı içeriği `IssueDrawer` çekmecesinde gösterir. Paylaşılan Issue etiketleri (durum,
öncelik, alan adları, özel alan türleri, zorunlu alan iletisi), form, etkinlik satırları, ekler
(`RecordAttachments`, RFI ile ortak) ve Issue raporları (XLSX/PDF başlıkları; ortak
`reports/common.ts`'te tarih `dd/mm/yyyy`, sayfa "Page x of y") İngilizce. Issue/RFI ayarları ve
araç yetkileri proje ayarlarında kaldığı için U2d'ye bırakıldı; orada etiketler geçici olarak
karışık ("Due date zorunlu"). e2e: Issues sayfasındaki panel `getByRole('region', { name: 'Issue #n' })`,
görüntüleyicide çekmece `dialog`.

**U2c notu:** RFI (`pages/project/rfis/RfisPage.tsx`) Issues ile aynı düzende: `PageHeader`
(Export, Create RFI, arama), süzgeç çipleri ("Ball in court: me", "Hide closed" aç/kapa; durum
süzgeci panelden, değeriyle; `rfiChips` saf ve testli), `apc-list`; seçilen RFI `RfiInspector`
(Details / Responses / Activity). Durum `StatusDot` (`RFI_STATUS_TOKENS`, Issue ile ortak
`status-*` paleti), topun sahibi parantezde ("In review (with reviewers)"). RFI'nın kapatma eylemi
"Close RFI" (inspector'ın "Close" düğmesiyle karışmasın). Paylaşılan RFI etiketleri (durum, eylem,
öncelik, etki, iş akışı, alan adları, zorunlu alan iletisi), form, yanıtlar, dosya referansları ve
RFI raporları (XLSX/PDF) İngilizce. RFI ayarları ve araç yetki seviyeleri (`RFI_LEVEL_LABELS`)
proje ayarlarında: U2d.

**U2d notu:** Başlıklı proje sayfaları (People, Search, Permission report, Activity log, Project
settings) `ProjectLayout`'ta `PageHeader` + kayan `.apc-page-content` ile çizilir ("Archive project"
ayarların başlık eylemi). Proje ayarları tek sayfada bölümler (`SettingsSection`: Project,
Locations, Tool permissions, Issues, File attributes, RFIs; üstte bölümlere bağlantı çipleri),
içerik gizlenmez. Bu sayfaların metinleri ve paylaşılan etiketleri İngilizce: işlem kaydı eylem ve
kategori adları, ayrıntılar ("Level: …", "3 files"), CSV başlıkları ve dosya adı
(`_activity-log_`), araç yetki seviyeleri (`TOOL_LEVEL_LABELS`, `RFI_LEVEL_LABELS`), proje türleri,
e-posta modu/konu etiketleri, konum içe aktarma hataları, yetki raporu CSV'si. Kök neden kategori
düğmesi "Add root cause category" (Issue kategorisindeki "Add category" ile çakışmasın). Kalanlar:
görüntüleyiciler (U3), giriş sayfası (U4), proje listesi/ana sayfa ve bildirim cümleleri + e-posta
ve API iletileri (U6).

**U3a notu:** Görüntüleyici sayfaları `.apc-viewer-page`: `ViewerHeader` (geri: dosyanın
klasörüne, dosya adı + mono sürüm, ortada sayfa/yakınlaştırma/arama), `.apc-viewer` tuvali,
solda `ViewerDock` (dikey, gruplu simge düğmeleri; etkin kil rengi, sayı rozeti; erişilebilir ad
"Issues (2)" gibi sayıyı içerir), tuval üstü yönerge `ViewerHint` (iptal düğmeli), yüzen kartlar
`ViewerCard` (Issue listesi, kategoriler). Bileşenler `components/apc/Viewer.tsx`, simgeler
`pointer/area/angle/section/rotate/minus/eraser` eklendi. Görüntüleyicide Issue de
`IssueInspector` (`viewer` bağlamıyla: pine git, yeniden konumla, bağlı işaretleme); eski çekmece
(`IssueDrawer`) kaldırıldı, dosya `IssueInspector.tsx`. 3B'de eleman özellikleri sağda Inspector,
ölçüler sol altta kart. Karşılaştırma aynı başlık + A/B çubuğu. İşaretleme araç çubuğu, listesi,
paneli, damga ve BCF pencereleri U3b'de.

**U3b notu:** İşaretleme araç çubuğu `apc-markupbar` (yatay, gruplu simge düğmeleri: araçlar, renk,
kalınlık, yazı boyutu, dolgu; etkin araç kil rengi), tuvalin sağ üstünde, Issue inspector'ı açıkken
onun solunda. Yeni simgeler `pen/line/arrow/rect/ellipse/text/stamp`. İşaretleme listesi
`ViewerCard` ("Markups"), seçili işaretleme paneli kart. Issue pinleri hem 2B (`@cde/viewer2d`
`drawPins`) hem 3B'de (`@cde/viewer3d` `setPins`) IssueMarker görünümünde (`MARKER_STYLE`: sivri
köşeli etiket, mono numara). İşaretleme türü, damga öğe adları, varsayılan damga şablonu
("Review", "Approved / Approved with comments / Rejected"), damga onay tarihi (`dd/mm/yyyy`) ve
yorum öneki ("Comment: "), damga ve BCF pencereleri İngilizce. Önceden yerleştirilmiş damgaların
dondurulmuş değerleri (başlık, durum) değişmez; yalnızca önek ve tarih biçimi yeni yerleştirmelerde.

**U4 notu:** Keycloak giriş teması `infra/keycloak-theme/apc/login` (geliştirme ve üretim compose
aynı klasörü `/opt/keycloak/themes/apc`'ye bağlar): `parent=base`, kendi `template.ftl` (taş zemin,
solan çizim ızgarası, ortada beyaz kart, Ahen Maden logosu, altta APC simgesi ve "Ahen internal
system…" notu; her zaman açık tema) ve `login.ftl` (tek hata iletisi "Username or password is
incorrect.", kendi kendine kayıt yok). Diğer Keycloak sayfaları `base` şablonlarıyla aynı düzende;
sınıfları `theme.properties` ile `apc.css`'e bağlı. Yazı tipi IBM Plex temada yerel (OFL). Realm:
`loginTheme: apc`, `displayName: Ahen Project Center`, dil yalnızca `en`. Mevcut kurulumda realm
yeniden içe aktarılmaz: tema elle seçilir (`docs/pilot-kurulum.md` §5); duman testi giriş sayfasını
ve tema CSS'ini denetler.

**U5 notu:** Kenar çubuğundaki "Search or jump to" (Ctrl K) artık komut paleti
(`layout/CommandPalette.tsx`, saf sonuç mantığı `layout/palette.ts` `paletteResults`, testli).
Gruplar: Go to (modüller ve diğer projeler; boş aramada da), Files (proje araması uç noktası:
klasörler ve dosyalar, en çok 5), Issues, RFIs (yalnızca araç yetkisi olana; mevcut liste uç
noktaları, istemcide `searchKey` ile süzülür), People ve her zaman sonda "Search all files for …"
(tam arama sayfası). Arama 2 karakterden sonra, 200 ms gecikmeyle (`usePaletteSearch`). Klavye:
↑/↓, Enter; erişilebilirlik `combobox` + `listbox`/`option`. Yeni API uç noktası yok: görünürlük
mevcut uç noktalarda.

**U6 notu:** Arayüz geçişinin son dilimi. API iletileri (`HttpError`, `notFound('File')` →
"File not found", 409/400 iletileri), paylaşılan Zod doğrulama iletileri, worker günlükleri ve
e-postalar İngilizce. Bildirim cümlesi türe göre ortak `recordNotificationText` (`@cde/shared`;
zil, e-posta ve günlük özet aynı cümleyi kurar: "Ali assigned Issue #12 “Sızıntı” to you"),
klasör bildirimi "Ali added 3 files to Paftalar"; e-posta konusu `[APC] …`, "Daily summary".
Ürünün yeni projede kurduğu varsayılanlar da İngilizce (damga şablonu emsali): kök klasör
"Project Files", Issue tip/kategorileri, kök nedenler, RFI tipi "General", ZIP adı `Export_…`;
mevcut projelerin verisi değişmez. Ana sayfa APC düzeninde: `PageHeader` "Projects" (sayı,
"New project"), "All / I administer" görünümü, ad/kod süzgeci (saf `pages/projects-list.ts`
`filterProjects`, `projectDates`), proje kartları (kod karosu, "Project admin" rozeti, tür ve
tarih aralığı), boş durumlar; yeni proje penceresi İngilizce.

### Faz 4 – Forms, Meetings, hub yönetimi, mobil, canlıya alma ⏳

**Hedef:** Saha formları telefondan, internet olmadan da; sistem yedekli ve izlenen şekilde üretimde.

**Kapsam genişlemesiyle eklenenler (bkz. `docs/kapsam-forma.md` §1.1, §6, §7):**

- **Meetings:** şablon ve seri toplantılar, gündem konu/maddeleri (açık maddeler sonraki
  toplantıya taşınır), katılım, kararlar, aksiyon maddeleri, tutanak yayınlama/PDF, referanslar.
- **Forms (genişletilmiş):** tablo bölümleri ve hesaplamalar, bölüm atananları, akıllı PDF'ten
  şablon, şablon klasörleri/arşivi, durumlar (Devam ediyor → İncelemede → Kapalı, Arşiv),
  takvim görünümü, hava durumu, QR koddan form.
- **Hub yönetimi:** hesap üyeleri (davet, durum), hub yöneticisi, proje şablonları, hub
  ayarları, iki adımlı doğrulama (Keycloak OTP), araç görünürlüğü, zararlı dosya taraması.
  **Bitti tanımı:** Pilot proje ACC olmadan 2 hafta yürütüldü; yedekten geri yükleme test edildi
  ve 1 saatin altında tamamlandı.

- Form şablonu oluşturucu (Zod JSON şeması, `packages/shared`): metin, sayı, tarih, seçim,
  evet/hayır/uygulanamaz, fotoğraf, imza, tablo; bölümler. Yanıtlar JSONB.
- Form doldurma (mobil uyumlu), "Hayır" cevabından Issue açma; PDF çıktısı, onay/imza akışı.
- PWA (vite-plugin-pwa): ana ekrana ekleme, çevrimdışı doldurma ve fotoğraf (IndexedDB),
  bağlantı gelince sırayla senkron; Playwright ile çevrimdışı senaryo testi.
- Panolar: açık Issue/RFI, gecikenler, kişi bazlı yük.
- Depolama işletimi: SeaweedFS silinen veriyi `volume.vacuum` çalışana kadar geri vermez
  (bkz. 5.8); disk izleme, gerekirse zamanlanmış vacuum; yarım kalan yüklemeleri temizleyen iş.
- Canlıya alma: sunucu kurulumu, **HTTPS (Caddy) ve Keycloak'ın da Caddy arkasına alınması**,
  `/health`'in yalnızca iç ağa açılması, günlük yedek (PostgreSQL dump + SeaweedFS yansıtma)
  ve geri yükleme testi, runbook (`docs/`).
- İzleme: Uptime Kuma veya Grafana + Prometheus; disk ve kuyruk alarmları.
- Güvenlik gözden geçirmesi: yetki testleri, rate limit, bağımlılık taraması.
- ACC'den taşıma aracı (indirilen klasör yapısını ve dosyaları toplu içe aktarma).
- Pilot (2–3 hafta), geri bildirim, kullanıcı eğitimi, kısa kılavuz.

---

## 4. Açık kararlar ve riskler

| Konu                    | Risk / soru                                                                                              | Ne zaman      | Durum / önerilen yol                                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Büyük IFC               | 200 MB IFC < 5 dk hedefi; 15 MB → 28 sn, 0,5 GB bellek (doğrusal tahmin ~6 dk, birkaç GB)                | Faz 1         | ⚠️ 100 MB+ gerçek dosyayla ölçülmeli; worker eşzamanlılık 1, bellek sınırı                                               |
| Tarayıcı belleği        | 500 MB+ IFC'lerde                                                                                        | Faz 1         | Fragments + kademeli yükleme; gerçek en büyük modelle test                                                               |
| PDF ölçek               | Paftalar yazdırırken ölçeklenmiş olabilir (%1 bulundu)                                                   | Faz 1         | ✅ Kapsam dışı: PDF'te ölçü alınmaz (kullanıcı kararı); DWG'de birimler dosyadan gelir                                   |
| DWG kalitesi            | Ücretsiz yol çalışıyor ama yavaş (4–5 dk/pafta, model alanı 2,5 M öğe); yazı tipi, Türkçe kaçışlar       | Faz 2         | ⚠️ Kritik bekleyen iş (2.1): AutoCAD PDF referansıyla %90 ölçümü, sonra ADR (ücretsiz yol veya ODA Non-Commercial 375 $) |
| SketchUp SDK            | C SDK yalnızca Windows/macOS, şu an indirilemiyor, geliştirici sözleşmesi gerekli                        | Faz 2 sonrası | ⏸️ SKP ertelendi; kullanıcılar IFC yükler                                                                                |
| ODA üyeliği             | Non-Commercial (kurum içi): 375 $ + 150 $/yıl, en çok 2 yıl, BimRv yok; Commercial 3.000 $ + 2.250 $/yıl | Faz 2–3       | DWG kararı (2.1) ve RVT ihtiyacı (Faz 3) birlikte değerlendirilsin                                                       |
| RVT sunucuda okuma      | ODA BimRv ücretli, sürüm uyumu belirsiz                                                                  | Faz 3         | Önce Revit eklentisi; BimRv paralel deneme                                                                               |
| Dosya deposu            | MinIO imajları kaldırıldı                                                                                | Faz 0         | ✅ SeaweedFS (ADR 0003); yedekleme Faz 4'te                                                                              |
| Dış firma erişimi       | Yerel sunucuya dışarıdan güvenli erişim                                                                  | Faz 1 sonu    | ✅ 1.8b: internete açık, yalnızca 443/80, Let's Encrypt, yönetim konsolu kapalı, hız sınırı (ADR 0012)                   |
| İmaj boyutu             | api ~850 MB, worker ~930 MB, migrate ~2,6 GB                                                             | Faz 2         | Çok aşamalı derlemede yalnızca gerekenleri kopyalama; şimdilik işlevsel sorun değil                                      |
| Yedeğin yeri            | Yedek aynı sunucu/veri merkezinde, şifresiz                                                              | Faz 4         | Uzak kopya, şifreleme, saklama politikası (1.8b asgari yedek)                                                            |
| Sunucu donanımı         | Depolama hızla büyür                                                                                     | Faz 0         | Başlangıç: 16 çekirdek, 64 GB RAM, 4 TB SSD + ayrı yedek diski; Windows worker için ayrı VM (IT ile görüşülecek)         |
| Bakım sorumluluğu       | Canlı sonrası güncelleme/destek                                                                          | Faz 4 öncesi  | İçeride bir sorumlu + runbook                                                                                            |
| Üye listesi görünürlüğü | Klasör yetkisi olmayan üye de tüm üyeleri e-postalarıyla görür (1.8a bulgu 16)                           | Faz 4         | Forma'da da üyeler görünür; dış firma sayısı artınca "yalnızca kendi şirketi" seçeneği                                   |
| Çıkarılan üyenin kilidi | Projeden çıkarılan kişinin kilitleri kalır (1.8a bulgu 15)                                               | Faz 2         | ✅ 2.11a: üye çıkarılınca kilitleri açılır                                                                               |
| Ağır dışa aktarmalar    | BCF/PDF rapor/işaretlemeli PDF olay döngüsünde, eşzamanlılık sınırı yok (2.12 bulgu 4)                   | Pilot öncesi  | ✅ 2.12b: kapı (kişi 1, toplam 3, süreç başına); çok süreçte worker kuyruğu düşünülür                                    |
| E-posta ve yetki kaybı  | Bildirim e-postası (özellikle günlük özet) gönderim anında üyelik/görünürlüğü denetlemiyor (bulgu 7)     | Pilot öncesi  | ✅ 2.12b: `canStillReceive` (üyelik, arşiv, ilgililik, kayıt/klasör görünürlüğü)                                         |
| Hız sınırı ve vekil     | Kova imzasız `sub`'dan (bulgu 9); Caddy iç ağın `X-Forwarded-For`'una güveniyor (bulgu 10)               | Pilot öncesi  | ✅ 2.12b: kova imza doğrulanınca `sub`, değilse IP; Caddy `TRUSTED_PROXIES`, API `TRUST_PROXY=1`                         |
| KVKK                    | Kişisel veri, dış firma kullanıcıları                                                                    | Faz 1         | Audit log ✅; saklama süreleri, aydınlatma metni                                                                         |
| BCF ↔ Revit             | BCF dosyaları XSD'ye uygun ama gerçek Revit/BCF Manager ile gidiş-dönüş denenmedi (Faz 2 bitti tanımı)   | Faz 2         | ⚠️ Kullanıcı Revit'te dışa aktarılan BCF 2.1'i açıp düzenleyerek geri vermeli (§5.32 madde 177)                          |
| TypeScript 7            | typescript-eslint desteklemiyor                                                                          | sürekli       | TS 6.0.3'te kal; destek gelince yükselt (ADR 0002)                                                                       |

---

## 5. Karşılaşılan zorluklar ve çözümleri

Her madde: **belirti → sebep → çözüm** ve kodda nerede olduğu. Benzer bir sorunla
karşılaşıldığında önce buraya bakılır.

### 5.1 Araç zinciri ve bağımlılıklar

1. **typescript-eslint TypeScript 7'yi desteklemiyor.**
   npm `latest` TS 7.0 (yerel derleyici), typescript-eslint peer `<6.1.0`. → TS `6.0.3`'e
   sabitlendi (ADR 0002). Yeni sürüm seçerken her zaman peer dependency kontrol edilir.
2. **npm `latest` etiketi kararsız sürümü gösterebiliyor.** `prisma@latest` = `8.0.0-rc`.
   → `npm view <paket> dist-tags` ile bakılır, kararlı sürüm (7.10.1) tam sürümle sabitlenir.
3. **pnpm 10 kurulum betiklerini engelliyor.** Prisma'nın migration motoru inmedi
   ("Ignored build scripts"). → `pnpm-workspace.yaml` → `onlyBuiltDependencies`:
   `@prisma/engines`, `esbuild`, `msgpackr-extract`.
4. **`pnpm add` sürüme `^` ekliyor** (kural: tam sürüm). → kökte `.npmrc`: `save-exact=true`.
5. **tsup `--no-external` CLI bayrağı hata veriyor** ("option --external value is missing").
   → `apps/api/tsup.config.ts`'te `noExternal: [/^@cde\//]` (workspace paketleri TS kaynağı
   olduğu için çıktıya gömülmeli).
6. **`vite.config.ts`'teki `test` anahtarı tip hatası.** → `defineConfig`'i `vitest/config`'ten
   içe aktar.
7. **Prisma 7 farkları:**
   - `.env`'i kendisi okumuyor → `apps/api/prisma.config.ts`'te `process.loadEnvFile` + varsayılan URL.
   - `migrate dev` client üretmiyor → `db:migrate` = `prisma migrate dev && prisma generate`.
     Belirti: `Property 'project' does not exist on type 'PrismaClient'`.
   - Client git'e girmez (`src/generated/prisma`) → `postinstall: prisma generate`.
   - Driver adapter zorunlu: `@prisma/adapter-pg`.
8. **BullMQ 6, ESM'de bağlantı ayarı kabul etmiyor.** Worker `pnpm dev`'de çöktü
   ("could not load the optional 'ioredis' package"); birim testleri yakalamadı.
   → `ioredis` açıkça kurulur, hazır `new Redis(url, { maxRetriesPerRequest: null })` verilir
   (`apps/worker/src/queues.ts`). Ders: uygulama gerçekten çalıştırılıp denenir.
9. **AWS SDK v3 presigned yüklemeleri `400 BadDigest` ile bozuyor.** SDK presigned URL'ye boş
   gövdenin CRC32'sini gömüyor. → `S3Client({ forcePathStyle: true,
requestChecksumCalculation: 'WHEN_REQUIRED' })` (`apps/api/src/infra/s3.ts`, ADR 0003).
10. **pdf.js 6 API değişiklikleri:** `getDocument('/x.pdf')` hata verir → `getDocument({ url })`.
    `constructPath` argümanı `[op, [Float32Array], minMax]`, dizi içinde `DrawOPS`
    (0 moveTo, 1 lineTo, 2 curveTo, 3 quadraticCurveTo, 4 closePath); koordinatlar o anki CTM'de
    (`save/restore/transform` yığını tutulur). Bkz. `spikes/pdf-snap/core.mjs`.
11. **That Open:** `castRay({ position })` NDC (−1..1) ister, piksel değil; snap için
    `castRay({ snappingClasses })`. Logo: `renderer.showLogo = false`.

### 5.2 Altyapı

12. **MinIO imajları Docker Hub'dan kaldırılmış** (`minio/minio` 404). → SeaweedFS 4.56
    (ADR 0003). Uygulama yalnızca S3 API'si kullanır, depo değiştirilebilir.
13. **`quay.io` ağda engelli** → `keycloak/keycloak` (Docker Hub). **Docker Hub 429** → bekle, tekrar çek.
14. **Keycloak imajında `curl` yok** → sağlık kontrolü bash `/dev/tcp` ile yönetim portu
    9000'deki `/health/ready` (`docker-compose.yml`).
15. **Caddy → Vite `502`.** Vite yalnızca `localhost`'u dinliyordu, Docker içinden ulaşılamıyor.
    → Vite `host: '0.0.0.0'`; API zaten `0.0.0.0`. Caddy `host.docker.internal:host-gateway`.
16. **Keycloak realm yalnızca ilk açılışta içe aktarılır.** Realm JSON değişince etkisi olmaz.
    → `pnpm infra:reset && pnpm infra:up` (yerel veri silinir).
17. **Token issuer tutarlılığı:** Keycloak `KC_HOSTNAME=http://localhost:8180` sabit; tarayıcı
    ve API aynı `iss`'i görür. Keycloak geliştirmede Caddy arkasında değil (ADR 0004).

### 5.3 Turborepo, CI ve önbellek

18. **Turbo strict env modu değişkenleri filtreliyor.** Playwright tarayıcıyı bulamadı
    (`PLAYWRIGHT_BROWSERS_PATH` silinmiş); CI'da `DATABASE_URL` vb. de sessizce düşerdi.
    → `turbo.json` `globalPassThroughEnv`; build için `env: ["VITE_*"]`. Yeni ortam değişkeni
    buraya eklenir.
19. **Turbo önbelleği yanlış "yeşil" verdi.** `packages/shared` değişti ama web testi
    önbellekten "geçti"; önbelleksiz kırıktı. Sebep: workspace paketleri kaynak olarak
    tüketiliyor, bağımlılık değişikliği hash'e girmiyordu. → "transit node" deseni:
    `transit: { dependsOn: ["^transit"] }`, `lint/typecheck/test: { dependsOn: ["transit"] }`.
    Şüphe halinde `pnpm test --force`.
20. **CI'da Prettier, Prisma'nın ürettiği dosyaları kontrol etti** (yerelde geçiyordu, çünkü
    `pnpm format` onları da biçimlendirmişti; Prettier yalnızca kök `.gitignore`'u okur).
    → `.prettierignore`: `**/generated/`. Ders: CI'ın **iki işi de** temiz klonda taklit edilir.
21. **Şema değişip migration unutulursa** → CI'da `pnpm db:check`
    (`prisma migrate diff --from-config-datasource --to-schema ... --exit-code`).

### 5.4 Test ve Playwright

22. **Playwright `page.route` yönlendirmeyi yakalamadı** (Keycloak → `localhost:5173/?code=`).
    → `response` olayında `location` başlığından kod okunur (yalnızca yardımcı betiklerde).
23. **Keycloak 26'da yanlış parola için `#input-error` yok.** → `#username`'in
    `aria-invalid="true"` olması beklenir.
24. **Mantine `Select` erişilebilirlik rolü `combobox`;** `getByLabel` Playwright içinde
    `TypeError` verdi. → `getByRole('combobox', { name })`. Şüphede `locator.ariaSnapshot()`.
25. **`rerender` sağlayıcıları (MantineProvider) kaybediyor.** → `render(ui, { wrapper })`
    (`apps/web/src/test/render.tsx`).
26. **Sahte API ilk isteğin `/me` olduğunu varsayıyordu;** sayfalar birden çok istek atınca
    kırıldı. → `mockApi({ 'GET /api/me': [200, ...] })` adres bazlı sahte API.
27. **E2E verisi gerçek projelere karışıyordu.** → proje arşivleme özelliği eklendi; e2e kendi
    projesini sonunda arşivler. Kodlar `E2E-<zaman>` ile benzersiz.
28. **Testlerin gerçekten koruduğunu doğrulamak:** yetki kuralları (audience/issuer kontrolü,
    görüntüleyiciye klasör açma, son yönetici, klasör yetkisi yükseltme) bilerek bozuldu, testler
    kırıldı, geri alındı. Yeni yetki kuralında tekrarlanır.

### 5.5 Uygulama hataları (testlerin yakaladığı)

29. **Form alanı yazılanı kaybediyordu** (`Cannot read properties of null (reading 'value')`).
    `setValues(v => ({ ...v, code: e.currentTarget.value }))` – güncelleyici olaydan sonra
    çalışınca `currentTarget` `null`. → değer önce değişkene alınır (CLAUDE.md kuralı).
30. **Üyeler sayfasında eski hata mesajı takılı kalıyordu.** `add.error ?? update.error`
    ilk hatayı gösteriyordu. → `act()` yardımcısı: her işlem eski hatayı temizler, son hatayı
    gösterir (`MembersPage.tsx`).
31. **Türkçe sıralama yanlış** ("Paftalar" < "Çelik"). PostgreSQL bayt sırası. →
    `sortByName` / `trCollator` (`Intl.Collator('tr', { numeric: true })`), API'de uygulanır.
32. **4xx yanıtlar boşuna tekrar deneniyordu** (404'te gecikme). → QueryClient `retry`:
    `ApiError` ve `status < 500` ise tekrar yok.

### 5.6 Spike bulguları (tasarımı etkileyenler)

33. **Fragments çıktısı bayt düzeyinde deterministik değil** (aynı IFC iki kez farklı hash).
    → idempotentlik anahtarla: `derivatives/{versionId}/model.frag` üzerine yazılır.
34. **Pafta ~%1 küçük** (ölçülen/yazı medyanı 0,990), muhtemelen yazdırırken sığdırma. →
    "1/100" yazısına güvenilmez, kalibrasyon zorunlu.
35. **Ölçüler cm cinsinden,** ölçü çizgisi tek parça ve tik işaretleri arası ölçülür; ilk
    doğruluk testi mm sanıp ve parça boyuna bakıp yanlış sonuç verdi. → tik tabanlı test.
36. **Sayfa `/Rotate 90`.** → snap/ölçü PDF koordinatında, ekran dönüşümü pdf.js viewport ile.
37. **Kesikli çizgiler tek tek parça** (`setDash` yok, parçaların %53'ü < 1,5 mm). → eş doğrusal
    birleştirme (45 bin → 25 bin) ve snap önceliği.
38. **Büyük paftada tek canvas sınırı** (32× zoom'da 41.248 px). → yakın zoom'da tile çizim.
39. **AUM-Steel'de ana yapıdan uzak elemanlar** tüm modele sığdırmayı bozuyor. → aykırı
    elemanları dışlayan sığdırma (1.4).

### 5.7 Süreç dersleri

40. **Prettier'ın biçimlendirdiği dosyalarda Python `str.replace` sessizce eşleşmiyor**
    (birkaç kez yarım kalan düzenleme). → çok satırlı değişiklikte Edit aracı; değişiklikten
    sonra `grep` ile kontrol.
41. **GitHub web arayüzünden yükleme `.gitignore`'u atlıyor** ve 25 MB sınırlı. → küçük örnekler
    git'te, büyükler `samples/large/` (git dışı).
42. **"Bitti" demeden önce gerçek bileşenle doğrula:** gerçek Keycloak token'ı (realm rolü
    `realm_access.roles`'te geldi mi), gerçek S3 multipart, ekran görüntüsü (sıralama hatası
    görüntüde fark edildi).

### 5.8 Dilim 1.2a'da eklenenler

43. **`pnpm db:migrate --name x` takıldı.** Betik `prisma migrate dev && prisma generate`
    olduğu için `--name` argümanı ikinci komuta (`generate`) gitti; isimsiz `migrate dev`
    etkileşimli olarak isim sorup bekledi. → `apps/api/scripts/migrate.mjs`: argümanları
    `migrate dev`'e iletir, sonra `generate` çalıştırır (Windows'ta da çalışır, `sh -c` değil).
44. **Vitest 5 başarılı testlerin konsol çıktısını göstermiyor.** Tek seferlik ölçüm testinin
    sonuçları görünmedi. → ölçümler dosyaya yazıldı (`appendFileSync`).
45. **Mutasyon kontrolünde değişiklik uygulanmadan test "yeşil" kalabilir.** Prettier biçimi
    yüzünden arama metni eşleşmedi; `assert` hatası gözden kaçsaydı "testler bozuk kodu
    yakalamıyor" sanılırdı. → mutasyon uygulandıktan sonra satır yazdırılıp kontrol edilir
    (`sed -n` / `grep`), sonra test çalıştırılır.
46. **Eşzamanlı tamamlanmada sürüm numarası yarışı gerçek.** Tekrar deneme kaldırılınca
    eşzamanlılık testi 3/3 kırıldı (`P2002`). → transaction 5 kereye kadar tekrar denenir
    (`apps/api/src/routes/uploads.ts`).
47. **SeaweedFS silinen veriyi hemen geri vermiyor.** 2,1 GiB dosya silindiği halde disk
    kullanımı düşmedi; `weed shell` ile `lock` → `volume.vacuum -garbageThreshold 0.01` →
    `unlock` sonrası 6,5 GB → 1,1 MB. (`lock` olmadan "need to run lock first" hatası.)
    Otomatik vacuum eşiği vardır; üretimde disk izleme (Faz 4).
48. **Klasör içeriği şemasına alan eklenince web birim testi kırıldı** (sahte yanıtta
    `documents` yok). Transit ayarı (5.3/19) bunu doğru yakaladı. → paylaşılan şema değişince
    `apps/web/src/test` ve `roles.test.tsx` sahteleri güncellenir.

### 5.9 Dilim 1.2b'de eklenenler

49. **Türkçe adlı indirmeler Playwright'ta "download" adıyla indi.** Sunucu başlığı doğruydu
    (`filename*=UTF-8''Zemin%20Kat%20Plan%C4%B1.pdf`); aynı origin'den, S3 olmadan ve tam
    Chromium ile de aynıydı. Kök neden: konteynerde `LANG` boş; Chromium UTF-8 yerel ayarı
    olmadan `filename*`'ı çözemiyor ve ASCII yedeği de kullanmadan "download" diyor.
    `LANG=C.UTF-8` ile düzeldi (`en_US.UTF-8` kurulu değil). → `playwright.config.ts`
    `launchOptions.env.LANG`. Gerçek kullanıcı tarayıcılarını etkilemez. Ayıklama yöntemi:
    değişkenleri tek tek ayıran küçük betikler (içerik türü → başlık biçimi → origin →
    tarayıcı → ortam).
50. **ESM betikte `import 'playwright'` çözülmüyor** (paket workspace'te değil). →
    `createRequire(import.meta.url)('playwright')` (ortamda global kurulu).
51. **URL partisi 21 parça istiyordu** (istenen parça kuyruktan zaten çıkarılmıştı, üstüne 20
    parça daha eklendi). Birim testi yakaladı. → parti `[istenen, ...sıradakiler].slice(0, n)`.
52. **Klasör değişirken dosya seçen Playwright betiği boşa düştü:** yeni klasörün verisi gelene
    kadar rol bilinmediği için "Dosya yükle" girişi DOM'dan kısa süre kalkıyor, dosyalar kopmuş
    elemana gidiyor. Uygulama hatası değil; betik klasörün yüklenmesini bekler.
53. **Güvenlik denetleyicisi iç içe parantezli kabuk komutunu reddetti** (`(cmd || ((x &); ...))`
    biçimi silme içeriyor olabilir diye). Komut hiçbir şey silmiyordu. → komutlar sade,
    ayrı adımlar halinde yazılır.

### 5.10 Kapsam araştırması (Autodesk Forma yardımı)

54. **`help.autodesk.com` bulut ortamında engelliydi** (DNS/proxy reddi). → kişisel ortam `cde`
    oluşturuldu (yalnızca bu host izinli, depo `gorkemmozer/cde`'ye bağlı). Yeni oturumlar bu
    ortamda başlamalı.
55. **Yardım sitesi JavaScript ile yükleniyor;** düz HTML boş. Tarayıcıda ağ istekleri
    izlenerek içerik tablosu bulundu: `https://help.autodesk.com/view/{ÜRÜN}/ENU/data/toctree.json`
    (`books[].children[].{ttl, ln}`); sayfalar `https://help.autodesk.com{ln}`. Ürün kodları:
    `BUILD`, `DOCS`, `BESS` (Build Essentials – RFI/Meetings/Reviews/Transmittals içermez),
    `BIM360`. Python `urllib` + `HTTPS_PROXY` + `/root/.ccr/ca-bundle.crt` ile okunur.
56. **Sertifika doğrulamasını kapatan tarayıcı bayrağı (`--ignore-certificate-errors`) otomatik
    izin denetimince reddedildi;** gerek de yoktu: Playwright `proxy: { server: HTTPS_PROXY }`
    ile doğrulama açıkken çalıştı. Doğrulamayı kapatma yolu denenmez.
57. **Bağlam sınırı:** uzun yardım sayfaları bağlama alınmadan dosyaya yazıldı, yalnızca
    gerekli satırlar `grep` ile okundu; sonuçlar `docs/kapsam-forma.md` ve
    `docs/reference/forma-toc.md`'de kalıcı.

### 5.11 Dilim 1.3'te eklenenler

58. **Prisma'yı `packages/db`'ye taşıyınca build edilmiş API açılmadı** ("Dynamic require of
    events"); testler ve CI yalnızca derlediği için görmedi. Sebep: tsup, uygulamanın
    `package.json`'ında olmayan bağımlılıkları gömer; `@prisma/adapter-pg` → `pg` (CJS) gömüldü.
    → api/worker `@prisma/client` ve `@prisma/adapter-pg`'yi de listeler; CI'a "Built API starts"
    adımı eklendi (e2e'den sonra, port çakışmasın diye).
59. **Taşıma sırasında `pnpm add` sessizce başarısız oldu** (postinstall'da `prisma generate` şema
    yokken çalıştı → ELIFECYCLE); bağımlılıklar eklenmedi. → her `pnpm add` sonrası
    `package.json` `grep` ile kontrol edilir.
60. **`web-ifc` `package.json`'ı dışa açmıyor** (`require.resolve('web-ifc/package.json')` hata).
    → `require.resolve('web-ifc')` dizini (.wasm dosyaları orada).
61. **İşçi süreci yeniden başlayınca Docker açılmadı:** `dockerd` "timeout waiting for containerd"
    verdi; eski konteyner görevlerini geri yüklerken yavaş. `containerd`'ı bir kez elle
    (`nohup containerd --config /var/run/docker/containerd/containerd.toml &`; `timeout` ile değil, bkz. 207) çalıştırmak
    temizledi, ardından `dockerd` açıldı. Pid dosyası silmek gerekmedi.
62. **Kullanım sınırı / süreç yeniden başlaması işi yarıda kesebilir.** → uzun dilimlerde ara
    noktada dala "wip" commit atılıp push edilir; dilim sonunda tek commit'e toplanmaz, geçmişte kalır.
63. **Worker'ın HTTP'si yok; Playwright webServer'ı nasıl bekler?** → `wait: { stdout: /kuyruğu dinleniyor/ }`.
64. **E2E'de worker çalışınca "Dönüştürme bekliyor" yazısı anlık;** test nihai duruma
    ("Görüntülemeye hazır") bakar. Ara durumları test etmek kararsızlık getirir.

### 5.12 Dilim 1.4'te eklenenler

65. **Ölçü etiketi sahnede görünmüyordu** (spike'tan beri). Etiketler CSS2D nesneleri;
    `OBC.SimpleRenderer` yalnızca 3B çizer. → `OBF.RendererWith2D`. Ondalık ayırıcı için
    `OBF.Measurement.valueFormatter` (Türkçe).
66. **Kategori listesinde IFCPROPERTYSET, IFCSIUNIT, IFCMATERIAL…** (geometrisiz varlıklar).
    → `getItemsWithGeometryCategories()` ile süzülür.
67. **Kontrollü onay kutusu tıklamada değişmiyor gibi göründü** (durum asenkron işlem bitince
    güncelleniyordu; Playwright "did not change its state"). → iyimser güncelleme.
68. **Arayüz değişikliği başka bir e2e'yi kırdı** ("Görüntülemeye hazır" rozeti yerine
    "Görüntüle" düğmesi). Tek dosyalık e2e çalıştırması yetmez; dilim sonunda tüm e2e çalıştırılır.
69. **`castRay` sonucu three.js `Intersection` tipinde;** Fragments alanları (`localId`,
    `fragments`) tipte yok → tip genişletilerek okunur.
70. **Docker bu oturumda iki kez daha kapandı** (süreç yeniden başlaması); ikinci seferde
    containerd sorunu olmadan `dockerd &` yetti. Her dilim başında `docker info` kontrolü.
71. **CI'da giriş e2e testleri zaman aşımına düştü, yerelde geçiyordu.** Görüntüleyici rotası doğrudan
    import edildiği için her sayfa three.js + That Open'ı (≈3 MB) çekiyordu; soğuk CI'da Vite bu
    bağımlılıkları test sırasında keşfedip işledi/yeniden yükledi. Yerelde önbelleği silince ilk yük
    1 sn → 6–7 sn oldu ama zaman aşımı olmadı (CI daha yavaş). Artifact (Playwright raporu) blob
    depolamadan indiği için bu ortamdan okunamadı; webServer çıktısı CI log'unda görünmüyor.
    → `ViewerPage` `React.lazy` ile ayrı parça (ana paket ~715 kB), `optimizeDeps.include` ile ağır
    bağımlılıklar açılışta işlenir (`'@cde/viewer3d > three'` iç içe sözdizimi; doğrudan ad
    "Failed to resolve dependency" verir). Soğuk önbellekle doğrulama: `rm -rf apps/web/node_modules/.vite`.

### 5.13 Dilim 1.5'te eklenenler

72. **Arama vurgusu boş bir alana gidiyordu; e2e yine de geçti** (yalnızca sayaç "2 / 15"
    kontrol ediliyordu). Ekran görüntüsünde fark edildi. Sebep: AutoCAD paftasındaki metinler PDF'te
    90° döndürülmüş (`[0, 9.45, -9.43, 0, e, f]`); kutu metnin hep yatay olduğu varsayımıyla
    hesaplanıyordu. → `textRect` yön (a,b) ve yukarı (c,d) vektörleriyle 4 köşe
    (`packages/viewer2d/src/text-rect.ts`, gerçek örnekle birim testi); e2e vurgu piksellerini sayar.
    Ders: görsel bir özelliğin testi görsel sonucu da doğrular (piksel/ekran görüntüsü).
73. **pdf.js 6:** `PageViewport.convertToViewportRectangle` kaldırılmış → köşeler
    `convertToViewportPoint` ile; belgeyi kapatmak `loadingTask.destroy()` (proxy'de yok).
74. **Görüntüleme ≠ indirme:** indirme adresi `attachment` ve `version.download` audit'i
    yazıyordu; görüntülemeyi indirme gibi kaydetmek yanıltıcı → ayrı `view-url` (`version.view`).
75. **Prettier rotaları yeniden biçimlendirdiği için Python düzenlemesi yine tutmadı** (madde 40);
    kısa dosyalarda tamamını yeniden yazmak (Write) daha güvenli. Tablo satırları içerik yerine
    **satır başına göre** değiştirilir (dolgu boşlukları değişken). 1.4'teki durum satırı
    güncellemesi bu yüzden sessizce uygulanmamıştı; `re.sub` sonucu her zaman doğrulanır.
76. **Stop hook "commit edilmemiş değişiklik var" uyarısı verdi.** → dilim ortasında da ara
    commit + push (madde 62 ile aynı alışkanlık).
77. **Betik hatası komut zincirini durdurmadı:** `python … ; pnpm format; git commit && push`
    yarım dokümanla commit attı. → doküman betiği ile commit aynı `&&` zincirinde olur.
78. **PDF e2e'de "sayfa çizildi" kontrolü CI'da tutmadı.** Döndürülmüş dikey pafta ~0,14 ölçekte
    sığınca ince çizgiler yumuşatılıp açık griye döndü; "koyu piksel" (r,g < 100) sayısı CI'da ~0
    kaldı (eşik 0,001'e indirildiğinde de). → arka plan ve boş kâğıt dışındaki her piksel sayılır
    (yerelde döndürülmüşte 0,0062 → 0,0125). Ayrıca CI'da e2e tek işçi + 10 sn expect: API, worker,
    web ve yazılım WebGL aynı makinede; 2 işçiyle ilgisiz bir yükleme testi de zaman aşımına düştü.

### 5.14 Dilim 1.6'da eklenenler

79. **PostgreSQL `lower()` İ/ı'yı doğru işlemiyor; `ILIKE` Türkçe aramada güvenilmez.** → ad
    başına saklanan arama anahtarı `nameSearch = searchKey(name)` (`packages/shared/src/search.ts`):
    `toLocaleLowerCase('tr-TR')` + NFD + birleşik işaretleri silme + ı→i. Mevcut kayıtlar migration'da
    `lower(translate(name, 'İIıÇçŞşĞğÜüÖöÂâÎîÛû', ...))` ile dolduruldu (Prisma `--create-only` +
    SQL ekleme). Not: SQL dolgusu yalnızca listelenen harfleri eşler; diğer aksanlı harfli eski
    kayıtlar ad değişince düzelir. `contains` indeks kullanmaz; büyüyünce `pg_trgm` (risk tablosu).
80. **Arama yetkisi bugün "proje üyesi her şeyi okur" varsayımına dayanıyor** (klasör yetkisi
    yalnızca yükseltir). 1.7'de kısıtlayıcı klasör yetkileri gelirse `routes/search.ts` sonuçları
    okunabilir klasörlere göre süzmeli — kodda not var; 1.7 kabul kriteri.
81. **Mantine `Select` için yine `getByRole('textbox')` yazıldı** (madde 24'ün tekrarı). E2E'de
    Select her zaman `combobox` rolüyle bulunur.

### 5.15 Dilim 1.7a'da eklenenler

82. **`pnpm db:migrate --create-only` veri kaybı uyarısında durdu:** "environment is
    non-interactive" (sütun silme onayı istiyor). → Migration SQL'i
    `pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`
    ile yeni bir `migrations/<zaman>_<ad>/migration.sql` dosyasına üretildi, sonra elle sıralandı:
    önce yeni sütun/tablolar, sonra veri taşıma `INSERT/UPDATE`'leri, en sonda `DROP`'lar.
    `pnpm db:check` "No difference" ile doğrulandı.
83. **Prisma'nın `@default(uuid(7))`'si veritabanında değil client'ta üretilir;** migration'daki
    `INSERT` kimliği kendisi vermeli → `gen_random_uuid()` (PostgreSQL 13+). Aynı klasöre iki
    kaynaktan yetki düşerse `ON CONFLICT … DO UPDATE SET level = GREATEST(...)`: PostgreSQL enum'ları
    tanım sırasıyla karşılaştırır, `FolderLevel` sıralı tanımlandığı için doğru çalışır. Taşıma
    örnek veriyle (viewer + kökte admin grant → `manage`; editor + viewer grant → `edit`) denendi.
84. **Yetkisiz klasör = 404 kuralı, alt klasöre yetkisi olan kişinin oraya gidememesine yol
    açıyordu** (kök görünmez). → "gezilebilir" küme (`projectFolderLevels().traversable`): seviyesi
    olan klasörler ve üstleri. Gezilebilir klasörde `folder.read` geçer ama belgeler ve görünmez
    alt klasörler listelenmez; yazma 403. Kökte 404 alan (hiç yetkisi olmayan) üyeye arayüz
    "henüz klasör yetkisi verilmedi" der (`FolderBrowser`, `ApiError.status === 404`).
85. **`exactOptionalPropertyTypes` + Prisma `update`:** `{ isAdmin: undefined }` tip hatası verir.
    → alanlar koşullu yayılır: `...(isAdmin !== undefined && { isAdmin })`.
86. **Testing Library `getByText('Statik')` klasör satırını bulamadı:** metin "📁 Statik".
    → `getByRole('link', { name: /Statik/ })`.
87. **Üye yönetici anahtarı iyimser** (CLAUDE.md kuralı): TanStack `onMutate` ile önbellekteki üye
    güncellenir, `onError` eski listeyi geri koyar, `onSettled` yeniden çeker. E2E: son yönetici
    anahtarı kapatınca hata görünür ve anahtar yeniden açık olur.
88. **Madde 80 kapandı:** arama artık `folderLevels` ile okunabilir klasörlere süzülüyor;
    entegrasyon testi ve mutasyon kontrolü var.

### 5.16 Dilim 1.7b'de eklenenler

89. **Mantine Select testte üçüncü kez `textbox` diye arandı** (madde 24, 81). Birim testinde de
    `getByRole('combobox', { name })`. Kural CLAUDE.md'ye eklendi.
90. **Mantine tüm Select'lerin seçeneklerini DOM'da gizli tutar;** `findAllByRole('option')` hiçbir
    şey bulmadı, `{ hidden: true }` sayfadaki bütün kutuların seçeneklerini döndürdü. → seçenekler
    açılan kutunun `aria-controls` listbox'ı içinde aranır: `within(document.getElementById(
select.getAttribute('aria-controls')))` (`apps/web/src/pages/permissions.test.tsx`).
91. **jsdom'da `ResizeObserver` ve `Element.scrollIntoView` yok;** Mantine Drawer/ScrollArea ve
    Combobox bunları çağırıp "Unhandled Errors" verdi. → `apps/web/src/test-setup.ts`'e boş
    polyfill'ler.
92. **CSV'nin başındaki BOM kaynakta gerçek karakter olarak kaldı** ve ESLint
    `no-irregular-whitespace` hatası verdi. → `const BOM = String.fromCharCode(0xfeff)`.
93. **`apiFetch` ve e2e `api()` yöntem tipi `PUT` içermiyordu** (yeni yöntem eklenince iki yerde
    tip genişletilir: `apps/web/src/api/client.ts`, `apps/web/e2e/helpers.ts`). Playwright TS'yi
    tip denetimsiz çalıştırdığı için e2e geçse de `pnpm typecheck` yakaladı.

### 5.17 Dilim 1.7c'de eklenenler

94. **Docker açılmadı: "process with PID 173 is still running".** Eski oturumdan kalan
    `/var/run/docker.pid` başka (artık olmayan) bir süreci gösteriyordu. → `ps -p <pid>` ile süreç
    yoksa `rm /var/run/docker.pid`, sonra `dockerd` yeniden başlatılır.
95. **Prettier'ın biçimlediği test dosyasında Python değiştirmesi yine eşleşmedi** (madde 40, 75
    tekrarı; bu kez `assert` sayesinde sessiz kalmadı). Biçimlenmiş dosyalarda Edit aracı kullanılır.
96. **Mutasyon kontrolünde üç kural yakalanmadı:** (a) Düzenle'nin başkasının kilidini açması —
    testte kilidi açmayı deneyen kişi zaten Oluştur + Yükle'ydi; (b) yükleme _başlangıcındaki_ kilit
    denetimi — tamamlama da reddettiği için sonuç aynıydı; (c) kopyalamada kaynakta İndir şartı —
    hedefte Yükle şartı önce düşüyordu. → her kural için yalnızca o kuralın ayırdığı bir durum
    eklendi (Düzenle başkasının kilidini açamaz; başlangıç doğrudan 423 döner; kaynakta Görüntüle +
    hedefte Yükle olan kopyalayamaz). Ders: bir kuralı sınayan test, diğer kuralların zaten
    reddettiği bir kişiyle yazılmamalı.
97. **Mantine `Menu` öğeleri testte bulunamadı / önceki menünün öğeleri karıştı:** kapanan menü
    geçiş süresince DOM'da kalıyor. → menü düğmesinin `aria-controls` öğesi `waitFor` ile beklenip
    öğeler onun içinde `{ hidden: true }` ile aranır (`apps/web/src/pages/permissions.test.tsx`).
98. **`react-hooks/rules-of-hooks`: `useMutation`'ı saran `op` adlı yardımcı reddedildi.** →
    adı `useOp` (hook adı kuralı); çağrı sırası sabit olduğu için kurala uygundur.
99. **`exactOptionalPropertyTypes` + Mantine `Menu.Item color={… ? 'red' : undefined}`** tip hatası.
    → koşullu yayma: `{...(cond && { color: 'red' })}`.

### 5.18 Dilim 1.7d'de eklenenler

100. **React derleyici lint'i (`Cannot access variable before it is declared`)** kendi kendini
     çağıran `useCallback` kuyruğunu (`pump` → `finally` → `pump`) reddetti. → kuyruk React dışına
     alındı: `createTaskQueue(limit)` (`apps/web/src/upload/queue.ts`, birim testli), hook bir kez
     `useState(() => createTaskQueue(3))` ile oluşturur.
101. **React `webkitdirectory` özniteliğini JSX'te tanımıyor** (TS tipi yok). → `useEffect` içinde
     `ref.current.setAttribute('webkitdirectory', '')`. Playwright `setInputFiles(klasörYolu)` bu
     girdiye gerçek bir klasör ağacı verir (e2e `folder-upload.spec.ts`, `testInfo.outputPath`).
102. **E2E'de `getByRole('link', { name: /Proje/ })` "← Projeler" bağlantısıyla da eşleşti**
     (strict mode). → klasör bağlantıları tam adla: `{ name: '📁 Proje', exact: true }`.
103. **Klasör sürükle-bırakta girdiler olay bitmeden alınmalı:** `DataTransferItem.webkitGetAsEntry()`
     `drop` işleyicisinde senkron çağrılır (`droppedEntries`), gezinme sonra asenkron yapılır;
     `readEntries` her çağrıda bir parti döndürür, boş dönene kadar çağrılır.

### 5.19 Dilim 1.8a'da eklenenler

104. **`pnpm db:migrate --name …` çıktı vermeden askıda kaldı** (3 dk, etkileşimsiz ortam; madde 82'ye
     benzer). → süreç durduruldu, SQL `prisma migrate diff --from-config-datasource --to-schema
prisma/schema.prisma --script` ile üretilip `migrations/<zaman>_<ad>/migration.sql`'e yazıldı;
     `db:deploy` + `prisma generate` + `db:check` "No difference".
105. **`pnpm infra:reset` altyapıyı yeniden başlatmaz** (yalnızca `down -v`); ardından `db:deploy`
     P1001 verdi ve tüm entegrasyon testleri düştü. → realm değişince sıra:
     `pnpm infra:reset && pnpm infra:up && pnpm db:deploy`.
106. **Mevcut kullanıcılar `email_verified = false` ile başlar** (migration varsayılanı). Üye
     eklenebilmeleri için bir kez yeniden giriş yapmaları gerekir (`/me` → `upsertFromAuth`).
     Testlerde token'a `email_verified: true` varsayılanı `test/helpers.ts`'te eklendi.
107. **Yeni güvenlik testlerinin hepsi ilk seferde geçti** → 16 kuralın her biri bilerek bozuldu
     (betik: kuralı değiştir → ilgili testi çalıştır → geri al); 16/16 test kırıldı. Eşzamanlılık
     testi (her biri 5 tekrar) `FOR UPDATE` kaldırılınca kırıldı.
108. **Bileşen dosyasındaki saf yardımcılar test için dışa aktarılmaz;** (Vite fast refresh bileşen
     dışı dışa aktarımda tüm modülü yeniler) CSV yardımcıları ayrı modüle alındı
     (`pages/project/report-csv.ts`) ve orada birim testlendi.

### 5.20 Dilim 1.8b'de eklenenler

110. **Hız sınırı, kimlik doğrulamadan sonra çalıştı;** geçersiz token'lı istekler sayılmadı (test:
     401 beklenen yerde 429 yok). `@fastify/rate-limit` kancasını rota düzeyinde ekler, rota düzeyi
     `onRequest` uygulama düzeyindekilerden sonra gelir; `app.after()` de sırayı değiştirmedi. →
     auth `preParsing`'e alındı (gövde okunmadan önce, rota `onRequest`'inden sonra); 401 artık
     `HttpError` fırlatılarak, `www-authenticate` başlığı yanıtta kalır (`apps/api/src/auth/auth.ts`).
111. **Docker derlemesi bu bulut ortamında `pnpm install`'da düştü** (corepack: fetch failed):
     derleme konteyneri ajan vekilini ve CA'sını bilmez. → Dockerfile'da isteğe bağlı BuildKit sırrı
     (`--secret id=ca`, imaja girmez; kurum vekilleri için de geçerli); burada
     `docker build --network host --build-arg HTTPS_PROXY=… --secret id=ca,src=/root/.ccr/ca-bundle.crt`.
112. **Oturum yeniden başlayınca Docker daemon kapandı** (madde 94'e benzer). → `dockerd` yeniden
     başlatılır; dev konteynerleri `restart: unless-stopped` ile kendiliğinden döner.
113. **Keycloak 26 `/health/ready` "UP" derken realm henüz içe aktarılıyordu** ("Bootstrap in
     progress", 503); compose onu sağlıklı sayıp Caddy'yi başlattı, duman testi düştü. → prod
     sağlık kontrolü `/realms/cde/.well-known/openid-configuration`'ın yanıt vermesini bekler.
114. **`curl --noproxy *` kabuk değişkeninde dosya adlarına genişledi;** istekler vekile gitti (403).
     → `NO_PROXY=ornek.test,.ornek.test` ortam değişkeni.
115. **`kc-user.sh`: parola politikaya takılınca parolasız kullanıcı kaldı; `add-roles --uname`
     yok** (doğrusu `--uusername`/`--uid`). → kullanıcı kimliği `create -i` ile alınır, hata
     tuzağında (`trap … ERR`) kullanıcı silinir; rol `--uid` ile.
116. **Duman testindeki port denetimi yayımlanmış Redis'i yakalamadı** (bilerek bozma denemesinde
     fark edildi): `docker compose ps` biçimi `6379/tcp -> 127.0.0.1:16379`, düzenli ifade
     `:(\d+)->` bekliyordu. → `->\s*…:(\d+)`, `:0` (yayımlanmamış) süzülür.
117. **Üretim derlemesinde `window.__cdeViewer` yok;** prod yığınına karşı 2 görüntüleyici testi
     düştü. → bu testler `E2E_EXTERNAL`'da `test.skip` (`apps/web/e2e/viewer.spec.ts`).

### 5.21 Dilim 2.1 (DWG spike, ilk tur) bulguları

118. **Paftaların ana görünümleri boş çıktı.** ODA viewport bakış yönünü birim olmayan vektörle
     yazıyor (`(0, 0, 7845)`); ezdxf `is_top_view` birim Z ile karşılaştırdığı için 38 viewport'u
     "üstten değil" sayıp atlıyordu. → yön (0,0,+z) ise (0,0,1)'e normalleştir
     (`spikes/dwg/render_svg.py`). Asıl dönüştürücüde de gerekli.
119. **Desenli tarama belleği tüketti (16 GB'ta süreç öldürüldü).** Küçük ölçekli desen büyük
     alanda milyonlarca çizgiye açılıyor. → `min_hatch_line_distance` (altı düz dolgu) +
     `hatching_timeout`; AutoCAD'de karşılığı HPMAXLINES. Ağır işlerde `ulimit -v` ile sınır konur,
     yoksa oturumun tüm süreçleri etkilenir.
120. **`COLOR_NEGATIVE` renk politikası beyaz zeminde ACI 7 çizgilerini beyaza çevirdi**, pafta boş
     sanıldı. → `ColorPolicy.COLOR` + beyaz zemin.
121. **Spike betiğinin adı `inspect.py` olunca ezdxf içe aktarılamadı** (standart `inspect`
     modülünü gölgeledi). → anlamlı ad + `python -I`.
122. **Playwright `setContent` ile `file://` görsel yüklenmedi** (about:blank kökeni). → SVG'nin
     yanına küçük bir HTML yazıp `goto('file://…')`.

### 5.22 Dilim 2.2'de eklenenler

123. **`main` çekildikten sonra API derlenmedi** (`@fastify/rate-limit` bulunamadı): 1.8b yeni
     bağımlılık eklemişti. → başka oturumun işini çektikten sonra `pnpm install --frozen-lockfile`.
124. **Docker Hub `429 Too Many Requests`** (Mailpit imajı, kimliksiz çekme sınırı). → bir süre
     sonra tekrar; imaj sürümü sabit (`axllent/mailpit:v1.33.1`).
125. **nodemailer 10 kendi tiplerini taşıyor;** `@types/nodemailer` eklenince çakışma riski → kaldırıldı.
126. **Mantine `Popover` içeriği jsdom'da rol sorgularına "gizli" görünüyor** (geçiş animasyonu);
     `getByRole('switch'|'button')` bulamadı. → popover içinde `getByLabelText` / `getByText`.
     (Playwright'ta `getByRole` sorunsuz.)
127. **Bildirim alıcı denetimi `canViewRecord` bugün fazlalık gibi** (oluşturan ve katılımcı zaten
     her zaman görür), mutasyon testiyle ayrılamıyor; tipe göre görünürlük (2.6) gelince anlam
     kazanır – o dilimde test eklenecek.

### 5.23 Dilim 2.3a'da eklenenler

128. **Prisma şemasında Python değiştirmesi yine eşleşmedi** (`prisma format` sütunları hizalıyor;
     madde 40/75/95'in şema sürümü). → `re` ile `\s+` kalıpları; ham dizede `\"` kaçışı
     şemaya ters bölü olarak yazıldı ve `prisma format` hata verdi → düzeltildi. Değiştirme
     sonrası her zaman `prisma format` çıktısı okunur.
129. **Boş migration dosyası geliştirme veritabanına "uygulandı" diye kaydedildi:** başarısız
     zincirde `migrate diff` boş dosya üretti, ardından `db:deploy` onu uyguladı; sonraki deploy
     "bekleyen yok" dedi ama `db:check` fark buldu. → yerelde `_prisma_migrations` satırı silinip
     yeniden uygulandı. Ders: `migrate diff` sonrası `grep -c "CREATE\|ALTER" migration.sql` ile
     dosyanın dolu olduğu görülmeden deploy edilmez; deploy'dan sonra `db:check` şart.
130. **Varsayılan Issue tipleri eşzamanlı ilk istekte yarım göründü** (bir istek 3 kategori gördü,
     zincirleme 15 test düştü). → `ensureIssueTypes` proje başına
     `pg_advisory_xact_lock(hashtext(…))` ile tek transaction'da kurar (`$executeRaw` sorgu, şema
     değişikliği değil). Mutasyonla doğrulandı.
131. **Mutasyon sözdizimini bozunca test "no tests" dedi** (döngü gövdesi silinince sonraki `const`
     gövde oldu). Bu "yakalandı" sayılmaz → geçerli sözdizimli mutasyon (`void p;`) ile tekrar.
132. **Yükleme tamamlama yanıtı iki tür:** klasöre yükleme dosya, kayda yükleme ek döndürür →
     yanıt şeması `z.union([documentSchema, attachmentSchema])`; web her akışta kendi şemasıyla
     ayrıştırır.

### 5.24 Dilim 2.3b'de eklenenler

133. **Yorum eklenince arayüz hata verdi:** API gövdesiz `201` dönüyordu; `apiFetch` 204 dışındaki
     her yanıtı JSON okur. → oluşturma uç noktaları gövde döner (`{ id }`), silme `204`. Kural
     CLAUDE.md'de.
134. **E2E'de `getByRole('combobox', { name: 'Durum' })` arka plandaki "Durum süzgeci"yle de
     eşleşti** (ad alt dize eşleşir). → çekmece içinde ve `exact: true` ile aranır.
135. **Mailpit aramasında e-posta bulunamadı:** konu proje kodunu değil adını taşıyor; test
     projeleri aynı adlıydı. → test projesinin adına benzersiz kod eklendi, arama
     `to:… subject:"<kod>"`.
136. **Yükleme çekirdeği dönüş tipine (dosya) bağlıydı.** → `UploaderPorts<R>` / `uploadFile<R>`;
     Issue ekleri aynı çekirdeği `useAttachmentUploaderPorts` ile kullanır.

### 5.25 Dilim 2.4a'da eklenenler

137. **Boş migration ikinci kez "uygulandı" sayıldı** (madde 129'un tekrarı): Docker kapalıyken
     `migrate diff` boş çıktı, klasör önceden oluşturulduğu için sonraki `db:deploy` onu işledi.
     → kalıcı çözüm `pnpm db:diff --name <ad>` (`packages/db/scripts/diff.mjs`): fark bellekte
     üretilir; veritabanına ulaşılamazsa veya fark yoksa klasör hiç oluşturulmaz.
138. **React derleyici lint'i "Cannot access refs during render":** görüntüleyiciye verilen geri
     çağrılar ref'e render sırasında yazılıyordu. → ref her çizimden sonra `useEffect` içinde
     güncellenir; görüntüleyici bir kez oluşturulur.
139. **Yeni Issue açılınca ekran pine kaydı ve %150'ye büyüdü** (e2e pin konumunu 40 px kaymış
     buldu): "bağlantıyla açıldıysa odaklan" efekti her açılan Issue'da çalışıyordu. → yalnızca
     sayfa ilk açıldığındaki `?issue=` için, bir kez.
140. **Pinler her React çiziminde baştan kuruluyordu** (süzülmüş liste her seferinde yeni dizi) →
     tıklama sırasında düğme değişip tık kaybolabilirdi. → `useMemo` ile yalnızca veri değişince.
141. **Mutasyon "başka projenin sürümü" denetimini yakalamadı:** test rastgele kimlik kullandığı
     için istek o satıra hiç ulaşmıyordu. → kişinin gerçekten görebildiği başka projedeki PDF ile test.

### 5.61 Dilim U6'da eklenenler

305. **Düzenli ifadeyle dize taraması çevrilecek metinlerin bir kısmını kaçırdı** (aynı satırda
     karışık tırnaklar, Türkçe harfi olmayan "Konu dosyada yok", "Tekrar dene", JSX metni) →
     dizeler TypeScript derleyicisiyle çıkarılıp (`ts.createSourceFile`, StringLiteral/şablon/JSX)
     bir İngilizce sözlükle karşılaştırıldı; sözlükte olmayan sözcükler tek tek incelendi. Ders:
     çeviri denetimi sözdizimi ağacı + sözlükle yapılır.
306. **Kayıt bildirimi tek kalıba ("Ali – Issue #12 "X" size atandı") oturmuyordu** → türe göre
     cümle kuran ortak `recordNotificationText`; zil, e-posta ve özet aynı işlevi kullanır.
307. **"… and 1 more files"** → `plural` yardımcı (e-posta listeleri), "1 notification" / "2
     notifications".
308. **Docker yine düştü (entegrasyon testleri bağlanamadı)** → `infra-up.sh` (konteynerleri
     yeniden oluşturduğu için Keycloak tema bağlaması da düzelir, ders 304).
309. **Worker günlük satırı çevrilince e2e hiç başlamadı** ("Timed out waiting 60000ms from
     config.webServer"): Playwright worker'ın hazır olduğunu `kuyruğu dinleniyor` satırından
     anlıyordu → `playwright.config.ts` `wait.stdout: /queue listening/`. Ders: günlük metni
     değiştirilmeden önce ona bakan beklemeler (`wait.stdout`, betikler) aranır.
310. **e2e'de çok satırlı ve Türkçe karaktersiz ileti beklentileri ilk taramada kaçtı** (ör. "…
     doğrulaması gerekir" bir sonraki satırda, `-yetki-raporu.csv`) → tam e2e çalıştırılıp kalan
     beklentiler tek tek güncellendi; "used in 1 Issues" gibi sayılı iletilere tekil/çoğul eklendi.

### 5.60 Dilim U5'te eklenenler

301. **Ekran görüntüsü testi Ctrl K'ya sayfa yüklenmeden bastı, palet açılmadı** → test önce sayfa
     başlığını bekler, sonra `Control+K`. Ders: kısayol testleri kısayolun bağlandığı kabuğun
     çizilmesini bekler.
302. **Klasör sonucunun yolu klasörün kendi adıyla bitiyordu** (arama uç noktasının `path`'i klasörü
     de içerir) → palet yalnızca üst klasörleri gösterir; birim testi ve mutasyon kontrolü.
303. **Render içinde artan sayaç (seçili satır sırası) lint hatası verdi** ("Cannot reassign variable
     after render") → grup başlangıç sıraları önceden `starts` dizisiyle hesaplanır.
304. **Docker yeniden başladıktan sonra yerel e2e'de giriş teması testleri düştü** (Keycloak
     varsayılan sayfayı gösterdi): konteynerdeki tema bağlaması boş kalmıştı → `docker compose up -d
--force-recreate keycloak`. Ders: Docker düşüşünden sonra tema gibi bağlanan klasörler denetlenir.

### 5.59 Dilim U4'te eklenenler

297. **Keycloak `base` temasında şifre göster/gizle ve menü betikleri yok** (bunlar `keycloak`
     temasında) → `parent=base` ile kendi `login.ftl`'imiz bu betiklere başvurmaz; yalnızca
     `authChecker.js` (base'de var) kullanılır.
298. **Alt başlığı `pageId` ile koşullamak çalışmadı** (değer beklenen biçimde değil) → ayrı şablon
     bölümü (`<#nested "subtitle">`), yalnızca `login.ftl` doldurur.
299. **Realm dosyası mevcut realm'e uygulanmaz** (`--import-realm` var olanı atlar) → geliştirmede
     `infra:reset`, üretimde tema ve dil yönetim konsolundan (pilot belgesi).
300. **Oturum işçisi yeniden başlayınca Docker yine düştü** → `infra-up.sh`.

### 5.58 Dilim U3b'de eklenenler

294. **Ortalanmış işaretleme araç çubuğu açık işaretleme listesinin üstüne bindi** → çubuk tuvalin
     sağ üstünde (inspector açıkken onun solunda); sol üst kartlara (listeler) ayrıldı.
295. **"Text" aracı "Small/Medium/Large text" düğmeleriyle çakıştı** → testte `exact: true`
     (ders 275, 286).
296. **Varsayılan damga şablonu İngilizce olunca damga entegrasyon testi 400 verdi** (test
     yerleştirmede eski "Onaylandı" durumunu gönderiyordu) → test varsayılan değerlere göre.

### 5.57 Dilim U3a'da eklenenler

291. **3B'de kategori listesi açılıp kapanan karta taşınınca e2e'nin tuvale tıkladığı nokta kartın
     altında kaldı** → test kartı kapatır ("Close Categories"). Ders: tuval üstüne yüzen öğe eklenen
     dilimde tuvale tıklayan testler gözden geçirilir.
292. **`ViewerPage`'de `tt="uppercase"` kalmıştı** (Türkçe İ'yi bozar; kural ihlali) → kaldırıldı.
293. **`markup-issues` bir kez işaretleme kutusunu bulamadı, iki tekrarda geçti** → izleniyor
     (tuval ortasına çizilen bulut; yeni araç çubuğu tuvalin üst ortasında, çizimle çakışmıyor).

### 5.56 Dilim U2d'de eklenenler

288. **Çeviride iki farklı düğme aynı adı aldı** ("Add category": Issue kategorisi ve kök neden
     kategorisi) → kök neden düğmesi "Add root cause category". Ders: aynı sayfada aynı eylem adı
     iki kez geçmez; e2e katı mod bunu yakalar.
289. **Özel karakter içermeyen Türkçe metinler (ör. "Yetki ver", "Kaydet", "Otel ve konaklama")
     Türkçe karakter aramasında görünmedi** → çeviri denetiminde yalnızca sözcükten oluşan JSX
     satırları ve şablon dizgileri de ayrıca aranır.
290. **İşlem kaydı CSV'si API'de üretildiği için başlıkları ve tarihi (`tr-TR`) API'de kaldı** →
     `routes/activity-log.ts` başlıklar İngilizce, tarih `en-GB`, dosya adı `_activity-log_`.

### 5.55 Dilim U2c'de eklenenler

285. **RFI'nın "Close" eylemi inspector'ın kapatma düğmesiyle aynı adı taşıdı** (kullanıcı için de
     belirsiz; testte çift eşleşme) → eylem etiketi "Close RFI" (`RFI_ACTION_LABELS.close`).
286. **"Reviewers" "Optional reviewers"ı da buldu** → `exact: true` (ders 275).
287. **Tam e2e sürerken kaynak dosyada mutasyon denemesi yapılmaz**: Vite değişikliği anında
     yükler, çalışan testleri bozar → mutasyon kontrolü e2e bitince.

### 5.54 Dilim U2b'de eklenenler

281. **Toplu metin eşleme betiği çok satırlı blokta boş satır yüzünden eşleşmedi** (spec'i boş
     satırları atlayarak okuyup bloğu öyle yazmıştım) → satır numarasıyla blok değiştirme; ders:
     eşleşmeyen her değiştirme "MISS" olarak yazdırılır, sessiz geçilmez.
282. **Paylaşılan etiketler çevrilince Issue alanlarını içeren API iletileri (zorunlu alanlar,
     konum) İngilizce adlarla döndü; iki entegrasyon testi kırıldı** → testler güncellendi
     (ders 277 yine: `packages/shared` metni değişen dilimde `pnpm test:int`).
283. **Gün tarihi (`YYYY-MM-DD`) `new Date()` ile biçimlenince UTC'nin batısında bir gün kayar** →
     takvim günleri `formatDay` ile metin olarak çevrilir (`labels.ts`); `formatDate` yalnızca zaman
     damgası için.
284. **Docker yine düştü** → `infra-up.sh`.

### 5.53 Dilim U2a'da eklenenler

271. **Klasör adı hem ağaçta hem listede bağlantıydı; `getByRole('link', { name })` iki eşleşme
     verdi** → ağaç öğeleri `role="treeitem"` (WAI-ARIA ağacı), testlerdeki bağlantı listeyi bulur.
272. **Inspector'ın gövdesi sıfır yüksekliğe çöktü** (sayfa sheet'i doldurmuyordu) →
     `.apc-sheet-scroll` flex sütun, `.apc-page` `flex: 1; min-height: 0`; Files rotasında
     `ProjectLayout` sarmalayıcısı kaldırıldı. Toplu işlem çubuğu inspector'ın altında kalıyordu →
     solda yapışık.
273. **Inspector'daki Escape, açık seçim kutusunu kapatırken paneli de kapattı** (e2e etkinlik
     süzgecinde yakalandı) → odak bir alandaysa (`input/textarea/select/contenteditable`) ya da
     diyalog açıksa Escape panele uygulanmaz; birim testi `components/apc/apc.test.tsx`.
274. **Toplu metin eşleme betiği çevrilmemiş Issues e2e'sindeki "Dışa aktar (n)"yı da değiştirdi** →
     geri alındı. Ders: çeviri eşlemesi yalnızca dilimin sayfalarına ait spec'lere uygulanır.
275. **`name: 'Permission target'` "Permission target type"ı da buldu; Playwright katı mod iletisini
     üretirken çöktü** ("Cannot read properties of undefined (reading 'includes')") → `exact: true`.
     Çeviride bir etiket diğerinin öneki olursa testte `exact` gerekir.
276. **Klasör değişince seçimi sıfırlayan `useEffect` eslint'in "setState in effect" kuralına
     takıldı** → render sırasında önceki klasör kimliğiyle karşılaştırıp sıfırlama (`shownFolderId`).
277. **Paylaşılan etiketler (klasör seviyeleri, "All members") İngilizceye çevrilince API entegrasyon
     testleri kırıldı** (yerelde yalnızca birim ve e2e çalıştırılmıştı; CI'da yakalandı) → testler
     güncellendi. Ders: `packages/shared` metnini değiştiren dilimde `pnpm test:int` de çalıştırılır.
     İşlem kaydı ayrıntısı U6/ilgili dilime kadar karışık dilde ("Seviye: Edit").
278. **Web birim testinde klasör menüsünün öğesi CI'da bulunamadı** (`permissions.test.tsx`,
     "Deleted items"; yerelde de bir kez; 5 sn beklemek de yetmedi) → Mantine menüsü geçiş
     sırasında erişilebilirlik ağacında gizli sayılıyor; öğeler dosya menüleri gibi
     `aria-controls` listesinde `hidden: true` ile aranır.
279. **CI entegrasyon işi 25 dk sınırında iptal oldu** (U1'deki açıklanamayan iptal de buydu): e2e
     CI'da tek işçiyle 97 testte ~17 dk, adım işin ~11. dakikasında başlıyor; turbo e2e çıktısını
     bitene kadar gruplayıp tuttuğu için günlükte ilerleme görünmüyor → işin sınırı 40 dk.
280. **Docker bu dilimde de iki kez düştü** → konteynerleri silip `infra:up` + `db:deploy` (volume'lar
     korunur).

### 5.52 Dilim U1'de eklenenler

265. **3.1e'de ayarlar sayfasına ikinci "Alan ekle" düğmesi geldi; Issue alan e2e'si iki eşleşmeyle
     kırıldı** (yerelde yalnızca RFI e2e'si çalıştırılmıştı; CI'da üretim e2e'sinde yakalandı) → RFI
     düğmesi "RFI alanı ekle". Ders: arayüze ortak sayfada öğe ekleyen dilimde tam e2e çalıştırılır.
266. **Prettier üretilen `tokens.css`'i yeniden biçimlendirip test edilen değerleri değiştirdi**
     (`0.40` → `0.4`); kök `.prettierignore` uygulama klasöründen çalıştırınca okunmuyor → dosya kök
     ve `apps/web/.prettierignore`'da.
267. **jsdom'da `import.meta.url` dosya adresi değil** (`new URL(…, import.meta.url)` ile dosya
     okuma "The URL must be of scheme file") → birim testinde `process.cwd()` ile yol.
268. **Proje kodu artık hem kenar çubuğu kartında hem başlıkta** → `getByText(kod)` katı modda iki
     eşleşme; test `getByRole('main')` ile sınırlanır. Genel `getByRole('navigation')` da artık
     kenar çubuğunu bulur (breadcrumb için sınıfla aranır).
269. **Koyu temada kırmızı "subtle" düğmeler beyaz göründü** → Mantine kırmızı değişkenleri `danger`
     token'larına bağlandı (`theme/global.css`).
270. **Docker yine düştü (yeni oturumda "RWLayer … nil")** → konteynerler silinip `infra:up` ile
     yeniden oluşturuldu (volume'lar korunur).

### 5.51 Dilim 3.1e'de eklenenler

261. **Rapor yardımcıları Issue modülüne gömülüydü** (yazı tipi, tarih, PDF alt bilgi, fotoğraf
     sınırları) → `apps/api/src/reports/common.ts` ve `reports/photos.ts`; Issue raporu aynı
     çıktıyı üretiyor (rapor testleri değişmeden geçti).
262. **Mutasyon: "yalnızca yeni eksik" kuralı ve rapordaki `ids` süzgeci test edilmiyordu** —
     "RFI sayısı: 1" metni "RFI sayısı: 12"nin içinde de geçiyordu → tipe sonradan zorunlu alan
     ekleyip başka alanı düzenleme testi; rapor testinde seçilmeyen RFI'nın olmadığı denetimi.
263. **Zorunlu alan iletisi işaretlenme sırasıyla geliyor** (tipteki `required` sırası) → e2e
     sıradan bağımsız eşleşir.
264. **Belge tablosu satırı biçimlendirmeden sonra metinle eşleşmedi** (Prettier sütun genişliğini
     değiştiriyor) → tablo satırları satır başındaki dilim numarasıyla değiştirilir.

### 5.50 Dilim 3.1c'de eklenenler

257. **RFI tipini yalnızca adıyla düzenlemek varsayılan tipte 409, diğerlerinde etkin/varsayılan/
     varsayılan kişileri sıfırlıyordu:** PATCH şeması `saveRfiTypeSchema.partial()` idi; Zod 4'te
     `partial()` içteki `.default()`'ları yine uygular (CLAUDE.md'deki kural, 3.1a'da gözden
     kaçmış) → varsayılansız `updateRfiTypeSchema`; birim ve entegrasyon testi.
258. **Paylaşılan pakette döngüsel içe aktarma riski:** `rfis.ts` ek şeması için `issues.ts`'i
     içe aktarsaydı `issues → tools → rfis` döngüsünde `RFI_LEVELS` başlatılmadan okunurdu →
     ek şeması `attachments.ts`'e taşındı (`issues.ts` yeniden dışa aktarır).
259. **Ek erişimi Issue'ya özeldi** (`requireAttachmentTarget` → `loadVisibleIssue`) → kayıt
     aracına göre dağıtan `attachmentAccess`; yükleme yolu aracı da denetler (RFI kimliği Issue
     yolundan 404).
260. **Mutasyon: referans kaldırmada "bağlayan mı" ve "yönetici mi" denetimleri test edilmiyordu**
     → ekleyebilen ama bağlamayan inceleyen 403, yönetici başkasının bağını kaldırır, başka RFI'nın
     yolundan 404 testleri.

### 5.49 Dilim 3.1b'de eklenenler

252. **Yeni oturumda Docker konteynerleri açılmadı** ("RWLayer … unexpectedly nil", bayat
     `docker.pid`) → pid dosyası silinip `containerd` ve `dockerd` başlatıldı, bozuk konteynerler
     `docker rm -f` ile kaldırılıp `pnpm infra:up` ile yeniden oluşturuldu (volume'lar korunur).
253. **Ayarlar sayfasında ikinci araç paneli aynı etiketli denetimler üretti** (e2e ve birim
     testlerinde katı mod ihlali) → panel `<Stack component="section" aria-label="… yetkileri">`,
     testler `getByRole('region', { name })` içinde arar.
254. **Aranamayan Mantine `MultiSelect`'in giriş alanı gizli** (`data-type="hidden"`): Playwright
     tıklayamıyor → durum süzgeci `searchable` (kullanımda da kolay).
255. **Aynı metin rozet ve etkinlikte geçince Playwright `getByText` içsel hata verdi**
     ("reading 'includes'", seçici üretimi) → `{ exact: true }`.
256. **İzleyici sırası değişince düzenleme "değişti" sayılıyordu** (mutasyonla bulundu, testi yoktu)
     → `changedRfiFields` kişi listelerini sıralı karşılaştırır; test eklendi.

### 5.48 Dilim 3.1a'da eklenenler

248. **Proje silinirken `rfis_type_id_fkey` ihlali:** proje silmesi hem `rfi_types`'ı hem
     (kayıt üzerinden) `rfis`'i kademeli siliyor; tipe bağlı RFI varken `RESTRICT` sırası tutmadı →
     tip ilişkisi `onDelete: Cascade` (tipler zaten silinmez, pasife alınır; migration
     `rfi_type_cascade`).
249. **Konum silme yalnızca Issue'ları sayıyordu;** RFI'nın konumu `SetNull` ile sessizce
     düşerdi → `DELETE /locations/:id` RFI'da kullanılanı da 409 ile reddeder.
250. **Mutasyon: oluşturma yetkisi denetimi kaldırılınca test kırılmadı** → yetkisiz üyenin RFI
     açamadığı testi; kuralda atanmamış ama yönetici seviyesindeki kişi ve `holder` eşleşmesi için
     iki birim testi eklendi.
251. **`exactOptionalPropertyTypes`:** Zod'un `partial()` çıktısı `T | undefined` verir; yardımcı
     parametreleri `| undefined` ile genişletildi. JSON sütunu boşaltmak için `null` değil
     `Prisma.DbNull`.

### 5.47 Dilim 2.12b'de eklenenler

243. **Gönderim anı denetimini worker'a koymak için yetki hesapları yalnızca API'deydi** (üye öznesi,
     klasör seviyeleri, kayıt durumu); worker'a kopyalamak güvenlik kuralını iki yerde yaşatırdı. → yeni
     workspace paketi `packages/access` (`@cde/access`), API eski adlarla yeniden dışa aktarır.
244. **Mevcut worker e-posta testleri, projeye üye olmayan kişilere bildirim yazıyordu;** yeni
     denetimle hepsi "gönderilmedi" olurdu → test kullanıcıları projeye üye yapıldı.
245. **Fastify 5 `trustProxy` tipi sayı kabul etmiyor** → atlama sayısı proxy-addr güven fonksiyonuna
     çevrilir (`(adres, sıra) => sıra < n`, `server.ts`); Caddy'nin üzerine yazdığı gerçek adres
     gerçek Caddy imajıyla denendi (güvenilmeyen adresten gelen `X-Forwarded-For` atılıyor).
246. **Mutasyon: "kayıtla hâlâ ilgili" denetimi kaldırılınca test kırılmadı** (araç yetkisi olmayan
     kişiyi görünürlük kuralı zaten eliyordu) → "Tüm görünürlük" yetkili ama ilgisiz kişi testi.
247. **Docker yine düştü; `docker.pid` var olmayan bir süreci gösteriyordu** (`kill -0` yanıltıcı,
     `ps` boş) → dosya silinip `dockerd --containerd …` ile başlatıldı.

### 5.46 Dilim 2.12a'da eklenenler

239. **Akışlı açmaya geçince zip bombası 2,6 sn yerine 4,6 sn sürdü:** girdi tek `push`'la verilince
     fflate tüm girdiyi o çağrıda açıyor, `ondata` sınırı ancak sonunda görüyor. → girdi 16 KB
     parçalarla verilir, her parçadan sonra durulur (bir parça en çok ~16 MB çıktı); 1 GB bomba 430 ms.
240. **Eşzamanlı yükleme tamamlamada ara sıra yine 500:** ikinci isteğin S3 `CompleteMultipartUpload`
     hatası, ilk istek henüz commit etmeden geldiği için satır "pending" görünüyordu. → S3 hatasında
     nesne tam boyutta varsa devam edilir, karar transaction'daki `claimUpload`'da (biri 409).
241. **Denetçinin zip bombası testi 1 GB üretip gerçek portta ölçüyordu** (CI için ağır) → hata
     `unzippedBytes` taşır, birim testi 300 MB sahte başlıklı girdiyle durma noktasını denetler.
242. **Mutasyon: Issue eki yolundaki `claimUpload` kaldırılınca test kırılmadı** — ek yolunda çift
     kayıt zaten başka yoldan oluşmuyordu (denetçi de görmedi); sahiplenme ek savunma olarak kaldı.

### 5.45 LibreDWG denemesi (2026-12-07)

236. **LibreDWG ile pafta F1 0,43 çıktı, viewport içi (plan) hiç çizilmemişti; ölçek 1:1 okunuyordu.**
     LibreDWG 0.15 DXF'te genel kâğıt görünümü ile içerik viewport'unun `id`/`status` değerlerini ters
     yazıyor, ezdxf kimliği 1 olanı kâğıt sayıp çizmiyor. → kâğıdı 1:1 gösteren viewport genel görünüm
     sayılıp yeniden numaralanır (`spikes/dwg-app/tools.py` `_fix_viewports`); F1 ODA ile aynı.
237. **Türkçe harfler yazılarda `\U+0130` kaçışıyla çiziliyordu** (ODA ve LibreDWG çıktısında; HV3'te
     ~250 yazı, 1. tur bulgusu 3) → okumadan sonra `\U+XXXX` gerçek harfe çevrilir (`_fix_text`,
     INSERT öznitelikleri dahil). F1 ±1 mm 0,908 → 0,921.
238. **Büyük dosyanın paftaları iki dönüştürücüde de yalnız anteti çizdi** (viewport'ların baktığı
     model bölgesi boş; 1. tur bulgusu 5), pafta F1'i anlamsız kaldı → dönüştürücüler veri düzeyinde
     karşılaştırıldı: 139.330 öğe, adsız blok numaraları dışında 7 farklı öğe.

### 5.44 3B karşılaştırma deneme uygulaması (2026-12-05)

233. **Aynı model kendisiyle karşılaştırılınca 1–3 kiriş "geometrisi değişti" çıktı, koşudan koşuya
     farklı öğeler.** İki sebep: (1) ifcopenshell 0.9 `use-world-coords` paylaşılan geometrili bazı
     öğeleri metrelerce kaydırıyordu (tek iş parçacığında da) → yerel koordinat + `transformation.matrix`;
     (2) boolean sonuçlarında üçgenlerin kullanmadığı, değeri değişen köşeler kutuyu bozuyordu → kutu
     yalnızca kullanılan köşelerden (`spikes/ifc-compare-app/diff.py` `signature`). Dört okuma aynı.
234. **Arayüz sonucu yoklarken yarım `result.json` okudu** (JSONDecodeError, iş "hata" sayıldı) →
     sonuç geçici dosyaya yazılıp `replace` ile değiştirilir; iş sürerken bellekteki durum döner.
235. **three.js npm paketinde `.min` derlemesi yok** (CDN'de de yok) → import map `three.module.js`;
     yerel kopya yoksa sunucu CDN'e yönlendirir (import map tek adres ister).

### 5.43 DWG deneme uygulaması (2026-12-05)

232. **Yalnızca deneme uygulaması değişen push'ta tam CI (~25 dk) çalıştı** (iş akışı yol bakmıyordu,
     deneme kodu zaten test edilmiyor). → `ci.yml` `paths-ignore: ['spikes/**']`; karışık push'ta
     tam CI çalışır, bu yüzden deneme kodu ayrı commit'te gönderilir.

233. **Karşılaştırmada F1 2. turdan düşük çıktı** (±1 mm'de 0,84): sığdırılmış çiziminin çerçeve oranı
     AutoCAD'inkinden %2,3 farklı, dikey ölçek aramanın sınırına (0,98) dayanmıştı. → arama aralığı
     0,95–1,05 ve ±60 px (`spikes/dwg-app/compare.py`); F1 yeniden 0,89 / 0,91 / 0,93.
234. **pdf.js işçisi yüklenmedi:** yerel kopyanın varlığı `HEAD` ile sorulmuştu, stdlib sunucu
     `HEAD`'i desteklemiyor (501) ve CDN'e düşülüyordu. → işçi adresi, modülün yüklendiği yerden.

### 5.42 Dilim 2.11c'de eklenenler

227. **E2E: süzgeç panelinde seçenek seçildikten sonra "Uygula" tıklanınca panel kapanmadı**
     (açık kalan çoklu seçim listesi ilk tıkı yuttu); sonraki tık Playwright'ta anlaşılmaz bir
     seçici hatası verdi. → önce panel başlığına tıklanıp liste kapatılır, panelin gizlendiği
     beklenir.
228. **Mutasyon: kardeşlerin yeniden numaralanması ve taşımada alt ağaç yüksekliği test
     edilmiyordu** (eşit `position` ad sırasıyla tesadüfen doğru görünüyordu) → kök düzeyde ikinciyi
     başa alma ve 9 düzeyli zincirin altına iki düzeyli alt ağaç taşıma testleri.
229. **CI'da ayarlar sayfası birim testi `findByTestId` 1 sn'de zaman aşımına uğradı** (sayfaya
     "Konumlar" bölümü eklendi; yerelde geçiyordu) → konum uç noktası sahtelendi, bekleme 5 sn.

### 5.41 Dilim 2.11b'de eklenenler

221. **Docker yeniden: bayat `docker.pid` ve eski soket** (yeni gün, konteyner yeniden başlamış):
     süreç yok ama dosyalar duruyor → PID dosyası kaldırılır, `containerd` başlatılır (soketi yeniler),
     sonra `dockerd --containerd /var/run/docker/containerd/containerd.sock` (madde 209 ile aynı sıra).
222. **Mantine `Textarea autosize` jsdom'da çöktü** (`document.fonts` yok → `addEventListener`
     tanımsız) ve ayarlar sayfasının geri kalanı çizilmedi; birim testinde başka bölümün öğesi
     "bulunamadı". → ayar formunda sabit `rows`.
223. **Kısmi gövdeyi Prisma'ya yaymak `exactOptionalPropertyTypes`'a takıldı** (`undefined` alanlar)
     → kayıtlı ayarla alan alan birleştirilir.
224. **Mutasyon: tarih sırasının kayıtlı değerle denetimi ve eski (2.2) Issues tercihinin alıcı
     modunda okunması test edilmiyordu** → yalnız bitiş gönderen istek ve yalnız eski tercihi olan
     kişi testleri.
225. **E2E proje kodunda `run` küçük harfti, API büyük harfe çeviriyor** (beklenen değer
     `toUpperCase()` ile).
226. **Prod e2e'de proje görseli görünmedi** (Avatar baş harfe düştü): görsel dosya sunucusunun
     presigned adresinden `<img>` ile yükleniyor, Caddy CSP `img-src` yalnızca `'self'` idi (geliştirmede
     CSP yok). → `infra/prod/Caddyfile` `img-src`'e `https://{$FILES_HOST}`.

### 5.40 DWG spike 2. tur (2026-12-04)

218. **Karşılaştırma önce F1 0,03 verdi:** layout'un kâğıdı A4, AutoCAD çıktısı 1589×841 mm'ye
     sığdırılmış; çizgi kalınlıkları mm olduğu için bizim çıktıda çizgiler çizime göre ~5 kat kalındı.
     → bizim PDF de aynı kâğıda sığdırılarak çizilir (`render_pdf.py` kâğıt bağımsız değişkeni).
219. **Çerçeve kırpması yanlış çıktı:** ince çizgiler kenar yumuşatmayla açık griye dönünce mürekkep
     sayılmadı, antet sütunu çerçeve sanıldı → eşik genişletildi (min < 225). Sonra kalan %1,15'lik
     dikey ölçek farkı yerel kaymalar olarak göründü → her eksende ölçek + öteleme mürekkep
     profillerinin ilintisinden bulunur (`compare_pdf.py`); F1 0,79 → 0,93 (±2 mm).
220. **Docker yine soket sorunu:** bu kez komutta parantezli alt kabuk ve `||` birleşimi güvenlik
     denetimine takıldı (silme sanıldı) → komutlar ayrı ve düz yazılır.

### 5.39 Dilim 2.11a'da eklenenler

213. **Kategori süzgeci başka kategorinin kayıtlarını da getirdi** (entegrasyon testi CSV'de "Klasör
     yetkisi verildi" buldu): `startsWith('folder.')` `folder.permission.set`'i de yakalıyordu
     (`version.` → `version.download` da). → `activityCategoryFilter` daha uzun, önce gelen önekleri
     dışlar; birim testi bilinen her eylemin tek kategoriye düştüğünü denetler.
214. **`activityItemSchema` adı Issue etkinlik şemasıyla çakıştı** (shared `index.ts` yeniden dışa
     açma hatası) → `auditLogItemSchema`.
215. **Zod 4: genel `csvList<T extends ZodType>` yardımcısında `pipe` tipi tutmadı** (girdi `string[]`
     olmalı) → ortak `csv` dönüşümü + kullanım yerinde `pipe(z.array(...))`.
216. **E2E: üye eklerken verilen kök seviyesi "klasör yetkisi verildi" kaydı yazmıyor** (`member.add`
     içinde) → testte açık klasör yetkisi verilir. İleride üye eklemedeki seviye de ayrı kayıt olabilir.
217. **Kaynakta görünmez BOM karakteri:** dosya yazılırken `\uFEFF` kaçışı gerçek karaktere dönüştü
     (lint `no-irregular-whitespace`); aynısı iki test dosyasında da vardı (2.10b'den beri, lint test
     dosyalarında bu kuralı aynı şekilde yakalamamıştı). → kaçış yazılır; `grep -rlP "\xEF\xBB\xBF"`
     ile taranır.

### 5.38 Dilim 2.10e'de eklenenler

209. **Docker yine açılmadı (oturum yeniden başlayınca):** `dockerd` bayat `/var/run/docker.pid`
     (PID çalışmıyor) yüzünden durdu; dosya kaldırılınca bu kez kendi `containerd`'sini başlatmaya
     çalıştı, elle açılmış `containerd`'nin veritabanı kilidinde takıldı ve çıkarken soket dosyasını
     sildi (süreç çalışıyor, soket yok → "containerd.sock: timeout"). → bu oturumda başlatılan
     `containerd` durdurulup yeniden başlatılır, sonra `dockerd --containerd
/var/run/docker/containerd/containerd.sock` (dış containerd'yi kullanır).
210. **Damga saati sunucunun saat diliminde yazılacaktı** (konteyner UTC) → `approverLine`
     `Intl.DateTimeFormat` ile `Europe/Istanbul`; birim testinde gece yarısı geçişi de denetlenir.
211. **Mutasyon: "stil değişmez" ve "yayımdan kaldırılmaz" kuralları yakalanmadı** — testteki
     isteklerde `shape` olmadığı için 400 başka koşuldan geliyordu → geçerli bir taşımayla birlikte stil
     ve `published: false` gönderen testler.
212. **Damga üç yerde çiziliyor (görüntüleyici, önizleme, PDF) ve birbirinden kayabilirdi** → satırlar
     ve kutu boyutu tek yerde (`stampTextLines`, `stampBoxSize`, `@cde/shared`); e2e damganın sol üst
     köşesinin tıklanan noktada olduğunu ±4 px ölçer, PDF birim testi satırları metin olarak okur.

### 5.37 Dilim 2.10d'de eklenenler

203. **Dışa aktarılan PDF'te metin ve pin numaralarının çoğu harfi yoktu** (pdftoppm görüntüsünde);
     birim testi geçiyordu çünkü metin çıkarma ToUnicode'dan okur, glifler eksik olsa da çalışır.
     Sebep pdf-lib + fontkit alt kümelemesi (`subset: true`). → yazı tipi tam gömülür (~550 KB);
     testte çıktı boyutu denetlenir (mutasyonla doğrulandı).
204. **pdf-lib bozuk dosyayı hata vermeden açtı** (`%PDF-1.4 bozuk` → sayfasız ya da sonra
     `TypeError`); işaretlemeler sessizce kaybolacaktı. → yükleme ve sayfa sayısı aynı `try`'da;
     sayfasız PDF `PdfExportError`. Testte boş PDF `save({ addDefaultPage: false })` ile (pdf-lib
     boş belgeye varsayılan sayfa ekler).
205. **Döndürülmüş sayfa:** oranlar görünen yönde; dört `/Rotate` için matris pdf.js
     `convertToViewportPoint` ile karşılaştırıldı (kaydırılmış medya ve kırpma kutusuyla). Çizim
     görünen uzayda tek matrisle yapıldığı için bulut yayları ve metin de doğru yönde kalır.
206. **E2E'de çıktının gerçekten işaretlemeli olduğu:** indirilen PDF projeye geri yüklenip
     görüntüleyicide açılır, tuvaldeki kırmızı pikseller sayılır (orijinalde 0; görüntüleyici
     işaretlemeyi tuvale değil SVG katmanına çizer).
207. **Docker kurtarma notu (61. madde) eksikti:** `timeout 20 containerd …` containerd'yi 20 sn
     sonra kapatır; konteynerler çalışır ama imaj işlemleri ve sağlık denetimleri "containerd.sock:
     timeout" verir (Mailpit unhealthy). → `nohup containerd --config
/var/run/docker/containerd/containerd.toml &` ile kalıcı başlatılır, sonra `dockerd &`.
208. **Mutasyon:** silinen Issue'ya bağlı işaretleme ve eski sürüm pininin soluk çizimi test
     edilmiyordu → testler eklendi. SQL'deki "yalnızca kendi taslağım" süzgeci ile `canMarkup`
     çift katman (her biri tek başına yeterli).

### 5.36 Dilim 2.10c'de eklenenler

197. **Büyük ZIP'i tarayıcıya indirmek:** `apiDownload` (fetch + blob) 10 GB'ı belleğe alırdı;
     gezinmeyle indirme ise `Authorization` başlığı gönderemez. → kimlikli istekle tek kullanımlık
     bilet, herkese açık `GET /downloads/:bilet` akışla yanıt verir (ADR 0022).
198. **1000 dosyalık ZIP için 1000 S3 bağlantısı açılacaktı** (`archive.append` hepsini kuyruğa
     alır) → her dosyadan sonra `once(archive, 'entry')` beklenir, sıradaki akış o zaman açılır.
199. **4 GB üstü ZIP:** `archiver` varsayılan ZIP32 yazar → toplam 4 GiB ya da 65 535 girdi
     aşılınca `forceZip64`; iki biçim de Python `zipfile` ve `unzip` ile açıldı, Türkçe adlar UTF-8
     bayraklı.
200. **Mutasyon: doğrudan seçilen dosyada İndir denetimi ve çöpteki klasörün altı test
     edilmiyordu** → Görüntüle klasöründeki dosya 403, silinen klasörün alt klasöründeki dosya/klasör
     404 testleri. `hidden` denetimi `traversable` ile çift katman (yakalanmaması beklenen).
     Öznitelik değerinin ayrıca temizlenmesi gereksizdi (bütün ad temizleniyor), kaldırıldı.
201. **Tam e2e koşusunda bir kez `permissions.spec` "yetki kaldırılınca…" 30 sn'de zaman aşımına
     uğradı;** tek başına ve ikinci tam koşuda (80/80) geçti. Yük altında kararsızlık; CI'da 1 yeniden
     deneme var. Tekrarlarsa iz (trace) ile incelenecek.
202. **CI'da `markups.spec` "dikdörtgen çizilir…" iki denemede de 30 sn'de düştü** (yerelde 10 sn): test
     önceki yeşil koşuda da 23,9 sn sürmüştü (dört görüntüleyici açılışı, iki oturum); çalıştırıcı bu
     kez ~1,5 kat yavaştı (e2e 12,5 → 18,6 dk). → bu teste `test.slow()` (süre üç katı). Sınıra yakın
     uzun testler aynı şekilde işaretlenir, genel zaman aşımı artırılmaz.

### 5.35 Dilim 2.10b'de eklenenler

191. **Abonelik penceresi kaydedince kapanmadı** (e2e): form `key={JSON.stringify(veri)}` ile
     kuruluyordu; kayıt sonrası sorgu yenilenince form yeniden kuruldu ve `mutate(…, { onSuccess })`
     geri çağrısı (bileşene bağlı) hiç çalışmadı. → form yalnızca pencere açıkken kurulur, anahtar
     yok (`SubscriptionForm`).
192. **Mantine `MultiSelect` aranabilir değilken girişi görünmez** (sıfır genişlik): Playwright
     `combobox`'a tıklayamadı. → süzgeç seçicileri `searchable` (kullanıcıya da kolaylık).
193. **E2E bildirimi önceki koşunun aynı adlı projesindeki bildirimle karıştı** (zil kişiye ait, tüm
     projeler) → proje adı her koşuda benzersiz, bildirim proje adıyla da süzülür.
194. **Toplu yükleme her dosya için e-posta gönderecekti** → aynı kişi + klasör + işlemi yapan için
     50 sn içinde tek bildirim (satır kilidiyle birleştirme), e-posta 60 sn gecikmeli; BullMQ
     `jobId` tekilliği tarama ile gelen erken işi de engeller.
195. **Mutasyon: "okunmuş bildirime ekleme" sorgu süzgeci kaldırılınca test kırılmadı** — kilitten
     sonraki yeniden denetim aynı kuralı uygular (yarış için; bilinçli çift katman). İkisi birlikte
     kaldırılınca test kırılıyor. İşlemi yapanın dışlanması ve abonelik GET yetkisi ilk testte
     sınanmıyordu → yükleyen de abone yapıldı, görmeyenin GET'i 404 bekleniyor.
196. **"Ayrıntılar" kopyalama penceresini de açtı** (2.10a e2e'si tüm koşuda yakaladı): menü işleyicisine
     eklenen `if (a === 'activities')` satırı `else if` zincirini kopardı; `details` son `else`'e
     (kopyala) düştü. → `else if`; zincirli dallanmada ekleme yaparken zincir korunur.

### 5.34 Dilim 2.10a'da eklenenler

185. **Entegrasyon testinde denetim kaydı yanlış satırdan okundu:** aynı işlemde birden çok kayıt
     yazılınca `findFirst` sırasız döndü. → testte `orderBy: { createdAt: 'desc' }` ile okunur.
186. **Menüye her zaman görünen "Ayrıntılar" eklenince yetki testi kırıldı** (beklenen işlem listeleri)
     → beklentiler güncellendi; menü sırası testte sabit kalır.
187. **Toplu düzenleme düğmesi seçim olan herkese çıkıyordu** (e2e: İndir seviyesi düğmeyi gördü; API
     403 verecekti). → seçim herkese açık kalır (2.10c ZIP de kullanır), pencere yalnızca
     `decideDocumentAction(…, 'editAttributes')` geçen dosyaları alır.
188. **Mantine `Switch` etiketine tıklanamadı** (giriş öğesi tıklamayı kesiyor) → `getByRole('switch')`
     (2.9'daki gibi). Seçenek etiketi "Açılır liste" — testte görünen metin kullanılır.
189. **Mutasyon: transaction içindeki `editAttributes` yeniden denetimi kaldırılınca test kırılmadı** —
     dışarıdaki denetim aynı kuralı uygular; içerideki yalnızca yarışta (bu arada kilitlenen dosya)
     devreye girer (bilinçli çift katman, `lockDocumentRow`).
190. **Değer girilmiş projeyi silmek FK hatası verdi** (`version_attribute_values_attribute_id_fkey`;
     test temizliğinde görüldü): öznitelik FK'si `NoAction` idi, proje → öznitelik cascade'i değerlere
     takıldı. Öznitelik silmeyi değer varken API zaten 409 ile engellediği için FK `Cascade` yapıldı
     (migration `file_attribute_value_cascade`), test eklendi.

### 5.33 Dilim 2.9'da eklenenler

178. **react-router `setSearchParams` fonksiyonel güncellemesi kuyruklanmaz:** art arda iki çağrı
     (`b` sonra `pb`) aynı eski adresten hesaplanır, ikincisi birincisini ezer — B sürümü
     değişmiyordu. → anahtarlar tek çağrıda (`set({ b, pb: null })`, `ComparePage.tsx`).
179. **"Hazır" yazısı yeni belge açılmadan görünüyordu** (önceki yüklemeden kalan durum; e2e erken
     ilerledi) → hazır olmak, açılan belge çiftinin (`A|B`) güncel çiftle eşleşmesine bağlandı.
180. **Örnek PDF'lerin sayfaları birebir aynıydı** (`cok-sayfali-3.pdf` üç sayfası = S108; pdftoppm ile
     piksel karşılaştırıldı) → farklı revizyon için sentetik `samples/revizyon-A/B.pdf` (pdfkit).
181. **Mantine `Switch` etiketine `getByText` ile tıklanamadı** ("visible, enabled and stable"
     beklemesi) → `getByRole('switch', { name })`. Aynı adlı yüklemeler listede birikir →
     `getByTestId('upload-…').last()`.
182. **Mutasyon: hizalamada yalnızca yatay kaydırmanın kaybolması yakalanmadı** (test çapraz
     sürüklüyordu, dikey kaydırma renk üretmeye yetti) → test yalnızca yatay sürükler.
183. **CI üretim işinde hizalama sürüklemesi renk üretmedi** (yerelde geçiyordu). İki neden:
     (1) çizimler sıralı değildi — iptal edilen eski çizim, yenisinin yarım (genişlik atanınca
     temizlenmiş) tuvalini birleştiriyor, sürükleme ortasındaki çizim bekleyen kaydırmayı
     sıfırlıyordu; (2) ağır S108 paftası yavaş ortamda her değişiklikte saniyelerce çizildiği için 5
     sn'lik `expect.poll` yetmiyordu. → her çizim yeni tuvallere yapılır, yalnızca en son başlayan
     bitince değiş-tokuş edilip gösterilir (`drawSeq`, `compare.ts`); bekleyen kaydırma yalnızca
     bırakınca sıfırlanır; testte piksel beklemeleri 30 sn. Doğrulama: `Emulation.setCPUThrottlingRate`
     6 ile eski kod kırılır, yenisi geçer. Sürükleme sırasında pencere boyutu değiştirilerek yarış her
     ortamda üretilir.
184. **Kullanım sınırı sonrası konteyner yeniden başlayınca Docker yine açılmadı** (§61 ile aynı:
     "timeout waiting for containerd") → `nohup containerd --config … &` sonra `dockerd` (bkz. 207).

### 5.32 Dilim 2.7'de eklenenler

171. **Görüntüleyici koordinatları IFC dünyasından farklı:** web-ifc `COORDINATE_TO_ORIGIN` ile
     geometriyi öteler, Fragments kendi ötelemesini uygular ve eksen Y yukarıdır. Ölçüm (BULGARYBAR,
     eleman 123/150/158; IFC yerleşimi (-0,5; 11,65) m): Fragments konumu = web-ifc ham konumu +
     `getCoordinates()` [0,65; -4,56; 3,55]; web-ifc = (X, Z, −Y). → `viewerToIfc`/`ifcToViewer`
     (`packages/shared/src/bcf.ts`, testte aynı sayılar). Web-ifc'nin koordinasyon matrisi Fragments'in
     ötelemesiyle aynı değildir; Fragments'inki kullanılır.
172. **Sunucu modeli açmadan kamerayı çeviremezdi** → worker dönüştürürken koordinatları türev
     `meta` alanına yazar; `SingleThreadedFragmentsModel` Node'da çalışır (62–698 ms). Kökten
     `import('@thatopen/fragments')` bulunamaz; denemeler `apps/worker`'dan.
173. **fast-xml-parser'da yorum metni de `<Comment>` (Comment > Comment)**: dizi yapılan öğe
     listesinde iç öğe de dizi oldu, metin kayboldu → `isArray` `jpath` ile iç öğeyi dışlar. 2.1'de
     `Viewpoints` yinelenen öğe, 3.0'da kapsayıcı: 3.0'da dizi içinden `ViewPoint` okunur. 2.1
     etiketleri yinelenen `<Labels>metin</Labels>`, 3.0'da `<Labels><Label>`.
174. **XSD doğrulamasında yakalananlar:** 3.0'da kamera zorunlu (2.1'de değil) → kamerasız bakış
     noktası 3.0'da `.bcfv`'siz, yalnızca anlık görüntüyle yazılır; 3.0'da `DefaultVisibility`
     varsayılanı `false` → açıkça `true`; 2.1'de görüş açısı 45–60. XSD'ler (buildingSMART BCF-XML,
     release_2_1/3_0) lisansı belirsiz olduğundan depoya konmadı; doğrulama yerelde xmllint ile.
175. **Mutasyon: içe aktarmada "görünmeyen tip" ve "BCF'den gelen Issue özgün kimlikle dışa
     aktarılır" denetimleri testsiz kaldı** (rastgele tip kimliği yine 400 veriyordu) → gerçek ama
     görünmeyen tip ve geri dışa aktarma testi.
176. **E2E'de indirilen dosya sonraki testte yoktu** (bağlam kapanınca Playwright siler) →
     `download.saveAs(tmpdir)`. BCF e2e görüntüleyici kancasına dayanmaz (eleman GUID'i örnekten),
     prod yığınına karşı da koşar.
177. **Gerçek Revit ile gidiş-dönüş henüz denenmedi** (Faz 2 bitti tanımı): dosyalar şemaya uygun,
     ancak Revit/BCF Manager'da açılması kullanıcı denemesi ister (açık risk, §4).

### 5.31 Dilim 2.6c'de eklenenler

165. **Mutasyon: toplu işlemde "başka projenin Issue'su" denetimi kaldırılınca test kırılmadı** —
     test rastgele kimlik kullanıyordu (§141'in tekrarı). → kişinin gerçekten görebildiği başka
     projedeki Issue ile test; Issue silinmeden kalmalı.
166. **Mutasyon: dışa aktarma seçimi yerine sorgu gönderilince e2e kırılmadı** — yalnızca dosya adı
     ve imzası denetleniyordu. → `waitForRequest` ile gövdedeki `ids` doğrulanır (sunucunun seçimi
     uygulaması entegrasyon testinde, XLSX exceljs ile, PDF pdf.js ile geri okunur).
167. **pdfkit'te alt kenar boşluğuna yazılan alt bilgi yeni sayfa açtırır** → alt bilgi yazılırken
     sayfanın alt boşluğu geçici olarak 0 yapılır (`finish`, `reports.ts`).
168. **Yazı tipi dosyası paket olarak:** `@expo-google-fonts/noto-sans` (OFL) API bağımlılığı;
     yolu `createRequire(import.meta.url).resolve(...)` ile bulunur. Bağımlılık olduğu için tsup
     gömmez ve `pnpm deploy --prod` üretim imajına koyar (e2e prod yığınında rapor indirir). Kökten
     `import('exceljs')` bulunamaz (yalnızca `apps/api` bağımlılığı) — denemeler `apps/api`'den.
169. **pdfkit 0.21.0 iki haftalık değildi** → 0.20.2'ye sabitlendi.
170. **Playwright ad eşleşmeleri yine alt dize:** "Süzgeçler" ↔ "Kayıtlı süzgeçler", süzgeç adı ↔
     "… süzgecini sil" → `exact: true`. Hızlı süzgeç artık Mantine `Chip` (gizli input): eski
     `getByLabel(...).check()` yerine metne tıklanır.

### 5.30 Dilim 2.6b'de eklenenler

160. **Zod 4'te varsayılanlı şemanın `.partial()`'ı PATCH'te verilmeyen alanları varsayılana
     çekebilirdi** (şablon güncellemesi `{active:false}` başlığı silebilirdi). → güncelleme şeması
     varsayılansız ortak gövdeden (`templateBase.partial()`), oluşturma ayrı `.extend` ile varsayılanlı.
     `exactOptionalPropertyTypes` altında `undefined` değerler birleştirmeden önce süzülür.
161. **Birleştirilen şablon nesnesi `id`'yi de taşıyordu** ve JSON `data`'ya yazılacaktı → `data`
     şemayla (`issueTemplateFieldsSchema.omit({typeId})`) ayrıştırılır, bilinmeyen alan atılır.
162. **Paylaşılan yanıt şemasına alan eklenince web birim testinin sahte yanıtı ayrıştırılamadı**
     (`issueTypes` yok → satır hiç çizilmedi, "Unable to find element"). → sahte yanıta alan eklendi;
     şema değişikliğinde `apps/web/src/**/*.test.tsx` sahteleri de gözden geçirilir.
163. **Silinen Issue'nun işaretlemesi:** Prisma'da isteğe bağlı ilişki süzgeci
     `NOT: { issue: { is: { deletedAt: { not: null } } } }` (bağlantısızları da tutar); tekil
     yüklemede `row.issue?.deletedAt` → 404.
164. **Silme yetkisi işaretleme testinde 403 verdi:** Issue'yu başka kişi açmıştı; "tüm görünürlük"
     yalnızca kendi oluşturduğunu siler (Forma) — test yöneticiyle siler.

### 5.29 Dilim 2.6a'da eklenenler

155. **Kök neden FK'si `Restrict` ile proje silinemezdi:** proje silinince kök nedenler de zincirleme
     silinir; `RESTRICT` anında denetlendiği için Issue satırı henüz dururken hata verir. → `NoAction`
     (deyim sonunda denetlenir); kullanılan kök neden silme isteği API'de 409. Test `afterAll`'u
     kök neden kullanan Issue'lu projeyi siler.
156. **Araç seviyesi `admin` izinle verilemez** (yalnızca proje yöneticisi) — ilk entegrasyon testi
     "yönetici" kişiye izinle `admin` vermeye çalıştı, 403 aldı. → ayarlar testi proje yöneticisiyle;
     `manage` seviyesinin ayarlara 403 aldığı da sınanır.
157. **Ayarlar sayfasında iki "Kategori ekle"** (tip ve kök neden kategorisi) var olan e2e'yi
     belirsizleştirirdi → kök neden düğmesi "Kök neden kategorisi ekle".
158. **Issues sayfasında iki "Durum" seçicisi** (liste süzgeci + çekmece): Playwright yine
     "reading 'includes'" hatası verdi (§151 ile aynı, çoklu eşleşme) → çekmeceyle sınırlandı.
159. **Kural sonradan gelince eski Issue kilitlenmesin:** zorunluluk güncellemede "önceden eksik
     olmayan bir alan eksik kaldı mı" diye denetlenir; yayımlarken (taslaktan çıkış) hepsi aranır.
     Yalnızca durum değiştiren atanan bu yüzden engellenmez.

### 5.28 Dilim 2.5b'de eklenenler

150. **"İşaretle" düğmesi "İşaretlemeler (n)" ile de eşleşti** (Playwright ad eşleşmesi alt dize) →
     e2e'de `exact: true`. Yeni düğme eklerken var olan adların öneki olup olmadığına bakılır.
151. **Playwright `boundingBox` içinden "Cannot read properties of undefined (reading 'includes')"**
     verdi: aslında iki eşleşme vardı (pin + seçili işaretleme panelindeki aynı adlı Issue
     bağlantısı); katı mod hata iletisini üretirken SVG öğesinde çöktü. → pin tuval içinde aranır.
152. **Pin bulutun ölçülen kutusundan 8 px aşağıda:** bulut yayları kutunun dışına taşar, ölçülen
     kutu yay kadar büyük. Pin doğru yerde (kutunun üst kenarı); test toleransı yay boyuna göre.
153. **Bağlama hatası sırası:** bağlı (yayımlanmış) işaretlemeyi tekrar bağlamada önce yetki (403)
     dönüyordu; "zaten bağlı" (409) daha açıklayıcı → denetim sırası değişti.
154. **Yerelde tam e2e koşusunda `uploads.spec` "iptal" testi bir kez kaçtı** (S3 isteği 5 sn
     geciktirilip iptal ediliyor; paralel yükte zamanlama). Tek başına 3/3, tam koşu tekrarında
     geçti; CI'da tek işçi + 1 yeniden deneme var. Tekrarlarsa gecikme yerine istek bekletilecek.

### 5.27 Dilim 2.5a'da eklenenler

145. **Sığdırılmış büyük paftada işaretlemeler kılcal, metin okunmaz çıktı** (ekran görüntüsünde
     %22 ölçek: 2 nokta kalınlık 0,4 px, 14 nokta yazı 3 px; bulut yayları kesik çizgi gibi). Sebep:
     kalınlık/yazı sayfa noktası olarak saklanıp ölçekle çarpılıyordu. → araç çubuğu değeri ekran
     pikseli kabul edilir, çizim anındaki ölçeğe bölünerek saklanır (`styleForScale`); en az 1 px
     çizgi; bulut yayı kalınlıkla orantılı. Şema sınırları buna göre genişletildi.
146. **E2E'de işaretlemenin kutusu 5 px kaymış ölçüldü:** grubun kutusu görünmez, kalın isabet
     alanını (seçmeyi kolaylaştırır) da içeriyor. → testte görünen ilk şeklin kutusu ölçülür.
147. **Playwright metne tıklayamadı** ("element intercepts pointer events"): metin `pointer-events:
none`, üstünde isabet alanı var. → koordinatla tıklanır (kullanıcı için davranış doğru).
148. **Taşıma sırasında SVG her karede yeniden kurulduğu için pointer capture kayboluyordu** →
     taşıma/boyutlandırmada pencere dinleyicileri kullanılır (`startMove`).
149. **Mutasyon: listedeki SQL süzgeci (`published OR mine`) kaldırılınca test kırılmadı** — kural
     ayrıca `canMarkup` ile süzülüyor (iki katman, bilinçli). Her katman tek başına yeterli.

### 5.26 Dilim 2.4b'de eklenenler

142. **3B'de "Issue ekle" sonrası tıklama boşa düştü** (e2e: "Yeni Issue" açılmadı): yerleştirme
     ipucu metni tuvalin üstüne satır olarak ekleniyor, tuval aşağı kayıp yeniden boyutlanıyordu;
     tıklanan piksel artık modele isabet etmiyordu (kullanıcı için de nişan kayar). → ipucu tuval
     üstünde `pointer-events: none` katman (`ViewerPage.tsx`); düzen değişmez.
143. **E2E yükleme bitmeden sayfadan çıktı:** `setInputFiles` sonrası hemen `goto` yüklemeyi kesti.
     → `upload-<ad>` satırının `data-status="done"` olması beklenir, sonra görüntüleyici açılır.
144. **Pin konumu 3B'de neye göre doğrulanır:** CSS2D etiketi `center (0.5, 1)` ile alt-orta ucu
     dünya noktasına bağlar; e2e tıklanan pikselle pin ucunu ±3 px karşılaştırır, kamera
     `__cdeViewer.getCamera()` ile "Pine git"/"Modelde göster" sonrası kayıtlıyla eşleşir.
