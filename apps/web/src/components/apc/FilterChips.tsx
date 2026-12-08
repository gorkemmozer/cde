import { Icon } from '../Icon.js';

export interface Chip {
  id: string;
  label: string;
  /** Ayarlıysa değer (kullanıcı verisi olduğu gibi) */
  value?: string | undefined;
  /** Hızlı süzgeç: değeri olmayan aç/kapa çipi (`onOpen` değiştirir) */
  toggle?: boolean;
  on?: boolean;
}

/** Süzgeçler liste üstünde çip olarak; ayarlı çip değeriyle ve kaldırma düğmesiyle */
export function FilterChips({
  chips,
  onOpen,
  onRemove,
  onClear,
  addLabel = 'Filter',
}: {
  chips: Chip[];
  onOpen: (id: string | null) => void;
  onRemove: (id: string) => void;
  onClear?: (() => void) | undefined;
  addLabel?: string;
}) {
  const set = chips.filter((c) => c.value ?? c.on);
  return (
    <div className="apc-chips" role="group" aria-label="Filters">
      {chips.map((c) =>
        c.toggle ? (
          <button
            key={c.id}
            type="button"
            className={`apc-chip${c.on ? ' is-set' : ''}`}
            aria-pressed={!!c.on}
            onClick={() => onOpen(c.id)}
          >
            {c.label}
          </button>
        ) : c.value ? (
          <span key={c.id} className="apc-chip is-set">
            <button
              type="button"
              className="apc-chips-clear"
              style={{ color: 'inherit', fontWeight: 400 }}
              onClick={() => onOpen(c.id)}
            >
              {c.label}: <strong>{c.value}</strong>
            </button>
            <button
              type="button"
              className="apc-chip-x"
              aria-label={`Remove ${c.label} filter`}
              onClick={() => onRemove(c.id)}
            >
              <Icon name="close" size={14} />
            </button>
          </span>
        ) : (
          <button key={c.id} type="button" className="apc-chip" onClick={() => onOpen(c.id)}>
            {c.label}
          </button>
        ),
      )}
      <button type="button" className="apc-chip apc-chip-add" onClick={() => onOpen(null)}>
        <Icon name="filter" size={14} />
        {addLabel}
      </button>
      {set.length > 0 && onClear && (
        <button type="button" className="apc-chips-clear" onClick={onClear}>
          Clear all
        </button>
      )}
    </div>
  );
}
