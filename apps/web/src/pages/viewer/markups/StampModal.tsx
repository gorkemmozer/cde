// Damgalar (dilim 2.10e, ADR 0024; Forma: Work with Stamps): şablon seç/oluştur/düzenle, alanları
// doldur, önizle ve yerleştir. İçeriğin kesin hali (şirket, onaylayan, zaman) sunucuda çözülür.
import {
  approverLine,
  DEFAULT_STAMP_ELEMENTS,
  DEFAULT_STAMP_STYLE,
  STAMP_ELEMENT_LABELS,
  STAMP_FONT_SIZE,
  stampTextLines,
  type StampContent,
  type StampElement,
  type StampElementType,
  type StampStyle,
  type StampTemplate,
} from '@cde/shared';
import {
  Box,
  Button,
  Checkbox,
  ColorSwatch,
  Group,
  Modal,
  NumberInput,
  Radio,
  SegmentedControl,
  Select,
  Slider,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import { useStampTemplates } from '../../../api/hooks.js';
import { ErrorAlert } from '../../../components/ErrorAlert.js';
import { MARKUP_COLORS } from './MarkupToolbar.js';

/** Yerleştirme için hazırlanan damga: değerler + önizleme içeriği (kutu boyutu bundan) */
export interface StampPreset {
  templateId: string;
  status: string | null;
  comments: string | null;
  legal: string | null;
  style: StampStyle;
  preview: StampContent;
}

const ORDER: StampElementType[] = ['company', 'title', 'status', 'comments', 'approver', 'legal'];

/** Önizleme içeriği: şirket ve onaylayan yer tutucu (kesin değer sunucuda) */
function previewContent(
  t: { name: string; elements: StampElement[] },
  values: { status: string | null; comments: string | null; legal: string | null },
  style: StampStyle,
  me: string,
): StampContent {
  return {
    template: t.name,
    style,
    lines: t.elements.map((e) => {
      switch (e.type) {
        case 'company':
          return { type: e.type, value: 'Your company' };
        case 'title':
          return { type: e.type, value: e.text };
        case 'status':
          return { type: e.type, value: values.status ?? '' };
        case 'comments':
          return { type: e.type, value: e.text || (values.comments ?? '') };
        case 'approver':
          return { type: e.type, value: approverLine(me, new Date()) };
        case 'legal':
          return { type: e.type, value: e.text || (values.legal ?? '') };
      }
    }),
  };
}

/** Görüntüleyicideki damgayla aynı görünüm (ölçek 1,4) */
export function StampPreview({ content }: { content: StampContent }) {
  const s = content.style;
  const k = 1.4;
  return (
    <Box
      data-testid="stamp-preview"
      style={{
        border: s.borderWidth ? `${s.borderWidth * k}px solid ${s.color}` : 'none',
        borderRadius: s.corner === 'rounded' ? 10 : 0,
        color: s.color,
        opacity: s.opacity,
        textAlign: s.align,
        padding: `${6 * k}px ${8 * k}px`,
        background: 'rgba(255,255,255,.9)',
        fontFamily: 'sans-serif',
        wordBreak: 'break-word',
        maxWidth: 320 * k,
      }}
    >
      {stampTextLines(content).map((l, i) => (
        <div
          key={i}
          style={{
            fontSize: STAMP_FONT_SIZE * k * l.scale,
            fontWeight: l.bold ? 700 : 400,
            lineHeight: 1.25,
          }}
        >
          {l.text}
        </div>
      ))}
    </Box>
  );
}

function StyleFields({
  style,
  onChange,
}: {
  style: StampStyle;
  onChange: (s: StampStyle) => void;
}) {
  return (
    <Stack gap="xs">
      <Group gap={6}>
        <Text size="sm">Colour</Text>
        {MARKUP_COLORS.map((c) => (
          <ColorSwatch
            key={c.hex}
            component="button"
            type="button"
            size={20}
            color={c.hex}
            aria-label={`Stamp colour: ${c.name}`}
            aria-pressed={style.color === c.hex}
            style={{
              cursor: 'pointer',
              outline: style.color === c.hex ? '2px solid var(--mantine-color-blue-6)' : 'none',
              outlineOffset: 2,
            }}
            onClick={() => onChange({ ...style, color: c.hex })}
          />
        ))}
      </Group>
      <Text size="sm">Opacity</Text>
      <Slider
        aria-label="Opacity"
        min={0.1}
        max={1}
        step={0.05}
        value={style.opacity}
        label={(v) => `${Math.round(v * 100)}%`}
        onChange={(opacity) => onChange({ ...style, opacity })}
      />
      <Group grow>
        <NumberInput
          label="Border width"
          min={0}
          max={10}
          step={0.5}
          value={style.borderWidth}
          onChange={(v) => onChange({ ...style, borderWidth: typeof v === 'number' ? v : 0 })}
        />
        <Box>
          <Text size="sm">Corners</Text>
          <SegmentedControl
            size="xs"
            value={style.corner}
            data={[
              { value: 'rounded', label: 'Rounded' },
              { value: 'square', label: 'Square' },
            ]}
            onChange={(corner) => onChange({ ...style, corner: corner as StampStyle['corner'] })}
          />
        </Box>
      </Group>
      <Box>
        <Text size="sm">Alignment</Text>
        <SegmentedControl
          size="xs"
          value={style.align}
          data={[
            { value: 'left', label: 'Left' },
            { value: 'center', label: 'Centre' },
            { value: 'right', label: 'Right' },
          ]}
          onChange={(align) => onChange({ ...style, align: align as StampStyle['align'] })}
        />
      </Box>
    </Stack>
  );
}

type Step =
  | { kind: 'list' }
  | { kind: 'edit'; template: StampTemplate | null }
  | { kind: 'fill'; template: StampTemplate };

export function StampModal({
  projectId,
  me,
  opened,
  onClose,
  onPlace,
}: {
  projectId: string;
  me: string;
  opened: boolean;
  onClose: () => void;
  onPlace: (preset: StampPreset) => void;
}) {
  const [step, setStep] = useState<Step>({ kind: 'list' });
  const close = () => {
    setStep({ kind: 'list' });
    onClose();
  };
  return (
    <Modal
      opened={opened}
      onClose={close}
      size="lg"
      title={
        step.kind === 'edit'
          ? step.template
            ? `Edit template: ${step.template.name}`
            : 'Create stamp template'
          : step.kind === 'fill'
            ? `Stamp: ${step.template.name}`
            : 'Stamps'
      }
    >
      {opened && step.kind === 'list' && (
        <TemplateList
          projectId={projectId}
          onCreate={() => setStep({ kind: 'edit', template: null })}
          onEdit={(template) => setStep({ kind: 'edit', template })}
          onNext={(template) => setStep({ kind: 'fill', template })}
        />
      )}
      {opened && step.kind === 'edit' && (
        <TemplateForm
          projectId={projectId}
          template={step.template}
          me={me}
          onDone={() => setStep({ kind: 'list' })}
        />
      )}
      {opened && step.kind === 'fill' && (
        <FillForm
          template={step.template}
          me={me}
          onBack={() => setStep({ kind: 'list' })}
          onPlace={(preset) => {
            setStep({ kind: 'list' });
            onPlace(preset);
          }}
        />
      )}
    </Modal>
  );
}

function TemplateList({
  projectId,
  onCreate,
  onEdit,
  onNext,
}: {
  projectId: string;
  onCreate: () => void;
  onEdit: (t: StampTemplate) => void;
  onNext: (t: StampTemplate) => void;
}) {
  const { query, remove } = useStampTemplates(projectId);
  const [picked, setPicked] = useState<string | null>(null);
  const items = query.data?.items ?? [];
  const chosen = items.find((t) => t.id === picked);
  return (
    <Stack>
      <ErrorAlert error={query.error ?? remove.error} />
      {query.data && items.length === 0 && (
        <Text size="sm" c="dimmed">
          No stamp templates in this project.
        </Text>
      )}
      <Radio.Group value={picked} onChange={setPicked} aria-label="Stamp templates">
        <Stack gap="xs">
          {items.map((t) => (
            <Group key={t.id} justify="space-between" wrap="nowrap">
              <Radio value={t.id} label={t.name} />
              {t.can.edit && (
                <Group gap={4}>
                  <Button size="compact-xs" variant="subtle" onClick={() => onEdit(t)}>
                    Edit
                  </Button>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    color="red"
                    aria-label={`Delete template ${t.name}`}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Delete the template "${t.name}"? Stamps already placed stay.`,
                        )
                      )
                        remove.mutate(t.id);
                    }}
                  >
                    Sil
                  </Button>
                </Group>
              )}
            </Group>
          ))}
        </Stack>
      </Radio.Group>
      <Group justify="space-between">
        {query.data?.canCreate ? (
          <Button variant="default" onClick={onCreate}>
            Create template
          </Button>
        ) : (
          <span />
        )}
        <Button disabled={!chosen} onClick={() => chosen && onNext(chosen)}>
          Next
        </Button>
      </Group>
    </Stack>
  );
}

function TemplateForm({
  projectId,
  template,
  me,
  onDone,
}: {
  projectId: string;
  template: StampTemplate | null;
  me: string;
  onDone: () => void;
}) {
  const m = useStampTemplates(projectId);
  const initial = template?.elements ?? DEFAULT_STAMP_ELEMENTS;
  const find = <T extends StampElementType>(type: T) =>
    initial.find((e): e is Extract<StampElement, { type: T }> => e.type === type);
  const [name, setName] = useState(template?.name ?? '');
  const [title, setTitle] = useState(find('title')?.text ?? 'Review');
  const [on, setOn] = useState<Record<StampElementType, boolean>>(
    () =>
      Object.fromEntries(ORDER.map((t) => [t, initial.some((e) => e.type === t)])) as Record<
        StampElementType,
        boolean
      >,
  );
  const [options, setOptions] = useState(
    (find('status')?.options ?? ['Approved', 'Approved with comments', 'Rejected']).join('\n'),
  );
  const [comments, setComments] = useState(find('comments')?.text ?? '');
  const [legal, setLegal] = useState(find('legal')?.text ?? '');
  const [style, setStyle] = useState<StampStyle>(template?.style ?? DEFAULT_STAMP_STYLE);
  const statusOptions = options
    .split('\n')
    .map((o) => o.trim())
    .filter(Boolean);
  const elements: StampElement[] = ORDER.flatMap((t): StampElement[] => {
    if (t === 'title') return [{ type: 'title', text: title.trim() }];
    if (!on[t]) return [];
    switch (t) {
      case 'status':
        return [{ type: 'status', options: statusOptions }];
      case 'comments':
        return [{ type: 'comments', text: comments.trim() }];
      case 'legal':
        return [{ type: 'legal', text: legal.trim() }];
      default:
        return [{ type: t }];
    }
  });
  const save = template ? m.update : m.create;
  const toggle = (t: StampElementType) => (
    <Checkbox
      label={STAMP_ELEMENT_LABELS[t]}
      checked={on[t]}
      onChange={(e) => {
        const checked = e.currentTarget.checked;
        setOn((o) => ({ ...o, [t]: checked }));
      }}
    />
  );
  return (
    <Stack>
      <TextInput
        label="Template name"
        value={name}
        onChange={(e) => {
          const v = e.currentTarget.value;
          setName(v);
        }}
      />
      <TextInput
        label="Stamp title"
        withAsterisk
        value={title}
        onChange={(e) => {
          const v = e.currentTarget.value;
          setTitle(v);
        }}
      />
      {toggle('company')}
      {toggle('status')}
      {on.status && (
        <Textarea
          label="Approval statuses"
          description="One status per line"
          autosize
          minRows={2}
          value={options}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setOptions(v);
          }}
        />
      )}
      {toggle('comments')}
      {on.comments && (
        <Textarea
          label="Comment text"
          description="If left empty, the person placing the stamp writes it"
          value={comments}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setComments(v);
          }}
        />
      )}
      {toggle('approver')}
      {toggle('legal')}
      {on.legal && (
        <Textarea
          label="Legal notice text"
          description="If left empty, the person placing the stamp writes it"
          value={legal}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setLegal(v);
          }}
        />
      )}
      <StyleFields style={style} onChange={setStyle} />
      <Text size="sm" fw={500}>
        Preview
      </Text>
      <StampPreview
        content={previewContent(
          { name, elements },
          { status: statusOptions[0] ?? null, comments: 'Comment', legal: 'Notice' },
          style,
          me,
        )}
      />
      <ErrorAlert error={save.error} />
      <Group justify="flex-end">
        <Button variant="default" onClick={onDone}>
          Cancel
        </Button>
        <Button
          loading={save.isPending}
          disabled={!name.trim() || !title.trim() || (on.status && statusOptions.length === 0)}
          onClick={() => {
            const body = { name: name.trim(), elements, style };
            if (template) m.update.mutate({ id: template.id, ...body }, { onSuccess: onDone });
            else m.create.mutate(body, { onSuccess: onDone });
          }}
        >
          Save
        </Button>
      </Group>
    </Stack>
  );
}

function FillForm({
  template,
  me,
  onBack,
  onPlace,
}: {
  template: StampTemplate;
  me: string;
  onBack: () => void;
  onPlace: (p: StampPreset) => void;
}) {
  const statusEl = template.elements.find((e) => e.type === 'status');
  const commentsEl = template.elements.find((e) => e.type === 'comments');
  const legalEl = template.elements.find((e) => e.type === 'legal');
  const [status, setStatus] = useState<string | null>(
    statusEl?.type === 'status' ? (statusEl.options[0] ?? null) : null,
  );
  const [comments, setComments] = useState('');
  const [legal, setLegal] = useState('');
  const [style, setStyle] = useState<StampStyle>(template.style);
  const values = {
    status,
    comments: comments.trim() || null,
    legal: legal.trim() || null,
  };
  const preview = previewContent(template, values, style, me);
  return (
    <Stack>
      {statusEl?.type === 'status' && (
        <Select
          label="Approval status"
          data={statusEl.options}
          value={status}
          onChange={setStatus}
          clearable
        />
      )}
      {commentsEl?.type === 'comments' && !commentsEl.text && (
        <Textarea
          label="Comments"
          value={comments}
          maxLength={500}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setComments(v);
          }}
        />
      )}
      {legalEl?.type === 'legal' && !legalEl.text && (
        <Textarea
          label="Legal notice"
          value={legal}
          maxLength={1000}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setLegal(v);
          }}
        />
      )}
      <StyleFields style={style} onChange={setStyle} />
      <Text size="sm" fw={500}>
        Preview
      </Text>
      <StampPreview content={preview} />
      <Text size="xs" c="dimmed">
        A stamp is published when placed; its content can't be changed, it can only be moved. It is
        not carried over to a new version.
      </Text>
      <Group justify="space-between">
        <Button variant="default" onClick={onBack}>
          Back
        </Button>
        <Button onClick={() => onPlace({ templateId: template.id, ...values, style, preview })}>
          Place
        </Button>
      </Group>
    </Stack>
  );
}
