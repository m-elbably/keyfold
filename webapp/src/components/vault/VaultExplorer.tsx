import type { ComponentChildren, RefObject } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Link } from 'wouter';
import {
  Archive,
  ArrowLeft,
  ArrowUpDown,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Clipboard,
  Copy,
  Folder as FolderIcon,
  FolderInput,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-preact';
import LoadingState from '@/components/LoadingState';
import type { Cipher, Folder } from '@/lib/types';
import { t } from '@/lib/i18n';
import { buildVaultRows, type VaultTreeRow } from '@/lib/folder-tree';
import {
  cipherTypeKey,
  copyToClipboard,
  CreateTypeIcon,
  getCreateTypeOptions,
  getDuplicateDetectionOptions,
  getVaultSortOptions,
  VaultListIcon,
  type DuplicateDetectionMode,
  type SidebarFilter,
  type VaultSortMode,
} from '@/components/vault/vault-page-helpers';

type Row = VaultTreeRow<Cipher>;

interface VaultExplorerProps {
  busy: boolean;
  loading: boolean;
  error: string;
  folders: Folder[];
  filteredCiphers: Cipher[];
  searchInput: string;
  sortMode: VaultSortMode;
  duplicateMode: DuplicateDetectionMode;
  duplicateGroupIndexById: Map<string, number>;
  sidebarFilter: SidebarFilter;
  selectedCipherId: string;
  selectedMap: Record<string, boolean>;
  selectedCount: number;
  isMobileLayout: boolean;
  mobileFabVisible: boolean;
  searchInputRef: RefObject<HTMLInputElement>;
  onSearchInput: (value: string) => void;
  onClearSearch: () => void;
  onSearchCompositionStart: () => void;
  onSearchCompositionEnd: (value: string) => void;
  onSelectSortMode: (value: VaultSortMode) => void;
  onDuplicateModeChange: (value: DuplicateDetectionMode) => void;
  onChangeFilter: (filter: SidebarFilter) => void;
  onSyncVault: () => void;
  onSetSelection: (map: Record<string, boolean>) => void;
  onSelectCipher: (cipherId: string) => void;
  onEditCipher: (cipherId: string) => void;
  onStartCreate: (type: number, folderId?: string | null) => void;
  onOpenCreateFolder: (parent?: Folder) => void;
  onOpenRenameFolder: (folder: Folder) => void;
  onOpenDeleteFolder: (folder: Folder) => void;
  onMoveFolder: (folder: Folder, targetParent: Folder | null) => void;
  onMoveItems: (ids: string[], folderId: string | null) => void;
  onArchiveCipher: (cipher: Cipher) => void;
  onDeleteCipher: (cipher: Cipher) => void;
  onOpenMoveSelected: () => void;
  onOpenBulkArchive: () => void;
  onBulkUnarchive: () => void;
  onBulkRestore: () => void;
  onOpenBulkDelete: () => void;
  onSelectDuplicates: () => void;
  listSubtitle: (cipher: Cipher) => string;
}

interface MenuEntry {
  label: string;
  icon: ComponentChildren;
  danger?: boolean;
  checked?: boolean;
  onSelect: () => void;
}

const DRAG_TYPE = 'application/x-vault-explorer';
const COLLAPSED_STORAGE_KEY = 'nodewarden.explorer.collapsed.v1';

function folderPath(folder: Folder): string {
  return folder.decName || folder.name || folder.id;
}

function readCollapsed(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(COLLAPSED_STORAGE_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch {
    return new Set();
  }
}

// A small popover menu: fixed-positioned at a point, closed by outside click, Escape or a choice.
function PopoverMenu(props: { x: number; y: number; entries: MenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: props.x, top: props.y });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const { width, height } = node.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(props.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(props.y, window.innerHeight - height - 8)),
    });
    node.querySelector<HTMLButtonElement>('button')?.focus();
  }, [props.x, props.y]);
  useEffect(() => {
    const onPointerDown = (event: Event) => {
      if (ref.current && !ref.current.contains(event.target as Node)) props.onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        props.onClose();
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button') || []);
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', props.onClose);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', props.onClose);
    };
  }, [props.onClose]);
  return createPortal(
    <div ref={ref} className="explorer-menu" role="menu" style={{ left: `${pos.left}px`, top: `${pos.top}px` }}>
      {props.entries.map((entry) => (
        <button
          key={entry.label}
          type="button"
          role={entry.checked === undefined ? 'menuitem' : 'menuitemradio'}
          aria-checked={entry.checked}
          className={`explorer-menu-item ${entry.danger ? 'danger' : ''} ${entry.checked ? 'active' : ''}`}
          onClick={() => {
            props.onClose();
            entry.onSelect();
          }}
        >
          <span className="explorer-menu-icon">{entry.icon}</span>
          <span className="explorer-menu-label">{entry.label}</span>
          {entry.checked && <Check size={14} className="explorer-menu-check" />}
        </button>
      ))}
    </div>,
    document.body
  );
}

interface RowViewProps {
  row: Row;
  active: boolean;
  focused: boolean;
  checked: boolean;
  dropTarget: boolean;
  duplicateGroupIndex: number | null;
  subtitle: string;
  onRowClick: (row: Row, event: MouseEvent) => void;
  onToggleFolder: (folderId: string) => void;
  onOpenMenu: (row: Row, x: number, y: number) => void;
  onDragStart: (row: Row, event: DragEvent) => void;
  onDragOver: (row: Row, event: DragEvent) => void;
  onDrop: (row: Row, event: DragEvent) => void;
}

function RowView(props: RowViewProps) {
  const { row } = props;
  const isFolder = row.kind === 'folder';
  const hue = props.duplicateGroupIndex === null ? null : (props.duplicateGroupIndex * 137.508) % 360;
  const name = isFolder ? row.label : row.item.decName || t('txt_no_name');
  return (
    <div
      id={`explorer-row-${row.key}`}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-expanded={isFolder ? row.expanded : undefined}
      aria-selected={props.active || props.checked}
      className={[
        'explorer-row',
        isFolder ? 'is-folder' : 'is-item',
        props.active ? 'active' : '',
        props.checked ? 'checked' : '',
        props.focused ? 'focused' : '',
        props.dropTarget ? 'drop-target' : '',
        hue === null ? '' : 'duplicate-group-item',
      ].join(' ')}
      style={{ '--depth': row.depth, ...(hue === null ? {} : { '--duplicate-group-hue': `${hue}deg` }) }}
      draggable
      onClick={(event) => props.onRowClick(row, event as unknown as MouseEvent)}
      onContextMenu={(event) => {
        event.preventDefault();
        props.onOpenMenu(row, event.clientX, event.clientY);
      }}
      onDragStart={(event) => props.onDragStart(row, event as unknown as DragEvent)}
      onDragOver={(event) => props.onDragOver(row, event as unknown as DragEvent)}
      onDrop={(event) => props.onDrop(row, event as unknown as DragEvent)}
    >
      {isFolder ? (
        <button
          type="button"
          tabIndex={-1}
          className="explorer-twisty"
          aria-label={row.expanded ? t('txt_collapse') : t('txt_expand')}
          onClick={(event) => {
            event.stopPropagation();
            props.onToggleFolder(row.folder.id);
          }}
        >
          <ChevronRight size={14} className={row.expanded ? 'open' : ''} />
        </button>
      ) : (
        <span className="explorer-twisty-spacer" />
      )}
      <span className={`explorer-icon ${!isFolder && Number(row.item.type || 1) === 3 ? 'card-list-icon-wrap' : ''}`}>
        {isFolder ? (row.expanded ? <FolderOpen size={15} /> : <FolderIcon size={15} />) : <VaultListIcon cipher={row.item} />}
      </span>
      <span className="explorer-text">
        <span className="explorer-name" title={isFolder ? folderPath(row.folder) : name}>{name}</span>
        {!isFolder && !!props.subtitle && <span className="explorer-sub" title={props.subtitle}>{props.subtitle}</span>}
      </span>
      {!isFolder && row.item.favorite && <Star size={12} className="explorer-fav" aria-label={t('txt_favorite')} />}
      {isFolder && <span className="explorer-count">{row.count}</span>}
      <button
        type="button"
        tabIndex={-1}
        className="explorer-row-more"
        aria-label={t('txt_more_actions')}
        title={t('txt_more_actions')}
        onClick={(event) => {
          event.stopPropagation();
          const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
          props.onOpenMenu(row, rect.left, rect.bottom + 4);
        }}
      >
        <MoreHorizontal size={15} />
      </button>
    </div>
  );
}

export default function VaultExplorer(props: VaultExplorerProps) {
  const rowHeight = props.isMobileLayout ? 52 : 34;
  const overscan = 12;
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(readCollapsed);
  const [focusKey, setFocusKey] = useState('');
  const [anchorId, setAnchorId] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; entries: MenuEntry[] } | null>(null);
  const [dropKey, setDropKey] = useState('');
  const dragRef = useRef<{ kind: 'items'; ids: string[] } | { kind: 'folder'; folder: Folder } | null>(null);

  const flatMode = props.sidebarFilter.kind === 'archive' || props.sidebarFilter.kind === 'trash' || props.sidebarFilter.kind === 'duplicates';
  const filtering = !!props.searchInput.trim() || props.sidebarFilter.kind === 'favorite' || props.sidebarFilter.kind === 'type';

  const sortedFolders = useMemo(() => {
    const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
    return [...props.folders].sort((a, b) => collator.compare(folderPath(a), folderPath(b)) || a.id.localeCompare(b.id));
  }, [props.folders]);
  const folderByPath = useMemo(() => new Map(sortedFolders.map((folder) => [folderPath(folder), folder])), [sortedFolders]);

  const rows: Row[] = useMemo(() => {
    if (flatMode) {
      return props.filteredCiphers.map((item): Row => ({ kind: 'item', key: `item:${item.id}`, item, depth: 0, parentKey: null }));
    }
    return buildVaultRows(sortedFolders, props.filteredCiphers, collapsedIds, filtering);
  }, [flatMode, filtering, sortedFolders, props.filteredCiphers, collapsedIds]);
  const indexByKey = useMemo(() => new Map(rows.map((row, index) => [row.key, index])), [rows]);

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify([...collapsedIds]));
    } catch {
      // ignore storage write failures
    }
  }, [collapsedIds]);

  useEffect(() => {
    const node = bodyRef.current;
    if (!node) return;
    const update = () => setViewportHeight(node.clientHeight || 600);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Reveal the selected item: expand its folder ancestors once when the selection changes.
  useEffect(() => {
    const id = props.selectedCipherId;
    if (!id || flatMode) return;
    const cipher = props.filteredCiphers.find((item) => item.id === id);
    const folder = cipher?.folderId ? sortedFolders.find((item) => item.id === cipher.folderId) : null;
    if (!folder) return;
    const path = folderPath(folder);
    const ancestors = sortedFolders.filter((item) => path === folderPath(item) || path.startsWith(`${folderPath(item)}/`)).map((item) => item.id);
    setCollapsedIds((current) => (ancestors.some((ancestor) => current.has(ancestor))
      ? new Set([...current].filter((collapsed) => !ancestors.includes(collapsed)))
      : current));
    setFocusKey(`item:${id}`);
  }, [props.selectedCipherId]);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
    setScrollTop(0);
  }, [props.sidebarFilter, props.searchInput]);

  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(rows.length, Math.ceil((scrollTop + viewportHeight) / rowHeight) + overscan);

  function scrollRowIntoView(index: number): void {
    const node = bodyRef.current;
    if (!node) return;
    const top = index * rowHeight;
    if (top < node.scrollTop) node.scrollTop = top;
    else if (top + rowHeight > node.scrollTop + node.clientHeight) node.scrollTop = top + rowHeight - node.clientHeight;
  }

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

  function selectedIds(): string[] {
    return Object.keys(props.selectedMap).filter((id) => props.selectedMap[id]);
  }

  function handleRowClick(row: Row, event: MouseEvent): void {
    setFocusKey(row.key);
    if (row.kind === 'folder') {
      toggleFolder(row.folder.id);
      return;
    }
    const id = row.item.id;
    if (event.shiftKey && anchorId) {
      const from = indexByKey.get(`item:${anchorId}`);
      const to = indexByKey.get(row.key);
      if (from !== undefined && to !== undefined) {
        const map: Record<string, boolean> = { ...props.selectedMap };
        for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
          const candidate = rows[i];
          if (candidate.kind === 'item') map[candidate.item.id] = true;
        }
        props.onSetSelection(map);
        return;
      }
    }
    if (event.metaKey || event.ctrlKey || props.selectedCount > 0) {
      const map = { ...props.selectedMap };
      if (map[id]) delete map[id];
      else map[id] = true;
      // Ctrl-clicking with nothing checked yet starts from the open item.
      if (!props.selectedCount && props.selectedCipherId && props.selectedCipherId !== id) map[props.selectedCipherId] = true;
      props.onSetSelection(map);
      setAnchorId(id);
      return;
    }
    setAnchorId(id);
    props.onSelectCipher(id);
  }

  const createTypeOptions = getCreateTypeOptions();

  function openMenu(row: Row, x: number, y: number): void {
    setFocusKey(row.key);
    if (row.kind === 'folder') {
      const folder = row.folder;
      setMenu({
        x,
        y,
        entries: [
          ...createTypeOptions.slice(0, 2).map((option) => ({
            label: t('txt_new_type_here', { type: option.label }),
            icon: <CreateTypeIcon type={option.type} />,
            onSelect: () => props.onStartCreate(option.type, folder.id),
          })),
          { label: t('txt_create_subfolder'), icon: <FolderPlus size={15} />, onSelect: () => props.onOpenCreateFolder(folder) },
          { label: t('txt_rename'), icon: <Pencil size={15} />, onSelect: () => props.onOpenRenameFolder(folder) },
          { label: t('txt_delete_folder'), icon: <Trash2 size={15} />, danger: true, onSelect: () => props.onOpenDeleteFolder(folder) },
        ],
      });
      return;
    }
    const cipher = row.item;
    const isDeleted = !!cipher.deletedDate;
    const canCopySecrets = Number(cipher.reprompt || 0) !== 1;
    const entries: MenuEntry[] = [];
    if (!isDeleted) entries.push({ label: t('txt_edit'), icon: <Pencil size={15} />, onSelect: () => props.onEditCipher(cipher.id) });
    if (cipher.login?.decUsername) {
      entries.push({ label: t('txt_copy_username'), icon: <Clipboard size={15} />, onSelect: () => copyToClipboard(cipher.login?.decUsername || '') });
    }
    // Items behind master-password reprompt only reveal secrets in the unlocked detail view.
    if (canCopySecrets && cipher.login?.decPassword) {
      entries.push({ label: t('txt_copy_password'), icon: <Clipboard size={15} />, onSelect: () => copyToClipboard(cipher.login?.decPassword || '') });
    }
    if (!isDeleted && !cipher.archivedDate) {
      entries.push({ label: t('txt_move'), icon: <FolderInput size={15} />, onSelect: () => { props.onSetSelection({ [cipher.id]: true }); props.onOpenMoveSelected(); } });
      entries.push({ label: t('txt_archive'), icon: <Archive size={15} />, onSelect: () => props.onArchiveCipher(cipher) });
    }
    entries.push({
      label: isDeleted ? t('txt_delete_permanently') : t('txt_delete'),
      icon: <Trash2 size={15} />,
      danger: true,
      onSelect: () => props.onDeleteCipher(cipher),
    });
    setMenu({ x, y, entries });
  }

  // Drag and drop: items onto folders (or the root), folders into other folders (or the root).
  function canDrop(drag: typeof dragRef.current, target: Folder | null): boolean {
    if (!drag) return false;
    if (drag.kind === 'items') return true;
    const source = folderPath(drag.folder);
    if (!target) return source.includes('/');
    const targetPath = folderPath(target);
    return target.id !== drag.folder.id && !targetPath.startsWith(`${source}/`) && source.slice(0, source.lastIndexOf('/')) !== targetPath;
  }

  function dropTargetFolder(row: Row | null): Folder | null {
    if (!row) return null;
    if (row.kind === 'folder') return row.folder;
    const parentKey = row.parentKey;
    if (!parentKey) return null;
    const parent = rows[indexByKey.get(parentKey) ?? -1];
    return parent?.kind === 'folder' ? parent.folder : null;
  }

  function handleDragStart(row: Row, event: DragEvent): void {
    if (flatMode || props.busy) {
      event.preventDefault();
      return;
    }
    if (row.kind === 'folder') {
      dragRef.current = { kind: 'folder', folder: row.folder };
    } else {
      const ids = props.selectedMap[row.item.id] ? selectedIds() : [row.item.id];
      dragRef.current = { kind: 'items', ids };
    }
    event.dataTransfer?.setData(DRAG_TYPE, row.key);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  function handleDragOver(row: Row | null, event: DragEvent): void {
    const target = dropTargetFolder(row);
    if (!canDrop(dragRef.current, target)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const key = target ? `folder:${target.id}` : 'root';
    if (key !== dropKey) setDropKey(key);
  }

  function handleDrop(row: Row | null, event: DragEvent): void {
    const drag = dragRef.current;
    const target = dropTargetFolder(row);
    dragRef.current = null;
    setDropKey('');
    if (!drag || !canDrop(drag, target)) return;
    event.preventDefault();
    event.stopPropagation();
    if (drag.kind === 'items') {
      const ids = drag.ids.filter((id) => props.filteredCiphers.find((item) => item.id === id)?.folderId !== (target?.id ?? null));
      if (ids.length) props.onMoveItems(ids, target?.id ?? null);
    } else {
      props.onMoveFolder(drag.folder, target);
    }
  }

  useEffect(() => {
    const clear = () => {
      dragRef.current = null;
      setDropKey('');
    };
    document.addEventListener('dragend', clear);
    return () => document.removeEventListener('dragend', clear);
  }, []);

  // Keyboard navigation (WAI-ARIA tree pattern).
  function handleTreeKeyDown(event: KeyboardEvent): void {
    if (!rows.length) return;
    const current = indexByKey.get(focusKey) ?? -1;
    const row = current >= 0 ? rows[current] : null;
    const moveTo = (index: number) => {
      const next = Math.max(0, Math.min(rows.length - 1, index));
      setFocusKey(rows[next].key);
      scrollRowIntoView(next);
    };
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        moveTo(current + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveTo(current < 0 ? 0 : current - 1);
        break;
      case 'Home':
        event.preventDefault();
        moveTo(0);
        break;
      case 'End':
        event.preventDefault();
        moveTo(rows.length - 1);
        break;
      case 'ArrowRight':
        if (row?.kind !== 'folder') break;
        event.preventDefault();
        if (!row.expanded) toggleFolder(row.folder.id, true);
        else moveTo(current + 1);
        break;
      case 'ArrowLeft': {
        if (!row) break;
        event.preventDefault();
        if (row.kind === 'folder' && row.expanded && !filtering) toggleFolder(row.folder.id, false);
        else if (row.parentKey) moveTo(indexByKey.get(row.parentKey) ?? current);
        break;
      }
      case 'Enter':
      case ' ':
        if (!row) break;
        event.preventDefault();
        handleRowClick(row, event as unknown as MouseEvent);
        break;
      case 'F2':
        if (!row) break;
        event.preventDefault();
        if (row.kind === 'folder') props.onOpenRenameFolder(row.folder);
        else props.onEditCipher(row.item.id);
        break;
      case 'Delete':
        if (!row) break;
        event.preventDefault();
        if (row.kind === 'folder') props.onOpenDeleteFolder(row.folder);
        else props.onDeleteCipher(row.item);
        break;
      case 'ContextMenu': {
        if (!row) break;
        event.preventDefault();
        const node = document.getElementById(`explorer-row-${row.key}`);
        const rect = node?.getBoundingClientRect();
        openMenu(row, rect ? rect.left + 24 : 100, rect ? rect.bottom : 100);
        break;
      }
      default:
        break;
    }
  }

  const typeOptions = createTypeOptions.map((option) => ({ ...option, key: cipherTypeKey(option.type) }));
  const activeType = props.sidebarFilter.kind === 'type' ? typeOptions.find((option) => option.key === (props.sidebarFilter as { value: string }).value) : null;
  const flatTitle = props.sidebarFilter.kind === 'archive' ? t('txt_archive') : props.sidebarFilter.kind === 'trash' ? t('txt_trash') : t('txt_duplicates');

  function openAnchoredMenu(event: MouseEvent, entries: MenuEntry[]): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({ x: rect.left, y: rect.bottom + 4, entries });
  }

  const createButton = (
    <button
      type="button"
      className={`btn btn-primary small explorer-create ${props.isMobileLayout ? 'mobile-fab-trigger' : ''}`}
      aria-label={t('txt_add')}
      title={t('txt_add')}
      aria-haspopup="menu"
      onClick={(event) => openAnchoredMenu(event as unknown as MouseEvent, [
        ...createTypeOptions.map((option) => ({ label: option.label, icon: <CreateTypeIcon type={option.type} />, onSelect: () => props.onStartCreate(option.type) })),
        { label: t('txt_create_folder'), icon: <FolderPlus size={15} />, onSelect: () => props.onOpenCreateFolder() },
      ])}
    >
      <Plus size={15} className="btn-icon" />
      {!props.isMobileLayout && <span>{t('txt_new')}</span>}
    </button>
  );

  return (
    <aside className="explorer" aria-label={t('txt_vault')}>
      <div className="explorer-head">
        <div className="explorer-search">
          <Search size={14} className="explorer-search-icon" aria-hidden="true" />
          <input
            ref={props.searchInputRef}
            className="explorer-search-input"
            type="search"
            placeholder={t('txt_search_items_count', { count: props.filteredCiphers.length })}
            aria-label={t('txt_search')}
            value={props.searchInput}
            onInput={(e) => props.onSearchInput((e.currentTarget as HTMLInputElement).value)}
            onCompositionStart={props.onSearchCompositionStart}
            onCompositionEnd={(e) => props.onSearchCompositionEnd((e.currentTarget as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && props.searchInput) {
                e.preventDefault();
                props.onClearSearch();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                bodyRef.current?.focus();
                if (rows.length) setFocusKey(rows[0].key);
              }
            }}
          />
          {!!props.searchInput && (
            <button type="button" className="explorer-search-clear" aria-label={t('txt_clear_search')} title={t('txt_clear_search_esc')} onClick={props.onClearSearch}>
              <X size={13} />
            </button>
          )}
          {!props.searchInput && !props.isMobileLayout && <kbd className="explorer-kbd">/</kbd>}
        </div>
        {!props.isMobileLayout && createButton}
      </div>

      {flatMode ? (
        <div className="explorer-scope">
          <button type="button" className="explorer-chip" onClick={() => props.onChangeFilter({ kind: 'all' })}>
            <ArrowLeft size={13} /> {t('txt_all_items')}
          </button>
          <span className="explorer-scope-title">{flatTitle}</span>
          {props.sidebarFilter.kind === 'duplicates' && (
            <button
              type="button"
              className="explorer-icon-btn"
              aria-label={t('txt_duplicate_detection_mode')}
              title={t('txt_duplicate_detection_mode')}
              onClick={(event) => openAnchoredMenu(event as unknown as MouseEvent, getDuplicateDetectionOptions().map((option) => ({
                label: option.label,
                icon: <Copy size={15} />,
                checked: props.duplicateMode === option.value,
                onSelect: () => props.onDuplicateModeChange(option.value),
              })))}
            >
              <ChevronDown size={14} />
            </button>
          )}
        </div>
      ) : (
        <div className="explorer-scope" role="toolbar" aria-label={t('txt_filter')}>
          <button type="button" className={`explorer-chip ${props.sidebarFilter.kind === 'all' || props.sidebarFilter.kind === 'folder' ? 'active' : ''}`} onClick={() => props.onChangeFilter({ kind: 'all' })}>
            <LayoutGrid size={13} /> {t('txt_all')}
          </button>
          <button type="button" className={`explorer-chip ${props.sidebarFilter.kind === 'favorite' ? 'active' : ''}`} onClick={() => props.onChangeFilter({ kind: 'favorite' })}>
            <Star size={13} /> {t('txt_favorites')}
          </button>
          <button
            type="button"
            className={`explorer-chip ${activeType ? 'active' : ''}`}
            aria-haspopup="menu"
            onClick={(event) => openAnchoredMenu(event as unknown as MouseEvent, typeOptions.map((option) => ({
              label: option.label,
              icon: <CreateTypeIcon type={option.type} />,
              checked: activeType?.key === option.key,
              onSelect: () => props.onChangeFilter(activeType?.key === option.key ? { kind: 'all' } : { kind: 'type', value: option.key }),
            })))}
          >
            {activeType ? <CreateTypeIcon type={activeType.type} /> : null}
            {activeType?.label || t('txt_type')} <ChevronDown size={12} />
          </button>
          <span className="explorer-scope-spacer" />
          <button
            type="button"
            className="explorer-icon-btn"
            aria-label={t('txt_sort')}
            title={t('txt_sort')}
            onClick={(event) => openAnchoredMenu(event as unknown as MouseEvent, getVaultSortOptions().map((option) => ({
              label: option.label,
              icon: <ArrowUpDown size={15} />,
              checked: props.sortMode === option.value,
              onSelect: () => props.onSelectSortMode(option.value),
            })))}
          >
            <ArrowUpDown size={14} />
          </button>
          <button type="button" className="explorer-icon-btn" aria-label={t('txt_sync_vault')} title={t('txt_sync_vault')} disabled={props.busy || props.loading} onClick={props.onSyncVault}>
            <RefreshCw size={14} className={props.loading ? 'spin' : ''} />
          </button>
        </div>
      )}

      {props.selectedCount > 0 && (
        <div className="explorer-bulk" role="toolbar" aria-label={t('txt_selected_count', { count: props.selectedCount })}>
          <span className="explorer-bulk-count">{t('txt_selected_count', { count: props.selectedCount })}</span>
          <span className="explorer-scope-spacer" />
          {props.sidebarFilter.kind === 'trash' && (
            <button type="button" className="explorer-icon-btn" title={t('txt_restore')} aria-label={t('txt_restore')} disabled={props.busy} onClick={props.onBulkRestore}><RefreshCw size={14} /></button>
          )}
          {props.sidebarFilter.kind === 'archive' && (
            <button type="button" className="explorer-icon-btn" title={t('txt_unarchive')} aria-label={t('txt_unarchive')} disabled={props.busy} onClick={props.onBulkUnarchive}><RotateCcw size={14} /></button>
          )}
          {!flatMode && (
            <>
              <button type="button" className="explorer-icon-btn" title={t('txt_move')} aria-label={t('txt_move')} disabled={props.busy} onClick={props.onOpenMoveSelected}><FolderInput size={14} /></button>
              <button type="button" className="explorer-icon-btn" title={t('txt_archive_selected')} aria-label={t('txt_archive_selected')} disabled={props.busy} onClick={props.onOpenBulkArchive}><Archive size={14} /></button>
            </>
          )}
          <button type="button" className="explorer-icon-btn danger" title={props.sidebarFilter.kind === 'trash' ? t('txt_delete_permanently') : t('txt_delete_selected')} aria-label={t('txt_delete_selected')} disabled={props.busy} onClick={props.onOpenBulkDelete}><Trash2 size={14} /></button>
          <button type="button" className="explorer-icon-btn" title={t('txt_select_all')} aria-label={t('txt_select_all')} onClick={() => props.onSetSelection(Object.fromEntries(props.filteredCiphers.map((item) => [item.id, true])))}><CheckCheck size={14} /></button>
          <button type="button" className="explorer-icon-btn" title={t('txt_cancel')} aria-label={t('txt_cancel')} onClick={() => props.onSetSelection({})}><X size={14} /></button>
        </div>
      )}
      {props.sidebarFilter.kind === 'duplicates' && !props.selectedCount && props.filteredCiphers.length > 0 && (
        <div className="explorer-bulk">
          <span className="explorer-bulk-count">{t('txt_duplicates')}: {props.filteredCiphers.length}</span>
          <span className="explorer-scope-spacer" />
          <button type="button" className="btn btn-secondary small" onClick={props.onSelectDuplicates}>
            <Check size={14} className="btn-icon" /> {t('txt_select_duplicate_items')}
          </button>
        </div>
      )}

      <div
        ref={bodyRef}
        className={`explorer-body ${dropKey === 'root' ? 'drop-root' : ''}`}
        role="tree"
        aria-label={t('txt_folders')}
        aria-multiselectable="true"
        aria-activedescendant={focusKey && indexByKey.has(focusKey) ? `explorer-row-${focusKey}` : undefined}
        tabIndex={0}
        onKeyDown={(event) => handleTreeKeyDown(event as unknown as KeyboardEvent)}
        onFocus={() => {
          if (!focusKey && rows.length) setFocusKey(rows[0].key);
        }}
        onScroll={(event) => setScrollTop((event.currentTarget as HTMLDivElement).scrollTop)}
        onDragOver={(event) => handleDragOver(null, event as unknown as DragEvent)}
        onDragLeave={(event) => {
          if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node)) setDropKey('');
        }}
        onDrop={(event) => handleDrop(null, event as unknown as DragEvent)}
      >
        {props.loading && !rows.length && <LoadingState lines={9} compact />}
        {!props.loading && !!props.error && !rows.length && (
          <div className="explorer-empty">
            <strong>{props.error}</strong>
            <button type="button" className="btn btn-secondary small" disabled={props.busy} onClick={props.onSyncVault}>{t('txt_retry_sync')}</button>
          </div>
        )}
        {!props.loading && !props.error && !rows.length && (
          <div className="explorer-empty">
            <strong>{props.searchInput ? t('txt_no_matching_items') : t('txt_no_items')}</strong>
            {!props.searchInput && !flatMode && (
              <button type="button" className="btn btn-secondary small" onClick={() => props.onStartCreate(1)}>
                <Plus size={14} className="btn-icon" /> {t('txt_add_item')}
              </button>
            )}
          </div>
        )}
        {!!rows.length && (
          <div style={{ height: `${rows.length * rowHeight}px`, position: 'relative' }}>
            <div style={{ transform: `translateY(${start * rowHeight}px)` }}>
              {rows.slice(start, end).map((row) => (
                <RowView
                  key={row.key}
                  row={row}
                  active={row.kind === 'item' && row.item.id === props.selectedCipherId}
                  focused={row.key === focusKey}
                  checked={row.kind === 'item' && !!props.selectedMap[row.item.id]}
                  dropTarget={dropKey === row.key}
                  duplicateGroupIndex={props.sidebarFilter.kind === 'duplicates' && row.kind === 'item' ? props.duplicateGroupIndexById.get(row.item.id) ?? null : null}
                  subtitle={row.kind === 'item' ? props.listSubtitle(row.item) : ''}
                  onRowClick={handleRowClick}
                  onToggleFolder={(id) => toggleFolder(id)}
                  onOpenMenu={openMenu}
                  onDragStart={handleDragStart}
                  onDragOver={handleDragOver}
                  onDrop={handleDrop}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      <nav className="explorer-foot" aria-label={t('txt_more')}>
        <button type="button" className={`explorer-foot-btn ${props.sidebarFilter.kind === 'archive' ? 'active' : ''}`} onClick={() => props.onChangeFilter({ kind: 'archive' })}>
          <Archive size={14} /> <span>{t('txt_archive')}</span>
        </button>
        <button type="button" className={`explorer-foot-btn ${props.sidebarFilter.kind === 'trash' ? 'active' : ''}`} onClick={() => props.onChangeFilter({ kind: 'trash' })}>
          <Trash2 size={14} /> <span>{t('txt_trash')}</span>
        </button>
        <button type="button" className={`explorer-foot-btn ${props.sidebarFilter.kind === 'duplicates' ? 'active' : ''}`} onClick={() => props.onChangeFilter({ kind: 'duplicates' })}>
          <Copy size={14} /> <span>{t('txt_duplicates')}</span>
        </button>
        <Link href="/security/password-health" className="explorer-foot-btn">
          <ShieldCheck size={14} /> <span>{t('txt_health')}</span>
        </Link>
      </nav>

      {props.isMobileLayout && props.mobileFabVisible && !props.selectedCount && typeof document !== 'undefined'
        ? createPortal(<div className="mobile-fab-wrap">{createButton}</div>, document.body)
        : null}
      {menu && <PopoverMenu x={menu.x} y={menu.y} entries={menu.entries} onClose={() => setMenu(null)} />}
    </aside>
  );
}
