// Ağır işlemler (Issue raporu/BCF dışa aktarma, BCF önizleme/içe aktarma, işaretlemeli PDF) için
// eşzamanlılık kapısı (2.12 bulgu 4). Bu işler olay döngüsünde ve bellekte çalıştığından kişi başına
// ve sunucu genelinde aynı anda sınırlı sayıda yürür; fazlası 429 alır (kuyruğa alınmaz: istemci
// tekrar dener). Tek API süreci varsayımı (pilot); çok süreçte sınır süreç başınadır.
import { HttpError } from './errors.js';

export interface HeavyGate {
  /** Yer ayırır, bırakma fonksiyonunu döner (birden çok çağrılsa da bir kez bırakır); doluysa 429 */
  acquire(userId: string): () => void;
}

export function createHeavyGate(opts: { perUser?: number; total?: number } = {}): HeavyGate {
  const perUser = opts.perUser ?? 1;
  const total = opts.total ?? 3;
  const active = new Map<string, number>();
  let all = 0;
  return {
    acquire(userId) {
      const mine = active.get(userId) ?? 0;
      if (mine >= perUser)
        throw new HttpError(
          429,
          'busy',
          'An export or import is already running; try again when it finishes',
        );
      if (all >= total)
        throw new HttpError(429, 'busy', 'The server is busy; please try again shortly');
      active.set(userId, mine + 1);
      all++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        all--;
        const n = (active.get(userId) ?? 1) - 1;
        if (n > 0) active.set(userId, n);
        else active.delete(userId);
      };
    },
  };
}
