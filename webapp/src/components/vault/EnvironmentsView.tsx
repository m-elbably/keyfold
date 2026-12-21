import { useMemo, useState } from 'preact/hooks';
import { ChevronLeft, Clipboard, Columns3, Copy, Eye, EyeOff, History, Layers, Lock, MoreHorizontal, Pencil } from 'lucide-preact';
import { anchoredMenu, CopyIconButton, PopoverMenu, SecretText, type MenuState } from '@/components/vault/explorer-shared';
import ItemHistoryDialog from '@/components/vault/ItemHistoryDialog';
import type { VaultItemVersion } from '@/hooks/useVaultSendActions';
import { cipherDotenv, copyToClipboard } from '@/components/vault/vault-page-helpers';
import { cipherFieldValues, compareCipherFields } from '@/lib/cipher-diff';
import type { Cipher } from '@/lib/types';
import { t } from '@/lib/i18n';

export interface EnvironmentColumn {
  cipher: Cipher;
  label: string;
}

// The table always works on items as they lie in the vault: one that asks for the master
// password is unlocked in its own view, not here.
export const isEnvironmentLocked = (cipher: Cipher): boolean => Number(cipher.reprompt || 0) === 1;

interface EnvironmentsViewProps {
  environments: EnvironmentColumn[];
  folderName: (id: string | null | undefined) => string;
  onBack: () => void;
  onOpenEnvironment: (cipherId: string) => void;
  onEdit: () => void;
  onEditItem: (cipherId: string) => void;
  onCompare: () => void;
  onLoadVersions: (cipher: Cipher) => Promise<VaultItemVersion[]>;
  onRestoreVersion: (cipher: Cipher, versionId: string) => Promise<void>;
}

// One secret across its environments: a row per variable, a column per environment.
export default function EnvironmentsView(props: EnvironmentsViewProps) {
  const { environments } = props;
  const [revealed, setRevealed] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const open = environments.filter(({ cipher }) => !isEnvironmentLocked(cipher));
  const rows = useMemo(() => {
    const labels = { name: t('txt_name'), notes: t('txt_notes'), websites: t('txt_websites') };
    return compareCipherFields(open.map(({ cipher }) => cipherFieldValues(cipher, labels)));
  }, [environments]);

  const path = props.folderName(environments[0].cipher.folderId).split('/').slice(0, -1);
  const names = new Intl.ListFormat(document.documentElement.lang || undefined, { type: 'conjunction' }).format(environments.map((env) => env.label));

  return (
    <div className="detail-doc environments-doc">
      <button type="button" className="environments-back" onClick={props.onBack}>
        <ChevronLeft size={15} aria-hidden="true" /> {path[path.length - 1] || t('txt_back')}
      </button>
      <header className="detail-hero">
        <span className="detail-hero-icon" aria-hidden="true"><Layers size={20} /></span>
        <div className="detail-hero-main">
          <h2 className="detail-hero-title">{environments[0].cipher.decName || t('txt_no_name')}</h2>
          <div className="detail-hero-meta">{t('txt_variables_across', { count: rows.length, environments: names })}</div>
        </div>
        <div className="detail-toolbar" role="toolbar" aria-label={t('txt_more_actions')}>
          <button type="button" className="btn btn-secondary small" aria-pressed={revealed} onClick={() => setRevealed((value) => !value)}>
            {revealed ? <EyeOff size={14} className="btn-icon" /> : <Eye size={14} className="btn-icon" />}
            {revealed ? t('txt_hide') : t('txt_env_show_values')}
          </button>
          {open.length > 0 && <button type="button" className="btn btn-secondary small detail-edit" onClick={props.onEdit}>{t('txt_edit')}</button>}
          <button
            type="button"
            className="explorer-icon-btn"
            title={t('txt_more_actions')}
            aria-label={t('txt_more_actions')}
            aria-haspopup="menu"
            onClick={(event) => setMenu(anchoredMenu(event as unknown as MouseEvent, [
              { label: t('txt_compare'), icon: <Columns3 size={15} />, group: 'compare', onSelect: props.onCompare },
              ...(open.length ? [{ label: t('txt_item_history'), icon: <History size={15} />, group: 'compare', onSelect: () => setHistoryOpen(true) }] : []),
              ...environments.map(({ cipher, label }) => ({
                label: t('txt_edit_name', { name: label }),
                icon: <Pencil size={15} />,
                group: 'edit',
                onSelect: () => props.onEditItem(cipher.id),
              })),
            ]))}
          >
            <MoreHorizontal size={17} />
          </button>
        </div>
      </header>

      <div className="detail-card environments-scroll">
        <table className="environments-table">
          <thead>
            <tr>
              <th scope="col">{t('txt_variable')}</th>
              {environments.map(({ cipher, label }) => (
                <th key={cipher.id} scope="col">
                  <button type="button" title={t('txt_open')} onClick={() => props.onOpenEnvironment(cipher.id)}>
                    {isEnvironmentLocked(cipher) && <Lock size={12} aria-label={t('txt_master_password_reprompt_2')} />} {label}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              let next = 0;
              return (
                <tr key={row.key}>
                  <th scope="row">{row.label}</th>
                  {environments.map(({ cipher }) => {
                    if (isEnvironmentLocked(cipher)) {
                      return <td key={cipher.id}><Lock size={12} className="muted" aria-label={t('txt_master_password_reprompt_2')} /></td>;
                    }
                    const value = row.values[next++];
                    // Missing and empty look alike on purpose: either way there is no value yet.
                    if (!value) return <td key={cipher.id} className="not-set">{t('txt_not_set')}</td>;
                    return (
                      <td key={cipher.id}>
                        <span className="compare-cell">
                          {row.secret
                            ? revealed ? <SecretText value={value} /> : <span className="secret-mask">{'•'.repeat(10)}</span>
                            : <span className="environments-value" title={value}>{value}</span>}
                          <CopyIconButton label={t('txt_copy')} icon={<Clipboard size={13} />} getValue={() => value} />
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {open.some(({ cipher }) => cipherDotenv(cipher)) && (
        <div className="environments-foot">
          <span>{t('txt_copy_as_env')}</span>
          {open.map(({ cipher, label }) => (
            <button key={cipher.id} type="button" className="btn btn-secondary small" onClick={() => copyToClipboard(cipherDotenv(cipher))}>
              <Copy size={14} className="btn-icon" /> {label}
            </button>
          ))}
        </div>
      )}
      {open.length > 0 && (
        <p className="detail-hint">
          <button type="button" className="password-history-link" onClick={() => setHistoryOpen(true)}>{t('txt_item_history')}</button>
        </p>
      )}
      {historyOpen && (
        <ItemHistoryDialog items={open} onClose={() => setHistoryOpen(false)} onLoad={props.onLoadVersions} onRestore={props.onRestoreVersion} />
      )}
      {menu && <PopoverMenu {...menu} onClose={() => setMenu(null)} />}
    </div>
  );
}
