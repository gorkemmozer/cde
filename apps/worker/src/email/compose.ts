import {
  FILE_NOTIFICATION_KIND,
  fileNotificationDataSchema,
  fileNotificationText,
  NOTIFICATION_TEXT,
} from '@cde/shared';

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

const FOOTER = 'Bu e-postayı bildirim tercihlerinizden kapatabilirsiniz.';

/** Klasör aboneliği (2.10b): birleştirilmiş dosya listesi ve klasöre bağlantı */
function composeFileMail(n: NotificationMail, root: string) {
  const parsed = fileNotificationDataSchema.safeParse(n.data);
  const d = parsed.success ? parsed.data : null;
  const project = oneLine(str(n.data.projectName));
  const line = oneLine(fileNotificationText(n.data));
  const link =
    n.projectId && d
      ? `${root}/projects/${n.projectId}/folders/${d.folderId}`
      : n.projectId
        ? `${root}/projects/${n.projectId}`
        : root;
  const names = (d?.files ?? []).map(
    (f) => `${oneLine(f.name)}${f.versionNumber > 1 ? ` (v${f.versionNumber})` : ''}`,
  );
  const more = d && d.count > names.length ? d.count - names.length : 0;
  const listText =
    names.map((x) => `- ${x}`).join('\n') + (more ? `\n… ve ${more} dosya daha` : '');
  const subject = oneLine(
    `[CDE] ${project} · ${d ? d.folderName : 'Klasör'}: ${d && d.count > 1 ? `${d.count} dosya eklendi` : 'dosya eklendi'}`,
  );
  const unsubscribe = 'Bu e-postaları klasörün aboneliğini bırakarak durdurabilirsiniz.';
  const text = `${line}.\n\n${listText}\n\nProje: ${project}\n${link}\n\n${unsubscribe}`;
  const html =
    `<p>${escapeHtml(line)}.</p>` +
    (names.length ? `<ul>${names.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : '') +
    (more ? `<p>… ve ${more} dosya daha</p>` : '') +
    `<p>Proje: ${escapeHtml(project)}</p>` +
    `<p><a href="${escapeHtml(link)}">Klasörü aç</a></p>` +
    `<p style="color:#888">${unsubscribe}</p>`;
  return { subject, text, html };
}

/** Bildirimden e-posta konusu ve gövdesi (Türkçe; düz metin + basit HTML) */
export function composeNotificationMail(n: NotificationMail, appUrl: string) {
  if (n.kind === FILE_NOTIFICATION_KIND) return composeFileMail(n, appUrl.replace(/\/$/, ''));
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
  const text = `${line}\n\nProje: ${project}\n${link}\n\n${FOOTER}`;
  const html =
    `<p>${escapeHtml(line)}</p><p>Proje: ${escapeHtml(project)}</p>` +
    `<p><a href="${escapeHtml(link)}">Projede aç</a></p>` +
    `<p style="color:#888">${FOOTER}</p>`;
  return { subject, text, html };
}
