import { describe, expect, it } from 'vitest';
import { composeNotificationMail } from './compose.js';

const base = {
  kind: 'record.assigned',
  projectId: '0193a5b0-0000-7000-8000-0000000000a1',
  recordId: '0193a5b0-0000-7000-8000-0000000000b1',
  data: {
    tool: 'issues',
    number: 12,
    title: 'Sızıntı',
    projectName: 'Bulgari',
    actorName: 'Ali Veli',
  },
};

describe('composeNotificationMail', () => {
  it('İngilizce konu, kayıt numarası ve projeye bağlantı', () => {
    const m = composeNotificationMail(base, 'https://cde.ornek.com/');
    expect(m.subject).toBe('[APC] Bulgari · Issue #12 Sızıntı: assigned to you');
    expect(m.text).toContain('Ali Veli assigned Issue #12 “Sızıntı” to you.');
    expect(m.text).toContain(
      `https://cde.ornek.com/projects/${base.projectId}/issues/${base.recordId}`,
    );
  });

  it('başlıktaki satır sonu konuya (e-posta başlığına) taşınmaz; HTML kaçışlanır', () => {
    const m = composeNotificationMail(
      { ...base, data: { ...base.data, title: 'a\r\nBcc: x@y.z<script>' } },
      'https://cde.ornek.com',
    );
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&lt;script&gt;');
  });

  it('bilinmeyen tür ve eksik veride çökmeden genel metin', () => {
    const m = composeNotificationMail({ ...base, kind: 'x', data: {} }, 'https://cde.ornek.com');
    expect(m.subject).toContain('updated');
    expect(m.text).toContain('updated Record #');
  });

  it('klasör aboneliği: dosya listesi (fazlası sayıyla), klasöre bağlantı, kaçışlı ad', () => {
    const folderId = '0193a5b0-0000-7000-8000-0000000000c1';
    const file = (name: string, versionNumber = 1) => ({
      documentId: '0193a5b0-0000-7000-8000-0000000000d1',
      name,
      versionNumber,
    });
    const m = composeNotificationMail(
      {
        kind: 'file.added',
        projectId: base.projectId,
        recordId: null,
        data: {
          projectName: 'Bulgari',
          actorId: '0193a5b0-0000-7000-8000-0000000000e1',
          actorName: 'Ali Veli',
          folderId,
          folderName: 'Paftalar',
          count: 3,
          files: [file('A.pdf'), file('<b>.pdf', 2)],
        },
      },
      'https://cde.ornek.com/',
    );
    expect(m.subject).toBe('[APC] Bulgari · Paftalar: 3 files added');
    expect(m.text).toContain('Ali Veli added 3 files to Paftalar.');
    expect(m.text).toContain('- A.pdf\n- <b>.pdf (v2)\n… and 1 more file');
    expect(m.text).toContain(
      `https://cde.ornek.com/projects/${base.projectId}/folders/${folderId}`,
    );
    expect(m.html).toContain('<li>&lt;b&gt;.pdf (v2)</li>');
  });
});
