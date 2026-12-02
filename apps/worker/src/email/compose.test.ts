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
  it('Türkçe konu, kayıt numarası ve projeye bağlantı', () => {
    const m = composeNotificationMail(base, 'https://cde.ornek.com/');
    expect(m.subject).toBe('[CDE] Bulgari · Issue #12 Sızıntı: size atandı');
    expect(m.text).toContain('Ali Veli – Issue #12 "Sızıntı" size atandı.');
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
    expect(m.subject).toContain('güncellendi');
  });
});
