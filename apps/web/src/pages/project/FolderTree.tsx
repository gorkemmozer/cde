import { canFolder, sortByName, type Folder } from '@cde/shared';
import { Skeleton } from '@mantine/core';
import { useState } from 'react';
import { Link } from 'react-router';
import { useFolder } from '../../api/hooks.js';
import { Icon } from '../../components/Icon.js';

/**
 * Klasör ağacı (Tasarım Sistemi 2): açılan düğümün alt klasörleri `GET /folders/:id` ile tembel
 * yüklenir (yalnızca kişinin görebildikleri). Açık klasörün atası olan düğümler açık başlar.
 * Adlar Türkçe sıralamayla (`sortByName`).
 */
export function FolderTree({
  rootId,
  activeId,
  openIds,
  link,
}: {
  rootId: string;
  activeId: string;
  /** Açık başlayan düğümler (açık klasörün yolu) */
  openIds: readonly string[];
  link: (id: string) => string;
}) {
  return (
    <ul className="apc-tree" aria-label="Folder tree" role="tree">
      <TreeNode
        id={rootId}
        name={null}
        depth={0}
        activeId={activeId}
        openIds={openIds}
        link={link}
      />
    </ul>
  );
}

function TreeNode({
  id,
  name,
  depth,
  activeId,
  openIds,
  link,
  folder,
}: {
  id: string;
  /** Kök için null: adı klasör verisinden */
  name: string | null;
  depth: number;
  activeId: string;
  openIds: readonly string[];
  link: (id: string) => string;
  folder?: Folder;
}) {
  const [open, setOpen] = useState(depth === 0 || openIds.includes(id));
  const data = useFolder(open ? id : null);
  const children = sortByName(data.data?.folders ?? []);
  const label = name ?? data.data?.folder.name ?? '…';
  const restricted = folder ? !canFolder(folder.myLevel, 'document.read') : false;
  const active = id === activeId;
  return (
    <li role="treeitem" aria-expanded={open} aria-selected={active}>
      <div
        className={`apc-tree-row${active ? ' is-active' : ''}`}
        style={{ paddingLeft: depth * 16 }}
      >
        <button
          type="button"
          className="apc-tree-toggle"
          aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} />
        </button>
        <Link
          to={link(id)}
          className="apc-tree-label"
          style={{ color: 'inherit', textDecoration: 'none', display: 'flex', gap: 6 }}
          {...(active && { 'aria-current': 'page' as const })}
        >
          <span className="apc-tree-icon">
            <Icon name="folder" size={16} />
          </span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
        </Link>
        {restricted && (
          <span className="apc-tree-lock" title="You can see only some subfolders">
            <Icon name="lock" size={14} />
          </span>
        )}
      </div>
      {open && data.isPending && <Skeleton h={24} ml={depth * 16 + 24} my={4} />}
      {open && children.length > 0 && (
        <ul role="group">
          {children.map((f) => (
            <TreeNode
              key={f.id}
              id={f.id}
              name={f.name}
              folder={f}
              depth={depth + 1}
              activeId={activeId}
              openIds={openIds}
              link={link}
            />
          ))}
        </ul>
      )}
    </li>
  );
}
