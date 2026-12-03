# Örnek dosyalar

Gerçek projelerden test dosyaları.

- **Küçük dosyalar (< 25 MB)** burada, git'te durur; testlerde ve spike'larda kullanılır.
- **Büyük dosyalar** `samples/large/` altına konur; git'e girmez (GitHub 100 MB dosya sınırı),
  ekip içinde ortak bir klasörden kopyalanır.

| Dosya                                       | Tür                | Not                                                                                               |
| ------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------- |
| `BULGARYBAR_2026-07-10.ifc`                 | IFC2X3, Tekla 2021 | 0,2 MB, 76 eleman – hızlı testler                                                                 |
| `AUM-Steel-R00.ifc`                         | IFC2X3, Tekla 2021 | 15,4 MB, ~8 bin eleman, bulonlu çelik                                                             |
| `561-MHT-STR-DW-HMB-XXXXX-XXX-L04-S108.pdf` | Vektörel PDF pafta | 1 sayfa, 841×1819 mm, 1/100                                                                       |
| `cok-sayfali-3.pdf`                         | Vektörel PDF       | 3 sayfa, üçü de S108 ile aynı pafta                                                               |
| `revizyon-A.pdf`, `revizyon-B.pdf`          | Sentetik PDF       | Karşılaştırma testi (2.9): B'de kolon taşındı, daire eklendi, aks kaldırıldı; pdfkit ile üretildi |
