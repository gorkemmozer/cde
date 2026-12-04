import {
  ActionIcon,
  Checkbox,
  ColorSwatch,
  Divider,
  Group,
  Paper,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  DEFAULT_MARKUP_STYLE,
  MARKUP_KIND_LABELS,
  markupStyleSchema,
  type MarkupKind,
  type MarkupStyle,
} from '@cde/shared';

export type ToolChoice = MarkupKind | 'select';

const TOOLS: { tool: ToolChoice; label: string; icon: string }[] = [
  { tool: 'select', label: 'Seç', icon: '↖' },
  { tool: 'pen', label: MARKUP_KIND_LABELS.pen, icon: '✎' },
  { tool: 'line', label: MARKUP_KIND_LABELS.line, icon: '╱' },
  { tool: 'arrow', label: MARKUP_KIND_LABELS.arrow, icon: '↗' },
  { tool: 'rect', label: MARKUP_KIND_LABELS.rect, icon: '▭' },
  { tool: 'ellipse', label: MARKUP_KIND_LABELS.ellipse, icon: '◯' },
  { tool: 'cloud', label: MARKUP_KIND_LABELS.cloud, icon: '☁' },
  { tool: 'text', label: MARKUP_KIND_LABELS.text, icon: 'T' },
];

export const MARKUP_COLORS = [
  { name: 'Kırmızı', hex: '#e03131' },
  { name: 'Turuncu', hex: '#f08c00' },
  { name: 'Sarı', hex: '#fcc419' },
  { name: 'Yeşil', hex: '#2f9e44' },
  { name: 'Mavi', hex: '#1971c2' },
  { name: 'Siyah', hex: '#212529' },
];

const WIDTHS = [
  { label: 'İnce', value: 1 },
  { label: 'Orta', value: 2 },
  { label: 'Kalın', value: 4 },
];

const FONT_SIZES = [
  { label: 'Küçük yazı', short: 'A', value: 10 },
  { label: 'Orta yazı', short: 'A', value: 14 },
  { label: 'Büyük yazı', short: 'A', value: 20 },
];

const STYLE_KEY = 'cde.markupStyle';

/** Son kullanılan stil (kullanıcı kolaylığı; tarayıcı deposu yoksa varsayılan) */
export function loadMarkupStyle(): MarkupStyle {
  try {
    const raw = localStorage.getItem(STYLE_KEY);
    const parsed = raw ? markupStyleSchema.safeParse(JSON.parse(raw)) : null;
    return parsed?.success ? parsed.data : DEFAULT_MARKUP_STYLE;
  } catch {
    return DEFAULT_MARKUP_STYLE;
  }
}

export function saveMarkupStyle(style: MarkupStyle) {
  try {
    localStorage.setItem(STYLE_KEY, JSON.stringify(style));
  } catch {
    // depolama kapalı: stil yalnızca bu oturumda kalır
  }
}

export function MarkupToolbar({
  tool,
  onTool,
  style,
  onStyle,
  onStamp,
}: {
  tool: ToolChoice;
  onTool: (t: ToolChoice) => void;
  style: MarkupStyle;
  onStyle: (s: MarkupStyle) => void;
  /** Damga penceresini açar (2.10e); yalnızca damga yerleştirebilene verilir */
  onStamp?: () => void;
}) {
  return (
    <Paper withBorder shadow="sm" p={6} role="toolbar" aria-label="İşaretleme araçları">
      <Stack gap={6}>
        <Group gap={4}>
          {TOOLS.map((t) => (
            <Tooltip key={t.tool} label={t.label} withArrow>
              <ActionIcon
                size="md"
                variant={tool === t.tool ? 'filled' : 'default'}
                aria-label={t.label}
                aria-pressed={tool === t.tool}
                onClick={() => onTool(t.tool)}
              >
                <span aria-hidden>{t.icon}</span>
              </ActionIcon>
            </Tooltip>
          ))}
          {onStamp && (
            <Tooltip label={MARKUP_KIND_LABELS.stamp} withArrow>
              <ActionIcon size="md" variant="default" aria-label="Damga" onClick={onStamp}>
                <span aria-hidden>⎔</span>
              </ActionIcon>
            </Tooltip>
          )}
        </Group>
        <Divider />
        <Group gap={6}>
          {MARKUP_COLORS.map((c) => (
            <ColorSwatch
              key={c.hex}
              component="button"
              type="button"
              size={20}
              color={c.hex}
              aria-label={`Renk: ${c.name}`}
              aria-pressed={style.stroke === c.hex}
              style={{
                cursor: 'pointer',
                outline: style.stroke === c.hex ? '2px solid var(--mantine-color-blue-6)' : 'none',
                outlineOffset: 2,
              }}
              onClick={() => onStyle({ ...style, stroke: c.hex, fill: style.fill && c.hex })}
            />
          ))}
        </Group>
        <Group gap={4} wrap="nowrap">
          {WIDTHS.map((w) => (
            <ActionIcon
              key={w.value}
              size="sm"
              variant={style.width === w.value ? 'filled' : 'default'}
              aria-label={`Kalınlık: ${w.label}`}
              aria-pressed={style.width === w.value}
              onClick={() => onStyle({ ...style, width: w.value })}
            >
              <span
                aria-hidden
                style={{ width: 12, height: w.value + 1, background: 'currentColor' }}
              />
            </ActionIcon>
          ))}
          {FONT_SIZES.map((f) => (
            <ActionIcon
              key={f.value}
              size="sm"
              variant={style.fontSize === f.value ? 'filled' : 'default'}
              aria-label={f.label}
              aria-pressed={style.fontSize === f.value}
              onClick={() => onStyle({ ...style, fontSize: f.value })}
            >
              <Text span fz={f.value - 1} aria-hidden>
                {f.short}
              </Text>
            </ActionIcon>
          ))}
        </Group>
        <Checkbox
          size="xs"
          label="Dolgu"
          checked={style.fill !== null}
          onChange={(e) => {
            const on = e.currentTarget.checked;
            onStyle({ ...style, fill: on ? style.stroke : null });
          }}
        />
      </Stack>
    </Paper>
  );
}
