import { appliesTo, type PrincipalType, type Subject } from './permissions.js';
import { toolAtLeast, type IssueLevel } from './tools.js';

/**
 * Ortak kayıt (Issue, ileride RFI…) görünürlük ve işlem kuralları – ADR 0013. Bugün yalnızca
 * Issues seviyeleri; yeni araç kendi seviye eşlemesini ekler.
 */
export const PARTICIPANT_KINDS = [
  'assignee',
  'watcher',
  // RFI (3.1a, ADR 0030): yönetici, koordinatör, zorunlu ve isteğe bağlı inceleyen
  'manager',
  'coordinator',
  'reviewer',
  'optional_reviewer',
] as const;
export type ParticipantKind = (typeof PARTICIPANT_KINDS)[number];

export interface Participant {
  kind: ParticipantKind;
  principalType: Exclude<PrincipalType, 'all'>;
  principalId: string;
}

export interface RecordState {
  createdById: string;
  published: boolean;
  deleted: boolean;
  participants: readonly Participant[];
  /** Tipe göre görünürlük (2.6b): kaydın tipi kişiye açık mı; verilmezse açık */
  typeVisible?: boolean;
}

/** Kişi (kendisi, rolü veya şirketi üzerinden) bu türde katılımcı mı? */
export const isParticipant = (r: RecordState, s: Subject, kind?: ParticipantKind) =>
  r.participants.some((p) => (!kind || p.kind === kind) && appliesTo(p, s));

export function canViewRecord(level: IssueLevel, r: RecordState, s: Subject): boolean {
  const manage = toolAtLeast('issues', level, 'manage');
  const creator = r.createdById === s.userId;
  const typeVisible = r.typeVisible !== false;
  // Silineni yalnızca oluşturan ve (tipi görünen) yönetenler görür (Forma)
  if (r.deleted) return creator || (manage && typeVisible);
  // Oluşturan, atanan ve izleyici her zaman görür; tip görünürlüğü de onları kısıtlamaz (Forma)
  if (creator || isParticipant(r, s)) return true;
  if (!typeVisible) return false;
  if (!r.published) return manage; // taslak
  return toolAtLeast('issues', level, 'full');
}

export type RecordAction = 'comment' | 'edit' | 'delete' | 'restore' | 'publish' | 'settings';

export function canRecord(level: IssueLevel, r: RecordState, s: Subject, action: RecordAction) {
  if (action === 'settings') return level === 'admin';
  if (action === 'restore')
    return r.deleted && r.typeVisible !== false && toolAtLeast('issues', level, 'manage');
  if (!canViewRecord(level, r, s) || r.deleted) return false;
  switch (action) {
    case 'comment':
      return true;
    case 'delete':
      // Forma: yönetenler hepsini, diğer seviyeler kendi oluşturduğunu siler
      return (
        toolAtLeast('issues', level, 'manage') ||
        (r.createdById === s.userId && toolAtLeast('issues', level, 'company'))
      );
    case 'publish':
      return toolAtLeast('issues', level, 'manage');
    case 'edit':
      if (toolAtLeast('issues', level, 'manage')) return true;
      // Tüm görünürlük: yalnızca oluşturan veya atanan düzenler
      if (level === 'full') return r.createdById === s.userId || isParticipant(r, s, 'assignee');
      // Şirket seviyeleri gördüklerini düzenler (görmek = oluşturan/katılımcı)
      return level === 'company' || level === 'companyAssign';
  }
}

/** Atanacak hedef; kişi için şirketi gerekir */
export interface AssignTarget {
  principalType: Exclude<PrincipalType, 'all'>;
  principalId: string;
  /** Kişi hedefinin projedeki şirketi */
  companyId: string | null;
}

/** "Kendi şirketi" seviyesi yalnızca kendi şirketine veya şirketindeki kişilere atar */
export function canAssignTo(level: IssueLevel, s: Subject, target: AssignTarget): boolean {
  if (toolAtLeast('issues', level, 'companyAssign')) return level !== 'none';
  if (level !== 'company' || !s.companyId) return false;
  if (target.principalType === 'company') return target.principalId === s.companyId;
  if (target.principalType === 'member') return target.companyId === s.companyId;
  return false; // rol şirket sınırı taşımaz
}
