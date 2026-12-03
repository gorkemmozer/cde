import { describe, expect, it } from 'vitest';
import { issueListQuerySchema } from './issue-list.js';
import { canChangeIssueStatus, createIssueSchema } from './issues.js';
import type { Subject } from './permissions.js';
import type { RecordState } from './records.js';

const ali: Subject = { isAdmin: false, userId: 'ali', roleIds: [], companyId: 'abc' };
const rec = (over: Partial<RecordState> = {}): RecordState => ({
  createdById: 'veli',
  published: true,
  deleted: false,
  participants: [],
  ...over,
});

describe('canChangeIssueStatus', () => {
  it('taslağı oluşturan veya yönet+ yayımlar; başkası yayımlayamaz', () => {
    const draft = rec({ published: false, createdById: 'ali' });
    expect(canChangeIssueStatus('company', draft, ali, 'draft', 'open')).toBe(true);
    expect(canChangeIssueStatus('full', rec({ published: false }), ali, 'draft', 'open')).toBe(
      false,
    );
    expect(canChangeIssueStatus('manage', rec({ published: false }), ali, 'draft', 'open')).toBe(
      true,
    );
  });

  it('taslağa geri almak (yayından kaldırmak) yalnızca yönet+', () => {
    expect(canChangeIssueStatus('company', rec({ createdById: 'ali' }), ali, 'open', 'draft')).toBe(
      false,
    );
    expect(canChangeIssueStatus('manage', rec(), ali, 'open', 'draft')).toBe(true);
  });

  it('diğer geçişler düzenleme yetkisi ister; etkin olmayan duruma geçilmez', () => {
    expect(canChangeIssueStatus('full', rec(), ali, 'open', 'closed')).toBe(false);
    expect(canChangeIssueStatus('full', rec({ createdById: 'ali' }), ali, 'open', 'closed')).toBe(
      true,
    );
    expect(canChangeIssueStatus('manage', rec(), ali, 'open', 'disputed')).toBe(false);
    expect(canChangeIssueStatus('company', rec(), ali, 'open', 'open')).toBe(true);
  });
});

describe('şemalar', () => {
  it('oluşturma varsayılanları: yayımlı, Açık', () => {
    const v = createIssueSchema.parse({
      title: ' Sızıntı ',
      typeId: '0193a5b0-0000-7000-8000-0000000000a1',
    });
    expect(v).toMatchObject({
      title: 'Sızıntı',
      draft: false,
      status: 'open',
      assignee: null,
      watchers: [],
    });
    expect(
      createIssueSchema.safeParse({
        title: 'x',
        typeId: '0193a5b0-0000-7000-8000-0000000000a1',
        status: 'draft',
      }).success,
    ).toBe(false);
  });

  it('liste süzgeci: virgüllü durumlar', () => {
    expect(issueListQuerySchema.parse({ status: 'open,closed' }).status).toEqual([
      'open',
      'closed',
    ]);
    expect(issueListQuerySchema.safeParse({ status: 'open,bilinmez' }).success).toBe(false);
  });
});
