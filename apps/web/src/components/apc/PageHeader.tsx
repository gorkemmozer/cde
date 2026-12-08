import type { ReactNode } from 'react';
import { Link } from 'react-router';

export interface Crumb {
  label: string;
  to?: string;
}

/**
 * Sayfa başlığı (Tasarım Sistemi 2): küçük yol, büyük başlık, isteğe bağlı açıklama satırı,
 * sağda eylemler (en çok bir birincil), altında görünüm seçici ve süzgeçler.
 */
export function PageHeader({
  title,
  breadcrumb,
  meta,
  actions,
  views,
  filters,
}: {
  title: ReactNode;
  breadcrumb?: Crumb[] | undefined;
  meta?: ReactNode;
  actions?: ReactNode;
  views?: ReactNode;
  filters?: ReactNode;
}) {
  return (
    <header className="apc-pagehead">
      <div className="apc-pagehead-row">
        <div className="apc-pagehead-text">
          {breadcrumb && breadcrumb.length > 0 && (
            <nav className="apc-crumbs" aria-label="Breadcrumb" data-testid="breadcrumb">
              {breadcrumb.map((c, i) => (
                <span key={`${c.label}-${i}`} style={{ display: 'contents' }}>
                  {i > 0 && (
                    <span className="apc-crumb-sep" aria-hidden>
                      /
                    </span>
                  )}
                  {c.to ? <Link to={c.to}>{c.label}</Link> : <span>{c.label}</span>}
                </span>
              ))}
            </nav>
          )}
          <h1 className="apc-pagehead-title">{title}</h1>
          {meta && <div className="apc-pagehead-meta">{meta}</div>}
        </div>
        {actions && <div className="apc-pagehead-actions">{actions}</div>}
      </div>
      {(views ?? filters) ? (
        <div className="apc-pagehead-tabs">
          <div>{views}</div>
          <div>{filters}</div>
        </div>
      ) : (
        <div className="apc-pagehead-tabs" style={{ paddingBottom: 0 }} />
      )}
    </header>
  );
}
