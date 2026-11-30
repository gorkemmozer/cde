# ADR 0006 – IFC görüntüleme: That Open Engine 3.6

- Durum: Kabul edildi (Spike 1 sonucu)
- Tarih: 2026-11-30
- Spike kodu: `spikes/thatopen/`

## Karar

Sürümler birlikte sabitlenir ve birlikte yükseltilir:

| Paket                        | Sürüm   |
| ---------------------------- | ------- |
| `@thatopen/components`       | 3.6.0   |
| `@thatopen/components-front` | 3.6.1   |
| `@thatopen/fragments`        | 3.6.1   |
| `web-ifc`                    | 0.0.81  |
| `three`                      | 0.187.0 |
| `camera-controls`            | 3.1.2   |

## Ölçümler (gerçek örneklerle)

Ortam: bulut konteyneri, Node 22, GPU yok (tarayıcı SwiftShader yazılım WebGL ile).

|                                    | BULGARYBAR (0,2 MB)                | AUM-Steel-R00 (15,4 MB)                                                           |
| ---------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------- |
| Kaynak                             | Tekla 2021 SP13, IFC2X3, 76 eleman | Tekla 2021 SP7, IFC2X3, 8.039 geometrili eleman, 3.809 boolean kesim, 1.201 bulon |
| Node'da IFC → .frag                | 0,3 sn, tepe RSS 219 MB            | **27,7 sn**, tepe RSS **482 MB**                                                  |
| .frag boyutu                       | 0,03 MB                            | 3,1 MB (≈ 1/5)                                                                    |
| Tarayıcıda yükleme                 | 0,4–0,6 sn                         | **1,6 sn**                                                                        |
| FPS (yazılım GPU, kamera dönerken) | 27                                 | 6 — _gerçek GPU'da ölçülmedi_                                                     |

Doğrulananlar:

- Seçim (raycast) → kategori, GUID, ad, Tekla poz (`P/57`), özellik setleri ve profil (`HEA400`);
  Türkçe adlar sorunsuz.
- Geometri doğruluğu: HEA300 kolon 290×300 mm, HEA600 kiriş 590×300 mm, kolon boyu 5.150 mm —
  IFC ile birebir.
- Snap (köşe/kenar) ve fare ile uzunluk ölçüsü: kolon uçları arası 5,15 m (tam).
- Kesit düzlemi (`Clipper`), birden çok modeli aynı sahneye yükleme.

## Tasarım sonuçları (Faz 1)

- **Dönüştürme sunucuda:** `apps/worker` IFC'yi `IfcImporter` ile `.frag`'a çevirir, tarayıcı
  yalnızca `.frag` indirir. Özellikler `.frag` içinde gelir; görüntüleyici için ayrı özellik
  JSON'u gerekmez (sunucu tarafı arama gerekirse ayrıca çıkarılır).
- **Çıktı bayt düzeyinde deterministik değil** (aynı IFC iki kez farklı hash). Idempotentlik
  içerik hash'iyle değil, anahtarla sağlanır: `derivatives/{versionId}/model.frag` üzerine yazılır.
- **Bellek:** 15 MB IFC için ~0,5 GB. Dönüştürme ayrı süreçte, eşzamanlılığı sınırlı
  (başlangıçta 1) ve bellek sınırlı çalışmalı.
- Fragments web worker dosyası (`@thatopen/fragments/worker`) web build'ine statik dosya olarak
  kopyalanır.
- `castRay` konumu NDC (−1..1) alır; snap için `castRay({ snappingClasses })` kullanılır.
- That Open logosu `renderer.showLogo = false` ile kapatılır (MIT lisans).

## Açık riskler / takip

1. **Büyük model ölçeklenmesi:** Doğrusal varsayımla 200 MB IFC ≈ 6 dk ve birkaç GB bellek;
   Faz 1 hedefi (200 MB < 5 dk) sınırda. 100 MB+ gerçek bir modelle ölçülmeli.
2. **Gerçek GPU'da FPS** ölçülmedi; geliştirme makinesinde `spikes/thatopen` ile denenmeli.
3. **Kamera sığdırma:** Büyük modelde ana yapıdan uzakta birkaç eleman var; tüm modele
   sığdırmak yapıyı küçültüyor. Aykırı elemanları dışlayan "yapıya sığdır" gerekebilir.
4. Ölçü etiketi (değer yazısı) ekran görüntüsünde görünmedi; viewer3d'de kontrol edilecek.

## Uygulama (dilim 1.3)

- `apps/worker/src/convert/ifc.ts`: `IfcImporter`, `web-ifc` .wasm yolu `require.resolve('web-ifc')`
  dizininden (paket `package.json`'ını dışa açmaz).
- `processConvert` (`apps/worker/src/convert/process.ts`): `processing` → S3'ten kaynak → dönüştür →
  `cde-derivatives/derivatives/{versionId}/model.frag` → `ready`; hata: ara denemede `pending`,
  son denemede `failed` + mesaj. BullMQ 3 deneme, üstel bekleme 30 sn; eşzamanlılık
  `WORKER_CONCURRENCY` (varsayılan 1).
- `sweepPending`: 2 dk'dan eski `pending` ve 1 saatten eski `processing` türevleri 5 dk'da bir
  yeniden kuyruklar (iş kimliği sabit → tekrar eklenmez). Worker zorla kapatıldığında BullMQ'nun
  takılan iş kurtarması da işi geri aldı.
- Gerçek akış: BULGARYBAR 168 KB → 28 KB, 0,4 sn; AUM-Steel 15,4 MB → 3,2 MB, 31 sn.
- API: `GET /versions/:id/derivatives/:kind` → hazırsa presigned URL, değilse 409
  (`derivative_pending|processing|failed`), yoksa 404. Web listesi dönüştürme sürerken 4 sn'de bir yenilenir.

## Görüntüleyici (dilim 1.4)

- `packages/viewer3d`: `createViewer3d(container, { workerUrl })` → yükle, sığdır, kategoriler
  (yalnızca geometrisi olanlar), kategori görünürlüğü, seç + özellikler (Pset/Qto grupları),
  araçlar: seç / mesafe / alan / açı (köşe-kenar snap) / kesit, temizle.
- Sığdırma `robustBounds`: eleman merkezlerinin %2–98 yüzdelik aralığı dışındaki aykırılar
  dışlanır (AUM-Steel'deki uzak elemanlar artık görünümü küçültmüyor).
- Ölçü etiketleri için `OBF.RendererWith2D` (CSS2D); `Measurement.valueFormatter` Türkçe sayı.
- Fragments worker: web'de `import url from '@thatopen/fragments/worker?url'`.
