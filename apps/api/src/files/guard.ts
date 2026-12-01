import {
  decideDocumentAction,
  type DocumentAction,
  type DocumentState,
  type FolderLevel,
} from '@cde/shared';
import { forbidden, HttpError } from '../http/errors.js';

/** ADR 0011 kuralını uygular: yetki yoksa 403, kilit başkasındaysa 423. */
export function assertDocumentAction(
  level: FolderLevel,
  doc: DocumentState,
  actorId: string,
  action: DocumentAction,
) {
  const decision = decideDocumentAction(level, doc, actorId, action);
  if (decision === 'forbidden') throw forbidden();
  if (decision === 'locked') {
    throw new HttpError(423, 'locked', 'Dosya başka bir kullanıcı tarafından kilitlenmiş');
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
