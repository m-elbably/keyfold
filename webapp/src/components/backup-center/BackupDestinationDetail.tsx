import type {
  BackupDestinationRecord,
  RemoteBackupBrowserResponse,
  S3BackupDestination,
  WebDavBackupDestination,
} from '@/lib/api/backup';
import { SettingsField, SettingsFrame, SettingsGroup, SettingsRow, SettingsSwitch } from '@/components/SettingsLayout';
import { COMMON_TIME_ZONES, getDestinationTypeLabel } from '@/lib/backup-center';
import { RemoteBackupBrowser } from './RemoteBackupBrowser';
import { t } from '@/lib/i18n';

interface BackupDestinationDetailProps {
  selectedDestination: BackupDestinationRecord;
  selectedDestinationIsSaved: boolean;
  canRunSelectedDestination: boolean;
  canBrowseSelectedDestination: boolean;
  disableWhileBusy: boolean;
  loadingSettings: boolean;
  savingSettings: boolean;
  runningRemoteBackup: boolean;
  remoteBrowser: RemoteBackupBrowserResponse | null;
  remoteBrowserVisibleItems: RemoteBackupBrowserResponse['items'];
  remoteBrowserCurrentPage: number;
  remoteBrowserTotalPages: number;
  loadingRemoteBrowser: boolean;
  downloadingRemotePath: string;
  downloadingRemotePercent: number | null;
  restoringRemotePath: string;
  deletingRemotePath: string;
  // The form differs from what is saved.
  dirty: boolean;
  onBack: () => void;
  onDiscard: () => void;
  onSaveSettings: () => void;
  onRunRemoteBackup: () => void;
  onPromptDeleteDestination: () => void;
  onUpdateDestination: (mutator: (destination: BackupDestinationRecord) => BackupDestinationRecord) => void;
  onRefreshRemoteBrowser: () => void;
  onShowRemoteBrowserPath: (path: string) => void;
  onDownloadRemoteBackup: (path: string) => void;
  onRestoreRemoteBackup: (path: string) => void;
  onPromptDeleteRemoteBackup: (path: string) => void;
  onChangeRemoteBrowserPage: (page: number) => void;
}

const WEBDAV_FIELDS: Array<{ key: keyof WebDavBackupDestination; labelKey: string; placeholder?: string; type?: string }> = [
  { key: 'baseUrl', labelKey: 'txt_backup_webdav_url', placeholder: 'https://dav.example.com/remote.php/dav/files/admin' },
  { key: 'username', labelKey: 'txt_backup_webdav_username' },
  { key: 'password', labelKey: 'txt_backup_webdav_password', type: 'password' },
  { key: 'remotePath', labelKey: 'txt_backup_webdav_path', placeholder: 'keyfold' },
];
const S3_FIELDS: Array<{ key: keyof S3BackupDestination; labelKey: string; placeholder?: string; type?: string }> = [
  { key: 'endpoint', labelKey: 'txt_backup_s3_endpoint', placeholder: 'https://s3.example.com' },
  { key: 'bucket', labelKey: 'txt_backup_s3_bucket' },
  { key: 'region', labelKey: 'txt_backup_s3_region', placeholder: 'auto' },
  { key: 'accessKeyId', labelKey: 'txt_backup_s3_access_key' },
  { key: 'secretAccessKey', labelKey: 'txt_backup_s3_secret_key', type: 'password' },
  { key: 'rootPath', labelKey: 'txt_backup_s3_path' },
];

export function BackupDestinationDetail(props: BackupDestinationDetailProps) {
  const { selectedDestination: record } = props;
  const { schedule } = record;
  const disabled = props.loadingSettings || props.disableWhileBusy;
  const timeZones = [...new Set([...COMMON_TIME_ZONES, schedule.timezone].filter(Boolean))];
  const setSchedule = (patch: Partial<BackupDestinationRecord['schedule']>) => props.onUpdateDestination((current) => ({
    ...current,
    schedule: { ...current.schedule, ...patch },
  }));
  const setTarget = (patch: Partial<WebDavBackupDestination & S3BackupDestination>) => props.onUpdateDestination((current) => ({
    ...current,
    destination: { ...current.destination, ...patch } as BackupDestinationRecord['destination'],
  }));
  const values = record.destination as unknown as Record<string, string>;

  return (
    <SettingsFrame
      title={record.name || getDestinationTypeLabel(record.type)}
      description={getDestinationTypeLabel(record.type)}
      back={{ label: t('nav_backup_strategy'), onClick: props.onBack }}
      actions={(
        <button type="button" className="btn btn-secondary small" disabled={props.disableWhileBusy || !props.canRunSelectedDestination || props.dirty} onClick={props.onRunRemoteBackup}>
          {props.runningRemoteBackup ? t('txt_backup_running_now') : t('txt_backup_run_manual')}
        </button>
      )}
    >
      <SettingsGroup title={t('txt_backup_destination_detail_title')}>
        <SettingsField title={t('txt_backup_destination_name')}>
          <input
            className="input"
            value={record.name}
            disabled={disabled}
            onInput={(event) => {
              const name = event.currentTarget.value;
              props.onUpdateDestination((current) => ({ ...current, name }));
            }}
          />
        </SettingsField>
        {(record.type === 's3' ? S3_FIELDS : WEBDAV_FIELDS).map((field) => (
          <SettingsField key={field.key} title={t(field.labelKey)}>
            <input
              className="input"
              type={field.type}
              value={values[field.key]}
              disabled={disabled}
              placeholder={field.placeholder}
              onInput={(event) => setTarget({ [field.key]: event.currentTarget.value })}
            />
          </SettingsField>
        ))}
        {record.type === 's3' && (
          <SettingsField title={t('txt_backup_s3_addressing_style')}>
            <select
              className="input"
              value={values.addressingStyle || 'path-style'}
              disabled={disabled}
              onChange={(event) => setTarget({ addressingStyle: event.currentTarget.value as S3BackupDestination['addressingStyle'] })}
            >
              <option value="path-style">{t('txt_backup_s3_addressing_path_style')}</option>
              <option value="virtual-hosted-style">{t('txt_backup_s3_addressing_virtual_hosted_style')}</option>
            </select>
          </SettingsField>
        )}
      </SettingsGroup>

      <SettingsGroup title={t('txt_backup_schedule_panel_title')}>
        <SettingsRow title={t('txt_backup_enable_schedule')}>
          <SettingsSwitch label={t('txt_backup_enable_schedule')} checked={schedule.enabled} disabled={disabled} onChange={(enabled) => setSchedule({ enabled })} />
        </SettingsRow>
        <SettingsField title={t('txt_backup_interval_hours')}>
          <input
            className="input settings-number"
            type="number"
            min={1}
            max={99}
            value={schedule.intervalHours ?? 24}
            disabled={disabled}
            onInput={(event) => setSchedule({ intervalHours: Math.min(99, Math.max(1, Math.trunc(Number(event.currentTarget.value)) || 1)) })}
          />
          <span className="settings-value">{t('txt_backup_interval_hours_suffix')}</span>
        </SettingsField>
        <SettingsField title={t('txt_backup_start_time')}>
          <input
            className="input"
            type="time"
            step={300}
            value={schedule.startTime || '03:00'}
            disabled={disabled}
            onInput={(event) => setSchedule({ startTime: event.currentTarget.value || '03:00' })}
          />
        </SettingsField>
        <SettingsField title={t('txt_backup_timezone')}>
          <select className="input" value={schedule.timezone} disabled={disabled} onChange={(event) => setSchedule({ timezone: event.currentTarget.value })}>
            {timeZones.map((timezone) => <option key={timezone} value={timezone}>{timezone}</option>)}
          </select>
        </SettingsField>
        <SettingsField title={t('txt_backup_retention_count')}>
          <input
            className="input settings-number"
            inputMode="numeric"
            value={schedule.retentionCount === null ? '' : String(schedule.retentionCount)}
            disabled={disabled}
            placeholder="30"
            onInput={(event) => {
              const digits = event.currentTarget.value.replace(/[^\d]/g, '');
              setSchedule({ retentionCount: digits ? Number(digits) : null });
            }}
          />
          <span className="settings-value">{t('txt_backup_retention_count_suffix')}</span>
        </SettingsField>
        <SettingsRow title={t('txt_backup_include_attachments')} help={t('txt_backup_include_attachments_help')}>
          <SettingsSwitch
            label={t('txt_backup_include_attachments')}
            checked={record.includeAttachments}
            disabled={disabled}
            onChange={(includeAttachments) => props.onUpdateDestination((current) => ({ ...current, includeAttachments }))}
          />
        </SettingsRow>
      </SettingsGroup>

      <RemoteBackupBrowser
        canBrowse={props.canBrowseSelectedDestination}
        destinationIsSaved={props.selectedDestinationIsSaved}
        disableWhileBusy={props.disableWhileBusy}
        loadingRemoteBrowser={props.loadingRemoteBrowser}
        remoteBrowser={props.remoteBrowser}
        visibleItems={props.remoteBrowserVisibleItems}
        currentPage={props.remoteBrowserCurrentPage}
        totalPages={props.remoteBrowserTotalPages}
        downloadingRemotePath={props.downloadingRemotePath}
        downloadingRemotePercent={props.downloadingRemotePercent}
        restoringRemotePath={props.restoringRemotePath}
        deletingRemotePath={props.deletingRemotePath}
        onRefresh={props.onRefreshRemoteBrowser}
        onShowPath={props.onShowRemoteBrowserPath}
        onDownload={props.onDownloadRemoteBackup}
        onRestore={props.onRestoreRemoteBackup}
        onPromptDelete={props.onPromptDeleteRemoteBackup}
        onChangePage={props.onChangeRemoteBrowserPage}
      />

      {props.selectedDestinationIsSaved && (
        <button type="button" className="btn btn-danger small" disabled={disabled} onClick={props.onPromptDeleteDestination}>
          {t('txt_backup_remove_destination')}
        </button>
      )}

      {props.dirty && (
        <div className="settings-savebar" role="status">
          <span>{t('txt_unsaved_changes')}</span>
          <button type="button" className="btn btn-secondary small" disabled={disabled} onClick={props.onDiscard}>{t('txt_discard')}</button>
          <button type="button" className="btn btn-primary small" disabled={disabled} onClick={props.onSaveSettings}>
            {props.savingSettings ? t('txt_backup_saving') : t('txt_save')}
          </button>
        </div>
      )}
    </SettingsFrame>
  );
}
