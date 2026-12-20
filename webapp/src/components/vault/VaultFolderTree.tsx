import { useEffect, useMemo, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Link } from 'wouter';
import {
  Archive,
  ChevronRight,
  Copy,
  Folder as FolderIcon,
  FolderOpen,
  FolderPlus,
  FolderX,
  LayoutGrid,
  MoreHorizontal,
  Pencil,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-preact';
import type { Folder } from '@/lib/types';
import { t } from '@/lib/i18n';
import { buildFolderTree, flattenFolderTree } from '@/lib/folder-tree';
import { CreateTypeIcon, getCreateTypeOptions, cipherTypeKey, type SidebarFilter } from '@/components/vault/vault-page-helpers';
import { DRAG_TYPE, explorerDrag, folderPath, PopoverMenu, type ExplorerDrag, type MenuState } from '@/components/vault/explorer-shared';

export interface VaultNavCounts {
  all: number;
  favorite: number;
  noFolder: number;
  byFolder: Map<string, number>;
  byType: Map<string, number>;
}

interface VaultFolderTreeProps {
  busy: boolean;
  folders: Folder[];
  sidebarFilter: SidebarFilter;
  counts: VaultNavCounts;
  onChangeFilter: (filter: SidebarFilter) => void;
  onStartCreate: (type: number, folderId?: string | null) => void;
  onOpenCreateFolder: (parent?: Folder) => void;
  onOpenRenameFolder: (folder: Folder) => void;
  onOpenDeleteFolder: (folder: Folder) => void;
  onMoveFolder: (folder: Folder, targetParent: Folder | null) => void;
  onMoveItems: (ids: string[], folderId: string | null) => void;
}

type NavRow =
  | { kind: 'filter'; key: string; label: string; icon: ComponentChildren; filter: SidebarFilter; count?: number }
  | { kind: 'folder'; key: string; folder: Folder; label: string; depth: number; hasChildren: boolean; expanded: boolean; count: number; parentKey: string | null }
  | { kind: 'heading'; key: string; label: string; action?: boolean };

const COLLAPSED_STORAGE_KEY = 'keyfold.explorer.collapsed.v1';

function readCollapsed(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(COLLAPSED_STORAGE_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch {
    return new Set();
  }
}

function sameFilter(a: SidebarFilter, b: SidebarFilter): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'folder' && b.kind === 'folder') return a.folderId === b.folderId;
  if (a.kind === 'type' && b.kind === 'type') return a.value === b.value;
  return true;
}

// The left pane: library filters, types, the folder tree, then archive/trash/duplicates.
// Selecting a row scopes the item list; items are dropped onto folders to move them.
export default function VaultFolderTree(props: VaultFolderTreeProps) {
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(readCollapsed);
  const [focusKey, setFocusKey] = useState('');
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [dropKey, setDropKey] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify([...collapsedIds]));
    } catch {
      // ignore storage write failures
    }
  }, [collapsedIds]);

  const sortedFolders = useMemo(() => {
    const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
    return [...props.folders].sort((a, b) => collator.compare(folderPath(a), folderPath(b)) || a.id.localeCompare(b.id));
  }, [props.folders]);

  const createTypeOptions = getCreateTypeOptions();
  const activeTypeKey = props.sidebarFilter.kind === 'type' ? props.sidebarFilter.value : '';

  // ponytail: rendered without virtualization; folder trees stay in the hundreds. Virtualize if that changes.
  const rows: NavRow[] = useMemo(() => {
    const list: NavRow[] = [
      { kind: 'filter', key: 'all', label: t('txt_all_items'), icon: <LayoutGrid size={15} />, filter: { kind: 'all' }, count: props.counts.all },
      { kind: 'filter', key: 'favorite', label: t('txt_favorites'), icon: <Star size={15} />, filter: { kind: 'favorite' }, count: props.counts.favorite },
    ];
    const types = createTypeOptions.filter((option) => {
      const key = cipherTypeKey(option.type);
      return (props.counts.byType.get(key) || 0) > 0 || key === activeTypeKey;
    });
    if (types.length) {
      list.push({ kind: 'heading', key: 'h:types', label: t('txt_types') });
      for (const option of types) {
        const key = cipherTypeKey(option.type);
        list.push({ kind: 'filter', key: `type:${key}`, label: option.label, icon: <CreateTypeIcon type={option.type} />, filter: { kind: 'type', value: key }, count: props.counts.byType.get(key) || 0 });
      }
    }
    list.push({ kind: 'heading', key: 'h:folders', label: t('txt_folders'), action: true });
    // Rows arrive in pre-order, so the last row seen one level up is the parent.
    const lastKeyAtDepth: string[] = [];
    for (const row of flattenFolderTree(buildFolderTree(sortedFolders), collapsedIds)) {
      const key = `folder:${row.folder.id}`;
      lastKeyAtDepth[row.depth] = key;
      list.push({
        kind: 'folder',
        key,
        folder: row.folder,
        label: row.label,
        depth: row.depth,
        hasChildren: row.children.length > 0,
        expanded: !collapsedIds.has(row.folder.id),
        count: props.counts.byFolder.get(row.folder.id) || 0,
        parentKey: row.depth > 0 ? lastKeyAtDepth[row.depth - 1] : null,
      });
    }
    list.push({ kind: 'filter', key: 'no-folder', label: t('txt_no_folder'), icon: <FolderX size={15} />, filter: { kind: 'folder', folderId: null }, count: props.counts.noFolder });
    list.push({ kind: 'heading', key: 'h:more', label: '' });
    list.push({ kind: 'filter', key: 'archive', label: t('txt_archive'), icon: <Archive size={15} />, filter: { kind: 'archive' } });
    list.push({ kind: 'filter', key: 'trash', label: t('txt_trash'), icon: <Trash2 size={15} />, filter: { kind: 'trash' } });
    list.push({ kind: 'filter', key: 'duplicates', label: t('txt_duplicates'), icon: <Copy size={15} />, filter: { kind: 'duplicates' } });
    return list;
  }, [sortedFolders, collapsedIds, props.counts, activeTypeKey]);

  const focusable = rows.filter((row) => row.kind !== 'heading');
  const activeKey = focusable.find((row) => (row.kind === 'folder'
    ? props.sidebarFilter.kind === 'folder' && props.sidebarFilter.folderId === row.folder.id
    : row.kind === 'filter' && sameFilter(row.filter, props.sidebarFilter)))?.key || '';

  function toggleFolder(folderId: string, expand?: boolean): void {
    setCollapsedIds((current) => {
      const isCollapsed = current.has(folderId);
      if (expand === true && !isCollapsed) return current;
      if (expand === false && isCollapsed) return current;
      const next = new Set(current);
      if (isCollapsed) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }

  function activate(row: NavRow): void {
    if (row.kind === 'heading') return;
    setFocusKey(row.key);
    props.onChangeFilter(row.kind === 'folder' ? { kind: 'folder', folderId: row.folder.id } : row.filter);
  }

  function openFolderMenu(folder: Folder, x: number, y: number): void {
    setFocusKey(`folder:${folder.id}`);
    setMenu({
      x,
      y,
      entries: [
        ...createTypeOptions.slice(0, 2).map((option) => ({
          label: t('txt_new_type_here', { type: option.label }),
          icon: <CreateTypeIcon type={option.type} />,
          group: 'item',
          onSelect: () => props.onStartCreate(option.type, folder.id),
        })),
        { label: t('txt_create_subfolder'), icon: <FolderPlus size={15} />, group: 'folder', onSelect: () => props.onOpenCreateFolder(folder) },
        { label: t('txt_rename'), icon: <Pencil size={15} />, group: 'folder', onSelect: () => props.onOpenRenameFolder(folder) },
        { label: t('txt_delete_folder'), icon: <Trash2 size={15} />, danger: true, group: 'delete', onSelect: () => props.onOpenDeleteFolder(folder) },
      ],
    });
  }

  // Drop targets: folder rows, plus "No folder" (items) and the Folders heading (folders to the root).
  function dropTarget(row: NavRow): { folder: Folder | null } | null {
    if (row.kind === 'folder') return { folder: row.folder };
    if (row.key === 'no-folder' || row.key === 'h:folders') return { folder: null };
    return null;
  }

  function canDrop(drag: ExplorerDrag | null, target: Folder | null): boolean {
    if (!drag || props.busy) return false;
    if (drag.kind === 'items') return true;
    const source = folderPath(drag.folder);
    if (!target) return source.includes('/');
    const targetPath = folderPath(target);
    return target.id !== drag.folder.id && !targetPath.startsWith(`${source}/`) && source.slice(0, source.lastIndexOf('/')) !== targetPath;
  }

  function handleDragOver(row: NavRow, event: DragEvent): void {
    const target = dropTarget(row);
    if (!target || !canDrop(explorerDrag.current, target.folder)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    if (dropKey !== row.key) setDropKey(row.key);
  }

  function handleDrop(row: NavRow, event: DragEvent): void {
    const drag = explorerDrag.current;
    const target = dropTarget(row);
    explorerDrag.current = null;
    setDropKey('');
    if (!drag || !target || !canDrop(drag, target.folder)) return;
    event.preventDefault();
    if (drag.kind === 'items') props.onMoveItems(drag.ids, target.folder?.id ?? null);
    else props.onMoveFolder(drag.folder, target.folder);
  }

  useEffect(() => {
    const clear = () => setDropKey('');
    document.addEventListener('dragend', clear);
    return () => document.removeEventListener('dragend', clear);
  }, []);

  // Keyboard navigation (WAI-ARIA tree pattern) across the focusable rows.
  function handleKeyDown(event: KeyboardEvent): void {
    const index = focusable.findIndex((row) => row.key === (focusKey || activeKey));
    const row = index >= 0 ? focusable[index] : null;
    const moveTo = (next: number) => {
      const target = focusable[Math.max(0, Math.min(focusable.length - 1, next))];
      if (!target) return;
      setFocusKey(target.key);
      document.getElementById(`nav-row-${target.key}`)?.scrollIntoView({ block: 'nearest' });
    };
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        moveTo(index + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveTo(index < 0 ? 0 : index - 1);
        break;
      case 'Home':
        event.preventDefault();
        moveTo(0);
        break;
      case 'End':
        event.preventDefault();
        moveTo(focusable.length - 1);
        break;
      case 'ArrowRight':
        if (row?.kind !== 'folder' || !row.hasChildren) break;
        event.preventDefault();
        if (!row.expanded) toggleFolder(row.folder.id, true);
        else moveTo(index + 1);
        break;
      case 'ArrowLeft':
        if (row?.kind !== 'folder') break;
        event.preventDefault();
        if (row.hasChildren && row.expanded) toggleFolder(row.folder.id, false);
        else if (row.parentKey) moveTo(focusable.findIndex((item) => item.key === row.parentKey));
        break;
      case 'Enter':
      case ' ':
        if (!row) break;
        event.preventDefault();
        activate(row);
        break;
      case 'F2':
        if (row?.kind !== 'folder') break;
        event.preventDefault();
        props.onOpenRenameFolder(row.folder);
        break;
      case 'Delete':
        if (row?.kind !== 'folder') break;
        event.preventDefault();
        props.onOpenDeleteFolder(row.folder);
        break;
      case 'ContextMenu': {
        if (row?.kind !== 'folder') break;
        event.preventDefault();
        const rect = document.getElementById(`nav-row-${row.key}`)?.getBoundingClientRect();
        openFolderMenu(row.folder, rect ? rect.left + 24 : 100, rect ? rect.bottom : 100);
        break;
      }
      default:
        break;
    }
  }

  const visibleFocus = focusKey || activeKey;

  return (
    <nav className="nav-tree" aria-label={t('txt_vault')}>
      <div
        className="nav-tree-body"
        role="tree"
        aria-label={t('txt_folders')}
        tabIndex={0}
        aria-activedescendant={visibleFocus ? `nav-row-${visibleFocus}` : undefined}
        onKeyDown={(event) => handleKeyDown(event as unknown as KeyboardEvent)}
      >
        {rows.map((row) => {
          if (row.kind === 'heading') {
            return (
              <div
                key={row.key}
                className={`nav-tree-heading ${row.label ? '' : 'separator'} ${dropKey === row.key ? 'drop-target' : ''}`}
                role="presentation"
                onDragOver={(event) => handleDragOver(row, event as unknown as DragEvent)}
                onDrop={(event) => handleDrop(row, event as unknown as DragEvent)}
              >
                <span>{row.label}</span>
                {row.action && (
                  <button
                    type="button"
                    tabIndex={-1}
                    className="explorer-icon-btn"
                    aria-label={t('txt_create_folder')}
                    title={t('txt_create_folder')}
                    onClick={() => props.onOpenCreateFolder()}
                  >
                    <FolderPlus size={14} />
                  </button>
                )}
              </div>
            );
          }
          const isFolder = row.kind === 'folder';
          return (
            <div
              key={row.key}
              id={`nav-row-${row.key}`}
              role="treeitem"
              aria-level={isFolder ? row.depth + 1 : 1}
              aria-expanded={isFolder && row.hasChildren ? row.expanded : undefined}
              aria-selected={row.key === activeKey}
              className={[
                'nav-row',
                isFolder ? 'is-folder' : '',
                row.key === activeKey ? 'active' : '',
                row.key === visibleFocus ? 'focused' : '',
                dropKey === row.key ? 'drop-target' : '',
              ].join(' ')}
              style={isFolder ? { '--depth': row.depth } : undefined}
              draggable={isFolder}
              onClick={() => activate(row)}
              onContextMenu={(event) => {
                if (!isFolder) return;
                event.preventDefault();
                openFolderMenu(row.folder, event.clientX, event.clientY);
              }}
              onDragStart={(event) => {
                if (!isFolder || props.busy) return;
                explorerDrag.current = { kind: 'folder', folder: row.folder };
                event.dataTransfer?.setData(DRAG_TYPE, row.key);
                if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(event) => handleDragOver(row, event as unknown as DragEvent)}
              onDrop={(event) => handleDrop(row, event as unknown as DragEvent)}
            >
              {isFolder && (
                row.hasChildren ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    className="explorer-twisty"
                    aria-label={row.expanded ? t('txt_collapse') : t('txt_expand')}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleFolder(row.folder.id);
                    }}
                  >
                    <ChevronRight size={14} className={row.expanded ? 'open' : ''} />
                  </button>
                ) : <span className="explorer-twisty-spacer" />
              )}
              <span className="nav-row-icon">
                {isFolder ? (row.key === activeKey ? <FolderOpen size={15} /> : <FolderIcon size={15} />) : row.icon}
              </span>
              <span className="nav-row-label" title={isFolder ? folderPath(row.folder) : row.label}>{row.label}</span>
              {row.count !== undefined && row.count > 0 && <span className="nav-row-count">{row.count}</span>}
              {isFolder && (
                <button
                  type="button"
                  tabIndex={-1}
                  className="explorer-row-more"
                  aria-label={t('txt_more_actions')}
                  title={t('txt_more_actions')}
                  onClick={(event) => {
                    event.stopPropagation();
                    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
                    openFolderMenu(row.folder, rect.left, rect.bottom + 4);
                  }}
                >
                  <MoreHorizontal size={15} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <Link href="/security/password-health" className="nav-row nav-tree-link">
        <span className="nav-row-icon"><ShieldCheck size={15} /></span>
        <span className="nav-row-label">{t('txt_password_health')}</span>
      </Link>
      {menu && <PopoverMenu {...menu} onClose={() => setMenu(null)} />}
    </nav>
  );
}
