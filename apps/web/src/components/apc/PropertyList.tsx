import type { ReactNode } from 'react';

/** Etiket–değer çiftleri; boş değer "Not set" (italik), kodlar mono */
export function PropertyList({
  items,
}: {
  items: { label: ReactNode; value?: ReactNode; mono?: boolean; testId?: string }[];
}) {
  return (
    <dl className="apc-props">
      {items.map((p, i) => {
        const empty = p.value === undefined || p.value === null || p.value === '';
        return (
          <div className="apc-props-row" key={i} {...(p.testId && { 'data-testid': p.testId })}>
            <dt>{p.label}</dt>
            <dd className={p.mono && !empty ? 'is-mono' : undefined}>
              {empty ? <span className="apc-props-empty">Not set</span> : p.value}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
