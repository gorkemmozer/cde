# ADR 0026 – DWG görüntüleme yolu

- Durum: **Önerildi** (2026-12-04, dilim 2.1 2. tur) — kullanıcı onayı bekliyor; kullanıcı kendi
  dosyalarıyla `spikes/dwg-app` deneme uygulamasında deniyor (2026-12-05)
- Kaynak: `spikes/dwg/README.md` (1. ve 2. tur ölçümleri), roadmap "Bekleyen kritik işler" 1

## Bağlam

DWG'nin tarayıcıda paftaları (layout) doğru göstermesi, ölçü (birimli), işaretleme ve Issue pini
gerekiyor (2.8). Ölçüt: AutoCAD çıktısıyla %90 görsel uyum. İki yol karşılaştırıldı: ücretsiz yol
(ODA File Converter ile DWG → DXF, ezdxf ile çizim) ve ODA Drawings SDK (Non-Commercial üyelik:
375 $ + 150 $/yıl, yalnızca kurum içi, en çok 2 yıl; C++ geliştirme).

## Ölçümler

- **Uyum:** 2 MB'lık örnekte (AutoCAD LT 2026 PDF referansı) F1 0,89 (±0,5 mm), **0,91 (±1 mm)**.
  Farklar çizgi kalınlığı (çizim stili), bazı kesikli çizgiler, bir kırpılmış çizgi, antet taraması.
- **Süre:** küçük dosyada pafta başına ~1 dk; 20 MB'lık dosyada (2,5 milyon öğe) 4–5 dk/pafta,
  1,3 GB bellek (1. tur).

### LibreDWG denemesi (2026-12-07)

LibreDWG 0.15 (açık kaynak, GPL-3; Windows derlemesi var) ODA File Converter'ın yerine denendi:

|                                          | ODA File Converter    | LibreDWG 0.15                                                                                                       |
| ---------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------- |
| HSP (2 MB) dönüştürme                    | 11 sn                 | **0,6 sn**                                                                                                          |
| HV3 (20 MB) dönüştürme                   | 14 sn                 | 13 sn (1.112 uyarı/hata satırı)                                                                                     |
| HV3 veri (139.330 öğe, tüm bloklar)      | —                     | türe göre sayılar aynı; içerikte yalnız 7 öğe farklı (5 taramada desen adı `SOLID,_O`, 2 yazıda Türkçe harf kaçışı) |
| HSP ↔ AutoCAD PDF F1 (±0,5 / ±1 / ±2 mm) | 0,908 / 0,921 / 0,939 | **aynı**                                                                                                            |

İki düzeltme gerekti (deneme uygulamasında `tools.py`; ürüne geçerken dönüştürücüde):

1. LibreDWG genel kâğıt görünümü ile içerik viewport'unun kimliğini ters yazıyor; düzeltilmezse
   viewport içi hiç çizilmiyor. Genel görünüm (kâğıdı 1:1 gösteren) tanınıp numaralanır.
2. İki dönüştürücüde de Türkçe harfler yazılarda `\U+0130` kaçışıyla kalıyor (HV3'te ~250 yazı);
   ezdxf bunları çözmüyor. Okumadan sonra gerçek harfe çevrilir (F1 0,908 → 0,921, ±1 mm).

## Öneri

0. **Dönüştürücü: LibreDWG (önerilen, 2026-12-07).** Kalitesi ODA File Converter ile aynı ölçüldü,
   daha hızlı, lisansı açık (GPL-3; ayrı bir program olarak çalıştırılır, ürün koduna gömülmez)
   ve imaja eklenebilir. ODA File Converter, yönetici kurduysa isteğe bağlı ikinci dönüştürücü
   olarak kalır (aşağı akış aynı: DXF → ezdxf). Kullanıcının kendi dosyalarıyla doğrulanacak.
1. **Ücretsiz yol, sunucuda vektör PDF türevi:** worker DWG'yi DXF'e çevirir,
   her layout'u ezdxf ile **vektör PDF'e** çizer (türev, IFC dönüştürme gibi kuyrukta,
   `pending → ready`). Görüntüleme mevcut PDF görüntüleyiciyle yapılır: işaretleme, Issue pini,
   damga, karşılaştırma ve işaretlemeli dışa aktarma DWG'de kendiliğinden çalışır.
2. **Ölçü:** türevin `meta`'sında layout başına viewport ölçeği ve birim (`$INSUNITS`); görüntüleyici
   kâğıt noktasını model birimine çevirir. Snap PDF vektör yollarından (pdf.js operatör listesi).
3. **Katmanlar:** ilk sürümde yok; gerekirse PDF isteğe bağlı içerik grupları (OCG) ile eklenir.
4. **Yazı tipleri:** TrueType adları metrik eşdeğerlere eşlenir (Arial → Liberation); SHX için
   ezdxf'in yerleşik yedeği. Kurumun yazı tipleri sunucuya eklenebilir.
5. **ODA File Converter dağıtılmaz:** ücretsiz bir araçtır ama yeniden dağıtım koşulları açık
   değildir; kurulumda yönetici kendisi indirir (kurulum betiği adresi ve sürümü doğrular). Yoksa DWG
   türevi "dönüştürülemedi" olur, dosya yine indirilebilir.

## Açık sorular (onaydan önce)

- LibreDWG ile ODA lisans sorusu ürünün varsayılan yolu için ortadan kalkar; ODA File Converter
  yalnızca isteğe bağlı kullanılırsa lisans teyidi kurumun sorumluluğundadır. ODA Drawings SDK
  (Non-Commercial 375 $ + 150 $/yıl, en çok 2 yıl) 60 günlük denemeyle karşılaştırılabilir.
- LibreDWG 0.x sürümündedir ve büyük dosyada okuma uyarıları veriyor; xref, SHX ve farklı DWG
  sürümleri kullanıcının dosyalarıyla denenmeli.
- Uyum tek örnekte ölçüldü; xref ve SHX ağırlıklı 2–3 DWG ile tekrar edilmeli (ilk örneğin "ceiling
  RCP", "MB_P", "L-P" layout'larının AutoCAD PDF'leri de beklemede).

## Sonuçlar

- 2.8, bu yolla "DWG → PDF türevi + meta" dönüştürücüsü ve görüntüleyicide birimli ölçü olarak
  planlanır; DWG'ye özgü yeni bir 2B motor yazılmaz.
- Büyük çizimlerde dönüştürme dakikalar sürer; kullanıcı türev hazır olana kadar "işleniyor" görür.
