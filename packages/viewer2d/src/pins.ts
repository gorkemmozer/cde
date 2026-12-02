/**
 * Pin koordinatları (dilim 2.4a). Konum, sayfanın kendi yönündeki (PDF `/Rotate` uygulanmış,
 * kullanıcı döndürmesi yok) görünümde 0–1 oranı olarak saklanır; böylece yakınlaştırma ve kullanıcı
 * döndürmesinden bağımsızdır.
 */
export type Rotation = 0 | 90 | 180 | 270;

/** Sayfa oranı (döndürmesiz) → kullanıcı döndürmesi uygulanmış görünüm oranı (saat yönünde) */
export function rotateNorm(x: number, y: number, r: Rotation): [number, number] {
  switch (r) {
    case 0:
      return [x, y];
    case 90:
      return [1 - y, x];
    case 180:
      return [1 - x, 1 - y];
    case 270:
      return [y, 1 - x];
  }
}

/** `rotateNorm`'un tersi: görünüm oranı → sayfa oranı */
export function unrotateNorm(x: number, y: number, r: Rotation): [number, number] {
  switch (r) {
    case 0:
      return [x, y];
    case 90:
      return [y, 1 - x];
    case 180:
      return [1 - x, 1 - y];
    case 270:
      return [1 - y, x];
  }
}

export interface Pin {
  id: string;
  page: number;
  /** Sayfa oranı (0–1), döndürmesiz */
  x: number;
  y: number;
  label: string;
  color: string;
  /** Başka sürümde konmuş pin soluk gösterilir */
  dimmed?: boolean;
  title?: string;
}
