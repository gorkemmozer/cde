import { describe, expect, it } from 'vitest';
import { decideDocumentAction } from './document-actions.js';
import {
  createFileAttributeSchema,
  missingAttributes,
  setFolderAttributesSchema,
  validateAttributeValue,
} from './file-attributes.js';

const ID = '00000000-0000-4000-8000-000000000001';
const attr = (kind: 'text' | 'date' | 'list', options: string[] = []) => ({
  name: 'Disiplin',
  kind,
  options,
});

describe('dosya öznitelikleri', () => {
  it('değer türüne göre doğrulanır', () => {
    expect(validateAttributeValue(attr('text'), 'Statik')).toBeNull();
    expect(validateAttributeValue(attr('text'), 'x'.repeat(256))).toBe(
      '"Disiplin" için geçersiz değer',
    );
    expect(validateAttributeValue(attr('date'), '2026-12-04')).toBeNull();
    expect(validateAttributeValue(attr('date'), '04.12.2026')).not.toBeNull();
    expect(validateAttributeValue(attr('list', ['MİM', 'STR']), 'STR')).toBeNull();
    expect(validateAttributeValue(attr('list', ['MİM']), 'ELK')).not.toBeNull();
  });

  it('liste değersiz, yinelenen değerle oluşturulamaz; klasör ayarında yinelenme yok', () => {
    expect(createFileAttributeSchema.safeParse({ name: 'D', kind: 'list' }).success).toBe(false);
    expect(
      createFileAttributeSchema.safeParse({ name: 'D', kind: 'list', options: ['A', 'A'] }).success,
    ).toBe(false);
    expect(
      setFolderAttributesSchema.safeParse({
        inherit: false,
        items: [
          { attributeId: ID, required: true },
          { attributeId: ID, required: false },
        ],
      }).success,
    ).toBe(false);
  });

  it('zorunlu ve boş olanlar eksik sayılır', () => {
    const a = (id: string, required: boolean) => ({
      id,
      name: id.toUpperCase(),
      kind: 'text' as const,
      options: [],
      description: null,
      required,
    });
    expect(
      missingAttributes([a('a', true), a('b', true), a('c', false)], { a: 'x', b: ' ' }),
    ).toEqual(['B']);
  });

  it('öznitelik düzenleme: Düzenle ya da kendi dosyasında Yükle; kilit başkasındaysa kilitli', () => {
    const doc = { createdById: 'ali', lockedById: null };
    expect(decideDocumentAction('upload', doc, 'ali', 'editAttributes')).toBe('ok');
    expect(decideDocumentAction('upload', doc, 'veli', 'editAttributes')).toBe('forbidden');
    expect(decideDocumentAction('edit', doc, 'veli', 'editAttributes')).toBe('ok');
    expect(
      decideDocumentAction('edit', { ...doc, lockedById: 'ali' }, 'veli', 'editAttributes'),
    ).toBe('locked');
  });
});
