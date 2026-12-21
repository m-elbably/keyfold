import type { RefObject } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  Archive,
  Check,
  Clipboard,
  Clock3,
  ChevronRight,
  FolderInput,
  KeyRound,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Star,
  Trash2,
  User,
  X,
  Columns3,
} from 'lucide-preact';
import LoadingState from '@/components/LoadingState';
import type { Cipher, Folder } from '@/lib/types';
import { t } from '@/lib/i18n';
import { buildVaultList, type VaultListItem } from '@/lib/vault-list';
import {
  copyToClipboard,
  CreateTypeIcon,
  getCreateTypeOptions,
  getDuplicateDetectionOptions,
  getVaultSortOptions,
  VaultListIcon,
  type DuplicateDetectionMode,
  type SidebarFilter,
  cipherTypeKey,
  type VaultSortMode,
} from '@/components/vault/vault-page-helpers';
import {
  anchoredMenu,
  canQuickCopySecrets,
  CopyIconButton,
  currentTotpCode,
  DRAG_TYPE,
  explorerDrag,
  PopoverMenu,
  RowIcon,
  SelectionBar,
  type MenuEntry,
  type MenuState,
} from '@/components/vault/explorer-shared';

interface VaultItemListProps {
  busy: boolean;
  loading: boolean;
  error: string;
  title: string;
  folders: Folder[];
  // Full path of the folder being viewed, '' outside a folder.
  scopePath: string;
  typeFilter: string;
  onTypeFilterChange: (value: string) => void;
  onSelectFolder: (folderId: string) => void;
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
  searchInputRef: RefObject<HTMLInputElement>;
  onSearchInput: (value: string) => void;
  onClearSearch: () => void;
  onSearchCompositionStart: () => void;
  onSearchCompositionEnd: (value: string) => void;
  onSelectSortMode: (value: VaultSortMode) => void;
  onDuplicateModeChange: (value: DuplicateDetectionMode) => void;
  onSyncVault: () => void;
  onSetSelection: (map: Record<string, boolean>) => void;
  onSelectCipher: (cipherId: string, asEnvironments?: boolean) => void;
  onEditCipher: (cipherId: string) => void;
  onStartCreate: (type: number, folderId?: string | null) => void;
  onEditEnvironments: (cipherId: string) => void;
  onArchiveCipher: (cipher: Cipher) => void;
  onDeleteCipher: (cipher: Cipher) => void;
  onOpenMoveSelected: () => void;
  onOpenBulkArchive: () => void;
  onBulkUnarchive: () => void;
  onBulkRestore: () => void;
  onOpenBulkDelete: () => void;
  onSelectDuplicates: () => void;
  onCompareSelected: () => void;
  listSubtitle: (cipher: Cipher) => string;
}

const memberIds = (item: VaultListItem): string[] => (item.environments.length ? item.environments.map((env) => env.cipher.id) : [item.cipher.id]);

// The middle pane: the items of the scope picked in the sidebar, searchable and sortable.
// Environments of one secret take a single row.
export default function VaultItemList(props: VaultItemListProps) {
  const itemHeight = props.isMobileLayout ? 60 : 54;
  const headingHeight = 32;
  const overscan = 600;
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);
  const [focusId, setFocusId] = useState('');
  const [anchorId, setAnchorId] = useState('');
  const [menu, setMenu] = useState<MenuState | null>(null);

  const kind = props.sidebarFilter.kind;
  const scopedFolderId = props.sidebarFilter.kind === 'folder' ? props.sidebarFilter.folderId : undefined;
  const readOnlyScope = kind === 'archive' || kind === 'trash' || kind === 'duplicates';
  const list = useMemo(() => buildVaultList(props.filteredCiphers, props.folders, {
    // Search results stay in one flat list, best read top to bottom.
    grouping: props.searchInput ? 'none' : kind === 'all' ? 'favorites' : props.scopePath ? 'folders' : 'none',
    scopePath: props.scopePath,
    mergeEnvironments: !readOnlyScope,
    labels: { favorites: t('txt_favorites'), others: t('txt_everything_else') },
    itemHeight,
    headingHeight,
  }), [props.filteredCiphers, props.folders, props.scopePath, !props.searchInput, kind, readOnlyScope, itemHeight]);
  const { items } = list;
  // Every environment of a merged row leads to that row.
  const indexById = useMemo(() => new Map(items.flatMap((item, index) => memberIds(item).map((id) => [id, index] as const))), [items]);
  const topByIndex = useMemo(() => list.rows.flatMap((row) => (row.kind === 'item' ? [row.top] : [])), [list]);
  const focusIndex = indexById.get(focusId) ?? -1;
  const activeIndex = indexById.get(props.selectedCipherId) ?? -1;
  // The phone title bar holds the create button.
  const [topbarSlot, setTopbarSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setTopbarSlot(document.getElementById('topbar-create')), [props.isMobileLayout]);

  useEffect(() => {
    const node = bodyRef.current;
    if (!node) return;
    const update = () => setViewportHeight(node.clientHeight || 600);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
    setScrollTop(0);
  }, [props.sidebarFilter, props.searchInput, props.typeFilter]);

  useEffect(() => {
    if (props.selectedCipherId) setFocusId(props.selectedCipherId);
  }, [props.selectedCipherId]);

  const visibleRows = list.rows.filter((row) => row.top + itemHeight > scrollTop - overscan && row.top < scrollTop + viewportHeight + overscan);

  function scrollRowIntoView(index: number): void {
    const node = bodyRef.current;
    if (!node) return;
    const top = topByIndex[index];
    if (top < node.scrollTop) node.scrollTop = top;
    else if (top + itemHeight > node.scrollTop + node.clientHeight) node.scrollTop = top + itemHeight - node.clientHeight;
  }

  function selectedIds(): string[] {
    return Object.keys(props.selectedMap).filter((id) => props.selectedMap[id]);
  }

  const allSelected = () => Object.fromEntries(props.filteredCiphers.map((cipher) => [cipher.id, true]));

  function handleRowClick(item: VaultListItem, event: MouseEvent): void {
    const id = item.cipher.id;
    const ids = memberIds(item);
    setFocusId(id);
    if (event.shiftKey && anchorId) {
      const from = indexById.get(anchorId);
      const to = indexById.get(id);
      if (from !== undefined && to !== undefined) {
        const map: Record<string, boolean> = { ...props.selectedMap };
        for (let i = Math.min(from, to); i <= Math.max(from, to); i++) for (const member of memberIds(items[i])) map[member] = true;
        props.onSetSelection(map);
        return;
      }
    }
    // On desktop the row's icon is its checkbox. On phones it opens the item like the rest of the row.
    const onIcon = !props.isMobileLayout && !!(event.target as HTMLElement).closest('.list-row-icon');
    if (event.metaKey || event.ctrlKey || onIcon || props.selectedCount > 0) {
      const map = { ...props.selectedMap };
      const checked = ids.every((member) => map[member]);
      for (const member of ids) {
        if (checked) delete map[member];
        else map[member] = true;
      }
      // Ctrl-clicking with nothing checked yet starts from the open item.
      if (!onIcon && !props.selectedCount && props.selectedCipherId && !ids.includes(props.selectedCipherId)) map[props.selectedCipherId] = true;
      props.onSetSelection(map);
      setAnchorId(id);
      return;
    }
    setAnchorId(id);
    props.onSelectCipher(id, ids.length > 1);
  }

  // Environments are archived and deleted together, through the bulk dialogs.
  function selectAnd(item: VaultListItem, action: () => void): void {
    props.onSetSelection(Object.fromEntries(memberIds(item).map((id) => [id, true])));
    action();
  }

  const createTypeOptions = getCreateTypeOptions();

  function openItemMenu(item: VaultListItem, x: number, y: number): void {
    const { cipher } = item;
    setFocusId(cipher.id);
    if (item.environments.length) {
      setMenu({
        x,
        y,
        entries: [
          { label: t('txt_edit'), icon: <Pencil size={15} />, group: 'edit', onSelect: () => props.onEditEnvironments(cipher.id) },
          { label: t('txt_archive'), icon: <Archive size={15} />, group: 'organize', onSelect: () => selectAnd(item, props.onOpenBulkArchive) },
          { label: t('txt_delete'), icon: <Trash2 size={15} />, danger: true, group: 'delete', onSelect: () => selectAnd(item, props.onOpenBulkDelete) },
        ],
      });
      return;
    }
    const isDeleted = !!cipher.deletedDate;
    const canCopySecrets = canQuickCopySecrets(cipher);
    const entries: MenuEntry[] = [];
    if (!isDeleted) entries.push({ label: t('txt_edit'), icon: <Pencil size={15} />, group: 'edit', onSelect: () => props.onEditCipher(cipher.id) });
    if (cipher.login?.decUsername) {
      entries.push({ label: t('txt_copy_username'), icon: <Clipboard size={15} />, group: 'copy', onSelect: () => copyToClipboard(cipher.login?.decUsername || '') });
    }
    // Items behind master-password reprompt only reveal secrets in the unlocked detail view.
    if (canCopySecrets && cipher.login?.decPassword) {
      entries.push({ label: t('txt_copy_password'), icon: <Clipboard size={15} />, group: 'copy', onSelect: () => copyToClipboard(cipher.login?.decPassword || '') });
    }
    if (canCopySecrets && cipher.login?.decTotp) {
      entries.push({ label: t('txt_copy_code'), icon: <Clock3 size={15} />, group: 'copy', onSelect: () => void currentTotpCode(cipher).then(copyToClipboard) });
    }
    if (!isDeleted && !cipher.archivedDate) {
      entries.push({ label: t('txt_move'), icon: <FolderInput size={15} />, group: 'organize', onSelect: () => selectAnd(item, props.onOpenMoveSelected) });
      entries.push({ label: t('txt_archive'), icon: <Archive size={15} />, group: 'organize', onSelect: () => props.onArchiveCipher(cipher) });
    }
    entries.push({
      label: isDeleted ? t('txt_delete_permanently') : t('txt_delete'),
      icon: <Trash2 size={15} />,
      danger: true,
      group: 'delete',
      onSelect: () => props.onDeleteCipher(cipher),
    });
    setMenu({ x, y, entries });
  }

  // Rows drag onto folders in the tree; a checked row drags the whole selection. Dropping
  // environments into one folder would merge them, so an unchecked merged row stays put.
  function handleDragStart(item: VaultListItem, event: DragEvent): void {
    const { id } = item.cipher;
    if (readOnlyScope || props.busy || (item.environments.length && !props.selectedMap[id])) {
      event.preventDefault();
      return;
    }
    explorerDrag.current = { kind: 'items', ids: props.selectedMap[id] ? selectedIds() : [id] };
    event.dataTransfer?.setData(DRAG_TYPE, id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  useEffect(() => {
    const clear = () => { explorerDrag.current = null; };
    document.addEventListener('dragend', clear);
    return () => document.removeEventListener('dragend', clear);
  }, []);

  // Arrow keys move through the list and open the item, like a mail client.
  function handleKeyDown(event: KeyboardEvent): void {
    if (!items.length) return;
    const current = focusIndex;
    const item = current >= 0 ? items[current] : null;
    const moveTo = (index: number) => {
      const target = Math.max(0, Math.min(items.length - 1, index));
      const next = items[target];
      setFocusId(next.cipher.id);
      setAnchorId(next.cipher.id);
      scrollRowIntoView(target);
      if (!props.selectedCount) props.onSelectCipher(next.cipher.id, next.environments.length > 1);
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
        moveTo(items.length - 1);
        break;
      case 'Enter':
      case ' ':
        if (!item) break;
        event.preventDefault();
        handleRowClick(item, event as unknown as MouseEvent);
        break;
      case 'F2':
        if (!item || item.cipher.deletedDate) break;
        event.preventDefault();
        if (item.environments.length) props.onEditEnvironments(item.cipher.id);
        else props.onEditCipher(item.cipher.id);
        break;
      case 'Delete':
        if (!item) break;
        event.preventDefault();
        if (item.environments.length) selectAnd(item, props.onOpenBulkDelete);
        else props.onDeleteCipher(item.cipher);
        break;
      case 'a':
        if (!(event.metaKey || event.ctrlKey)) break;
        event.preventDefault();
        props.onSetSelection(allSelected());
        break;
      case 'Escape':
        if (!props.selectedCount) break;
        event.preventDefault();
        props.onSetSelection({});
        break;
      case 'ContextMenu': {
        if (!item) break;
        event.preventDefault();
        const rect = document.getElementById(`list-row-${item.cipher.id}`)?.getBoundingClientRect();
        openItemMenu(item, rect ? rect.left + 24 : 100, rect ? rect.bottom : 100);
        break;
      }
      default:
        break;
    }
  }

  const createButton = (
    <button
      type="button"
      className={props.isMobileLayout ? 'topbar-btn topbar-create' : 'btn btn-primary small explorer-create'}
      aria-label={t('txt_add')}
      title={t('txt_add')}
      aria-haspopup="menu"
      // New items land in the folder being viewed.
      onClick={(event) => setMenu(anchoredMenu(event as unknown as MouseEvent, createTypeOptions.map((option) => ({ label: option.label, icon: <CreateTypeIcon type={option.type} />, onSelect: () => props.onStartCreate(option.type, scopedFolderId) }))))}
    >
      <Plus size={props.isMobileLayout ? 21 : 15} className="btn-icon" />
      {!props.isMobileLayout && <span>{t('txt_new')}</span>}
    </button>
  );

  // The folders above the one being viewed, each a step back up.
  const parents = props.scopePath.split('/').slice(0, -1).map((label, index, parts) => {
    const path = parts.slice(0, index + 1).join('/');
    return { label, folder: props.folders.find((folder) => (folder.decName || folder.name) === path) };
  });

  return (
    <section className="item-list" aria-label={props.title}>
      {parents.length > 0 && (
        <nav className="item-list-crumbs" aria-label={t('txt_folders')}>
          {parents.map(({ label, folder }) => (
            <span key={label}>
              {folder ? <button type="button" onClick={() => props.onSelectFolder(folder.id)}>{label}</button> : label}
              <ChevronRight size={12} aria-hidden="true" />
            </span>
          ))}
        </nav>
      )}
      {!props.isMobileLayout && (
        <div className="item-list-head">
          <h2 className="item-list-title" title={props.title}>{props.title}</h2>
          <span className="item-list-count">{props.filteredCiphers.length}</span>
          <span className="explorer-scope-spacer" />
          <button type="button" className="explorer-icon-btn" aria-label={t('txt_sync_vault')} title={t('txt_sync_vault')} disabled={props.busy || props.loading} onClick={props.onSyncVault}>
            <RefreshCw size={14} className={props.loading ? 'spin' : ''} />
          </button>
          {createButton}
        </div>
      )}

      <div className="item-list-search">
        <div className="explorer-search">
          <Search size={14} className="explorer-search-icon" aria-hidden="true" />
          <input
            ref={props.searchInputRef}
            className="explorer-search-input"
            type="search"
            placeholder={t('txt_search')}
            aria-label={t('txt_search')}
            value={props.searchInput}
            onInput={(e) => props.onSearchInput((e.currentTarget as HTMLInputElement).value)}
            onCompositionStart={props.onSearchCompositionStart}
            onCompositionEnd={(e) => props.onSearchCompositionEnd((e.currentTarget as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && props.searchInput) {
                e.preventDefault();
                props.onClearSearch();
              } else if (e.key === 'ArrowDown' && items.length) {
                e.preventDefault();
                bodyRef.current?.focus();
                setFocusId(items[0].cipher.id);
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
      </div>

      {!props.selectedCount && (
        <div className="item-list-filters">
          <label>
            <span>{t('txt_show')}</span>
            <select value={props.typeFilter} onInput={(event) => props.onTypeFilterChange(event.currentTarget.value)}>
              <option value="">{t('txt_all_types')}</option>
              {createTypeOptions.map((option) => <option key={option.type} value={cipherTypeKey(option.type)}>{option.label}</option>)}
            </select>
          </label>
          {kind === 'duplicates' ? (
            <label>
              <span>{t('txt_duplicate_detection_mode')}</span>
              <select value={props.duplicateMode} onInput={(event) => props.onDuplicateModeChange(event.currentTarget.value as DuplicateDetectionMode)}>
                {getDuplicateDetectionOptions().map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          ) : (
            <label>
              <span>{t('txt_sort')}</span>
              <select value={props.sortMode} onInput={(event) => props.onSelectSortMode(event.currentTarget.value as VaultSortMode)}>
                {getVaultSortOptions().map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          )}
        </div>
      )}

      {props.selectedCount > 0 && (
        <SelectionBar count={props.selectedCount} onSelectAll={() => props.onSetSelection(allSelected())} onClear={() => props.onSetSelection({})}>
          {kind === 'trash' && (
            <button type="button" className="explorer-icon-btn" title={t('txt_restore')} aria-label={t('txt_restore')} disabled={props.busy} onClick={props.onBulkRestore}><RefreshCw size={14} /></button>
          )}
          {kind === 'archive' && (
            <button type="button" className="explorer-icon-btn" title={t('txt_unarchive')} aria-label={t('txt_unarchive')} disabled={props.busy} onClick={props.onBulkUnarchive}><RotateCcw size={14} /></button>
          )}
          {!readOnlyScope && (
            <>
              <button type="button" className="explorer-icon-btn" title={t('txt_move')} aria-label={t('txt_move')} disabled={props.busy} onClick={props.onOpenMoveSelected}><FolderInput size={14} /></button>
              <button type="button" className="explorer-icon-btn" title={t('txt_archive_selected')} aria-label={t('txt_archive_selected')} disabled={props.busy} onClick={props.onOpenBulkArchive}><Archive size={14} /></button>
            </>
          )}
          {props.selectedCount >= 2 && props.selectedCount <= 6 && (
            <button type="button" className="explorer-icon-btn" title={t('txt_compare_items')} aria-label={t('txt_compare_items')} onClick={props.onCompareSelected}><Columns3 size={14} /></button>
          )}
          <button type="button" className="explorer-icon-btn danger" title={kind === 'trash' ? t('txt_delete_permanently') : t('txt_delete_selected')} aria-label={t('txt_delete_selected')} disabled={props.busy} onClick={props.onOpenBulkDelete}><Trash2 size={14} /></button>
        </SelectionBar>
      )}
      {kind === 'duplicates' && !props.selectedCount && items.length > 0 && (
        <div className="item-list-filters">
          <span className="explorer-scope-spacer" />
          <button type="button" className="btn btn-secondary small" onClick={props.onSelectDuplicates}>
            <Check size={14} className="btn-icon" /> {t('txt_select_duplicate_items')}
          </button>
        </div>
      )}

      <div
        ref={bodyRef}
        className="item-list-body"
        role="listbox"
        aria-label={props.title}
        aria-multiselectable="true"
        aria-activedescendant={focusIndex >= 0 ? `list-row-${items[focusIndex].cipher.id}` : undefined}
        tabIndex={0}
        onKeyDown={(event) => handleKeyDown(event as unknown as KeyboardEvent)}
        onFocus={() => {
          if (!focusId && items.length) setFocusId(items[0].cipher.id);
        }}
        onScroll={(event) => setScrollTop((event.currentTarget as HTMLDivElement).scrollTop)}
      >
        {props.loading && !items.length && <LoadingState lines={9} compact />}
        {!props.loading && !!props.error && !items.length && (
          <div className="explorer-empty">
            <strong>{props.error}</strong>
            <button type="button" className="btn btn-secondary small" disabled={props.busy} onClick={props.onSyncVault}>{t('txt_retry_sync')}</button>
          </div>
        )}
        {!props.loading && !props.error && !items.length && (
          <div className="explorer-empty">
            <strong>{props.searchInput ? t('txt_no_matching_items') : t('txt_no_items')}</strong>
            {!props.searchInput && !readOnlyScope && (
              <button type="button" className="btn btn-secondary small" onClick={() => props.onStartCreate(1, scopedFolderId)}>
                <Plus size={14} className="btn-icon" /> {t('txt_add_item')}
              </button>
            )}
          </div>
        )}
        {!!items.length && (
          <div style={{ height: `${list.height}px`, position: 'relative' }}>
            {visibleRows.map((row) => {
              if (row.kind === 'heading') {
                return <div key={row.key} role="presentation" className="list-heading" style={{ top: `${row.top}px`, height: `${headingHeight}px` }}>{row.label}</div>;
              }
              const item = row.cipher;
              const merged = row.environments.length > 0;
              const groupIndex = kind === 'duplicates' ? props.duplicateGroupIndexById.get(item.id) ?? null : null;
              const hue = groupIndex === null ? null : (groupIndex * 137.508) % 360;
              const subtitle = merged ? row.environments.map((env) => env.label).join(', ') : props.listSubtitle(item);
              const name = item.decName || t('txt_no_name');
              const checked = memberIds(row).every((id) => props.selectedMap[id]);
              return (
                <div
                  key={row.key}
                  id={`list-row-${item.id}`}
                  role="option"
                  aria-selected={row.index === activeIndex || checked}
                  className={[
                    'list-row',
                    row.index === activeIndex ? 'active' : '',
                    checked ? 'checked' : '',
                    row.index === focusIndex ? 'focused' : '',
                    hue === null ? '' : 'duplicate-group-item',
                  ].join(' ')}
                  style={{ top: `${row.top}px`, height: `${itemHeight}px`, ...(hue === null ? {} : { '--duplicate-group-hue': `${hue}deg` }) }}
                  draggable={!readOnlyScope}
                  onClick={(event) => handleRowClick(row, event as unknown as MouseEvent)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    openItemMenu(row, event.clientX, event.clientY);
                  }}
                  onDragStart={(event) => handleDragStart(row, event as unknown as DragEvent)}
                >
                  <RowIcon className={Number(item.type || 1) === 3 ? 'card-list-icon-wrap' : ''}>
                    <VaultListIcon cipher={item} />
                  </RowIcon>
                  <span className="list-row-text">
                    <span className="list-row-name" title={name}>{name}</span>
                    {!!subtitle && <span className="list-row-sub" title={subtitle}>{subtitle}</span>}
                  </span>
                  {merged && <Layers size={14} className="list-row-envs" aria-label={t('txt_environments')} />}
                  {item.favorite && kind !== 'all' && kind !== 'favorite' && <Star size={12} className="explorer-fav" aria-label={t('txt_favorite')} />}
                  {!props.isMobileLayout && !merged && (
                    <span className="list-row-quick">
                      {!!item.login?.decUsername && (
                        <CopyIconButton tabIndex={-1} label={t('txt_copy_username')} icon={<User size={14} />} getValue={() => item.login?.decUsername || ''} />
                      )}
                      {canQuickCopySecrets(item) && !!item.login?.decPassword && (
                        <CopyIconButton tabIndex={-1} label={t('txt_copy_password')} icon={<KeyRound size={14} />} getValue={() => item.login?.decPassword || ''} />
                      )}
                      {canQuickCopySecrets(item) && !!item.login?.decTotp && (
                        <CopyIconButton tabIndex={-1} label={t('txt_copy_code')} icon={<Clock3 size={14} />} getValue={() => currentTotpCode(item)} />
                      )}
                    </span>
                  )}
                  <button
                    type="button"
                    tabIndex={-1}
                    className="explorer-row-more"
                    aria-label={t('txt_more_actions')}
                    title={t('txt_more_actions')}
                    onClick={(event) => {
                      event.stopPropagation();
                      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
                      openItemMenu(row, rect.left, rect.bottom + 4);
                    }}
                  >
                    <MoreHorizontal size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {props.isMobileLayout && topbarSlot ? createPortal(createButton, topbarSlot) : null}
      {menu && <PopoverMenu {...menu} onClose={() => setMenu(null)} />}
    </section>
  );
}
