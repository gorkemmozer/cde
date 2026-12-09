# Ahen Project Center (APC) – Yerel Ortak Veri Ortamı

Ürün adı **Ahen Project Center** (kısa: APC; kod adı `cde`, ADR 0031). ACC alternatifi: Files, Issues, RFI, Forms ve RVT/IFC/SKP/DWG/PDF görüntüleme + ölçü.
Tamamen yerel sunucuda çalışır; dış bulut servisine bağımlılık eklenmez.

## Yığın

- pnpm + Turborepo monorepo, TypeScript strict (TS 6.0'a sabit, bkz. docs/adr/0002)
- web (`apps/web`): React 19, Vite, Mantine, TanStack Query
- api (`apps/api`): Fastify 5, Zod 4 (fastify-type-provider-zod), Prisma, PostgreSQL
- worker (`apps/worker`): BullMQ 6 + ioredis (Redis); IFC → Fragments dönüştürücü (That Open 3.6)
- veritabanı (`packages/db`): Prisma şeması, migration'lar ve client (API ve worker paylaşır)
- dosya deposu: SeaweedFS, yalnızca S3 API ile (MinIO değil, bkz. docs/adr/0003)
- ortak (`packages/shared`): Zod şemaları, roller, yetki fonksiyonları
- sunucu yetki hesapları (`packages/access`): API ve worker ortak; veritabanından okuyup `@cde/shared` kurallarına verir
- 3B görüntüleyici (`packages/viewer3d`): That Open sarmalayıcısı, framework'ten bağımsız `createViewer3d`
- 2B görüntüleyici (`packages/viewer2d`): pdf.js 6.5, `createPdfViewer` (ölçü yok; DWG ölçüsü Faz 2'de bunun üzerine)
- kimlik: Keycloak OIDC

## Komutlar

- `pnpm dev` – tüm uygulamalar
- `pnpm test` – Vitest birim testleri (altyapı gerektirmez)
- `pnpm test:int` – entegrasyon testleri (`*.int.test.ts`; `infra:up` + `db:deploy` gerekir)
- `pnpm db:migrate --name <ad>` – şema değişikliğinden yeni migration (+ client üretimi); `pnpm db:deploy` – migration'ları uygula
- `pnpm db:check` – şema ile migration'lar uyumlu mu (CI'da çalışır); `pnpm db:diff --name <ad>` – etkileşimsiz
  migration üretimi
- `pnpm e2e` – Playwright uçtan uca testleri (`apps/web/e2e`; altyapı + `db:deploy` gerekir,
  API, worker ve web'i kendisi başlatır; `E2E_BASE_URL=http://localhost:8080` ile Caddy üzerinden)
- `pnpm lint && pnpm typecheck` – her commit öncesi
- `pnpm format` – Prettier
- `pnpm infra:up` / `infra:down` / `infra:reset` (volume'ları siler) – altyapı
- `pnpm infra:smoke` – altyapı yapılandırma testi
- Pilot/üretim (ADR 0012, `docs/pilot-kurulum.md`): `docker-compose.prod.yml` + `.env.prod`
  (`scripts/prod-init.sh`); test için `scripts/prod-test-up.sh` (iç CA, Mailpit, test kullanıcıları),
  `scripts/prod-smoke.mjs`; e2e prod yığınına karşı `E2E_EXTERNAL=1 E2E_BASE_URL=https://cde.ornek.test
E2E_IGNORE_HTTPS_ERRORS=1 E2E_PASSWORD=…`; yedek `scripts/backup.sh` / `restore.sh`

## CI

`.github/workflows/ci.yml` her push ve PR'da iki iş çalıştırır: `checks` (format, lint, typecheck,
birim testleri, build) ve `integration` (docker compose, `infra:smoke`, `db:deploy`, `db:check`,
`test:int`, `e2e`) ve `production` (üretim imajları, prod compose, duman testi, prod'a karşı e2e).
Bir iş kırmızıyken dal `main`'e birleştirilmez. Yalnızca `spikes/` değişen push'ta CI çalışmaz
(`paths-ignore`); deneme kodu ile ürün/belge değişiklikleri ayrı commit'lerde gönderilir. Ürün
kodu `spikes/`'ten içe aktarmaz.

## Kurallar

- Her API uç noktası Zod şeması + yetki kontrolü + test ile gelir
- API rotaları varsayılan olarak kimlik doğrulamalıdır; yalnızca gerçekten herkese açık rota
  `config: { public: true }` alır (bkz. docs/adr/0005). Kimlik doğrulama `preParsing` kancasında:
  rota düzeyindeki hız sınırı (`@fastify/rate-limit`, kişi/IP başına) ondan önce çalışır
- Üretimde `loadConfig` geliştirme sırlarını, parolasız Redis'i ve `http` issuer/S3 adresini
  reddeder; yeni bir sır/adres eklenirse `productionProblems`'e de eklenir
- Web yapılandırması çalışma anında `/config.js` (`window.__CDE_CONFIG__`, üretimde Caddy üretir);
  yeni bir web ayarı `apps/web/src/config.ts` + `infra/prod/Caddyfile`'a eklenir, `VITE_*`'ye değil
- Yalnızca geliştirmede olan kancalara (`window.__cdeViewer`) dayanan e2e testi
  `E2E_EXTERNAL`'da atlanır
- API dış bağımlılıkları `buildApp(deps)` ile enjekte edilir; birim testleri `src/test/helpers.ts`
  ile (yerel JWKS, sahte depolar), DB'ye dokunan davranış `*.int.test.ts` ile test edilir
- Web'de API çağrıları `apiFetch` + `packages/shared` şemasıyla doğrulanır; TanStack Query
  hook'ları `apps/web/src/api/hooks.ts`'te. Tüm sayfalar `RequireAuth` arkasındadır
- Turborepo `transit` görevi: workspace paketi değişince bağımlıların lint/typecheck/test
  önbelleği geçersiz olur; yeni bir kontrol görevi eklenirse `dependsOn: ["transit"]` alır
- Turborepo strict env modundadır: görevlerin okuduğu yeni ortam değişkeni `turbo.json`'a
  (`globalPassThroughEnv` veya build için `env`) eklenmelidir
- Prisma `packages/db`'de; client `packages/db/src/generated/prisma` altında üretilir (git'e girmez),
  her yerde `import { … } from '@cde/db'`
- `@cde/db`'yi kullanan uygulama (api, worker) `@prisma/client` ve `@prisma/adapter-pg`'yi kendi
  bağımlılığı olarak da listeler: tsup uygulamada listelenmeyen paketleri gömer ve gömülen `pg`
  ESM'de çalışmaz ("Dynamic require of events"). CI'da build edilmiş API'nin açıldığı denetlenir
- Yarım kalan yüklemeler 24 saat sonra worker'da `sweepStaleUploads` ile iptal edilir
- Kullanıcı adlarını içeren CSV dışa aktarımı `neutralizeFormula` ile (CSV enjeksiyonu)
- Türev (derivative) durumları: `pending → processing → ready`, hata: son denemede `failed`;
  worker `processConvert` ile işler, takılanları `sweepPending` yeniden kuyruklar
- Şemalar API ve web arasında paylaşılıyorsa `packages/shared` içinde tanımlanır
- Yetki modeli ADR 0010: proje yöneticisi (`isAdmin`) + klasör seviyeleri
  `none < view < download < upload < edit < manage`, hedef kişi/rol/şirket/tüm üyeler; alt klasöre
  iner, orada yalnızca yükselir. Kurallar `packages/shared/src/permissions.ts` (`canProject`,
  `canFolder`, `folderLevels`), API'de `requireProjectAccess` / `requireFolderAccess` /
  `projectFolderLevels` (`apps/api/src/access`). Üye olmayana ve görünmeyen klasöre 404, görünen
  ama seviyesi yetmeyene 403. Liste ve arama da görünmeyen klasörleri süzer
- Yeni üye yetki verilmeden hiçbir klasörü görmez; şirket ve roller kurum düzeyidir
  (`/companies`, `/roles`), üyenin projede tek şirketi, birden çok rolü olur
- Veri değiştiren her işlem aynı transaction içinde `audit()` ile kaydedilir (yükleme oturumları
  dahil: `upload.start/abort/reject/expire`); 403'ler API günlüğüne `access denied` yazılır
- Beklenen hatalar `HttpError` (`apps/api/src/http/errors.ts`) ile fırlatılır; mesaj arayüzde
  gösterilir, İngilizcedir (`notFound('File')` → "File not found"); Zod iletileri de İngilizce
- Dosyalar API üzerinden değil, S3 presigned multipart ile yüklenir (bkz. docs/adr/0009); S3 işlemleri
  `FileStorage`, kuyruk `JobQueue` arayüzüyle (`apps/api/src/infra`) — rotalar S3/BullMQ'yu doğrudan kullanmaz
- Presigned URL'ler `S3_PUBLIC_ENDPOINT` ile imzalanır (tarayıcının gördüğü adres)
- Kuyruk adları ve iş şemaları `packages/shared/src/queues.ts`'te; API ve worker oradan alır
- S3Client her zaman `forcePathStyle: true, requestChecksumCalculation: 'WHEN_REQUIRED'` ile
  oluşturulur; yoksa presigned yüklemeler `400 BadDigest` verir
- Dönüştürme işleri idempotent olmalı; aynı sürüm iki kez işlenebilir
- Arayüz dili İngilizce (İngiliz yazımı, cümle düzeni, tarih gün/ay/yıl `08/12/2026 14:20`), kod ve
  commit mesajları İngilizce; kullanıcı verisi (ad, klasör, dosya) Türkçe kalır. Geçiş U6'da
  tamamlandı (ADR 0031): yeni arayüz metni, API/Zod iletisi ve e-posta İngilizce yazılır; metin
  değişince birim ve e2e testleri de güncellenir. Belgeler (ADR, roadmap) Türkçe kalır
- Arayüz Tasarım Sistemi 2'ye göre (ADR 0031): renk/ölçü token'dan (`apps/web/src/theme/tokens.css`,
  açık ve koyu), Mantine `apcTheme` (`apps/web/src/theme/theme.ts`), IBM Plex yerel (`@fontsource`,
  Google Fonts yok). **Büyük harfe çevirme yok** (`text-transform: uppercase` Türkçede İ'yi bozar).
  Kodlar ve sayılar (`BGK-24`, `#128`, `v4`) mono. Kabuk: üst bar yok, `Sidebar` + `.apc-sheet`.
  Sayfa bileşenleri `apps/web/src/components/apc/` (`PageHeader`, `Segmented`, `Inspector`,
  `PropertyList`, `BulkBar`…; stiller `theme/components.css`); Ctrl K komut paleti
  `layout/CommandPalette.tsx` (sonuçlar saf `palette.ts` `paletteResults`, yeni uç nokta yok); sayfa başlığı `ProjectLayout`
  `TITLES`'ta (`PageHeader` + `.apc-page-content`) ya da sayfanın kendi `PageHeader`'ında; proje
  ayarları tek sayfada `SettingsSection` bölümleri. e2e: modüle `sidebarLink`, klasör menüsü
  `folderAction`, dosya inspector'ı `openFile`; bir etiket diğerinin önekiyse `exact: true`
  Hiçbir satıcının (Autodesk/Forma/ACC…) adı, logosu, simgesi, yazı tipi, renk şeması, metni ya da
  birebir düzeni kopyalanmaz; `docs/reference/` yalnızca kapsam içindir
- Ad alanı olan tablolarda `nameSearch = searchKey(name)` her oluşturma/yeniden adlandırmada yazılır
  (Türkçe küçük harf, aksansız, ı→i); arama `contains` ile bu sütunda yapılır
- Ada göre sıralama veritabanında değil `sortByName` / `trCollator` (`@cde/shared`) ile yapılır;
  PostgreSQL bayt sırası Ç, Ğ, İ, Ö, Ş, Ü'yü sona atar
- React'te `onChange` içinde `e.currentTarget.value` önce değişkene alınır; state güncelleyici
  fonksiyonun içinde okunmaz (olaydan sonra `null` olur)
- Playwright tarayıcısı `LANG=C.UTF-8` ile başlatılır (`playwright.config.ts`); aksi halde Chromium
  Türkçe `filename*` indirme adlarını çözemez ve "download" yapar
- 3B görüntüleyicide `OBF.RendererWith2D` kullanılır (ölçü etiketleri CSS2D); Playwright WebGL için
  SwiftShader bayraklarıyla başlar. Geliştirmede görüntüleyici `window.__cdeViewer` ile e2e'ye açıktır
- Görüntüleyici sayfaları `React.lazy` ile ayrı parça; ağır bağımlılıklar `vite.config.ts`
  `optimizeDeps.include`'da (`'@cde/viewer2d > pdfjs-dist'` gibi iç içe sözdizimi)
- Görüntüleme `GET /versions/:id/view-url` (audit `version.view`), indirme `/download`
  (audit `version.download`, `Content-Disposition: attachment`) — karıştırılmaz. `view-url` yalnızca
  `isBrowserViewable` (PDF) dosyada; diğerlerine 403 (`view` seviyesine orijinal bayt verilmez).
  3B görüntüleme türev uç noktasıyla, o da `version.view` yazar
- Dosyaya bağlı uç noktada erişim `requireDocumentAccess` ile (yalnızca yolda görünen klasördeki
  dosya 404, görünen ama seviyesi yetmeyen 403); `requireFolderAccess` doğrudan kullanılmaz
- İçerik türü istemciden alınmaz: `contentTypeFor(fileName)` (güvenli liste; HTML/SVG/XML
  `application/octet-stream`). Presigned GET yanıt türünü ve `Content-Disposition`'ı sabitler
  (stored XSS). GET adresleri 5 dk (`PRESIGN_TTL_SECONDS`), parça adresleri 1 saat
- Dosya satırını değiştiren işlem, kilit/silinme denetimini transaction içinde
  `lockDocumentRow` (`SELECT … FOR UPDATE`) ile güncel satırda yeniden yapar
- Üye ekleme yalnızca doğrulanmış e-postayla (`users.email_verified`, token `email_verified`)
- Asenkron işlem tetikleyen kontrollü onay kutuları/anahtarlar iyimser güncellenir (önce state)
- Mantine `Select`/`MultiSelect` testlerde `combobox` rolüyle bulunur (`textbox` değil); seçenekler
  DOM'da gizli durur, açılan kutunun `aria-controls` listbox'ı içinde aranır
- Klasör yetkileri: `GET/PUT/DELETE /folders/:id/permissions` (klasörde `manage`); alt klasörde
  devralınandan düşük seviye verilemez; saf hesaplar `apps/api/src/permissions/panel.ts`
- Dosya işlemleri ADR 0011: kural `decideDocumentAction` (`packages/shared`), API'de
  `assertDocumentAction` (403 / kilit 423). Silme yumuşaktır (`deletedAt`); silinen klasörün altı
  `projectFolderLevels().hidden` ile görünmez. Kopya ve "güncel yap" S3 nesnesini paylaşır:
  bir nesne, onu gösteren sürüm varken silinmez
- Araç yetkileri ADR 0013: `ToolPermission` (hedef kişi/rol/şirket/tüm üyeler, en yükseği;
  **varsayılan yok**), kurallar `packages/shared/src/tools.ts` + `records.ts` (`canViewRecord`,
  `canRecord`, `canAssignTo`), API'de `loadToolLevel`. Araç kayıtları ortak `records` tablosu +
  aracın kendi tablosu; numara/bildirim `apps/api/src/records/service.ts` (`createRecord`,
  `withRecordRetry`, `notifyRecord` aynı transaction'da, `queueEmails` commit sonrası)
- Issues (2.3): API `apps/api/src/routes/issues.ts` + `issues/service.ts`; görünür olmayan Issue
  (ve eki) 404 (`loadVisibleIssue`). Ekler dosya yükleme akışını kullanır: `uploads` klasör **ya da**
  kayıt hedefler (`authorizeTarget`), tamamlanınca ek oluşur. Varsayılan tipler ilk erişimde
  `ensureIssueTypes` ile (advisory lock) kurulur
- Oluşturma uç noktaları gövde döner (en az `{ id }`), silme `204`: `apiFetch` 204 dışını JSON okur
- Issues arayüzü `apps/web/src/pages/project/issues/`; sekme yalnızca araç yetkisi olana görünür.
  Liste sayfası kendi `PageHeader`'ı + `FilterChips` (çip mantığı `issueChips` vb. saf, testli) +
  `IssueInspector` (görüntüleyicide de, `viewer` bağlamıyla). Görüntüleyici kabuğu
  `components/apc/Viewer.tsx` (`ViewerHeader`, `ViewerDock`, `ViewerCard`, `ViewerHint`). Takvim günü `formatDay` (UTC kayması yok)
- Yeni migration `pnpm db:diff --name <ad>` ile (boş/erişilemezse klasör oluşmaz); gözden geçir,
  `pnpm db:deploy && pnpm db:check`. Elle `migrate diff > dosya` yapılmaz (boş migration "uygulanır")
- Issue yerleşimi (2.4): PDF'te sayfa + sayfa oranı (0–1, sayfanın kendi yönünde); yalnızca dosyayı
  görebilene gösterilir (`placementHidden`). Pinler `@cde/viewer2d` `setPins`/`setPlacing`/`focus`.
  Modelde (2.4b) `data` JSON: nokta + kamera + IFC GUID; `@cde/viewer3d` `place` aracı/`onPlace`,
  `setPins` (CSS2D), `getCamera`/`setCamera`. Tuval üstü ipuçları katman olur (düzeni kaydırmaz)
- 2B işaretleme ADR 0014: `markups` (sürüm + sayfa, sayfa oranı), kural `canMarkup` (yayımlanmamışı
  yalnızca oluşturan görür, yönetici dahil); yeni sürüm oluşturan her yol `promoteMarkups` çağırır.
  Kalınlık/yazı boyutu sayfa noktası; araç çubuğu değeri ekran pikseli → `styleForScale`.
  `@cde/viewer2d` SVG katmanı (`data-markup`), e2e'de görünen şeklin kutusu ölçülür
- İşaretlemeden Issue (2.5b): `createIssueSchema.markupIds` → `assertLinkableMarkups` + aynı
  transaction'da `linkMarkups` (bağlanan yayımlanır); işaretlemenin `issue` alanı yalnızca Issue'yu
  görebilene (`issueVisibility`). Pin `markupAnchor` noktasına
- Issue ayarları ADR 0015 (2.6a): `GET /projects/:id/issue-config` (tipler + `fields`, etkin durumlar,
  kök nedenler, özel alanlar; `ensureIssueConfig` tohumlar), ayar uç noktaları
  `apps/api/src/routes/issue-settings.ts` (`requireIssueAdmin`). Özel alan değeri `issues.custom`
  (`mergeCustomValues`, `validateCustomValue`); zorunluluk `missingRequiredFields` — yayımlarken
  hepsi, düzenlemede yalnızca yeni eksik. Kullanılan kök neden/alan silinmez (409), pasife alınır
- Issue 2.6b (ADR 0016): tipe göre görünürlük `tool_permissions.all_issue_types/issue_type_ids`
  → `visibleIssueTypes`; Issue kuralları `issueState(row, access)` ile (`recordState` doğrudan değil:
  `typeVisible` gerekir). Silme `POST /issues/:id/delete`, geri yükleme `/restore`; silinen
  düzenlenmez (409), işaretlemeleri gizlenir. Şablonlar `issue_templates` (`toTemplate`), form
  `IssueForm mode="template"`. Varsayılanlı Zod şemasından PATCH şeması türetilmez
- Issue listesi 2.6c (ADR 0017): sorgu `issueListQuerySchema` + `matchIssue`/`sortIssues`
  (`packages/shared/src/issue-list.ts`, API ve web ortak); API'de liste ve dışa aktarma `listIssues`
  ile (görünürlük tek yerde). Raporlar `apps/api/src/issues/reports.ts` (exceljs, pdfkit + Noto Sans
  `@expo-google-fonts/noto-sans`); hücre metni `neutralizeFormula` (`@cde/shared`). Dosya yanıtını
  web `apiDownload` + `saveBlob` ile indirir. Toplu işlem her kaydı ayrı denetler, sonucu döner
- BCF 2.7 (ADR 0018): okuma/yazma `apps/api/src/bcf/bcf.ts` (2.1 ve 3.0; yazılan XML XSD'ye uygun
  kalmalı), koordinat dönüşümü `viewerToIfc`/`cameraToBcf` (`@cde/shared`, görüntüleyici = web-ifc +
  `derivatives.meta.coordinates`, web-ifc = IFC (X, Z, −Y)). İçe aktarma görüntüleyicide: yerleşimi
  istemci hesaplar (`viewer.elementPoint`/`centerPoint`), dosya JSON'da base64 (`bodyLimit` rota
  düzeyinde). Yeni Fragments türevleri `meta` alır; eskiler worker taramasında tamamlanır
- Karşılaştırma 2.9 (ADR 0019): `@cde/viewer2d` `createPdfCompare` (birleştirme modlarıyla renk;
  tuval `data-testid="compare-canvas"`, e2e pikselleri sayar), sayfa `ComparePage.tsx`; adres
  parametreleri tek `setSearchParams` çağrısında güncellenir (art arda çağrılar birbirini ezer)
- Dosya öznitelikleri 2.10a (ADR 0020): tanım proje düzeyi (`file_attributes`), klasör ayarı
  `folder_attributes` yalnızca `own_attributes` klasörde, diğerleri en yakın üstten devralır
  (`attributeSource`); değer sürüme bağlı (`version_attribute_values`), yeni sürüm oluşturan her yol
  `promoteAttributes`/`copyAttributeValues` çağırır. Yazma eylemi `editAttributes`; uç noktalar
  `apps/api/src/routes/file-attributes.ts`, arayüz `pages/project/FileAttributes.tsx`
- Klasör aboneliği ve dosya etkinlikleri 2.10b (ADR 0021): yeni dosya/sürüm oluşturan yükleme ve
  kopya yolları transaction içinde `notifyFolderSubscribers` çağırır, e-postayı commit sonrası
  `queueEmails(…, { delayMs: FILE_EMAIL_DELAY_MS })` ile kuyruklar (aynı kişi+klasör bildirimleri
  birleşir). Etkinlik listesi `audit_logs`'tan (`FILE_ACTIVITY_LABELS`); dosyaya yeni bir denetim
  eylemi eklenirse oraya da eklenir. Arayüz `pages/project/FileActivity.tsx`
- Toplu indirme 2.10c (ADR 0022): `POST /projects/:id/zip-downloads` tek kullanımlık bilet döner,
  tarayıcı `openDownload` ile herkese açık `GET /downloads/:bilet`'i açar (gezinme başlık gönderemez);
  ZIP `planZip` (yetki burada, indirmede yeniden) + `archiver` ile S3'ten akışla, dosyalar sırayla
  açılır. Büyük dosya yanıtı `fetch` + blob ile alınmaz
- PDF dışa aktarma 2.10d (ADR 0023): `POST /projects/:id/pdf-exports` aynı bilet (`kind: 'pdf'`);
  `exportPdf` (pdf-lib) şekilleri görünen sayfa uzayında `displayMatrix` ile çizer (döndürülmüş
  sayfa), yazı tipi tam gömülür (`subset` glifleri düşürür). Görünürlük `overlayLoader`'da
  görüntüleyiciyle aynı kurallarla; işaretleme türü eklenirse `drawMarkup`'a da eklenir
- Damgalar 2.10e (ADR 0024): şablon `stamp_templates`; damga `kind: 'stamp'` işaretlemesi, yalnızca
  `POST /versions/:id/stamps` ile (içerik sunucuda çözülüp şekle dondurulur); yalnızca taşınır
  (`sameStampMove`), yayımdan kaldırılmaz, `promoteMarkups` atlar. Satır/boyut `stampTextLines` /
  `stampBoxSize` görüntüleyici, önizleme ve PDF'te ortak
- İşlem kaydı 2.11a (ADR 0025): `GET /projects/:id/activity` yalnızca proje yöneticisi; yeni bir
  denetim eylemi eklenirse `ACTIVITY_ACTION_LABELS` ve gerekirse `ACTIVITY_CATEGORY_PREFIXES`'e de
  eklenir (birim testi bilinen her eylemin tek kategoriye düştüğünü denetler). Üye çıkarılınca
  kilitleri açılır
- Proje ayarları ve bildirim tercihleri 2.11b (ADR 0027): `PATCH /projects/:id` (yönetici, verilmeyen
  alan değişmez), görsel base64 + `sniffImageType`; tarih/gün hesapları projenin `timeZone`'unda
  (`zonedDayStart`). Bildirim oluşturan her yol e-posta alanlarını `emailModes` + `emailFields` ile
  yazar (proje geneli anahtar, konu modu, günlük özet `emailDigest`); yalnız anında olanlar kuyruğa
- Konumlar 2.11c (ADR 0028): proje ağacı `locations` (`packages/shared/src/locations.ts`), uç
  noktalar `apps/api/src/routes/locations.ts` (okuma üyelere, değişiklik yöneticiye; Issue'da
  kullanılan alt ağaç silinmez, 409). Issue `locationId` → API `location { id, path, ids }`
  (`toIssues`), süzgeç `locationIds` alt konumları kapsar; standart alan `location`
- RFI 3.1a (ADR 0030): kurallar `packages/shared/src/rfis.ts` (`rfiTransitions` = Forma'nın iki iş
  akışı tablosu, `ballInCourt`, `canViewRfi`, `canRespondRfi`, `canEditRfi`), API
  `apps/api/src/routes/rfis.ts` + `rfis/service.ts` (`rfiAccess`, `loadVisibleRfi` görünmeyene 404).
  Ball in court durumdan hesaplanıp her yazışta `assignee` katılımcısına yazılır (`syncBallInCourt`);
  geçiş/yanıt/atlama satır kilidinde güncel durumla yeniden denetlenir (409). Yeni katılımcı türleri
  `manager/coordinator/reviewer/optional_reviewer`; konum RFI'da kullanılıyorsa da silinmez
- RFI arayüzü 3.1b: `apps/web/src/pages/project/rfis/` (`RfisPage`, `RfiInspector` (`RfiDrawer.tsx`), `RfiForm`;
  U2c: Issues ile aynı düzen, çipler `rfiChips`);
  sekme `tools/me` `rfis` seviyesine göre. Düzenleme yalnızca değişen alanları gönderir
  (`changedRfiFields`). Ayarlarda araç yetki paneli tek bölge (`section`, aria-label
  "<araç> yetkileri"): testler o bölge içinde arar
- RFI 3.1c: ekler Issue ile ortak (`apps/api/src/records/attachments.ts` `attachmentAccess` kaydın
  aracına göre; web `components/RecordAttachments.tsx`), RFI kuralı `canAttachRfi`. Dosya
  referansları `record_references`: görmediği dosya 404, ad yalnızca klasörünü görebilene (etkinlikte
  kimlik). Ek şeması `packages/shared/src/attachments.ts` (döngüsel içe aktarma olmasın). Ayarlar
  `RfiSettings`; tip PATCH şeması `updateRfiTypeSchema` (varsayılansız)
- RFI 3.1e: özel alanlar `rfi_custom_fields` + `rfi_types.fields` (`rfiTypeFieldsSchema`) +
  `rfis.custom`; doğrulama Issue ile ortak (`mergeCustomValues`); zorunluluk `rfis/fields.ts`
  `missingFor` (gönderimde hepsi, gönderilmişte yalnızca yeni eksik). Raporlar
  `POST /projects/:id/rfis/export` (`rfis/reports.ts`); ortak rapor yardımcıları
  `apps/api/src/reports/` (`common.ts`, `photos.ts`) — yeni rapor buradan kurulur
- Güvenlik denetimi 2.12 (`docs/denetim/2.12-guvenlik-denetimi.md`, regresyon testleri
  `apps/api/src/security-2-12.int.test.ts`): kimlikle nesne eşleyen her yol (ör. BCF içe aktarma)
  eşleşeni görünürlük ve düzenleme kurallarıyla denetler, görünmeyenin varlığını söylemez; dışarıdan
  gelen zip `unzipLimited` gibi gerçek açılan baytla sınırlanır (başlıktaki boyuta güvenilmez);
  etkinlik/geçmiş verisine dosya adı metin olarak değil kimlikle yazılır ve okumada klasör yetkisine
  göre süzülür; "bekleyen" durumdan tamamlanan satırlar transaction içinde koşullu sahiplenilir
  (`claimUpload`); sayım tabanlı kurallar (son yönetici) satır kilidiyle; dışarıdan gelen dosya adı
  `cleanFileName`
- Sunucu tarafı yetki hesapları (üye öznesi, klasör seviyeleri, kayıt durumu, bildirimin gönderim anı
  denetimi `canStillReceive`) `packages/access` (`@cde/access`) paketindedir; API ve worker ortak
  kullanır, worker'a kopyalanmaz. Ağır işlemler (rapor, BCF, işaretlemeli PDF) `http/heavy.ts`
  kapısından geçer (kişi 1, toplam 3; 429). Hız sınırı kovası yalnızca imzası doğrulanmış token'da
  `sub`, aksi halde IP (`verifyRequest`); `TRUST_PROXY` vekil sayısıdır (üretimde `1`)
- Bildirim cümlesi `recordNotificationText` / `fileNotificationText` (`@cde/shared`): zil, e-posta
  ve günlük özet ortak kullanır; yeni bildirim türü oraya eklenir. Ürünün oluşturduğu varsayılanlar
  (kök klasör "Project Files", Issue tipleri, kök nedenler, RFI tipi "General") İngilizce
- Bildirim e-postası worker'da (`email` kuyruğu, `processEmail` idempotent, gönderimden önce
  `canStillReceive`); `SMTP_HOST` boşsa kapalı. Geliştirmede Mailpit: SMTP `localhost:1025`, gelen
  kutusu http://localhost:8025
- Mantine `Popover` içeriği jsdom'da rol sorgularında gizli sayılır: testte `getByLabelText`/`getByText`
- Mantine `Badge` büyük harf dönüşümü `apcTheme`'de kapalıdır (eski kodda `tt="none"` zararsız)
- Yetkiye bağlı arayüz öğeleri `canFolder(folder.myLevel, action)` / `canProject(project, action)`
  ile gösterilir (`Yeni klasör`, `İndir`, `Üye ekle` …);
  API yine de her isteği kendisi doğrular
- Veritabanı değişikliği = Prisma migration; elle SQL yok
- Önemli kararlar `docs/adr/` altına kısa ADR olarak yazılır
- Bağımlılık sürümleri tam sürüm olarak sabitlenir (`^` yok)
- Workspace paketleri derlenmez, TS kaynağı olarak dışa açılır (`exports: ./src/index.ts`);
  api/worker build'i bunları tsup ile çıktıya gömer
- Örnek dosyalar `samples/` altında; küçükler (< 25 MB) git'te durur ve testlerde kullanılabilir,
  büyükler `samples/large/` altında git dışında tutulur
- `spikes/` deneme kodudur: workspace'e, lint'e ve CI'a dahil değildir; karar ADR'dedir. Karar
  konuları kullanıcının kendi makinesinde çalışan ayrı bir deneme uygulamasıyla denenir (ör.
  `spikes/dwg-app`: Python stdlib sunucu + pdf.js, `baslat.bat`/`baslat.sh`), karardan sonra ürüne
  dilim olarak entegre edilir (deneme kodu kopyalanmaz)

## Geliştirme adresleri (bkz. docs/adr/0004)

| Servis                                     | Adres                                         |
| ------------------------------------------ | --------------------------------------------- |
| Uygulama (Caddy: web + /api)               | http://localhost:8080                         |
| Web (Vite) / API                           | http://localhost:5173 / http://localhost:3000 |
| Keycloak (realm `cde`, konsol admin/admin) | http://localhost:8180                         |
| S3 (SeaweedFS)                             | http://localhost:8333                         |
| PostgreSQL / Redis                         | localhost:5432 / localhost:6379               |
| Mailpit (sahte SMTP / gelen kutusu)        | localhost:1025 / http://localhost:8025        |

Test kullanıcıları: `admin` (proje açabilir: realm rolü `project-creator`), `editor`, `viewer` —
parola `Test1234!` (yalnızca geliştirme). Realm dosyası değişince
`pnpm infra:reset && pnpm infra:up && pnpm db:deploy` (`infra:reset` yalnızca siler). Üretim realm'i
ayrı: `infra/prod/keycloak` (test kullanıcısı yok, adres/SMTP ortamdan); ikisi birlikte güncellenir.
Giriş teması `infra/keycloak-theme/apc` (iki ortam ortak, `loginTheme: apc`; ADR 0031 U4); e2e giriş
yardımcısı `#username`/`#password`/`#kc-login` kimliklerine dayanır, temada korunur.

## Alan sözlüğü

- Project > Folder > Document > Version (her yükleme yeni Version)
- Derivative: bir Version'ın dönüştürülmüş web çıktısı
- Issue / RFI: bir Version'a ve isteğe bağlı konuma (pin) bağlı kayıt

## Hedef kapsam

Ürün, Autodesk Forma'nın **Files, Reviews, Transmittals, RFIs, Meetings, Forms, Issues** ve
**hub/proje yönetimi** özelliklerinin yerel eşdeğeridir. Modül modül özellikler, bugünkü durum ve
fazlar: `docs/kapsam-forma.md`; Autodesk yardım başlıkları: `docs/reference/forma-toc.md`.
Bir modül üzerinde çalışmadan önce bu iki dosya okunur; ayrıntı gerekirse yardım sayfası
okunur (yöntem: `docs/roadmap.md` §5.10). Bulut oturumu `cde` ortamında çalışmalı
(`help.autodesk.com` izinli).

## Yol haritası ve proje günlüğü

`docs/roadmap.md` projenin tek durum kaynağıdır: güncel durum, sıradaki dilim, ortamı ayağa
kaldırma, fazların ayrıntılı görevleri, açık riskler ve **karşılaşılan zorluklar ve çözümleri**.

- Yeni oturuma başlarken (veya bağlam sıfırlandığında) önce bu dosya okunur.
- Her dilim bittiğinde güncellenir: durum tablosu, dilim durumu ve yaşanan her yeni sorun
  (belirti → sebep → çözüm → kodda nerede) bölüm 5'e eklenir.
