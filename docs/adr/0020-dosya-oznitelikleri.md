# ADR 0020 – Dosya öznitelikleri ve ayrıntılar paneli

- Durum: **Kabul edildi** (2026-12-04, dilim 2.10a)
- Kaynak: Forma yardımı – Files: Attributes, View File Details (`docs/reference/forma-toc.md`)

## Karar

1. **Tanım proje düzeyinde, kullanım klasörde:** `file_attributes` (ad, tür `text | date | list`,
   liste değerleri, açıklama) proje yöneticisinin Ayarlar'da oluşturduğu ortak listedir. Ad projede
   tektir (`nameSearch`). Tür sonradan değişmez; liste değerleri değişebilir (eski değer veride kalır,
   seçimde görünür). Değer girilmiş öznitelik silinemez (409).
2. **Klasör ayarı devralınır:** `folder_attributes` (öznitelik, zorunlu, sıra) yalnızca
   `folders.own_attributes` olan klasörde durur; diğer klasörler kendi ayarı olan en yakın üst klasörün
   listesini kullanır (`attributeSource`). Kendi ayarı olmayan kök klasörde öznitelik yoktur. Düzenle
   seviyesi klasöre öznitelik ekler; çıkarmak, zorunluluğu değiştirmek ve devralmaya dönmek Yönet ister
   (Forma).
3. **Değer sürüme bağlıdır:** `version_attribute_values` (sürüm, öznitelik, metin değer). Yeni sürüm,
   kopya ve "güncel yap" önceki sürümün değerlerini kopyalar (`promoteAttributes`,
   `copyAttributeValues`); eski sürümün değeri değişmez. Tarih `YYYY-MM-DD` saklanır.
4. **Yetki:** değer yazmak yeni eylem `editAttributes` = Düzenle+ ya da (Yükle + kendi dosyası);
   kilitli dosyada 423 (ADR 0011). Toplu düzenleme (`PATCH /folders/:id/attribute-values`, en çok 500
   satır) hepsi ya da hiçbiri: bir satır geçersizse hiçbiri yazılmaz. Arayüz toplu düzenlemeye yalnızca
   kişinin düzenleyebildiği seçili dosyaları alır.
5. **Zorunluluk yumuşaktır:** zorunlu ve boş değer listede ve ayrıntılarda "Eksik" görünür; yüklemeyi
   engellemez (Forma da yüklemeden sonra doldurulmasını bekler). Reviews (Faz 3) onaydan önce
   `missingAttributes` ile denetleyebilir.
6. **Ayrıntılar paneli:** `GET /documents/:id/details` tek istekte sürüm bilgisi, klasör yolu,
   işaretleme sayıları (yayımlanmış / kişinin yayımlanmamışı), dosyaya bağlı görünür Issue'ların duruma
   göre sayısı ve öznitelikleri verir. Değer değişikliği `document.attributes`, klasör ayarı
   `folder.attributes` denetim kaydı yazar.

## Sonuçlar

- Klasör listesi etkin öznitelikleri sütun olarak gösterir; öznitelikle arama/süzme ve sürüm/durum
  alanları sonraki dilimlere kaldı.
- Dosya etkinlik akışı ve klasör aboneliği 2.10b'de bu panele eklenir.
