# ADR 0029 – 3B (IFC) model karşılaştırma

- Durum: **Önerildi** (2026-12-05) — kullanıcı kendi revizyonlarıyla `spikes/ifc-compare-app`
  deneme uygulamasında deniyor
- Kaynak: Forma/ACC model karşılaştırma ("Compare versions"); ADR 0019 (PDF karşılaştırma)

## Önerilen yöntem

1. **Eşleme GlobalId ile:** yalnız eskide → silinen, yalnız yenide → eklenen, ikisinde → geometri ve
   bilgi karşılaştırılır.
2. **Geometri imzası:** öğenin üçgenlenmiş geometrisinden sınır kutusu (1 mm), yüzey alanı ve hacim
   (%0,1). Köşe sırası ya da üçgenleme dışa aktarımdan dışa aktarıma değişebildiği için köşe karşılaştırılmaz.
3. **Bilgi farkı:** ad, ObjectType, Tag, PredefinedType, tip, kat, malzeme ve özellik/miktar kümeleri;
   eski → yeni listesi.
4. **Yedek eşleme:** silinen ve eklenenler arasında aynı sınıf + aynı geometri "GUID'i değişmiş"
   sayılır. Dışa aktarımın GUID'leri koruyup korumadığını ölçer. Korumuyorsa GUID'e dayalı
   karşılaştırma (ve BCF bileşen bağlantıları) güvenilmez.
5. **Gösterim:** eklenen yeşil, silinen kırmızı (eski geometri), değişen turuncu ve eski hali kırmızı
   tel çerçeve, GUID'i değişmiş mavi, aynı kalanlar saydam gri. Öğe listesi, süzgeç, seçimde bilgi farkı.

## Denemede bulunanlar

- ifcopenshell 0.9'da `use-world-coords` kararsızdı: aynı dosyanın iki okunuşunda paylaşılan
  geometrili bazı öğeler metrelerce kaydı. Yerel koordinat + öğenin dönüşüm matrisi kararlı.
- Bazı boolean sonuçlarında üçgenlerin kullanmadığı köşeler kalıyor ve değerleri okumadan okumaya
  değişiyor. Kutu yalnızca kullanılan köşelerden hesaplanır.
- 16 MB Tekla modeli (10.877 öğe, 8.039 geometrili): model başına geometri ~60 sn (3 iş parçacığı),
  eşleme 0,15 sn, görüntüleyici verisi 66 MB (float32). Kendisiyle karşılaştırma: hepsi aynı.
- Tekla özellik kümelerini öğeler arasında paylaşıyor: bir kümedeki değişiklik o kümeyi kullanan
  tüm öğelerde "bilgi değişti" görünür (doğru davranış).

## Ürüne geçerken (karar sonrası)

Karşılaştırma worker'da, ürünün geometri hattıyla (web-ifc / That Open) ve sürüm türevi olarak
hesaplanır; görüntüleyici mevcut Fragments modeline renk uygular. Yöntem (imza, toleranslar, yedek
eşleme) bu ADR'den alınır; deneme kodu kopyalanmaz.

## Açık sorular (deneme sonuçlarıyla yanıtlanacak)

1. Revit/ArchiCAD dışa aktarımları revizyonlar arasında GUID'leri koruyor mu?
2. Gerçek revizyonlarda değişmediği halde "değişen" görünen öğe (gürültü) var mı?
3. Büyük modellerde süre ve görüntüleyici verisinin boyutu kabul edilebilir mi?
