import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ChevronRight, CornerLeftUp, Folder as FolderIcon, FolderPlus, FolderX, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-preact';
import type { Folder } from '@/lib/types';
import { t } from '@/lib/i18n';
import { buildFolderTree, flattenFolderTree } from '@/lib/folder-tree';
import { CreateTypeIcon, getCreateTypeOptions, type SidebarFilter } from '@/components/vault/vault-page-helpers';
import { DRAG_TYPE, explorerDrag, folderPath, PopoverMenu, type ExplorerDrag, type MenuState } from '@/components/vault/explorer-shared';

export interface VaultNavCounts {
  noFolder: number;
  // Items in the folder and everything beneath it.
  byFolder: Map<string, number>;
}

interface VaultFolderTreeProps {
  busy: boolean;
  folders: Folder[];
  // null while another page than the vault is open: nothing is selected then.
  activeFilter: SidebarFilter | null;
  counts: VaultNavCounts;
  onChangeFilter: (filter: SidebarFilter) => void;
  onStartCreate: (type: number, folderId: string) => void;
  onOpenCreateFolder: (parent?: Folder) => void;
  onRenameFolder: (folder: Folder, path: string) => void;
  onOpenDeleteFolder: (folder: Folder) => void;
  onMoveFolder: (folder: Folder, targetParent: Folder | null) => void;
  onMoveItems: (ids: string[], folderId: string | null) => void;
}

type FolderRow = { key: string; folder: Folder; label: string; depth: number; hasChildren: boolean; expanded: boolean; count: number; parentKey: string | null };

const NO_FOLDER_KEY = 'no-folder';
const HEADING_KEY = 'h:folders';
const COLLAPSED_STORAGE_KEY = 'keyfold.explorer.collapsed.v1';

function readCollapsed(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(COLLAPSED_STORAGE_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch {
    return new Set();
  }
}

// The folder tree of the sidebar. Selecting a folder scopes the item list to it and
// everything beneath it; items and folders are dropped onto folders to move them.
export default function VaultFolderTree(props: VaultFolderTreeProps) {
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(readCollapsed);
  const [focusKey, setFocusKey] = useState('');
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [dropKey, setDropKey] = useState('');
  const [renamingId, setRenamingId] = useState('');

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

  // ponytail: rendered without virtualization; folder trees stay in the hundreds. Virtualize if that changes.
  const rows: FolderRow[] = useMemo(() => {
    // Rows arrive in pre-order, so the last row seen one level up is the parent.
    const lastKeyAtDepth: string[] = [];
    return flattenFolderTree(buildFolderTree(sortedFolders), collapsedIds).map((row) => {
      const key = `folder:${row.folder.id}`;
      lastKeyAtDepth[row.depth] = key;
      return {
        key,
        folder: row.folder,
        label: row.label,
        depth: row.depth,
        hasChildren: row.children.length > 0,
        expanded: !collapsedIds.has(row.folder.id),
        count: props.counts.byFolder.get(row.folder.id) || 0,
        parentKey: row.depth > 0 ? lastKeyAtDepth[row.depth - 1] : null,
      };
    });
  }, [sortedFolders, collapsedIds, props.counts]);

  const rowKeys = [...rows.map((row) => row.key), NO_FOLDER_KEY];
  const activeKey = props.activeFilter?.kind !== 'folder'
    ? ''
    : props.activeFilter.folderId === null ? NO_FOLDER_KEY : `folder:${props.activeFilter.folderId}`;

  // Opening a nested folder from elsewhere (palette, breadcrumb) unfolds the way to it.
  useEffect(() => {
    if (props.activeFilter?.kind !== 'folder' || !props.activeFilter.folderId) return;
    const active = props.folders.find((folder) => folder.id === (props.activeFilter as { folderId: string }).folderId);
    if (!active) return;
    for (const folder of props.folders) if (folderPath(active).startsWith(`${folderPath(folder)}/`)) toggleFolder(folder.id, true);
  }, [activeKey]);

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

  function activate(key: string): void {
    const row = rows.find((item) => item.key === key);
    setFocusKey(key);
    props.onChangeFilter({ kind: 'folder', folderId: row ? row.folder.id : null });
  }

  // The tree shows the last part of the path; what is typed replaces only that part.
  function finishRename(row: FolderRow, value: string): void {
    setRenamingId('');
    const name = value.trim().replace(/^\/+|\/+$/g, '');
    if (!name || name === row.label) return;
    const path = folderPath(row.folder);
    props.onRenameFolder(row.folder, `${path.slice(0, path.length - row.label.length)}${name}`);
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
        { label: t('txt_rename'), icon: <Pencil size={15} />, group: 'folder', onSelect: () => setRenamingId(folder.id) },
        ...(folderPath(folder).includes('/')
          ? [{ label: t('txt_move_to_top_level'), icon: <CornerLeftUp size={15} />, group: 'folder', onSelect: () => props.onMoveFolder(folder, null) }]
          : []),
        { label: t('txt_delete_folder'), icon: <Trash2 size={15} />, danger: true, group: 'delete', onSelect: () => props.onOpenDeleteFolder(folder) },
      ],
    });
  }

  // Drop targets: folder rows, plus "No folder" (items) and the Folders heading (folders to the root).
  function dropTarget(key: string): { folder: Folder | null } | null {
    if (key === NO_FOLDER_KEY || key === HEADING_KEY) return { folder: null };
    const row = rows.find((item) => item.key === key);
    return row ? { folder: row.folder } : null;
  }

  function canDrop(key: string, drag: ExplorerDrag | null, target: Folder | null): boolean {
    if (!drag || props.busy) return false;
    if (drag.kind === 'items') return key !== HEADING_KEY;
    if (key === NO_FOLDER_KEY) return false;
    const source = folderPath(drag.folder);
    if (!target) return source.includes('/');
    const targetPath = folderPath(target);
    return target.id !== drag.folder.id && !targetPath.startsWith(`${source}/`) && source.slice(0, source.lastIndexOf('/')) !== targetPath;
  }

  function handleDragOver(key: string, event: DragEvent): void {
    const target = dropTarget(key);
    if (!target || !canDrop(key, explorerDrag.current, target.folder)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    if (dropKey !== key) setDropKey(key);
  }

  function handleDrop(key: string, event: DragEvent): void {
    const drag = explorerDrag.current;
    const target = dropTarget(key);
    explorerDrag.current = null;
    setDropKey('');
    if (!drag || !target || !canDrop(key, drag, target.folder)) return;
    event.preventDefault();
    if (drag.kind === 'items') props.onMoveItems(drag.ids, target.folder?.id ?? null);
    else props.onMoveFolder(drag.folder, target.folder);
  }

  useEffect(() => {
    const clear = () => setDropKey('');
    document.addEventListener('dragend', clear);
    return () => document.removeEventListener('dragend', clear);
  }, []);

  // Keyboard navigation (WAI-ARIA tree pattern) across the folders.
  function handleKeyDown(event: KeyboardEvent): void {
    if (renamingId) return;
    const key = focusKey || activeKey;
    const index = rowKeys.indexOf(key);
    const row = rows[index];
    const moveTo = (next: number) => {
      const target = rowKeys[Math.max(0, Math.min(rowKeys.length - 1, next))];
      setFocusKey(target);
      document.getElementById(`nav-row-${target}`)?.scrollIntoView({ block: 'nearest' });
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
        moveTo(rowKeys.length - 1);
        break;
      case 'ArrowRight':
        if (!row?.hasChildren) break;
        event.preventDefault();
        if (!row.expanded) toggleFolder(row.folder.id, true);
        else moveTo(index + 1);
        break;
      case 'ArrowLeft':
        if (!row) break;
        event.preventDefault();
        if (row.hasChildren && row.expanded) toggleFolder(row.folder.id, false);
        else if (row.parentKey) moveTo(rowKeys.indexOf(row.parentKey));
        break;
      case 'Enter':
      case ' ':
        if (index < 0) break;
        event.preventDefault();
        activate(key);
        break;
      case 'F2':
        if (!row) break;
        event.preventDefault();
        setRenamingId(row.folder.id);
        break;
      case 'Delete':
        if (!row) break;
        event.preventDefault();
        props.onOpenDeleteFolder(row.folder);
        break;
      case 'ContextMenu': {
        if (!row) break;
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

  const dropProps = (key: string) => ({
    onDragOver: (event: JSX.TargetedDragEvent<HTMLElement>) => handleDragOver(key, event),
    onDrop: (event: JSX.TargetedDragEvent<HTMLElement>) => handleDrop(key, event),
  });
  const rowClass = (key: string) => ['nav-row', 'is-folder', key === activeKey ? 'active' : '', key === visibleFocus ? 'focused' : '', dropKey === key ? 'drop-target' : ''].join(' ');

  return (
    <div className="nav-tree">
      <div className={`nav-tree-heading ${dropKey === HEADING_KEY ? 'drop-target' : ''}`} {...dropProps(HEADING_KEY)}>
        <span>{t('txt_folders')}</span>
        <button type="button" className="explorer-icon-btn" aria-label={t('txt_create_folder')} title={t('txt_create_folder')} onClick={() => props.onOpenCreateFolder()}>
          <Plus size={14} />
        </button>
      </div>
      <div
        className="nav-tree-body"
        role="tree"
        aria-label={t('txt_folders')}
        tabIndex={0}
        aria-activedescendant={visibleFocus ? `nav-row-${visibleFocus}` : undefined}
        onKeyDown={handleKeyDown}
      >
        {rows.map((row) => (
          <div
            key={row.key}
            id={`nav-row-${row.key}`}
            role="treeitem"
            aria-level={row.depth + 1}
            aria-expanded={row.hasChildren ? row.expanded : undefined}
            aria-selected={row.key === activeKey}
            className={rowClass(row.key)}
            style={{ '--depth': row.depth }}
            draggable={renamingId !== row.folder.id}
            onClick={() => activate(row.key)}
            onContextMenu={(event) => {
              event.preventDefault();
              openFolderMenu(row.folder, event.clientX, event.clientY);
            }}
            onDragStart={(event) => {
              if (props.busy) return;
              explorerDrag.current = { kind: 'folder', folder: row.folder };
              event.dataTransfer?.setData(DRAG_TYPE, row.key);
              if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
            }}
            {...dropProps(row.key)}
          >
            {row.hasChildren ? (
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
            ) : <span className="explorer-twisty-spacer" />}
            <span className="nav-row-icon"><FolderIcon size={15} /></span>
            {renamingId === row.folder.id ? (
              <RenameInput label={row.label} onDone={(value) => finishRename(row, value)} />
            ) : (
              <>
                <span className="nav-row-label" title={folderPath(row.folder)}>{row.label}</span>
                {row.count > 0 && <span className="nav-row-count">{row.count}</span>}
                <button
                  type="button"
                  tabIndex={-1}
                  className="explorer-row-more"
                  aria-label={t('txt_more_actions')}
                  title={t('txt_more_actions')}
                  onClick={(event) => {
                    event.stopPropagation();
                    const rect = event.currentTarget.getBoundingClientRect();
                    openFolderMenu(row.folder, rect.left, rect.bottom + 4);
                  }}
                >
                  <MoreHorizontal size={15} />
                </button>
              </>
            )}
          </div>
        ))}
        <div
          id={`nav-row-${NO_FOLDER_KEY}`}
          role="treeitem"
          aria-level={1}
          aria-selected={activeKey === NO_FOLDER_KEY}
          className={rowClass(NO_FOLDER_KEY)}
          onClick={() => activate(NO_FOLDER_KEY)}
          {...dropProps(NO_FOLDER_KEY)}
        >
          <span className="explorer-twisty-spacer" />
          <span className="nav-row-icon"><FolderX size={15} /></span>
          <span className="nav-row-label">{t('txt_no_folder')}</span>
          {props.counts.noFolder > 0 && <span className="nav-row-count">{props.counts.noFolder}</span>}
        </div>
      </div>
      {menu && <PopoverMenu {...menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

// Enter or leaving the field saves, Escape keeps the old name.
function RenameInput(props: { label: string; onDone: (value: string) => void }) {
  const ref = useRef<HTMLInputElement | null>(null);
  const done = useRef(false);
  const finish = (value: string) => {
    if (done.current) return;
    done.current = true;
    props.onDone(value);
  };
  useEffect(() => ref.current?.select(), []);
  return (
    <input
      ref={ref}
      className="nav-rename"
      defaultValue={props.label}
      aria-label={t('txt_folder_name')}
      onClick={(event) => event.stopPropagation()}
      onBlur={(event) => finish(event.currentTarget.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter' && !event.isComposing) finish(event.currentTarget.value);
        if (event.key === 'Escape') finish(props.label);
      }}
    />
  );
}
