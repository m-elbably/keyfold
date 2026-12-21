import { useState } from 'preact/hooks';
import { RefreshButton, SettingsEmpty, SettingsGroup, SettingsRow, formatSettingsDate } from '@/components/SettingsLayout';
import type { AuthRequest } from '@/lib/types';
import { t } from '@/lib/i18n';

interface PendingAuthRequestsPanelProps {
  pendingAuthRequests: AuthRequest[];
  pendingAuthRequestsLoading: boolean;
  pendingAuthRequestsRefreshing?: boolean;
  onRefreshPendingAuthRequests: () => Promise<void>;
  onApproveAuthRequest: (request: AuthRequest) => Promise<void>;
  onDenyAuthRequest: (request: AuthRequest) => Promise<void>;
}

export default function PendingAuthRequestsPanel(props: PendingAuthRequestsPanelProps) {
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  async function answer(request: AuthRequest, action: (request: AuthRequest) => Promise<void>): Promise<void> {
    if (submittingId) return;
    setSubmittingId(request.id);
    try {
      await action(request);
    } finally {
      setSubmittingId(null);
    }
  }

  return (
    <SettingsGroup
      title={t('txt_pending_device_logins')}
      action={(
        <RefreshButton
          label={`${t('txt_refresh')}: ${t('txt_pending_device_logins')}`}
          busy={props.pendingAuthRequestsLoading || props.pendingAuthRequestsRefreshing}
          onClick={() => void props.onRefreshPendingAuthRequests()}
        />
      )}
    >
      {props.pendingAuthRequests.length === 0 && (
        <SettingsEmpty>{props.pendingAuthRequestsLoading ? t('txt_loading') : t('txt_no_pending_device_logins')}</SettingsEmpty>
      )}
      {props.pendingAuthRequests.map((request) => (
        <SettingsRow
          key={request.id}
          title={request.requestDeviceType || t('txt_unknown_device')}
          help={(
            <>
              {request.requestDeviceIdentifier} · {t('txt_created_value', { value: formatSettingsDate(request.creationDate) })}
              <code className="settings-code">{request.fingerprintPhrase || t('txt_dash')}</code>
            </>
          )}
        >
          <button type="button" className="btn btn-secondary small" disabled={!!submittingId} onClick={() => void answer(request, props.onDenyAuthRequest)}>
            {t('txt_deny')}
          </button>
          <button type="button" className="btn btn-primary small" disabled={!!submittingId} onClick={() => void answer(request, props.onApproveAuthRequest)}>
            {submittingId === request.id ? t('txt_approving') : t('txt_approve')}
          </button>
        </SettingsRow>
      ))}
    </SettingsGroup>
  );
}
