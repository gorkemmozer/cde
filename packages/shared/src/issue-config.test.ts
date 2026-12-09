import { describe, expect, it } from 'vitest';
import {
  createCustomFieldSchema,
  issueTypeFieldsSchema,
  missingRequiredFields,
  validateCustomValue,
  type CustomField,
  type IssueFieldValues,
} from './issue-config.js';
import { canChangeIssueStatus } from './issues.js';

const ID = '00000000-0000-4000-8000-000000000001';
const field = (kind: CustomField['kind'], options: string[] = []): CustomField => ({
  id: ID,
  name: 'Blok',
  kind,
  options,
  active: true,
});

describe('özel alan değerleri', () => {
  it('türe göre doğrulanır', () => {
    expect(validateCustomValue(field('text'), 'A')).toBeNull();
    expect(validateCustomValue(field('text'), 'x'.repeat(256))).not.toBeNull();
    expect(validateCustomValue(field('number'), 12.5)).toBeNull();
    expect(validateCustomValue(field('number'), '12')).not.toBeNull();
    expect(validateCustomValue(field('date'), '2026-12-02')).toBeNull();
    expect(validateCustomValue(field('date'), '02.12.2026')).not.toBeNull();
    expect(validateCustomValue(field('list', ['A', 'B']), 'B')).toBeNull();
    expect(validateCustomValue(field('list', ['A', 'B']), 'C')).toBe(
      'Invalid value for the "Blok" field',
    );
    expect(validateCustomValue(field('multilist', ['A', 'B']), ['A', 'B'])).toBeNull();
    expect(validateCustomValue(field('multilist', ['A', 'B']), ['A', 'A'])).not.toBeNull();
    expect(validateCustomValue(field('multilist', ['A']), 'A')).not.toBeNull();
  });

  it('liste alanı seçeneksiz, tekrar eden seçenekle oluşturulamaz', () => {
    expect(createCustomFieldSchema.safeParse({ name: 'Blok', kind: 'list' }).success).toBe(false);
    expect(
      createCustomFieldSchema.safeParse({ name: 'Blok', kind: 'list', options: ['A', 'A'] })
        .success,
    ).toBe(false);
    expect(createCustomFieldSchema.safeParse({ name: 'Not', kind: 'text' }).success).toBe(true);
  });
});

describe('tip alan ayarı', () => {
  it('gizli alan zorunlu olamaz; zorunlu özel alan tipte olmalı', () => {
    const ok = (v: unknown) => issueTypeFieldsSchema.safeParse(v).success;
    expect(ok({ required: ['dueDate'], hidden: ['priority'] })).toBe(true);
    expect(ok({ required: ['priority'], hidden: ['priority'] })).toBe(false);
    expect(ok({ required: [ID], custom: [] })).toBe(false);
    expect(ok({ required: [ID], custom: [ID] })).toBe(true);
    expect(ok({ required: ['bilinmeyen'] })).toBe(false);
  });

  it('eksik zorunlu alanların adlarını döner', () => {
    const fields = issueTypeFieldsSchema.parse({
      required: ['assignee', 'dueDate', 'rootCause', ID],
      custom: [ID],
    });
    const values: IssueFieldValues = {
      description: null,
      assignee: null,
      watchers: [],
      priority: null,
      startDate: null,
      dueDate: '2026-12-31',
      location: null,
      locationDetail: null,
      rootCause: null,
      custom: { [ID]: [] },
    };
    expect(missingRequiredFields(fields, values, [field('multilist')])).toEqual([
      'Assigned to',
      'Root cause',
      'Blok',
    ]);
    expect(
      missingRequiredFields(
        fields,
        {
          ...values,
          assignee: { principalType: 'member' },
          rootCause: 'x',
          custom: { [ID]: ['A'] },
        },
        [field('multilist')],
      ),
    ).toEqual([]);
  });
});

describe('durum etkinliği', () => {
  const s = { isAdmin: false, userId: 'u', roleIds: [], companyId: null };
  const r = { createdById: 'u', published: true, deleted: false, participants: [] };
  it('pasif duruma geçilemez; etkinleştirilince geçilir', () => {
    expect(canChangeIssueStatus('admin', r, s, 'open', 'in_progress')).toBe(false);
    expect(
      canChangeIssueStatus('admin', r, s, 'open', 'in_progress', [
        'draft',
        'open',
        'in_progress',
        'closed',
      ]),
    ).toBe(true);
  });
});
