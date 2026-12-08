import type { ReactNode } from 'react';
import { Icon, type IconName } from '../Icon.js';

/** Boş liste/klasör: yumuşak simge, durumu adlandıran başlık, ne yapılacağı, en çok bir eylem */
export function EmptyState({
  title,
  icon = 'folder',
  action,
  children,
}: {
  title: ReactNode;
  icon?: IconName;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="apc-empty" data-testid="empty-state">
      <span className="apc-empty-icon">
        <Icon name={icon} size={24} />
      </span>
      <div className="apc-empty-title">{title}</div>
      {children && <div className="apc-empty-text">{children}</div>}
      {action && <div className="apc-empty-action">{action}</div>}
    </div>
  );
}
