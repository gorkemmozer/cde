import type { NotificationItem } from '@cde/shared';
import { describe, expect, it } from 'vitest';
import { notificationLink, notificationText } from './NotificationBell.js';

const P = '00000000-0000-4000-8000-000000000001';
const R = '00000000-0000-4000-8000-000000000002';
const n = (tool: string): NotificationItem => ({
  id: '00000000-0000-4000-8000-000000000003',
  projectId: P,
  recordId: R,
  kind: 'record.published',
  data: { tool, number: 4, title: 'Kolon', actorName: 'Ali' },
  createdAt: '2026-12-08T10:00:00.000Z',
  readAt: null,
});

describe('kayıt bildirimi', () => {
  it('RFI bildirimi RFI sayfasını açar ve "RFI #" yazar', () => {
    expect(notificationLink(n('rfis'))).toBe(`/projects/${P}/rfis/${R}`);
    expect(notificationLink(n('issues'))).toBe(`/projects/${P}/issues/${R}`);
    expect(notificationText(n('rfis'))).toContain('RFI #4 "Kolon"');
    expect(notificationLink(n('bilinmeyen'))).toBe(`/projects/${P}`);
  });
});
