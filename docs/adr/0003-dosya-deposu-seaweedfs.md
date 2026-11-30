# ADR 0003 – Dosya deposu: MinIO yerine SeaweedFS

- Durum: Kabul edildi
- Tarih: 2026-11-30

## Bağlam

Yol haritası dosya deposu olarak MinIO öngörüyordu. 0.2 sırasında `minio/minio` ve `minio/mc`
imajlarının Docker Hub'dan tamamen kaldırıldığı görüldü; MinIO topluluk sürümü artık yalnızca
kaynak kod olarak dağıtılıyor. Kendi imajımızı derlemek, güvenlik yamalarını da üstlenmek demek.

Değerlendirilen seçenekler: SeaweedFS (Apache-2.0), RustFS (Apache-2.0, 1.0'a yeni ulaştı),
Garage (AGPL, S3 alt kümesi), MinIO'yu kaynaktan derlemek.

## Karar

SeaweedFS (`chrislusf/seaweedfs`, sürüm sabit) S3 ağ geçidiyle kullanılır.

- Uygulama kodu depoya yalnızca standart S3 API'si üzerinden erişir (`@aws-sdk/client-s3`);
  SeaweedFS'e özgü API kullanılmaz. Böylece depo ileride değiştirilebilir.
- Kimlik bilgisi `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` ile verilir; anonim erişim kapalıdır.
- Bucket'lar (`cde-files`, `cde-derivatives`) ve CORS, `s3-init` servisiyle idempotent oluşturulur.

## Doğrulananlar (0.2)

AWS SDK v3 ile: presigned PUT, presigned multipart (5 MiB parçalar, ETag tarayıcıya açık),
presigned GET, tarayıcı origin'i için CORS, izinsiz origin ve bozuk imzanın reddi.

## Dikkat: AWS SDK checksum ayarı

AWS SDK v3'ün yeni sürümleri varsayılan olarak presigned URL'ye boş gövdenin CRC32 değerini
gömer; gerçek dosya gönderildiğinde `400 BadDigest` alınır. S3 istemcisi **her zaman** şöyle
oluşturulur:

```ts
new S3Client({
  endpoint,
  region,
  forcePathStyle: true,
  requestChecksumCalculation: 'WHEN_REQUIRED',
});
```

## Sonuçlar

- Yönetim arayüzü MinIO konsolundan sade; bucket işlemleri `aws` CLI veya `weed shell` ile.
- Faz 4'te yedekleme, SeaweedFS'in `weed backup`/S3 yansıtma seçenekleriyle tasarlanacak.
