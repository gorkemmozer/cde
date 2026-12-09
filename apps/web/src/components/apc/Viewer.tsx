import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon, type IconName } from '../Icon.js';

/**
 * Görüntüleyici başlığı (Tasarım Sistemi 2, U3): geri bağlantısı, dosya adı ve sürüm, ortada
 * gezinme (sayfa, yakınlaştırma, arama), sağda eylemler. Görüntüleyici sheet'in geri kalanını doldurur.
 */
export function ViewerHeader({
  back,
  title,
  meta,
  children,
  actions,
}: {
  back: { to: string; label: string };
  title: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="apc-viewer-head">
      <Link to={back.to} className="apc-iconbtn" aria-label={back.label} title={back.label}>
        <Icon name="chevron-left" size={18} />
      </Link>
      <div className="apc-viewer-title">
        <h1>{title}</h1>
        {meta && <span className="apc-viewer-meta">{meta}</span>}
      </div>
      {children && <div className="apc-viewer-nav">{children}</div>}
      {actions && <div className="apc-viewer-actions">{actions}</div>}
    </header>
  );
}

export interface DockItem {
  id: string;
  icon: IconName;
  label: string;
  /** Aç/kapa ya da kip: basılı görünür (`aria-pressed`) */
  active?: boolean;
  /** Sayı rozeti (ör. Issue sayısı) */
  count?: number;
  disabled?: boolean;
  onClick: () => void;
}

/**
 * Soldaki yüzen dikey araç çubuğu; etkin araç kil rengi (`accent`). Her düğme simge + erişilebilir ad
 * (ipucu olarak da gösterilir); gruplar ince çizgiyle ayrılır.
 */
export function ViewerDock({ groups, label }: { groups: DockItem[][]; label: string }) {
  return (
    <div className="apc-dock" role="toolbar" aria-label={label} aria-orientation="vertical">
      {groups
        .filter((g) => g.length > 0)
        .map((g, i) => (
          <div className="apc-dock-group" key={i}>
            {g.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`apc-iconbtn apc-dock-btn${b.active ? ' is-active' : ''}`}
                aria-label={b.count !== undefined ? `${b.label} (${b.count})` : b.label}
                aria-pressed={b.active ?? undefined}
                title={b.label}
                disabled={b.disabled}
                onClick={b.onClick}
              >
                <Icon name={b.icon} size={18} />
                {b.count !== undefined && b.count > 0 && (
                  <span className="apc-iconbtn-badge" aria-hidden>
                    {b.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        ))}
    </div>
  );
}

/** Araç çubuğunun yanında açılan yüzen kart (Issue listesi, işaretlemeler, kategoriler) */
export function ViewerCard({
  title,
  label,
  onClose,
  children,
  width = 300,
}: {
  title: string;
  label?: string;
  onClose: () => void;
  children: ReactNode;
  width?: number;
}) {
  return (
    <section className="apc-viewer-card" aria-label={label ?? title} style={{ width }}>
      <div className="apc-viewer-card-head">
        <h2>{title}</h2>
        <button
          type="button"
          className="apc-iconbtn apc-iconbtn-sm"
          aria-label={`Close ${title}`}
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="apc-viewer-card-body">{children}</div>
    </section>
  );
}

/** Tuval üstünde yönerge (yerleştirme kipi gibi); düzeni kaydırmaz, tıklamayı engellemez */
export function ViewerHint({
  children,
  onCancel,
}: {
  children: ReactNode;
  /** Kipi bırakma düğmesi (yönergenin yanında) */
  onCancel?: () => void;
}) {
  return (
    <div className="apc-viewer-hint" role="status">
      {children}
      {onCancel && (
        <button type="button" className="apc-viewer-hint-cancel" onClick={onCancel}>
          Cancel
        </button>
      )}
    </div>
  );
}
