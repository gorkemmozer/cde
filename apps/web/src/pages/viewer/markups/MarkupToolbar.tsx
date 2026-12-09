import { Switch } from '@mantine/core';
import {
  DEFAULT_MARKUP_STYLE,
  MARKUP_KIND_LABELS,
  markupStyleSchema,
  type MarkupKind,
  type MarkupStyle,
} from '@cde/shared';
import { Icon, type IconName } from '../../../components/Icon.js';

export type ToolChoice = MarkupKind | 'select';

const TOOLS: { tool: ToolChoice; label: string; icon: IconName }[] = [
  { tool: 'select', label: 'Select', icon: 'pointer' },
  { tool: 'pen', label: MARKUP_KIND_LABELS.pen, icon: 'pen' },
  { tool: 'line', label: MARKUP_KIND_LABELS.line, icon: 'line' },
  { tool: 'arrow', label: MARKUP_KIND_LABELS.arrow, icon: 'arrow' },
  { tool: 'rect', label: MARKUP_KIND_LABELS.rect, icon: 'rect' },
  { tool: 'ellipse', label: MARKUP_KIND_LABELS.ellipse, icon: 'ellipse' },
  { tool: 'cloud', label: MARKUP_KIND_LABELS.cloud, icon: 'cloud' },
  { tool: 'text', label: MARKUP_KIND_LABELS.text, icon: 'text' },
];

export const MARKUP_COLORS = [
  { name: 'Red', hex: '#e03131' },
  { name: 'Orange', hex: '#f08c00' },
  { name: 'Yellow', hex: '#fcc419' },
  { name: 'Green', hex: '#2f9e44' },
  { name: 'Blue', hex: '#1971c2' },
  { name: 'Black', hex: '#212529' },
];

const WIDTHS = [
  { label: 'Thin', value: 1 },
  { label: 'Medium', value: 2 },
  { label: 'Thick', value: 4 },
];

const FONT_SIZES = [
  { label: 'Small text', value: 10 },
  { label: 'Medium text', value: 14 },
  { label: 'Large text', value: 20 },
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
  const btn = (pressed: boolean) => `apc-iconbtn apc-dock-btn${pressed ? ' is-active' : ''}`;
  return (
    <div className="apc-markupbar" role="toolbar" aria-label="Markup tools">
      <div className="apc-markupbar-group">
        {TOOLS.map((t) => (
          <button
            key={t.tool}
            type="button"
            className={btn(tool === t.tool)}
            aria-label={t.label}
            title={t.label}
            aria-pressed={tool === t.tool}
            onClick={() => onTool(t.tool)}
          >
            <Icon name={t.icon} size={18} />
          </button>
        ))}
        {onStamp && (
          <button
            type="button"
            className={btn(false)}
            aria-label={MARKUP_KIND_LABELS.stamp}
            title={MARKUP_KIND_LABELS.stamp}
            onClick={onStamp}
          >
            <Icon name="stamp" size={18} />
          </button>
        )}
      </div>
      <div className="apc-markupbar-group">
        {MARKUP_COLORS.map((c) => (
          <button
            key={c.hex}
            type="button"
            className={`apc-swatch${style.stroke === c.hex ? ' is-active' : ''}`}
            style={{ background: c.hex }}
            aria-label={`Colour: ${c.name}`}
            title={c.name}
            aria-pressed={style.stroke === c.hex}
            onClick={() => onStyle({ ...style, stroke: c.hex, fill: style.fill && c.hex })}
          />
        ))}
      </div>
      <div className="apc-markupbar-group">
        {WIDTHS.map((w) => (
          <button
            key={w.value}
            type="button"
            className={btn(style.width === w.value)}
            aria-label={`Line width: ${w.label}`}
            title={`Line width: ${w.label}`}
            aria-pressed={style.width === w.value}
            onClick={() => onStyle({ ...style, width: w.value })}
          >
            <span
              aria-hidden
              style={{
                width: 14,
                height: w.value + 1,
                background: 'currentColor',
                borderRadius: 1,
              }}
            />
          </button>
        ))}
        {FONT_SIZES.map((f) => (
          <button
            key={f.value}
            type="button"
            className={btn(style.fontSize === f.value)}
            aria-label={f.label}
            title={f.label}
            aria-pressed={style.fontSize === f.value}
            onClick={() => onStyle({ ...style, fontSize: f.value })}
          >
            <span aria-hidden style={{ fontSize: f.value + 1, fontWeight: 600, lineHeight: 1 }}>
              A
            </span>
          </button>
        ))}
      </div>
      <div className="apc-markupbar-group">
        <Switch
          size="xs"
          label="Fill"
          checked={style.fill !== null}
          onChange={(e) => {
            const on = e.currentTarget.checked;
            onStyle({ ...style, fill: on ? style.stroke : null });
          }}
        />
      </div>
    </div>
  );
}
