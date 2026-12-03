# ADR 0016 – Issue şablonları, silme/geri yükleme ve tipe göre görünürlük

- Durum: **Kabul edildi** (2026-12-03, dilim 2.6b)
- Kaynak: Forma yardımı – Issue Templates, Delete and Restore Issues, Issue Visibility by Type
  (`docs/reference/forma-toc.md`)

## Karar

1. **Tipe göre görünürlük araç yetkisi girdisindedir** (`tool_permissions.all_issue_types`,
   `issue_type_ids`): kişi/rol/şirket/tüm üyeler girdisi başına "tüm tipler" (varsayılan; yeni tipler
   dahil) ya da seçili tipler. Kişinin görünen tipleri uyan girdilerin birleşimidir; biri "tümü" ise
   ya da proje yöneticisiyse hepsi (`visibleIssueTypes`). Seviye değiştirilirken tip seçimi
   verilmezse korunur.
2. Kural (`canViewRecord` + `typeVisible`): oluşturan, atanan ve izleyici tipten bağımsız görür
   (Forma: "issues you created / assignee or watcher"); diğerleri görmediği tipin Issue'sunu
   göremez (404). Görmediği tiple Issue açılamaz, tip ona çevrilemez (400 `invalid_type`, varlık
   sızmaz). Görünür tipi olmayan "Yeni Issue" açamaz. Proje yöneticisi her zaman hepsini görür.
3. **Silme yumuşaktır** (`records.deleted_at`): yönetenler (`manage`+) hepsini, diğer seviyeler
   kendi oluşturduğunu siler; isteğe bağlı neden etkinliğe ve audit'e yazılır. Silineni oluşturan ve
   tipini gören yönetenler görür ("Silinenler", `deleted=true`); düzenlenemez (409), yorumlanamaz.
   Geri yüklemeyi yalnızca yönetenler yapar. Bağlı işaretlemeler Issue ile gizlenir ve geri gelir
   (satır silinmez). Toplu silme/geri yükleme 2.6c'de liste seçimiyle.
4. **Şablonlar** proje başına (`issue_templates`: ad, etkin, tip, `data`); yalnızca araç yöneticisi
   oluşturur/düzenler/siler, çoğaltma arayüzde (form kopyayla açılır). İçerik başlık, açıklama, tip,
   öncelik, atanan, izleyiciler, konum ayrıntısı, kök neden ve özel alanlardır; başlangıç/termin,
   yerleşim, yorum ve referans yoktur (Forma; sabit tarih şablonda bayatlar). İçerik kaydedilirken
   doğrulanır, Issue oluşturulurken API her alanı yine denetler (şablon yalnızca formu doldurur).
   Üyeye yalnızca etkin, tipi etkin ve görünen şablonlar döner.

## Sonuçlar

- Bildirimler zaten yalnızca oluşturan/atanan/izleyiciye gider; tip görünürlüğü onları etkilemez.
- Dışa aktarma ve raporlar (2.6c) aynı `issueState` kuralını kullanır.
