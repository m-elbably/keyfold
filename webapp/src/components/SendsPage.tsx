import { createPortal } from 'preact/compat';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ChevronLeft, FileText, Link2, Lock, MoreHorizontal, Paperclip, Pencil, Plus, RefreshCw, Search, Send as SendIcon, SquareCheck, Trash2, X } from 'lucide-preact';
import ConfirmDialog from '@/components/ConfirmDialog';
import LoadingState from '@/components/LoadingState';
import SendEditor from '@/components/SendEditor';
import { SettingsTag, formatSettingsDate } from '@/components/SettingsLayout';
import DetailField from '@/components/vault/DetailField';
import { PopoverMenu, RowIcon, SelectionBar, anchoredMenu, type MenuEntry, type MenuState } from '@/components/vault/explorer-shared';
import { copyTextToClipboard } from '@/lib/clipboard';
import type { Send, SendDraft } from '@/lib/types';
import { t } from '@/lib/i18n';

interface SendsPageProps {
  sends: Send[];
  loading: boolean;
  mobileLayout: boolean;
  onRefresh: () => Promise<void>;
  onCreate: (draft: SendDraft, autoCopyLink: boolean) => Promise<void>;
  onUpdate: (send: Send, draft: SendDraft, autoCopyLink: boolean) => Promise<void>;
  onDelete: (send: Send) => Promise<void>;
  onBulkDelete: (ids: string[]) => Promise<void>;
  uploadingSendFileName: string;
  sendUploadPercent: number | null;
}

const isFile = (send: Send) => Number(send.type) === 1;
const isExpired = (send: Send) => !!send.expirationDate && Date.parse(send.expirationDate) <= Date.now();
const typeIcon = (send: Send, size: number) => (isFile(send) ? <Paperclip size={size} /> : <FileText size={size} />);
const accessText = (send: Send) => [send.accessCount || 0, send.maxAccessCount].filter((count) => count != null).join(' / ');

function accessUrl(send: Send): string {
  const rawUrl = send.shareUrl || `/send/${send.accessId}`;
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  if (rawUrl.startsWith('/#/')) return `${window.location.origin}${rawUrl}`;
  if (rawUrl.startsWith('#/')) return `${window.location.origin}/${rawUrl}`;
  if (rawUrl.startsWith('/')) return `${window.location.origin}/#${rawUrl}`;
  return `${window.location.origin}/#/${rawUrl.replace(/^\/+/, '')}`;
}

const copyLink = (send: Send) => void copyTextToClipboard(accessUrl(send), { successMessage: t('txt_link_copied') });

function StatusTags({ send }: { send: Send }) {
  return (
    <>
      {send.disabled && <SettingsTag>{t('txt_disabled')}</SettingsTag>}
      {isExpired(send) && <SettingsTag tone="warn">{t('txt_expired')}</SettingsTag>}
    </>
  );
}

// The same list and detail as the vault, for Sends.
export default function SendsPage(props: SendsPageProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ send: Send | null } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Send[]>([]);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  // The phone title bar holds the create button.
  const [topbarSlot, setTopbarSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setTopbarSlot(document.getElementById('topbar-create')), [props.mobileLayout]);

  const shown = useMemo(() => {
    const query = search.trim().toLowerCase();
    return props.sends.filter((send) =>
      (!typeFilter || (typeFilter === 'file') === isFile(send))
      && (!query || [send.decName, send.decText, send.file?.fileName].some((value) => (value || '').toLowerCase().includes(query))));
  }, [props.sends, search, typeFilter]);
  const selected = shown.find((send) => send.id === selectedId) || null;
  // Only what is on screen counts as checked, so nothing hidden by a filter is deleted.
  const checked = shown.filter((send) => checkedIds.includes(send.id));

  const toggleChecked = (id: string) => setCheckedIds((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]));

  function openRow(send: Send, event: MouseEvent | KeyboardEvent): void {
    // On desktop the row's icon is its checkbox, as in the vault.
    const onIcon = !props.mobileLayout && !!(event.target as HTMLElement).closest('.list-row-icon');
    if (event.metaKey || event.ctrlKey || onIcon || checked.length) toggleChecked(send.id);
    else setSelectedId(send.id);
  }

  function menuEntries(send: Send, inList: boolean): MenuEntry[] {
    return [
      ...(inList ? [
        { label: t('txt_copy_link'), icon: <Link2 size={15} />, group: 'use', onSelect: () => copyLink(send) },
        { label: t('txt_edit'), icon: <Pencil size={15} />, group: 'use', onSelect: () => setEditing({ send }) },
        { label: t('txt_select'), icon: <SquareCheck size={15} />, group: 'select', onSelect: () => toggleChecked(send.id) },
      ] : []),
      { label: t('txt_delete'), icon: <Trash2 size={15} />, group: 'delete', danger: true, onSelect: () => setPendingDelete([send]) },
    ];
  }

  function handleKeyDown(event: KeyboardEvent): void {
    const index = shown.findIndex((send) => send.id === selectedId);
    const step = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: shown.length - 1 }[event.key];
    if (step !== undefined && shown.length) {
      event.preventDefault();
      const next = shown[Math.max(0, Math.min(shown.length - 1, step))];
      setSelectedId(next.id);
      document.getElementById(`send-row-${next.id}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === ' ' && selected) {
      event.preventDefault();
      toggleChecked(selected.id);
    } else if (event.key === 'F2' && selected) {
      event.preventDefault();
      setEditing({ send: selected });
    } else if (event.key === 'Delete' && (checked.length || selected)) {
      event.preventDefault();
      setPendingDelete(checked.length ? checked : [selected!]);
    } else if (event.key === 'a' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      setCheckedIds(shown.map((send) => send.id));
    } else if (event.key === 'Escape' && checked.length) {
      event.preventDefault();
      setCheckedIds([]);
    }
  }

  // On phones an open Send covers the list; Escape goes back to it.
  useEffect(() => {
    if (!props.mobileLayout || !selected) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('.dialog-mask')) setSelectedId('');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [props.mobileLayout, !selected]);

  async function confirmDelete(): Promise<void> {
    setBusy(true);
    try {
      if (pendingDelete.length === 1) await props.onDelete(pendingDelete[0]);
      else await props.onBulkDelete(pendingDelete.map((send) => send.id));
      setCheckedIds([]);
      setPendingDelete([]);
    } catch {
      // The action already showed the error; the dialog stays open to try again.
    } finally {
      setBusy(false);
    }
  }

  const createButton = (
    <button
      type="button"
      className={props.mobileLayout ? 'topbar-btn topbar-create' : 'btn btn-primary small explorer-create'}
      aria-label={t('txt_new_send')}
      title={t('txt_new_send')}
      onClick={() => setEditing({ send: null })}
    >
      <Plus size={props.mobileLayout ? 21 : 15} className="btn-icon" />
      {!props.mobileLayout && <span>{t('txt_new')}</span>}
    </button>
  );
  const uploadName = props.uploadingSendFileName;
  const uploadLabel = !uploadName ? ''
    : props.sendUploadPercent == null ? t('txt_uploading_file_named', { name: uploadName })
    : t('txt_uploading_file_named_percent', { name: uploadName, percent: props.sendUploadPercent });

  return (
    <>
      <div className={`vault-grid vault-explorer-grid vault-panes ${props.mobileLayout ? `mobile-panel-${selected ? 'detail' : 'list'}` : ''}`}>
        <section className="item-list" aria-label={t('nav_sends')}>
          {!props.mobileLayout && (
            <div className="item-list-head">
              <h2 className="item-list-title">{t('nav_sends')}</h2>
              <span className="item-list-count">{shown.length}</span>
              <span className="explorer-scope-spacer" />
              <button type="button" className="explorer-icon-btn" disabled={props.loading} aria-label={t('txt_refresh')} title={t('txt_refresh')} onClick={() => void props.onRefresh()}>
                <RefreshCw size={14} className={props.loading ? 'spin' : ''} />
              </button>
              {createButton}
            </div>
          )}
          <div className="item-list-search">
            <div className="explorer-search">
              <Search size={14} className="explorer-search-icon" aria-hidden="true" />
              <input
                className="explorer-search-input"
                type="search"
                placeholder={t('txt_search')}
                aria-label={t('txt_search')}
                value={search}
                onInput={(event) => setSearch(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' && shown.length) {
                    event.preventDefault();
                    listRef.current?.focus();
                  }
                }}
              />
              {!!search && (
                <button type="button" className="explorer-search-clear" aria-label={t('txt_clear_search')} title={t('txt_clear_search')} onClick={() => setSearch('')}>
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {checked.length > 0 ? (
            <SelectionBar count={checked.length} onSelectAll={() => setCheckedIds(shown.map((send) => send.id))} onClear={() => setCheckedIds([])}>
              <button type="button" className="explorer-icon-btn danger" title={t('txt_delete_selected')} aria-label={t('txt_delete_selected')} onClick={() => setPendingDelete(checked)}><Trash2 size={14} /></button>
            </SelectionBar>
          ) : (
            <div className="item-list-filters">
              <label>
                <span>{t('txt_show')}</span>
                <select value={typeFilter} onInput={(event) => setTypeFilter(event.currentTarget.value)}>
                  <option value="">{t('txt_all_types')}</option>
                  <option value="text">{t('txt_text')}</option>
                  <option value="file">{t('txt_file')}</option>
                </select>
              </label>
            </div>
          )}

          <div
            ref={listRef}
            className="item-list-body send-list"
            role="listbox"
            aria-label={t('nav_sends')}
            aria-multiselectable="true"
            aria-activedescendant={selected ? `send-row-${selected.id}` : undefined}
            tabIndex={0}
            onKeyDown={(event) => handleKeyDown(event as unknown as KeyboardEvent)}
          >
            {props.loading && !shown.length && <LoadingState lines={6} compact />}
            {!props.loading && !shown.length && (
              <div className="explorer-empty">
                <strong>{props.sends.length ? t('txt_no_matching_items') : t('txt_no_sends')}</strong>
                {!props.sends.length && (
                  <button type="button" className="btn btn-secondary small" onClick={() => setEditing({ send: null })}>
                    <Plus size={14} className="btn-icon" /> {t('txt_new_send')}
                  </button>
                )}
              </div>
            )}
            {shown.map((send) => {
              const name = send.decName || t('txt_no_name');
              const isChecked = checkedIds.includes(send.id);
              return (
                <div
                  key={send.id}
                  id={`send-row-${send.id}`}
                  role="option"
                  aria-selected={send === selected || isChecked}
                  className={`list-row ${send === selected ? 'active' : ''} ${isChecked ? 'checked' : ''}`}
                  onClick={(event) => openRow(send, event as unknown as MouseEvent)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setMenu({ x: event.clientX, y: event.clientY, entries: menuEntries(send, true) });
                  }}
                >
                  <RowIcon>{typeIcon(send, 16)}</RowIcon>
                  <span className="list-row-text">
                    <span className="list-row-name" title={name}>{name}</span>
                    <span className="list-row-sub">{isFile(send) ? t('txt_file') : t('txt_text')} · {t('txt_access_count')}: {accessText(send)}</span>
                  </span>
                  <StatusTags send={send} />
                  {!!send.password && <Lock size={13} className="list-row-envs" aria-label={t('txt_this_send_is_password_protected')} />}
                  <button
                    type="button"
                    tabIndex={-1}
                    className="explorer-row-more"
                    aria-label={`${t('txt_more_actions')}: ${name}`}
                    title={t('txt_more_actions')}
                    onClick={(event) => {
                      event.stopPropagation();
                      setMenu(anchoredMenu(event as unknown as MouseEvent, menuEntries(send, true)));
                    }}
                  >
                    <MoreHorizontal size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <section
          className={`detail-col ${props.mobileLayout ? `mobile-detail-sheet ${selected ? 'open' : ''}` : 'detail-pane'}`}
          aria-hidden={props.mobileLayout && !selected}
        >
          {props.mobileLayout && selected && (
            <div className="mobile-panel-head">
              <button type="button" className="btn btn-secondary small mobile-panel-back" onClick={() => setSelectedId('')}>
                <ChevronLeft size={14} className="btn-icon" />
                {t('txt_back')}
              </button>
            </div>
          )}
          {selected ? (
            <div key={selected.id} className="detail-switch-stage">
              <div className="detail-doc">
                <header className="detail-hero">
                  <span className="detail-hero-icon" aria-hidden="true">{typeIcon(selected, 20)}</span>
                  <div className="detail-hero-main">
                    <h2 className="detail-hero-title">{selected.decName || t('txt_no_name')}</h2>
                    <div className="detail-hero-meta">{isFile(selected) ? t('txt_file_send') : t('txt_text_send')} <StatusTags send={selected} /></div>
                  </div>
                  <div className="detail-toolbar" role="toolbar" aria-label={t('txt_more_actions')}>
                    <button type="button" className="btn btn-primary small" onClick={() => copyLink(selected)}>
                      <Link2 size={14} className="btn-icon" /> {t('txt_copy_link')}
                    </button>
                    <button type="button" className="btn btn-secondary small detail-edit" onClick={() => setEditing({ send: selected })}>{t('txt_edit')}</button>
                    <button type="button" className="explorer-icon-btn" title={t('txt_more_actions')} aria-label={t('txt_more_actions')} aria-haspopup="menu" onClick={(event) => setMenu(anchoredMenu(event as unknown as MouseEvent, menuEntries(selected, false)))}>
                      <MoreHorizontal size={17} />
                    </button>
                  </div>
                </header>

                <section className="detail-card" aria-label={isFile(selected) ? t('txt_file') : t('txt_text')}>
                  {isFile(selected) ? (
                    <>
                      <DetailField label={t('txt_file_name')} value={selected.file?.fileName || t('txt_encrypted_file_2')} copy={false} />
                      <DetailField label={t('txt_file_size')} value={selected.file?.sizeName || ''} copy={false} />
                    </>
                  ) : <DetailField label={t('txt_text')} value={selected.decText || ''} multiline />}
                  <DetailField label={t('txt_notes')} value={selected.decNotes || ''} multiline />
                </section>
                <section className="detail-card" aria-label={t('txt_send_details')}>
                  <DetailField label={t('txt_access_count')} value={accessText(selected)} copy={false} />
                  <DetailField label={t('txt_expiration_date')} value={selected.expirationDate ? formatSettingsDate(selected.expirationDate) : ''} copy={false} />
                  <DetailField label={t('txt_deletion_date')} value={formatSettingsDate(selected.deletionDate)} copy={false} />
                  {!!selected.password && <DetailField label={t('txt_password')} value={t('txt_this_send_is_password_protected')} copy={false} />}
                </section>
              </div>
            </div>
          ) : !props.mobileLayout && (
            <div className="detail-empty">
              <div className="detail-empty-icon" aria-hidden="true"><SendIcon size={22} /></div>
              <strong>{t('txt_select_a_send')}</strong>
              <button type="button" className="btn btn-primary small" onClick={() => setEditing({ send: null })}>
                <Plus size={14} className="btn-icon" /> {t('txt_new_send')}
              </button>
            </div>
          )}
        </section>
      </div>

      {props.mobileLayout && topbarSlot ? createPortal(createButton, topbarSlot) : null}
      {menu && <PopoverMenu {...menu} onClose={() => setMenu(null)} />}
      {editing && (
        <SendEditor
          send={editing.send}
          uploadLabel={uploadLabel}
          onSave={(draft, autoCopyLink) => (editing.send ? props.onUpdate(editing.send, draft, autoCopyLink) : props.onCreate(draft, autoCopyLink))}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={pendingDelete.length > 0}
        title={pendingDelete.length > 1 ? t('txt_delete_selected_items') : t('txt_delete')}
        message={pendingDelete.length > 1
          ? t('txt_are_you_sure_you_want_to_delete_count_selected_items', { count: pendingDelete.length })
          : t('txt_delete_send_confirm', { name: pendingDelete[0]?.decName || t('txt_no_name') })}
        danger
        confirmDisabled={busy}
        cancelDisabled={busy}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setPendingDelete([])}
      />
    </>
  );
}
