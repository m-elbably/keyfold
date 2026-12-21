import { useState } from 'preact/hooks';
import { Globe, Monitor, MoreHorizontal, Pencil, Puzzle, ShieldCheck, ShieldOff, Smartphone, Trash2 } from 'lucide-preact';
import ConfirmDialog from '@/components/ConfirmDialog';
import LoadingState from '@/components/LoadingState';
import PendingAuthRequestsPanel from '@/components/PendingAuthRequestsPanel';
import { RefreshButton, SettingsEmpty, SettingsFrame, SettingsGroup, SettingsRow, SettingsTag, formatSettingsDate } from '@/components/SettingsLayout';
import { PopoverMenu, anchoredMenu, type MenuEntry, type MenuState } from '@/components/vault/explorer-shared';
import type { AuthRequest, AuthorizedDevice } from '@/lib/types';
import { t } from '@/lib/i18n';

interface SecurityDevicesPageProps {
  devices: AuthorizedDevice[];
  currentDeviceIdentifier: string;
  loading: boolean;
  error: string;
  pendingAuthRequests: AuthRequest[];
  pendingAuthRequestsLoading: boolean;
  pendingAuthRequestsRefreshing: boolean;
  onRefresh: () => void;
  onRefreshPendingAuthRequests: () => Promise<void>;
  onApproveAuthRequest: (request: AuthRequest) => Promise<void>;
  onDenyAuthRequest: (request: AuthRequest) => Promise<void>;
  onRenameDevice: (device: AuthorizedDevice, name: string) => Promise<void>;
  onRevokeTrust: (device: AuthorizedDevice) => void;
  onTrustPermanently: (device: AuthorizedDevice) => void;
  onRemoveDevice: (device: AuthorizedDevice) => void;
  onRemoveSelectedDevices: (devices: AuthorizedDevice[]) => void;
  onRevokeAll: () => void;
  onRemoveAll: () => void;
}

function isPermanentTrust(value: string | null | undefined): boolean {
  if (!value) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.getUTCFullYear() >= 2099;
}

function mapDeviceTypeName(type: number): string {
  switch (type) {
    case 0: return t('txt_android');
    case 1: return t('txt_ios');
    case 2: return t('txt_chrome_extension');
    case 3: return t('txt_firefox_extension');
    case 4: return t('txt_opera_extension');
    case 5: return t('txt_edge_extension');
    case 6: return t('txt_windows_desktop');
    case 7: return t('txt_macos_desktop');
    case 8: return t('txt_linux_desktop');
    case 9: return t('txt_chrome_browser');
    case 10: return t('txt_firefox_browser');
    case 11: return t('txt_opera_browser');
    case 12: return t('txt_edge_browser');
    case 13: return t('txt_ie_browser');
    case 14: return t('txt_web');
    default: return t('txt_type_type', { type });
  }
}

function deviceIcon(type: number) {
  if (type <= 1) return <Smartphone size={17} />;
  if (type <= 5) return <Puzzle size={17} />;
  if (type <= 8) return <Monitor size={17} />;
  return <Globe size={17} />;
}

export default function SecurityDevicesPage(props: SecurityDevicesPageProps) {
  const [editingDevice, setEditingDevice] = useState<AuthorizedDevice | null>(null);
  const [deviceNote, setDeviceNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<string[]>([]);
  const currentDeviceIdentifier = props.currentDeviceIdentifier;
  const selectableDevices = props.devices.filter((device) => (
    device.identifier !== currentDeviceIdentifier
  ));
  const selectedDeviceIdSet = new Set(selectedDeviceIds);
  const selectedDevices = selectableDevices.filter((device) => selectedDeviceIdSet.has(device.identifier));
  const allSelectableSelected = selectableDevices.length > 0 && selectedDevices.length === selectableDevices.length;

  async function handleSaveDeviceNote(): Promise<void> {
    if (!editingDevice || savingNote) return;
    setSavingNote(true);
    try {
      await props.onRenameDevice(editingDevice, deviceNote);
      setEditingDevice(null);
      setDeviceNote('');
    } finally {
      setSavingNote(false);
    }
  }

  function toggleSelectAllDevices(): void {
    setSelectedDeviceIds(allSelectableSelected ? [] : selectableDevices.map((device) => device.identifier));
  }

  function toggleSelectedDevice(device: AuthorizedDevice): void {
    if (device.identifier === currentDeviceIdentifier) return;
    setSelectedDeviceIds((current) => (
      current.includes(device.identifier)
        ? current.filter((id) => id !== device.identifier)
        : [...current, device.identifier]
    ));
  }

  function deviceHelp(device: AuthorizedDevice): string {
    const parts = [mapDeviceTypeName(device.type), t('txt_last_seen_value', { value: formatSettingsDate(device.lastSeenAt || device.revisionDate) })];
    if (device.trusted) {
      parts.push(isPermanentTrust(device.trustedUntil) ? t('txt_permanent_trust') : t('txt_trusted_until_value', { value: formatSettingsDate(device.trustedUntil) }));
    }
    return parts.join(' · ');
  }

  function deviceMenu(device: AuthorizedDevice): MenuEntry[] {
    const stored = device.hasStoredDevice !== false;
    const entries: MenuEntry[] = [];
    if (stored) {
      entries.push({
        label: t('txt_rename'),
        icon: <Pencil size={14} />,
        group: 'edit',
        onSelect: () => {
          setEditingDevice(device);
          setDeviceNote(device.deviceNote || device.name || '');
        },
      });
    }
    if (device.trusted && device.trustedUntil && !isPermanentTrust(device.trustedUntil)) {
      entries.push({ label: t('txt_trust_permanently'), icon: <ShieldCheck size={14} />, group: 'trust', onSelect: () => props.onTrustPermanently(device) });
    }
    if (device.trusted) {
      entries.push({ label: t('txt_revoke_trust'), icon: <ShieldOff size={14} />, group: 'trust', onSelect: () => props.onRevokeTrust(device) });
    }
    if (stored) {
      entries.push({ label: t('txt_remove_device'), icon: <Trash2 size={14} />, group: 'remove', danger: true, onSelect: () => props.onRemoveDevice(device) });
    }
    return entries;
  }

  return (
    <>
      <SettingsFrame title={t('txt_devices')}>
        <PendingAuthRequestsPanel
          pendingAuthRequests={props.pendingAuthRequests}
          pendingAuthRequestsLoading={props.pendingAuthRequestsLoading}
          pendingAuthRequestsRefreshing={props.pendingAuthRequestsRefreshing}
          onRefreshPendingAuthRequests={props.onRefreshPendingAuthRequests}
          onApproveAuthRequest={props.onApproveAuthRequest}
          onDenyAuthRequest={props.onDenyAuthRequest}
        />

        <SettingsGroup
          title={t('txt_authorized_devices')}
          action={(
            <>
              {selectedDevices.length > 0 && (
                <button
                  type="button"
                  className="btn btn-danger small"
                  onClick={() => {
                    props.onRemoveSelectedDevices(selectedDevices);
                    setSelectedDeviceIds([]);
                  }}
                >
                  {t('txt_remove_selected_devices', { count: selectedDevices.length })}
                </button>
              )}
              {selectableDevices.length > 1 && (
                <button type="button" className="btn btn-secondary small" disabled={props.loading} onClick={toggleSelectAllDevices}>
                  {allSelectableSelected ? t('txt_clear_selection') : t('txt_select_all')}
                </button>
              )}
              <RefreshButton label={`${t('txt_refresh')}: ${t('txt_authorized_devices')}`} busy={props.loading} onClick={props.onRefresh} />
            </>
          )}
        >
          {!!props.error && <div className="settings-error" role="alert">{props.error}</div>}
          {props.devices.map((device) => {
            const name = device.name || t('txt_unknown_device');
            const isCurrent = device.identifier === currentDeviceIdentifier;
            const entries = deviceMenu(device);
            return (
              <SettingsRow
                key={device.identifier}
                lead={(
                  <>
                    <input
                      type="checkbox"
                      className="settings-check"
                      checked={selectedDeviceIdSet.has(device.identifier)}
                      disabled={isCurrent}
                      aria-label={t('txt_select_device_name', { name })}
                      onChange={() => toggleSelectedDevice(device)}
                    />
                    <span className="settings-icon" aria-hidden="true">{deviceIcon(device.type)}</span>
                  </>
                )}
                title={name}
                tags={(
                  <>
                    {isCurrent && <SettingsTag tone="accent">{t('txt_this_browser')}</SettingsTag>}
                    {device.online && <SettingsTag tone="ok">{t('txt_online')}</SettingsTag>}
                  </>
                )}
                help={deviceHelp(device)}
              >
                {entries.length > 0 && (
                  <button type="button" className="explorer-icon-btn" aria-haspopup="menu" title={t('txt_more_actions')} aria-label={`${t('txt_more_actions')}: ${name}`} onClick={(event) => setMenu(anchoredMenu(event, entries))}>
                    <MoreHorizontal size={16} />
                  </button>
                )}
              </SettingsRow>
            );
          })}
          {props.devices.length === 0 && (props.loading
            ? <LoadingState lines={3} compact />
            : <SettingsEmpty>{t('txt_no_devices_found')}</SettingsEmpty>)}
        </SettingsGroup>

        <SettingsGroup title={t('txt_all_devices')}>
          <SettingsRow title={t('txt_revoke_all_trusted_devices')} help={t('txt_revoke_all_trust_help')}>
            <button type="button" className="btn btn-secondary small" aria-label={t('txt_revoke_all_trusted_devices')} onClick={props.onRevokeAll}>{t('txt_revoke_trust')}</button>
          </SettingsRow>
          <SettingsRow title={t('txt_remove_all_devices')} help={t('txt_remove_all_devices_help')}>
            <button type="button" className="btn btn-danger small" aria-label={t('txt_remove_all_devices')} onClick={props.onRemoveAll}>{t('txt_remove')}</button>
          </SettingsRow>
        </SettingsGroup>
      </SettingsFrame>
      {menu && <PopoverMenu {...menu} onClose={() => setMenu(null)} />}

      <ConfirmDialog
        open={!!editingDevice}
        title={t('txt_device_note')}
        message={t('txt_replace_device_name_with_note')}
        confirmText={t('txt_save')}
        cancelText={t('txt_cancel')}
        showIcon={false}
        confirmDisabled={savingNote}
        cancelDisabled={savingNote}
        onConfirm={() => void handleSaveDeviceNote()}
        onCancel={() => {
          if (savingNote) return;
          setEditingDevice(null);
          setDeviceNote('');
        }}
      >
        <label className="field">
          <span>{t('txt_device_note')}</span>
          <input
            className="input"
            maxLength={128}
            value={deviceNote}
            onInput={(e) => setDeviceNote((e.currentTarget as HTMLInputElement).value)}
          />
          {editingDevice && (
            <span className="field-help">
              {[
                editingDevice.systemName,
                `${t('txt_added')}: ${formatSettingsDate(editingDevice.creationDate)}`,
                editingDevice.identifier,
              ].filter(Boolean).join(' · ')}
            </span>
          )}
        </label>
      </ConfirmDialog>
    </>
  );
}
