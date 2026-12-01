# ADR 0013 – Araç yetkileri, ortak kayıt altyapısı ve bildirimler

- Durum: **Kabul edildi** (2026-12-01, kullanıcı kararıyla – varsayılan yetki yok)
- Tamamlar: ADR 0010 §4 (araç çerçevesi ertelenmişti)
- Kaynak: Forma yardımı – Issue Permissions, Issue Visibility by Type, Issue Watchers, Issues
  Notifications, RFI Permissions, Forms Permissions (`docs/reference/forma-toc.md`)

## Bağlam

Faz 2–4'teki araçlar (Issues, RFIs, Reviews, Forms, Meetings, Transmittals) aynı yapıyı paylaşır:
numaralı bir kayıt, durumu, atananı (kişi/rol/şirket), izleyicileri, yorumları, ekleri, etkinlik
geçmişi ve bildirimleri. Forma'da her aracın kendi yetki seviyeleri vardır ve klasör yetkileri gibi
kişiye, role veya şirkete verilir; kişinin seviyesi bunların en yükseğidir. Bu ADR bu ortak temeli
bir kez kurar; araca özgü alanlar o aracın diliminde eklenir.

## Karar

### 1. Araç yetkileri

- `ToolPermission(projectId, tool, principalType, principalId, level)` – hedefler ADR 0010 ile aynı
  (`member` / `role` / `company` / `all`). Etkin seviye = kişiye uyan girdilerin **en yükseği**;
  proje yöneticisi her araçta en üst seviyededir. Kısıtlama (düşürme) yoktur.
- Her aracın seviyeleri `packages/shared`'de sıralı bir liste ve "işlem → en düşük seviye" tablosu
  olarak tanımlanır (klasör seviyeleriyle aynı desen). Her araçta en altta `none` bulunur.
- **Varsayılan (kullanıcı kararı): klasörlerdeki gibi yetki yok.** Yeni projede araç girdisi
  yazılmaz; proje yöneticisi dışında kimse aracı görmez. Yönetici kişiye, role, şirkete veya "tüm
  üyeler"e açıkça seviye verir. (Forma'da Issues herkese en düşük seviyeyle açılır; bilerek
  ayrıldık, ADR 0010 §5 ile tutarlı.)
- Yönetim ekranı: proje ayarlarında araç başına "Yetkiler" (klasör panelinin aynısı: hedef ekle,
  seviye seç).

**Issues seviyeleri (Forma karşılıkları):**

| Kod             | Arayüz adı                              | Görür                                                      | Yapar                                                                       |
| --------------- | --------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------- |
| `none`          | Erişim yok                              | –                                                          | –                                                                           |
| `company`       | Görüntüle, düzenle, ata (kendi şirketi) | Oluşturduğu; kendisine, şirketine, rolüne atanan; izlediği | Oluşturma; gördüklerini düzenleme; yalnızca kendi şirketine/üyelerine atama |
| `companyAssign` | Görüntüle ve düzenle, herkese ata       | `company` ile aynı                                         | `company` + herkese atama                                                   |
| `full`          | Tüm görünürlük                          | Yayımlanmış tüm kayıtlar                                   | Yorum; oluşturan veya atanan ise düzenleme                                  |
| `manage`        | Sorunları yönet                         | Tümü (yayımlanmamışlar dahil)                              | Her alanı düzenleme, silme/geri yükleme, yayımlama/geri çekme               |
| `admin`         | Yönetici (yalnızca proje yöneticileri)  | Tümü                                                       | Ayarlar: tip/kategori, durumlar, özel alanlar, şablonlar, araç yetkileri    |

- Atanan veya izleyici olan kişi kaydı **her zaman** görür (Forma notu).
- "Tipe göre görünürlük" (Issue Visibility by Type) 2.6'da eklenir; bu ADR'deki görünürlük
  fonksiyonuna ek bir süzgeç olarak.
- Görünürlük ve işlem kararları saf fonksiyonlarda (`canViewRecord`, `decideRecordAction`) toplanır;
  API ve web aynı fonksiyonu kullanır. Göremediği kayıt 404, gördüğü ama işlemi yapamadığı 403.

### 2. Ortak kayıt modeli

**Sınıf tablosu kalıtımı:** ortak `records` tablosu + aracın kendi tablosu (`issues.record_id`
PK ve FK). Ortak alt tablolar `records`'a FK ile bağlanır; çok biçimli (FK'sız) bağ yoktur.

```
Record(id, projectId, tool, number, title, status, createdById, createdAt, updatedAt,
       publishedAt?, deletedAt?, deletedById?)        -- (projectId, tool, number) tekil
RecordParticipant(recordId, kind: assignee|watcher, principalType, principalId)
RecordComment(id, recordId, authorId, body, createdAt, editedAt?, deletedAt?)
RecordAttachment(id, recordId, storageKey, name, sizeBytes, contentType, createdById, createdAt)
RecordReference(recordId, targetType: document|version|record, targetId)
RecordActivity(id, recordId, actorId, kind, data(json), createdAt)   -- kullanıcıya görünen geçmiş
Issue(recordId, typeId?, priority?, dueDate?, locationId?, …)        -- 2.3'te
```

- **Numara:** proje + araç başına artan (Issue #12). Satır eklenirken `max+1`; eşzamanlı çakışmada
  tekil kısıt (P2002) ile tekrar denenir (sürüm numarasındaki desen).
- **Durumlar:** aracın sabit durum kümesi `packages/shared`'de (Issues: Taslak, Açık, Beklemede,
  Devam ediyor, Tamamlandı, İncelemede, Onaylanmadı, İhtilaflı, Kapalı). Yönetici hangilerinin
  kullanılacağını seçer (2.6); geçiş kuralları aracın dilimindedir.
- **Taslak / yayımlama:** `publishedAt` boşsa kayıt taslaktır: yalnızca oluşturan, atananlar,
  izleyiciler ve `manage`+ görür; bildirim gitmez.
- **Etkinlik ≠ işlem kaydı:** `RecordActivity` kullanıcıya gösterilen geçmiştir (alan, eski/yeni
  değer, yorum, ek). `audit()` güvenlik kaydı olarak ayrıca ve aynı transaction'da yazılır.
- **Ekler** (fotoğraflar dahil) mevcut presigned multipart akışıyla yüklenir; anahtar
  `projects/{id}/records/{recordId}/…`; içerik türü yine `contentTypeFor`. Dosyalar modülündeki bir
  belgeye bağlanmak ek değil **referanstır** (belgenin yetkisi ayrıca denetlenir).
- Silme yumuşaktır (`deletedAt`); `manage`+ geri yükler.

### 3. Bildirimler

- **Uygulama içi:** `Notification(id, userId, projectId, kind, recordId?, data, createdAt, readAt?,
emailedAt?)`. Üst çubukta zil + okunmamış sayısı; web 30 sn'de bir sorgular (SSE/WebSocket
  sonra, gerekirse).
- **Alıcılar** olay anında API'de, aynı transaction'da hesaplanır: atananlar + izleyiciler +
  oluşturan; rol ve şirket hedefleri o anki üyelere açılır; işlemi yapan kişi ve kaydı göremeyen
  kişi çıkarılır; taslak kayıtta kimseye gitmez.
- **E-posta:** satırlar yazıldıktan sonra `email` kuyruğuna iş (BullMQ); worker SMTP ile gönderir
  (pilotta şirket SMTP'si, geliştirmede Mailpit). Kuyruğa eklenemeyen satırları worker'daki tarama
  (`emailedAt` boş ve 1 dk'dan eski) yeniden kuyruklar – türevlerdeki `sweepPending` deseni.
  İdempotent: gönderimden sonra `emailedAt` yazılır.
- **Tercihler:** şimdilik "hemen" ve "kapalı" (kişi başına araç bazında); günlük özet ve yönetici
  tarafından proje genelinde ayar 2.11'de.

## Dilim 2.2'nin kapsamı

Araç yetkisi tablosu ve Issues seviyeleri (yalnızca yetki çekirdeği + ayar ekranı), `records`,
katılımcı ve etkinlik tabloları (yorum, ek, referans tabloları onları kullanan 2.3 ile gelir), numara verme, görünürlük ve işlem kararları (tablo tabanlı birim
testleri), bildirim tablosu, e-posta kuyruğu + worker + Mailpit, zil arayüzü. Issues'un kendi
alanları ve ekranları 2.3'te.

## Sonuçlar

- (+) RFI, Reviews, Forms, Meetings yalnızca kendi tablosunu ve seviye listesini ekler.
- (+) Görünürlük kuralları tek yerde; klasör yetkileriyle aynı "hedef + en yüksek seviye" modeli.
- (−) Liste sorgularında görünürlük, kayıt + katılımcı birleşimi ister; büyüyünce indeks ve
  gerekirse kişi başına önbellek.
- (−) Bildirim e-postası şirket SMTP'sine bağımlı; SMTP yoksa yalnızca uygulama içi bildirim.
