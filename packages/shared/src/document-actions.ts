import { atLeast, type FolderLevel } from './permissions.js';

/** Dosya üzerindeki işlemler (ADR 0011) */
export type DocumentAction =
  'rename' | 'delete' | 'restore' | 'move' | 'lock' | 'unlock' | 'makeCurrent' | 'newVersion';

export interface DocumentState {
  createdById: string;
  lockedById: string | null;
}

/** 'not_locked': kilitli olmayan dosyanın kilidi açılmak istendi (409) */
export type DocumentDecision = 'ok' | 'forbidden' | 'locked' | 'not_locked';

/**
 * Bir dosyada işlem yapılabilir mi? `level` dosyanın klasöründeki etkin seviye.
 * Kilit, yetkiden sonra denetlenir: yetkisiz kişi kilidi öğrenmez (403), yetkili ama kilit
 * başkasındaysa 'locked' (423).
 */
export function decideDocumentAction(
  level: FolderLevel | null | undefined,
  doc: DocumentState,
  userId: string,
  action: DocumentAction,
): DocumentDecision {
  const l = level ?? 'none';
  const own = doc.createdById === userId;
  const lockedByOther = doc.lockedById !== null && doc.lockedById !== userId;
  const allowed = {
    newVersion: atLeast(l, 'upload'),
    rename: atLeast(l, 'edit') || (atLeast(l, 'upload') && own),
    delete: atLeast(l, 'edit') || (atLeast(l, 'upload') && own),
    restore: atLeast(l, 'edit') || (atLeast(l, 'upload') && own),
    move: atLeast(l, 'edit'),
    makeCurrent: atLeast(l, 'edit'),
    lock: atLeast(l, 'edit'),
    // Kilidi kilitleyen (seviyesi düşmüş olsa da görebiliyorsa) veya klasör yöneticisi açar
    unlock: doc.lockedById === userId ? atLeast(l, 'view') : atLeast(l, 'manage'),
  }[action];
  if (!allowed) return 'forbidden';
  if (action === 'unlock') return doc.lockedById === null ? 'not_locked' : 'ok';
  // Kendi kilidini yeniden kilitlemek değişiklik yapmaz (idempotent)
  if (action === 'lock') return lockedByOther ? 'locked' : 'ok';
  return lockedByOther ? 'locked' : 'ok';
}
