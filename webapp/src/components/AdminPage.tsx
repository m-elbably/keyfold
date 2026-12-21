import { useState } from 'preact/hooks';
import { ChevronLeft, ChevronRight, Link2, MoreHorizontal, Trash2, UserCheck, UserX } from 'lucide-preact';
import LoadingState from '@/components/LoadingState';
import { RefreshButton, SettingsEmpty, SettingsField, SettingsFrame, SettingsGroup, SettingsRow, SettingsTag, formatSettingsDate } from '@/components/SettingsLayout';
import { CopyIconButton, PopoverMenu, anchoredMenu, type MenuEntry, type MenuState } from '@/components/vault/explorer-shared';
import type { AdminInvite, AdminUser } from '@/lib/types';
import { t } from '@/lib/i18n';

interface AdminPageProps {
  currentUserId: string;
  users: AdminUser[];
  invites: AdminInvite[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onCreateInvite: (hours: number) => Promise<void>;
  onDeleteInvalidInvites: () => Promise<void>;
  onDeleteAllInvites: () => Promise<void>;
  onToggleUserStatus: (userId: string, currentStatus: 'active' | 'banned') => Promise<void>;
  onDeleteUser: (userId: string) => Promise<void>;
  onDeleteInvite: (code: string) => Promise<void>;
}

export default function AdminPage(props: AdminPageProps) {
  const [inviteHours, setInviteHours] = useState(168);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [menu, setMenu] = useState<MenuState | null>(null);
  const totalPages = Math.max(1, Math.ceil(props.invites.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedInvites = props.invites.slice((safePage - 1) * pageSize, safePage * pageSize);

  const roleText = (role: string) => {
    const normalized = String(role || '').toLowerCase();
    if (normalized === 'admin') return t('txt_role_admin');
    if (normalized === 'user') return t('txt_role_user');
    return role || '-';
  };

  const statusText = (status: string) => {
    const normalized = String(status || '').toLowerCase();
    if (normalized === 'active') return t('txt_status_active');
    if (normalized === 'banned') return t('txt_status_banned');
    if (normalized === 'inactive') return t('txt_status_inactive');
    return status || '-';
  };

  const statusTag = (status: string) => {
    const normalized = String(status || '').toLowerCase();
    return <SettingsTag tone={normalized === 'active' ? 'ok' : normalized === 'banned' ? 'bad' : undefined}>{statusText(status)}</SettingsTag>;
  };

  const normalizeToggleableStatus = (status: string): 'active' | 'banned' | null => {
    const normalized = String(status || '').toLowerCase();
    if (normalized === 'active' || normalized === 'banned') return normalized;
    return null;
  };

  const userMenu = (user: AdminUser): MenuEntry[] => {
    const status = normalizeToggleableStatus(user.status);
    const entries: MenuEntry[] = [];
    if (user.id !== props.currentUserId && status) {
      entries.push({
        label: status === 'active' ? t('txt_ban') : t('txt_unban'),
        icon: status === 'active' ? <UserX size={14} /> : <UserCheck size={14} />,
        group: 'status',
        onSelect: () => void props.onToggleUserStatus(user.id, status),
      });
    }
    if (user.role !== 'admin') {
      entries.push({ label: t('txt_delete'), icon: <Trash2 size={14} />, group: 'delete', danger: true, onSelect: () => void props.onDeleteUser(user.id) });
    }
    return entries;
  };

  const menuButton = (label: string, entries: MenuEntry[]) => entries.length > 0 && (
    <button type="button" className="explorer-icon-btn" aria-haspopup="menu" title={t('txt_more_actions')} aria-label={`${t('txt_more_actions')}: ${label}`} onClick={(event) => setMenu(anchoredMenu(event, entries))}>
      <MoreHorizontal size={16} />
    </button>
  );

  return (
    <SettingsFrame title={t('txt_users')}>
      {!!props.error && <div className="settings-error" role="alert">{props.error}</div>}
      <SettingsGroup title={t('txt_accounts')} action={<RefreshButton busy={props.loading} onClick={props.onRefresh} />}>
        {props.users.map((user) => (
          <SettingsRow
            key={user.id}
            lead={<span className="settings-icon round" aria-hidden="true">{(user.name || user.email || '?')[0].toUpperCase()}</span>}
            title={user.name || user.email}
            help={user.name ? user.email : undefined}
            tags={(
              <>
                {String(user.role).toLowerCase() !== 'user' && <SettingsTag tone="accent">{roleText(user.role)}</SettingsTag>}
                {String(user.status).toLowerCase() !== 'active' && statusTag(user.status)}
              </>
            )}
          >
            {menuButton(user.email, userMenu(user))}
          </SettingsRow>
        ))}
        {!props.users.length && (props.loading ? <LoadingState lines={3} compact /> : <SettingsEmpty>{t('txt_no_users_found')}</SettingsEmpty>)}
      </SettingsGroup>

      <SettingsGroup
        title={t('txt_invites')}
        action={props.invites.length > 0 && menuButton(t('txt_invites'), [
          { label: t('txt_delete_invalid_invites'), icon: <Trash2 size={14} />, onSelect: () => void props.onDeleteInvalidInvites() },
          { label: t('txt_delete_all_invites'), icon: <Trash2 size={14} />, danger: true, onSelect: () => void props.onDeleteAllInvites() },
        ])}
      >
        <div className="settings-row-split">
          <SettingsField title={t('txt_invite_validity_hours')}>
            <input
              className="input settings-number"
              type="number"
              value={inviteHours}
              min={1}
              max={720}
              onInput={(e) => setInviteHours(Number((e.currentTarget as HTMLInputElement).value || 168))}
            />
          </SettingsField>
          <button type="button" className="btn btn-primary small" onClick={() => void props.onCreateInvite(inviteHours)}>{t('txt_create_timed_invite')}</button>
        </div>
        {pagedInvites.map((invite) => (
          <SettingsRow
            key={invite.code}
            title={<code>{invite.code}</code>}
            tags={statusTag(invite.status)}
            help={invite.expiresAt ? t('txt_expires_value', { value: formatSettingsDate(invite.expiresAt) }) : undefined}
          >
            <CopyIconButton label={t('txt_copy_link')} icon={<Link2 size={15} />} getValue={() => invite.inviteLink || ''} />
            <button type="button" className="explorer-icon-btn danger" title={t('txt_delete')} aria-label={`${t('txt_delete')}: ${invite.code}`} onClick={() => void props.onDeleteInvite(invite.code)}>
              <Trash2 size={15} />
            </button>
          </SettingsRow>
        ))}
        {!props.invites.length && (props.loading ? <LoadingState lines={3} compact /> : <SettingsEmpty>{t('txt_no_invites_found')}</SettingsEmpty>)}
      </SettingsGroup>
      {totalPages > 1 && (
        <div className="settings-pager">
          <button type="button" className="explorer-icon-btn" disabled={safePage <= 1} title={t('txt_prev')} aria-label={t('txt_prev')} onClick={() => setPage(safePage - 1)}><ChevronLeft size={16} /></button>
          <span>{safePage} / {totalPages}</span>
          <button type="button" className="explorer-icon-btn" disabled={safePage >= totalPages} title={t('txt_next')} aria-label={t('txt_next')} onClick={() => setPage(safePage + 1)}><ChevronRight size={16} /></button>
        </div>
      )}
      {menu && <PopoverMenu {...menu} onClose={() => setMenu(null)} />}
    </SettingsFrame>
  );
}
