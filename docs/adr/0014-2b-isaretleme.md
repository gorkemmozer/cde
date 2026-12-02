# ADR 0014 – 2B işaretleme (markup)

- Durum: **Kabul edildi** (2026-12-02, kullanıcı kararlarıyla – otomatik aktarma, önce yalnız bana)
- Kaynak: Forma yardımı – Markups Toolbar, Create and Style Markups, Markup Promotion to New File
  Versions, View and Filter Markups, Markups Permissions (`docs/reference/forma-toc.md`)

## Bağlam

Forma'da PDF (ve DWG/RVT'nin 2B görünümleri) üzerinde bulut, ok, metin, şekil ve serbest çizim
işaretlemeleri yapılır. İşaretleme bir dosya sürümüne bağlıdır; yetkisi klasör seviyesinden gelir;
yayımlanana kadar yalnızca oluşturan görür; yeni sürüm yüklenince güncel sürümdekiler taşınır.

## Karar

1. **Veri:** `markups` tablosu (sürüm, sayfa, tür, `shape`/`style` JSON, `published`, `sourceId`).
   Geometri Issue pinleri gibi sayfa oranıdır (0–1, sayfanın kendi yönünde; zoom ve kullanıcı
   döndürmesinden bağımsız). Türler: kalem, çizgi, ok, dikdörtgen, elips, bulut, metin.
2. **Stil birimi:** kalınlık ve yazı boyutu PDF noktası olarak saklanır ve sayfayla ölçeklenir.
   Araç çubuğundaki değer ekran pikselidir; çizim anındaki ölçeğe bölünerek saklanır
   (`styleForScale`). Böylece sığdırılmış büyük paftada da çizildiği gibi okunur.
3. **Görünürlük (kullanıcı kararı):** yeni işaretleme yayımlanmamış başlar, yalnızca oluşturan
   görür — proje yöneticisi dahil. "Yayımla" ile dosyayı görebilen herkes görür.
4. **Yetki (Forma eşlemesi, `canMarkup`):** `view` kendi işaretlemesini oluşturur/düzenler/siler ve
   yayımlanmışları görür; `upload` ("Create") kendisininkini yayımlar/yayımdan kaldırır ve yayımlanmış
   kendi işaretlemesini düzenler; `edit`/`manage` yayımlanmış herhangi birini düzenler, siler,
   yayımdan kaldırır. Görünmeyene 404, görünen ama yetkinin yetmediği işleme 403. Yalnızca
   tarayıcıda görüntülenen (PDF) dosyada oluşturulur. Dosya kilidi işaretlemeyi engellemez (dosyanın
   kendisi değişmez).
5. **Yeni sürüme aktarma (kullanıcı kararı):** dosyanın yeni sürümü oluşturulduğunda (yükleme,
   "güncel yap", var olan dosyaya kopya) bir önceki sürümdeki tüm işaretlemeler aynı transaction
   içinde kopyalanır (`promoteMarkups`); durum ve oluşturan korunur, eskiler yerinde kalır. Issue
   pinleri farklıdır (2.4 kararı: eski sürümde kalır, soluk görünür, "Bu sürüme taşı").
6. Her değişiklik `audit()` ile (`markup.create/update/publish/unpublish/delete`); silme kalıcıdır.
7. **İşaretlemeden Issue (2.5b):** seçili işaretlemeden açılan Issue'nun pini işaretlemenin anlamlı
   noktasına konur (`markupAnchor`: kutuda üst kenarın ortası, okta uç). İşaretleme `issueId` ile
   bağlanır ve **yayımlanır** (Forma: Issue işaretlemeleri yayımlanmış sayılır) — bu yüzden `view`
   seviyesindeki kişi de kendi taslağını Issue ile görünür kılabilir; Issue açma yetkisi gerekir.
   Bağlanacak işaretleme aynı sürüm ve sayfada, kişinin düzenleyebildiği ve bağlanmamış olmalı
   (`assertLinkableMarkups`; yarışta 409). Bağlı Issue bilgisi yalnızca Issue'yu görebilene döner.
   Yeni sürüme aktarılan kopya bağlantıyı korur. Bağlandıktan sonra `view` seviyesindeki sahibi onu
   artık düzenleyemez (yayımlanmış kendi işaretlemesi `upload` ister); gerekirse Faz 3'te gevşetilir.
8. **Liste ve süzgeç:** tümü / yayımlanmış / taslaklarım, oluşturan, tür ve "paftada gizle"; süzgeç
   paftadaki çizimi de süzer (Forma gibi). Liste satırı sayfaya gidip işaretlemeyi seçer.

## Sonuçlar

- Pafta yeni sürümde değiştiyse aktarılan işaretleme yanlış yerde kalabilir; kullanıcı taşır ya da
  siler (Forma ile aynı).
- DWG işaretlemesi (2.8) aynı tabloyu ve `@cde/viewer2d` katmanını kullanır.
- Sonraya: kopyala/yapıştır, damga, referans ve
  işaretlemeli PDF dışa aktarma (2.10); geri al/yinele, çokgen ve balon (callout).
