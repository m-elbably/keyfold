import { useState } from 'preact/hooks';
import { Cloud, Database } from 'lucide-preact';
import { SettingsEmpty, SettingsFrame, SettingsGroup, SettingsLinkRow, SettingsRow, SettingsTag, formatSettingsDate } from '@/components/SettingsLayout';
import { PopoverMenu, anchoredMenu, type MenuState } from '@/components/vault/explorer-shared';
import type { BackupDestinationRecord, BackupDestinationType } from '@/lib/api/backup';
import { getDestinationTypeLabel } from '@/lib/backup-center';
import { hasLinkedStorages, type RecommendedProvider } from '@/lib/backup-recommendations';
import { t } from '@/lib/i18n';

interface BackupOverviewProps {
  destinations: BackupDestinationRecord[];
  loading: boolean;
  disableWhileBusy: boolean;
  exporting: boolean;
  importing: boolean;
  exportIncludeAttachments: boolean;
  providers: RecommendedProvider[];
  isDirty: (destination: BackupDestinationRecord) => boolean;
  onOpenDestination: (id: string) => void;
  onAddDestination: (type: BackupDestinationType) => void;
  onExport: () => void;
  onImport: () => void;
  onExportIncludeAttachmentsChange: (checked: boolean) => void;
  onOpenProvider: (id: string) => void;
}

export function BackupOverview(props: BackupOverviewProps) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  return (
    <SettingsFrame title={t('nav_backup_strategy')}>
      <SettingsGroup
        title={t('txt_backup_destinations_title')}
        action={(
          <button
            type="button"
            className="btn btn-primary small"
            aria-haspopup="menu"
            disabled={props.disableWhileBusy || props.loading}
            onClick={(event) => setMenu(anchoredMenu(event, (['webdav', 's3'] as const).map((type) => ({
              label: getDestinationTypeLabel(type),
              icon: type === 's3' ? <Database size={14} /> : <Cloud size={14} />,
              onSelect: () => props.onAddDestination(type),
            }))))}
          >
            {t('txt_backup_add_destination')}
          </button>
        )}
      >
        {props.loading ? <SettingsEmpty>{t('txt_loading')}</SettingsEmpty> : props.destinations.map((destination) => (
          <SettingsLinkRow
            key={destination.id}
            lead={<span className="settings-icon" aria-hidden="true">{destination.type === 's3' ? <Database size={17} /> : <Cloud size={17} />}</span>}
            title={destination.name || getDestinationTypeLabel(destination.type)}
            tags={(
              <>
                {destination.schedule.enabled && <SettingsTag tone="ok">{t('txt_backup_destination_active_badge')}</SettingsTag>}
                {props.isDirty(destination) && <SettingsTag tone="warn">{t('txt_unsaved_changes')}</SettingsTag>}
              </>
            )}
            help={`${getDestinationTypeLabel(destination.type)} · ${destination.runtime.lastSuccessAt
              ? t('txt_backup_destination_last_success', { time: formatSettingsDate(destination.runtime.lastSuccessAt) })
              : t('txt_backup_destination_never_run')}`}
            onClick={() => props.onOpenDestination(destination.id)}
          />
        ))}
        {!props.loading && !props.destinations.length && <SettingsEmpty>{t('txt_backup_schedule_empty')}</SettingsEmpty>}
      </SettingsGroup>

      <SettingsGroup title={t('txt_backup_manual')}>
        <SettingsRow title={t('txt_backup_export')} help={t('txt_backup_export_description')}>
          <label className="settings-check-label">
            <input
              type="checkbox"
              className="settings-check"
              checked={props.exportIncludeAttachments}
              disabled={props.disableWhileBusy}
              onChange={(event) => props.onExportIncludeAttachmentsChange(event.currentTarget.checked)}
            />
            {t('txt_backup_include_attachments')}
          </label>
          <button type="button" className="btn btn-secondary small" disabled={props.disableWhileBusy} onClick={props.onExport}>
            {props.exporting ? t('txt_backup_exporting') : t('txt_export')}
          </button>
        </SettingsRow>
        <SettingsRow title={t('txt_backup_import')} help={t('txt_backup_import_description')}>
          <button type="button" className="btn btn-secondary small" disabled={props.disableWhileBusy} onClick={props.onImport}>
            {props.importing ? t('txt_backup_restoring') : t('txt_backup_import')}
          </button>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={t('txt_backup_recommend_title')}>
        {props.providers.map((provider) => (
          <SettingsLinkRow
            key={provider.id}
            title={provider.name}
            help={[
              getDestinationTypeLabel(provider.protocol),
              ...(hasLinkedStorages(provider) ? provider.linkedStorages.map((storage) => `${storage.name} ${storage.capacity}`) : []),
            ].join(' · ')}
            value={provider.capacity}
            onClick={() => props.onOpenProvider(provider.id)}
          />
        ))}
      </SettingsGroup>
      {menu && <PopoverMenu {...menu} onClose={() => setMenu(null)} />}
    </SettingsFrame>
  );
}
