import type { ReactNode } from 'react';

/** Seçim varken listenin altında yüzen koyu çubuk: sayı ve toplu eylemler */
export function BulkBar({
  count,
  noun,
  children,
}: {
  count: number;
  noun: string;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <div className="apc-list-bulk" role="toolbar" aria-label="Selection" data-testid="bulk-bar">
      <span>
        {count} {noun}
        {count === 1 ? '' : 's'} selected
      </span>
      {children}
    </div>
  );
}
