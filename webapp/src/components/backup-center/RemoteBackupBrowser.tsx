import { useState } from 'preact/hooks';
import { ChevronLeft, ChevronRight, Download, FileArchive, Folder, FolderUp, MoreHorizontal, RotateCcw, Trash2 } from 'lucide-preact';
import { RefreshButton, SettingsEmpty, SettingsGroup, SettingsLinkRow, SettingsRow, formatSettingsDate } from '@/components/SettingsLayout';
import { PopoverMenu, anchoredMenu, type MenuState } from '@/components/vault/explorer-shared';
import type { RemoteBackupBrowserResponse } from '@/lib/api/backup';
import { formatBytes, isZipCandidate } from '@/lib/backup-center';
import { t } from '@/lib/i18n';

interface RemoteBackupBrowserProps {
  canBrowse: boolean;
  destinationIsSaved: boolean;
  disableWhileBusy: boolean;
  loadingRemoteBrowser: boolean;
  remoteBrowser: RemoteBackupBrowserResponse | null;
  visibleItems: RemoteBackupBrowserResponse['items'];
  currentPage: number;
  totalPages: number;
  downloadingRemotePath: string;
  downloadingRemotePercent: number | null;
  restoringRemotePath: string;
  deletingRemotePath: string;
  onRefresh: () => void;
  onShowPath: (path: string) => void;
  onDownload: (path: string) => void;
  onRestore: (path: string) => void;
  onPromptDelete: (path: string) => void;
  onChangePage: (page: number) => void;
}

export function RemoteBackupBrowser(props: RemoteBackupBrowserProps) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const { remoteBrowser } = props;
  const locked = props.loadingRemoteBrowser || props.disableWhileBusy;

  const busyLabel = (path: string): string => {
    if (props.restoringRemotePath === path) return t('txt_backup_restoring');
    if (props.deletingRemotePath === path) return t('txt_backup_remote_deleting');
    if (props.downloadingRemotePath !== path) return '';
    return props.downloadingRemotePercent == null ? t('txt_downloading') : t('txt_downloading_percent', { percent: props.downloadingRemotePercent });
  };
  const details = (item: RemoteBackupBrowserResponse['items'][number]) => [
    item.modifiedAt ? formatSettingsDate(item.modifiedAt) : t('txt_backup_remote_unknown_time'),
    !item.isDirectory && formatBytes(item.size),
  ].filter(Boolean).join(' · ');

  const message = !props.destinationIsSaved ? t('txt_backup_remote_save_first')
    : props.loadingRemoteBrowser ? t('txt_backup_remote_loading')
    : remoteBrowser && !remoteBrowser.items.length ? t('txt_backup_remote_empty')
    : '';

  return (
    <SettingsGroup
      title={t('txt_backup_remote_title')}
      help={remoteBrowser?.currentPath ? `/${remoteBrowser.currentPath}` : undefined}
      action={props.destinationIsSaved && <RefreshButton label={t('txt_backup_remote_refresh')} busy={props.loadingRemoteBrowser} disabled={!props.canBrowse || props.disableWhileBusy} onClick={props.onRefresh} />}
    >
      {props.destinationIsSaved && remoteBrowser && remoteBrowser.parentPath !== null && (
        <SettingsLinkRow
          lead={<span className="settings-icon" aria-hidden="true"><FolderUp size={17} /></span>}
          title={t('txt_backup_remote_up')}
          onClick={() => { if (!locked) props.onShowPath(remoteBrowser.parentPath || ''); }}
        />
      )}
      {message ? <SettingsEmpty>{message}</SettingsEmpty> : !remoteBrowser ? (
        <SettingsEmpty>
          <button type="button" className="btn btn-secondary small" disabled={!props.canBrowse || locked} onClick={props.onRefresh}>{t('txt_backup_remote_show')}</button>
        </SettingsEmpty>
      ) : props.visibleItems.map((item) => item.isDirectory ? (
        <SettingsLinkRow
          key={item.path}
          lead={<span className="settings-icon" aria-hidden="true"><Folder size={17} /></span>}
          title={item.name}
          help={details(item)}
          onClick={() => props.onShowPath(item.path)}
        />
      ) : (
        <SettingsRow
          key={item.path}
          lead={<span className="settings-icon" aria-hidden="true"><FileArchive size={17} /></span>}
          title={item.name}
          help={busyLabel(item.path) || details(item)}
        >
          {isZipCandidate(item) && (
            <button
              type="button"
              className="explorer-icon-btn"
              aria-haspopup="menu"
              title={t('txt_more_actions')}
              aria-label={`${t('txt_more_actions')}: ${item.name}`}
              disabled={props.disableWhileBusy || !!busyLabel(item.path)}
              onClick={(event) => setMenu(anchoredMenu(event, [
                { label: t('txt_backup_remote_download'), icon: <Download size={14} />, group: 'use', onSelect: () => props.onDownload(item.path) },
                { label: t('txt_backup_remote_restore'), icon: <RotateCcw size={14} />, group: 'use', onSelect: () => props.onRestore(item.path) },
                { label: t('txt_delete'), icon: <Trash2 size={14} />, group: 'delete', danger: true, onSelect: () => props.onPromptDelete(item.path) },
              ]))}
            >
              <MoreHorizontal size={16} />
            </button>
          )}
        </SettingsRow>
      ))}
      {!message && remoteBrowser && props.totalPages > 1 && (
        <div className="settings-pager">
          <button type="button" className="explorer-icon-btn" disabled={props.currentPage <= 1} title={t('txt_prev')} aria-label={t('txt_prev')} onClick={() => props.onChangePage(props.currentPage - 1)}><ChevronLeft size={16} /></button>
          <span>{props.currentPage} / {props.totalPages}</span>
          <button type="button" className="explorer-icon-btn" disabled={props.currentPage >= props.totalPages} title={t('txt_next')} aria-label={t('txt_next')} onClick={() => props.onChangePage(props.currentPage + 1)}><ChevronRight size={16} /></button>
        </div>
      )}
      {menu && <PopoverMenu {...menu} onClose={() => setMenu(null)} />}
    </SettingsGroup>
  );
}
