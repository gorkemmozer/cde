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

const TOOL_PREFIX: Record<string, string> = { issues: 'Issue', rfis: 'RFI' };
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

/** Araç sayfasının yolu (proje altında) */
const TOOL_PATH: Record<string, string> = { issues: 'issues', rfis: 'rfis' };

function recordLink(root: string, n: NotificationMail) {
  if (!n.projectId) return root;
  const path = TOOL_PATH[str(n.data.tool)];
  return n.recordId && path
    ? `${root}/projects/${n.projectId}/${path}/${n.recordId}`
    : `${root}/projects/${n.projectId}`;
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
  // Kayıt bildirimi doğrudan kaydı açar
  const link = recordLink(root, n);
  const subject = oneLine(`[CDE] ${project} · ${ref} ${title}: ${what}`);
  const line = `${actor} – ${ref} "${title}" ${what}.`;
  const text = `${line}\n\nProje: ${project}\n${link}\n\n${FOOTER}`;
  const html =
    `<p>${escapeHtml(line)}</p><p>Proje: ${escapeHtml(project)}</p>` +
    `<p><a href="${escapeHtml(link)}">Projede aç</a></p>` +
    `<p style="color:#888">${FOOTER}</p>`;
  return { subject, text, html };
}

/** Bildirimin tek satırlık metni ve bağlantısı (günlük özet, 2.11b) */
export function notificationLine(n: NotificationMail, appUrl: string) {
  const root = appUrl.replace(/\/$/, '');
  if (n.kind === FILE_NOTIFICATION_KIND) {
    const d = fileNotificationDataSchema.safeParse(n.data);
    return {
      text: oneLine(fileNotificationText(n.data)),
      link:
        n.projectId && d.success
          ? `${root}/projects/${n.projectId}/folders/${d.data.folderId}`
          : n.projectId
            ? `${root}/projects/${n.projectId}`
            : root,
      project: oneLine(str(n.data.projectName)),
    };
  }
  const d = n.data;
  const ref = `${TOOL_PREFIX[str(d.tool)] ?? 'Kayıt'} #${str(d.number)}`;
  const what = NOTIFICATION_TEXT[n.kind] ?? 'güncellendi';
  return {
    text: oneLine(`${str(d.actorName)} – ${ref} "${str(d.title)}" ${what}`),
    link: recordLink(root, n),
    project: oneLine(str(d.projectName)),
  };
}

/** Günlük özet: projeye göre gruplanmış satırlar (en çok `max`, fazlası sayıyla) */
export function composeDigestMail(items: NotificationMail[], appUrl: string, max = 100) {
  const lines = items.slice(0, max).map((n) => notificationLine(n, appUrl));
  const more = items.length - lines.length;
  const groups = new Map<string, typeof lines>();
  for (const l of lines) groups.set(l.project, [...(groups.get(l.project) ?? []), l]);
  const subject = oneLine(`[CDE] Günlük özet: ${items.length} bildirim`);
  const text =
    [...groups]
      .map(([p, ls]) => `${p}\n${ls.map((l) => `- ${l.text}\n  ${l.link}`).join('\n')}`)
      .join('\n\n') +
    (more > 0 ? `\n\n… ve ${more} bildirim daha` : '') +
    `\n\nÖzet saatini ve e-posta tercihlerinizi bildirim ayarlarından değiştirebilirsiniz.`;
  const html =
    [...groups]
      .map(
        ([p, ls]) =>
          `<h3>${escapeHtml(p)}</h3><ul>${ls
            .map((l) => `<li><a href="${escapeHtml(l.link)}">${escapeHtml(l.text)}</a></li>`)
            .join('')}</ul>`,
      )
      .join('') +
    (more > 0 ? `<p>… ve ${more} bildirim daha</p>` : '') +
    `<p style="color:#888">Özet saatini ve e-posta tercihlerinizi bildirim ayarlarından değiştirebilirsiniz.</p>`;
  return { subject, text, html };
}
