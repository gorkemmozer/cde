import { type CustomField, type CustomValue } from '@cde/shared';
import { MultiSelect, NumberInput, Select, Textarea, TextInput } from '@mantine/core';

/** Özel alan değerinin görünen metni */
export function formatCustomValue(value: CustomValue | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) return value.join(', ') || '—';
  if (typeof value === 'number') return value.toLocaleString('tr-TR');
  return value;
}

/** Özel alanın türüne göre giriş; boş değer null */
export function CustomFieldInput({
  field,
  value,
  required,
  onChange,
}: {
  field: CustomField;
  value: CustomValue | null;
  required: boolean;
  onChange: (value: CustomValue | null) => void;
}) {
  const common = { label: field.name, 'aria-label': field.name, withAsterisk: required };
  // Seçenekten kaldırılmış eski değer listede kalır (veri kaybolmasın)
  const options = (extra: string[]) => [...new Set([...field.options, ...extra])];
  switch (field.kind) {
    case 'text':
    case 'date':
      return (
        <TextInput
          {...common}
          type={field.kind === 'date' ? 'date' : 'text'}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => {
            const v = e.currentTarget.value;
            onChange(v === '' ? null : v);
          }}
        />
      );
    case 'paragraph':
      return (
        <Textarea
          {...common}
          autosize
          minRows={2}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => {
            const v = e.currentTarget.value;
            onChange(v === '' ? null : v);
          }}
        />
      );
    case 'number':
      return (
        <NumberInput
          {...common}
          decimalSeparator=","
          value={typeof value === 'number' ? value : ''}
          onChange={(v) => onChange(typeof v === 'number' ? v : null)}
        />
      );
    case 'list':
      return (
        <Select
          {...common}
          data={options(typeof value === 'string' ? [value] : [])}
          value={typeof value === 'string' ? value : null}
          onChange={(v) => onChange(v)}
          clearable
          placeholder="Seçin"
        />
      );
    case 'multilist':
      return (
        <MultiSelect
          {...common}
          data={options(Array.isArray(value) ? value : [])}
          value={Array.isArray(value) ? value : []}
          onChange={(v) => onChange(v.length ? v : null)}
        />
      );
  }
}
