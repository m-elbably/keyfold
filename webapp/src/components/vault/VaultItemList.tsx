import type { RefObject } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  Archive,
  ArrowUpDown,
  Check,
  CheckCheck,
  ChevronDown,
  Clipboard,
  Clock3,
  Copy,
  FolderInput,
  FolderPlus,
  FolderTree,
  KeyRound,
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
import {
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
import {
  anchoredMenu,
  canQuickCopySecrets,
  CopyIconButton,
  currentTotpCode,
  DRAG_TYPE,
  explorerDrag,
  PopoverMenu,
  type MenuEntry,
  type MenuState,
} from '@/components/vault/explorer-shared';

interface VaultItemListProps {
  busy: boolean;
  loading: boolean;
  error: string;
  title: string;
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
  onOpenNav: () => void;
  onSearchInput: (value: string) => void;
  onClearSearch: () => void;
  onSearchCompositionStart: () => void;
  onSearchCompositionEnd: (value: string) => void;
  onSelectSortMode: (value: VaultSortMode) => void;
  onDuplicateModeChange: (value: DuplicateDetectionMode) => void;
  onSyncVault: () => void;
  onSetSelection: (map: Record<string, boolean>) => void;
  onSelectCipher: (cipherId: string) => void;
  onEditCipher: (cipherId: string) => void;
  onStartCreate: (type: number, folderId?: string | null) => void;
  onOpenCreateFolder: (parent?: Folder) => void;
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

// The middle pane: the items of the scope picked in the folder tree, searchable and sortable.
export default function VaultItemList(props: VaultItemListProps) {
  const rowHeight = props.isMobileLayout ? 56 : 48;
  const overscan = 12;
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);
  const [focusId, setFocusId] = useState('');
  const [anchorId, setAnchorId] = useState('');
  const [menu, setMenu] = useState<MenuState | null>(null);

  const items = props.filteredCiphers;
  const indexById = useMemo(() => new Map(items.map((item, index) => [item.id, index])), [items]);
  const kind = props.sidebarFilter.kind;
  const scopedFolderId = props.sidebarFilter.kind === 'folder' ? props.sidebarFilter.folderId : undefined;
  const readOnlyScope = kind === 'archive' || kind === 'trash' || kind === 'duplicates';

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
  }, [props.sidebarFilter, props.searchInput]);

  useEffect(() => {
    if (props.selectedCipherId) setFocusId(props.selectedCipherId);
  }, [props.selectedCipherId]);

  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(items.length, Math.ceil((scrollTop + viewportHeight) / rowHeight) + overscan);

  function scrollRowIntoView(index: number): void {
    const node = bodyRef.current;
    if (!node) return;
    const top = index * rowHeight;
    if (top < node.scrollTop) node.scrollTop = top;
    else if (top + rowHeight > node.scrollTop + node.clientHeight) node.scrollTop = top + rowHeight - node.clientHeight;
  }

  function selectedIds(): string[] {
    return Object.keys(props.selectedMap).filter((id) => props.selectedMap[id]);
  }

  function handleRowClick(item: Cipher, event: MouseEvent): void {
    const id = item.id;
    setFocusId(id);
    if (event.shiftKey && anchorId) {
      const from = indexById.get(anchorId);
      const to = indexById.get(id);
      if (from !== undefined && to !== undefined) {
        const map: Record<string, boolean> = { ...props.selectedMap };
        for (let i = Math.min(from, to); i <= Math.max(from, to); i++) map[items[i].id] = true;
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

  function openItemMenu(cipher: Cipher, x: number, y: number): void {
    setFocusId(cipher.id);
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
      entries.push({ label: t('txt_move'), icon: <FolderInput size={15} />, group: 'organize', onSelect: () => { props.onSetSelection({ [cipher.id]: true }); props.onOpenMoveSelected(); } });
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

  // Rows drag onto folders in the tree; a checked row drags the whole selection.
  function handleDragStart(item: Cipher, event: DragEvent): void {
    if (readOnlyScope || props.busy) {
      event.preventDefault();
      return;
    }
    explorerDrag.current = { kind: 'items', ids: props.selectedMap[item.id] ? selectedIds() : [item.id] };
    event.dataTransfer?.setData(DRAG_TYPE, item.id);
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
    const current = indexById.get(focusId) ?? -1;
    const item = current >= 0 ? items[current] : null;
    const moveTo = (index: number) => {
      const next = items[Math.max(0, Math.min(items.length - 1, index))];
      setFocusId(next.id);
      setAnchorId(next.id);
      scrollRowIntoView(indexById.get(next.id) || 0);
      if (!props.selectedCount) props.onSelectCipher(next.id);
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
        if (!item || item.deletedDate) break;
        event.preventDefault();
        props.onEditCipher(item.id);
        break;
      case 'Delete':
        if (!item) break;
        event.preventDefault();
        props.onDeleteCipher(item);
        break;
      case 'a':
        if (!(event.metaKey || event.ctrlKey)) break;
        event.preventDefault();
        props.onSetSelection(Object.fromEntries(items.map((entry) => [entry.id, true])));
        break;
      case 'Escape':
        if (!props.selectedCount) break;
        event.preventDefault();
        props.onSetSelection({});
        break;
      case 'ContextMenu': {
        if (!item) break;
        event.preventDefault();
        const rect = document.getElementById(`list-row-${item.id}`)?.getBoundingClientRect();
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
      className={`btn btn-primary small explorer-create ${props.isMobileLayout ? 'mobile-fab-trigger' : ''}`}
      aria-label={t('txt_add')}
      title={t('txt_add')}
      aria-haspopup="menu"
      onClick={(event) => setMenu(anchoredMenu(event as unknown as MouseEvent, [
        // New items land in the folder being viewed.
        ...createTypeOptions.map((option) => ({ label: option.label, icon: <CreateTypeIcon type={option.type} />, group: 'item', onSelect: () => props.onStartCreate(option.type, scopedFolderId) })),
        { label: t('txt_create_folder'), icon: <FolderPlus size={15} />, group: 'folder', onSelect: () => props.onOpenCreateFolder() },
      ]))}
    >
      <Plus size={15} className="btn-icon" />
      {!props.isMobileLayout && <span>{t('txt_new')}</span>}
    </button>
  );

  return (
    <section className="item-list" aria-label={props.title}>
      <div className="item-list-head">
        {props.isMobileLayout && (
          <button type="button" className="explorer-icon-btn" aria-label={t('txt_folders')} title={t('txt_folders')} onClick={props.onOpenNav}>
            <FolderTree size={16} />
          </button>
        )}
        <h2 className="item-list-title" title={props.title}>{props.title}</h2>
        <span className="item-list-count">{items.length}</span>
        <span className="explorer-scope-spacer" />
        {kind === 'duplicates' ? (
          <button
            type="button"
            className="explorer-icon-btn"
            aria-label={t('txt_duplicate_detection_mode')}
            title={t('txt_duplicate_detection_mode')}
            onClick={(event) => setMenu(anchoredMenu(event as unknown as MouseEvent, getDuplicateDetectionOptions().map((option) => ({
              label: option.label,
              icon: <Copy size={15} />,
              checked: props.duplicateMode === option.value,
              onSelect: () => props.onDuplicateModeChange(option.value),
            }))))}
          >
            <ChevronDown size={14} />
          </button>
        ) : (
          <button
            type="button"
            className="explorer-icon-btn"
            aria-label={t('txt_sort')}
            title={t('txt_sort')}
            onClick={(event) => setMenu(anchoredMenu(event as unknown as MouseEvent, getVaultSortOptions().map((option) => ({
              label: option.label,
              icon: <ArrowUpDown size={15} />,
              checked: props.sortMode === option.value,
              onSelect: () => props.onSelectSortMode(option.value),
            }))))}
          >
            <ArrowUpDown size={14} />
          </button>
        )}
        <button type="button" className="explorer-icon-btn" aria-label={t('txt_sync_vault')} title={t('txt_sync_vault')} disabled={props.busy || props.loading} onClick={props.onSyncVault}>
          <RefreshCw size={14} className={props.loading ? 'spin' : ''} />
        </button>
        {!props.isMobileLayout && createButton}
      </div>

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
                setFocusId(items[0].id);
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

      {props.selectedCount > 0 && (
        <div className="explorer-bulk" role="toolbar" aria-label={t('txt_selected_count', { count: props.selectedCount })}>
          <span className="explorer-bulk-count">{t('txt_selected_count', { count: props.selectedCount })}</span>
          <span className="explorer-scope-spacer" />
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
          <button type="button" className="explorer-icon-btn" title={t('txt_select_all')} aria-label={t('txt_select_all')} onClick={() => props.onSetSelection(Object.fromEntries(items.map((item) => [item.id, true])))}><CheckCheck size={14} /></button>
          <button type="button" className="explorer-icon-btn" title={t('txt_cancel')} aria-label={t('txt_cancel')} onClick={() => props.onSetSelection({})}><X size={14} /></button>
        </div>
      )}
      {kind === 'duplicates' && !props.selectedCount && items.length > 0 && (
        <div className="explorer-bulk">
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
        aria-activedescendant={focusId && indexById.has(focusId) ? `list-row-${focusId}` : undefined}
        tabIndex={0}
        onKeyDown={(event) => handleKeyDown(event as unknown as KeyboardEvent)}
        onFocus={() => {
          if (!focusId && items.length) setFocusId(items[0].id);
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
          <div style={{ height: `${items.length * rowHeight}px`, position: 'relative' }}>
            <div style={{ transform: `translateY(${start * rowHeight}px)` }}>
              {items.slice(start, end).map((item) => {
                const groupIndex = kind === 'duplicates' ? props.duplicateGroupIndexById.get(item.id) ?? null : null;
                const hue = groupIndex === null ? null : (groupIndex * 137.508) % 360;
                const subtitle = props.listSubtitle(item);
                const name = item.decName || t('txt_no_name');
                const checked = !!props.selectedMap[item.id];
                return (
                  <div
                    key={item.id}
                    id={`list-row-${item.id}`}
                    role="option"
                    aria-selected={item.id === props.selectedCipherId || checked}
                    className={[
                      'list-row',
                      item.id === props.selectedCipherId ? 'active' : '',
                      checked ? 'checked' : '',
                      item.id === focusId ? 'focused' : '',
                      hue === null ? '' : 'duplicate-group-item',
                    ].join(' ')}
                    style={hue === null ? undefined : { '--duplicate-group-hue': `${hue}deg` }}
                    draggable={!readOnlyScope}
                    onClick={(event) => handleRowClick(item, event as unknown as MouseEvent)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      openItemMenu(item, event.clientX, event.clientY);
                    }}
                    onDragStart={(event) => handleDragStart(item, event as unknown as DragEvent)}
                  >
                    <span className={`list-row-icon ${Number(item.type || 1) === 3 ? 'card-list-icon-wrap' : ''}`}>
                      <VaultListIcon cipher={item} />
                    </span>
                    <span className="list-row-text">
                      <span className="list-row-name" title={name}>{name}</span>
                      {!!subtitle && <span className="list-row-sub" title={subtitle}>{subtitle}</span>}
                    </span>
                    {item.favorite && <Star size={12} className="explorer-fav" aria-label={t('txt_favorite')} />}
                    {!props.isMobileLayout && (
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
                        openItemMenu(item, rect.left, rect.bottom + 4);
                      }}
                    >
                      <MoreHorizontal size={15} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {props.isMobileLayout && props.mobileFabVisible && !props.selectedCount && typeof document !== 'undefined'
        ? createPortal(<div className="mobile-fab-wrap">{createButton}</div>, document.body)
        : null}
      {menu && <PopoverMenu {...menu} onClose={() => setMenu(null)} />}
    </section>
  );
}
