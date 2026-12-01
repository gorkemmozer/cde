# ADR 0011 – Dosya işlemleri: taşı, kopyala, sil/geri yükle, kilitle, sürümü güncel yap

- Durum: Kabul edildi (2026-12-01, dilim 1.7c; seviyeler ADR 0010 §2)
- Kaynak: Forma yardımı – Copy Files, Move Files or Folders, Rename Files or Folders, Delete or
  Restore Files and Folders, Lock or Unlock Files, Make Previous Version of File Current

## Karar

### Yetkiler (ADR 0010 seviyeleriyle)

| İşlem                                       | Gereken                                                      |
| ------------------------------------------- | ------------------------------------------------------------ |
| Dosyayı yeniden adlandır / sil / geri yükle | Klasörde `edit`, ya da `upload` + dosyayı kendisi oluşturmuş |
| Dosyayı taşı                                | Kaynakta `edit`, hedefte `upload`                            |
| Dosyayı kopyala                             | Kaynakta `download`, hedefte `upload`                        |
| Kilitle                                     | `edit`                                                       |
| Kilidi aç                                   | Kilitleyen kişi veya klasörde `manage`                       |
| Önceki sürümü güncel yap                    | `edit`                                                       |
| Klasörü yeniden adlandır / sil / geri yükle | Klasörün kendisinde `manage` (kök klasör hariç)              |
| Klasörü taşı                                | Klasörde `manage`, hedefte `upload`; kendi altına taşınamaz  |

Kilitleyenin yeniden kilitlemesi değişiklik yapmaz (200); kilitli olmayanın kilidini açmak 409
`not_locked`. Kilit ve silinme durumu değişiklikle aynı transaction'da satır kilidiyle
(`SELECT … FOR UPDATE`, `lockDocumentRow`) yeniden denetlenir (dilim 1.8a).

Kilitli dosyada kilitleyen dışındakiler yeni sürüm yükleyemez, yeniden adlandıramaz, taşıyamaz,
silemez, sürüm geri alamaz (423 `locked`). Kurallar `packages/shared/src/document-actions.ts`.

### Silme = çöp kutusu

- Silme yumuşaktır (`deletedAt`, `deletedById`). Silinen klasörün altındaki her şey de görünmez
  olur ama ayrı ayrı işaretlenmez; klasör geri yüklenince içerik olduğu gibi döner.
- Her klasörde "Silinenler" listesi: o klasörden doğrudan silinmiş dosya ve alt klasörler.
- Silinen öğenin adı klasörde dolu sayılır (benzersizlik kısıtı silinenleri de kapsar):
  aynı adla klasör açmak/yeniden adlandırmak 409 ("Silinenlerde aynı adlı öğe var").
  **İstisna:** aynı adla dosya yüklemek veya kopyalamak silinmiş dosyayı geri getirir ve yeni
  sürüm ekler (geçmiş korunur) — **yalnızca dosyayı geri yükleyebilen** (klasörde `edit` ve üstü
  ya da dosyanın sahibi) için; diğerleri 409 alır (dilim 1.8a, kullanıcı kararı:
  `assertCanAddVersion`).
- Kalıcı silme (S3 nesnesini silmek) bu dilimde yok; saklama süresi ve temizleme Faz 4.

### Sürümler ve S3 nesneleri

- S3 nesneleri değişmezdir ve **birden çok sürüm aynı nesneyi gösterebilir** (`versions.storage_key`
  tekil değil). "Önceki sürümü güncel yap" ve "kopyala" nesneyi kopyalamaz; yeni sürüm satırı aynı
  anahtarı ve hazır türevlerin anahtarlarını kullanır (`restoredFromId` kaynağı tutar).
  Hazır olmayan türev yeni sürüm için yeniden kuyruklanır.
- Bu yüzden bir nesne, onu gösteren sürüm kaldıkça silinmez (kalıcı silme Faz 4'te buna uyar).
- Kopya yalnızca güncel sürümü alır (Forma davranışı): hedefte v1 olur; hedefte aynı adlı dosya
  varsa onun yeni sürümü olur.

## Sonuçlar

- (+) Kopyalama ve geri alma anlıktır, depolama artmaz.
- (−) Nesne sahipliği paylaşıldığı için kalıcı silme referans sayımı ister.
- Klasör yükleme (ağaç oluşturarak) dilim 1.7d'ye ayrıldı.
