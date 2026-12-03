# ADR 0017 – Issue listesi, kayıtlı süzgeçler, toplu işlemler ve raporlar

- Durum: **Kabul edildi** (2026-12-03, dilim 2.6c; kullanıcı kararları 2026-12-03: rapor
  sunucuda PDF, Excel içe aktarma şimdilik yok)
- Kaynak: Forma yardımı – Search, Sort, and Filter Issues; Saved and Quick Filters; Export Issues
  and Issues Reports (`docs/reference/forma-toc.md`)

## Karar

1. **Süzgeç ve sıralama kuralı paylaşılır** (`matchIssue`, `sortIssues`): API listeyi ve raporu
   aynı kuralla üretir, arayüz aynı sorgu dizgilerini gönderir. Kayıt sayısı proje başına binlerle
   sınırlı olduğundan basit süzgeçler veritabanında, kalanı uygulamada çalışır (taranan en çok
   2000 kayıt liste, 10 000 rapor). Ada göre sıralama `trCollator`, boş değerler her yönde sonda.
2. **Atanan süzgeci** tam eşleşmedir (`member|role|company:<id>` ya da `none`); Forma'daki "rolün
   üyelerine atananları da getir" seçeneği sonraya kaldı.
3. **Kayıtlı süzgeç** liste sorgusunun dizgilerini saklar (bilinmeyen anahtar ve geçersiz değer
   reddedilir). Kişiseldir; projedeki herkesle paylaşmayı ve paylaşılanı düzenlemeyi "Sorunları
   yönet" ve üstü yapar. Hızlı süzgeçler sabit etiketlerdir (bana atananlar, oluşturduklarım,
   termini geçmiş, kapalılar hariç).
4. **Toplu silme/geri yükleme** her Issue'yu tekil işlemle aynı kuralla ve ayrı transaction'da
   işler; yapılamayanlar nedeniyle döner (Forma da seçimdeki uygun olanları işler). En çok 500.
5. **Raporlar sunucuda, istek anında** üretilir ve dosya yanıtın kendisidir (e-postayla bağlantı ve
   zamanlanmış rapor yok). XLSX özet (exceljs; hücre metni `neutralizeFormula`), PDF özet ve
   ayrıntılı (pdfkit; Türkçe için gömülü Noto Sans, OFL). Sınırlar Forma ile aynı: XLSX 10 000,
   PDF özet 1000, ayrıntılı 500; fazlası alınmaz, raporda belirtilir. Ayrıntılı raporda PNG/JPEG
   fotoğraflar (Issue başına 6, toplam 300, her biri ≤ 8 MB) ve yorumlar. Kişi yalnızca görebildiği
   Issue'ları alır (seçim başka projenin ya da görünmeyen Issue'yu içerse de). Her dışa aktarma
   `issue.export` olarak denetlenir.

## Sonuçlar

- Rapor üretimi API sürecinde çalışır; büyük ayrıntılı raporlar yavaşlarsa worker kuyruğuna
  taşınır (Forma gibi "hazır olunca bildir").
- BCF dışa aktarma (2.7) aynı seçim/sorgu akışını kullanır.
- Excel'den içe aktarma kullanıcı kararıyla sonraya kaldı.
