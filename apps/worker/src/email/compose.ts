import { NOTIFICATION_TEXT } from '@cde/shared';

export interface NotificationMail {
  kind: string;
  projectId: string | null;
  recordId: string | null;
  data: Record<string, unknown>;
}

const TOOL_PREFIX: Record<string, string> = { issues: 'Issue' };
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
/** Başlıkta satır sonu, e-posta başlığına (header) sızmasın */
const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, ' ').trim();
const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot', "'": '#39' }[c]};`,
  );

/** Bildirimden e-posta konusu ve gövdesi (Türkçe; düz metin + basit HTML) */
export function composeNotificationMail(n: NotificationMail, appUrl: string) {
  const d = n.data;
  const ref = `${TOOL_PREFIX[str(d.tool)] ?? 'Kayıt'} #${str(d.number)}`;
  const what = NOTIFICATION_TEXT[n.kind] ?? 'güncellendi';
  const title = oneLine(str(d.title));
  const project = oneLine(str(d.projectName));
  const actor = oneLine(str(d.actorName));
  const root = appUrl.replace(/\/$/, '');
  // Issue bildirimi doğrudan kaydı açar
  const link = !n.projectId
    ? root
    : n.recordId && str(d.tool) === 'issues'
      ? `${root}/projects/${n.projectId}/issues/${n.recordId}`
      : `${root}/projects/${n.projectId}`;
  const subject = oneLine(`[CDE] ${project} · ${ref} ${title}: ${what}`);
  const line = `${actor} – ${ref} "${title}" ${what}.`;
  const text = `${line}\n\nProje: ${project}\n${link}\n\nBu e-postayı bildirim tercihlerinizden kapatabilirsiniz.`;
  const html =
    `<p>${escapeHtml(line)}</p><p>Proje: ${escapeHtml(project)}</p>` +
    `<p><a href="${escapeHtml(link)}">Projede aç</a></p>` +
    `<p style="color:#888">Bu e-postayı bildirim tercihlerinizden kapatabilirsiniz.</p>`;
  return { subject, text, html };
}
