# ADR 0002 – TypeScript 6.0'a sabitleme

- Durum: Kabul edildi
- Tarih: 2026-11-30

## Bağlam

TypeScript 7.0 (yerel/Go derleyici) yayınlandı ve npm'de `latest`. Ancak typescript-eslint 8.74
`typescript >=4.8.4 <6.1.0` istiyor; tip bilgili lint kuralları TS 7 ile çalışmıyor.

## Karar

TypeScript `6.0.3` olarak sabitlenir.

## Yeniden değerlendirme

typescript-eslint TS 7'yi desteklediğinde yükseltilir (daha hızlı typecheck kazancı için).
