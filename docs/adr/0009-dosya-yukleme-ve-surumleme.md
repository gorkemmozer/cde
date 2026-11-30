# ADR 0009 – Dosya yükleme ve sürümleme

- Durum: Kabul edildi
- Tarih: 2026-11-30

## Karar

Dosyalar tarayıcıdan doğrudan S3'e (SeaweedFS) **presigned multipart** ile yüklenir; API dosya
baytlarını hiç görmez.

```
POST /folders/:id/uploads        → yükleme oturumu (uploads tablosu + S3 CreateMultipartUpload)
POST /uploads/:id/parts          → en fazla 100 parça için presigned UploadPart URL'si (1 saat)
PUT  <S3 URL> (tarayıcı)         → parça; ETag yanıt başlığında (CORS'ta açık)
POST /uploads/:id/complete       → S3 Complete + boyut kontrolü + Version (+ Derivative) + kuyruk
DELETE /uploads/:id              → S3 Abort
GET  /documents/:id/versions     → sürüm geçmişi
GET  /versions/:id/download      → presigned GET (Content-Disposition UTF-8 ad) + audit
```

- **Parça boyutu** 16 MiB'den başlar, 10.000 parça sınırını aşmayacak şekilde büyür
  (`partSizeFor`); en büyük dosya 20 GiB. URL'ler partiler halinde istenir, böylece
  büyük dosyada süre dolması sorun olmaz.
- **Sürüm numarası tamamlanırken** verilir (yarım kalan yükleme numara boşluğu bırakmaz).
  Aynı anda aynı adla iki yükleme tamamlanırsa `(documentId, number)` / `(folderId, name)`
  benzersizlik ihlali olur ve transaction 5 kereye kadar tekrar denenir. Test, tekrar
  deneme kaldırıldığında 3/3 kırıldı: yarış gerçek.
- **Tamamlarken** yetki yeniden kontrol edilir (yükleme sürerken üyelik kaldırılmış olabilir),
  S3'teki gerçek boyut beyanla karşılaştırılır; uyuşmazsa nesne silinir.
- Yalnızca yüklemeyi başlatan kullanıcı parça isteyebilir/tamamlayabilir (diğerine 404).
- S3 anahtarı: `projects/{projectId}/uploads/{rastgele}/{dosyaAdı}`; `Version.storageKey` tekil.
- **Türevler:** yalnızca işleyicisi olan türler için `Derivative(pending)` açılır ve iş kuyruğa
  eklenir (`derivativeKindsFor`; şimdilik IFC → `fragments`). İş kimliği `{kind}-{versionId}`,
  tekrar eklemek idempotent. Kuyruğa ekleme commit'ten sonra; başarısız olursa türev `pending`
  kalır (ileride bekleyenleri yeniden kuyruklayan bir iş eklenecek).
- **İndirmeler** işlem kaydına yazılır (`version.download`).
- `S3_PUBLIC_ENDPOINT`: presigned URL'ler tarayıcının ulaştığı adresle imzalanır (imza host'a
  bağlı); API iç adresi (`S3_ENDPOINT`) farklı olabilir.

## Ölçümler

- 2,1 GiB sentetik dosya, 135 × 16 MiB parça, 4 paralel: yerelde 10,4 sn (~206 MiB/sn),
  tamamlama 0,3 sn, istemci tepe belleği 444 MiB.

## Açık noktalar

- Yarım kalan yüklemeler (`uploads.status = pending`, eski) için temizlik işi (S3 Abort).
- SeaweedFS silinen veriyi `volume.vacuum` çalışana kadar geri vermez (otomatik eşik vardır);
  disk izleme ve gerekirse zamanlanmış vacuum Faz 4'te.
