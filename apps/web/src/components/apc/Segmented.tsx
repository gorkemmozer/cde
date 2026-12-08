import type { KeyboardEvent } from 'react';

export interface SegmentOption<V extends string> {
  value: V;
  label: string;
  count?: number;
}

/** Birbirini dışlayan seçenekler, çukur iz içinde (sayfa görünümleri, inspector bölümleri) */
export function Segmented<V extends string>({
  options,
  value,
  onChange,
  label,
  size = 'md',
}: {
  options: SegmentOption<V>[];
  value: V;
  onChange: (v: V) => void;
  label: string;
  size?: 'md' | 'sm';
}) {
  const move = (e: KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = options[(i + step + options.length) % options.length];
    if (next) onChange(next.value);
  };
  return (
    <div
      className={`apc-seg${size === 'sm' ? ' apc-seg-sm' : ''}`}
      role="radiogroup"
      aria-label={label}
    >
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className={`apc-seg-item${o.value === value ? ' is-on' : ''}`}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => move(e, i)}
        >
          {o.label}
          {o.count !== undefined && <span className="apc-seg-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}
