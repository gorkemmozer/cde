import { useEffect, type ReactNode } from 'react';
import { Icon } from '../Icon.js';

/**
 * Seçili dosya/kayıt için yüzen ayrıntı kartı (400 px, sayfa kenarından 12 px içeride); tam boy
 * çekmece değil. Escape kapatır (odak bir alandaysa değil).
 */
export function Inspector({
  title,
  eyebrow,
  onClose,
  headActions,
  tabs,
  footer,
  children,
  label,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  onClose: () => void;
  headActions?: ReactNode;
  tabs?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  /** Erişilebilir ad (bölge) */
  label: string;
}) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Açık diyalog ya da odaktaki alan (seçim kutusu, metin) Escape'i kendisi kullanır
      if (document.querySelector('[role="dialog"]')) return;
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        t.closest('input, textarea, select, [contenteditable="true"]')
      )
        return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="apc-inspector-dock">
      <section className="apc-inspector" aria-label={label} data-testid="inspector">
        <div className="apc-inspector-head">
          <div className="apc-inspector-titles">
            {eyebrow && <div className="apc-inspector-eyebrow">{eyebrow}</div>}
            <h2 className="apc-inspector-title">{title}</h2>
          </div>
          {headActions}
          <button type="button" className="apc-iconbtn" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>
        {tabs && <div className="apc-inspector-tabs">{tabs}</div>}
        <div className="apc-inspector-body">{children}</div>
        {footer && <div className="apc-inspector-foot">{footer}</div>}
      </section>
    </div>
  );
}
