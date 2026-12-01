import {
  decideDocumentAction,
  type DocumentAction,
  type DocumentState,
  type FolderLevel,
} from '@cde/shared';
import type { Document, Prisma } from '@cde/db';
import { forbidden, HttpError } from '../http/errors.js';

const locked = () =>
  new HttpError(423, 'locked', 'Dosya başka bir kullanıcı tarafından kilitlenmiş');

/** ADR 0011 kuralını uygular: yetki yoksa 403, kilit başkasındaysa 423. */
export function assertDocumentAction(
  level: FolderLevel,
  doc: DocumentState,
  actorId: string,
  action: DocumentAction,
) {
  const decision = decideDocumentAction(level, doc, actorId, action);
  if (decision === 'forbidden') throw forbidden();
  if (decision === 'locked') throw locked();
  if (decision === 'not_locked') {
    throw new HttpError(409, 'not_locked', 'Dosya kilitli değil');
  }
}

/** Aynı adlı öğe (silinenler dahil) varken verilen 409 */
export const nameTaken = (name: string, deleted: boolean) =>
  new HttpError(
    409,
    'conflict',
    deleted
      ? `"${name}" adlı bir öğe silinenlerde duruyor; geri yükleyin veya başka bir ad verin`
      : `"${name}" adlı bir öğe zaten var`,
  );

/**
 * Var olan dosyaya (yükleme veya kopyayla) yeni sürüm eklenebilir mi? Dosya silinmişse yeni sürüm
 * onu geri getirir; bunu yalnızca geri yükleyebilen (Düzenle ve üstü ya da sahibi) yapar, diğerleri
 * 409 alır (ADR 0011, dilim 1.8a'da daraltıldı).
 */
export function assertCanAddVersion(
  level: FolderLevel,
  doc: DocumentState & { name: string; deletedAt: Date | null },
  actorId: string,
) {
  if (doc.deletedAt && decideDocumentAction(level, doc, actorId, 'restore') === 'forbidden') {
    throw nameTaken(doc.name, true);
  }
  assertDocumentAction(level, doc, actorId, 'newVersion');
}

/**
 * Dosya satırını transaction sonuna kadar kilitler (`SELECT … FOR UPDATE`) ve güncel halini döndürür.
 * Kilit/silinme denetimi ile değişiklik arasında başka bir isteğin araya girmesini önler.
 */
export async function lockDocumentRow(tx: Prisma.TransactionClient, id: string): Promise<Document> {
  await tx.$queryRaw`SELECT 1 FROM documents WHERE id = ${id}::uuid FOR UPDATE`;
  return tx.document.findUniqueOrThrow({ where: { id } });
}
