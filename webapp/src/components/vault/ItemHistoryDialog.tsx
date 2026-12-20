import { createPortal } from 'preact/compat';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { ChevronRight, Eye, EyeOff, History, RotateCcw, X } from 'lucide-preact';
import { useDialogLifecycle } from '@/components/ConfirmDialog';
import { SecretText, mask } from '@/components/vault/explorer-shared';
import { formatHistoryTime } from '@/components/vault/vault-page-helpers';
import type { VaultItemVersion } from '@/hooks/useVaultSendActions';
import { cipherFieldValues, diffCipherFields, type CipherFieldChange } from '@/lib/cipher-diff';
import type { Cipher } from '@/lib/types';
import { t } from '@/lib/i18n';

interface ItemHistoryDialogProps {
  cipher: Cipher;
  onClose: () => void;
  onLoad: () => Promise<VaultItemVersion[]>;
  onRestore: (versionId: string) => Promise<void>;
}

function HistoryValue(props: { change: CipherFieldChange; value: string; revealed: boolean }) {
  if (!props.value) return <span className="item-history-empty-value">—</span>;
  if (props.change.secret && !props.revealed) return <span className="secret-text">{mask(props.value)}</span>;
  return props.change.secret ? <SecretText value={props.value} /> : <span className="item-history-text">{props.value}</span>;
}

// Earlier saved copies of one item, each compared with the item as it is now.
export default function ItemHistoryDialog(props: ItemHistoryDialogProps) {
  useDialogLifecycle(true, props.onClose);
  const [versions, setVersions] = useState<VaultItemVersion[] | null>(null);
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState('');
  const [confirmId, setConfirmId] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    props.onLoad()
      .then((list) => {
        if (!active) return;
        setVersions(list);
        setExpandedId(list[0]?.id || '');
      })
      .catch((err) => active && setError(err instanceof Error ? err.message : t('txt_item_history_load_failed')));
    return () => { active = false; };
  }, []);

  const labels = { name: t('txt_name'), notes: t('txt_notes'), websites: t('txt_websites') };
  const rows = useMemo(() => {
    const current = cipherFieldValues(props.cipher, labels);
    return (versions || []).map((version) => ({
      version,
      changes: diffCipherFields(cipherFieldValues(version.cipher, labels), current),
    }));
  }, [versions, props.cipher]);

  async function restore(versionId: string) {
    setRestoring(true);
    try {
      await props.onRestore(versionId);
      props.onClose();
    } catch {
      // The action already showed the error; keep the dialog open to try again.
      setRestoring(false);
    }
  }

  return createPortal(
    <div className="dialog-mask open" onClick={(event) => event.target === event.currentTarget && props.onClose()}>
      <section className="dialog-card item-history-dialog open" role="dialog" aria-modal="true" aria-label={t('txt_item_history')}>
        <div className="password-history-head">
          <h3 className="dialog-title">{t('txt_item_history')}</h3>
          <button type="button" className="password-history-close" aria-label={t('txt_close')} onClick={props.onClose}>
            <X size={18} />
          </button>
        </div>

        {error && <div className="item-history-state error">{error}</div>}
        {!error && !versions && <div className="item-history-state">{t('txt_loading')}</div>}
        {!error && versions?.length === 0 && (
          <div className="item-history-state">
            <History size={20} />
            <span>{t('txt_item_history_empty')}</span>
          </div>
        )}

        {rows.length > 0 && (
          <ol className="item-history-list">
            {rows.map(({ version, changes }) => {
              const expanded = expandedId === version.id;
              return (
                <li key={version.id} className={`item-history-entry${expanded ? ' expanded' : ''}`}>
                  <button
                    type="button"
                    className="item-history-row"
                    aria-expanded={expanded}
                    onClick={() => { setExpandedId(expanded ? '' : version.id); setConfirmId(''); }}
                  >
                    <ChevronRight size={14} className="item-history-chevron" />
                    <span className="item-history-time">{t('txt_item_history_saved', { time: formatHistoryTime(version.createdAt) })}</span>
                    <span className="item-history-summary">
                      {changes.length
                        ? t('txt_item_history_differs', { fields: changes.map((change) => change.label).join(', ') })
                        : t('txt_item_history_same')}
                    </span>
                  </button>

                  {expanded && (
                    <div className="item-history-body">
                      {changes.length > 0 && (
                        <table className="item-history-table">
                          <thead>
                            <tr>
                              <th />
                              <th>{t('txt_item_history_this_version')}</th>
                              <th>{t('txt_item_history_current')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {changes.map((change) => {
                              const revealKey = `${version.id}:${change.key}`;
                              const isRevealed = !!revealed[revealKey];
                              return (
                                <tr key={change.key}>
                                  <th scope="row">
                                    {change.label}
                                    {change.secret && (
                                      <button
                                        type="button"
                                        className="copy-icon-btn"
                                        aria-label={isRevealed ? t('txt_hide') : t('txt_reveal')}
                                        onClick={() => setRevealed((prev) => ({ ...prev, [revealKey]: !isRevealed }))}
                                      >
                                        {isRevealed ? <EyeOff size={14} /> : <Eye size={14} />}
                                      </button>
                                    )}
                                  </th>
                                  <td><HistoryValue change={change} value={change.before} revealed={isRevealed} /></td>
                                  <td><HistoryValue change={change} value={change.after} revealed={isRevealed} /></td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}

                      {confirmId === version.id ? (
                        <div className="item-history-confirm" role="alert">
                          <span>{t('txt_restore_version_confirm')}</span>
                          <div className="item-history-actions">
                            <button type="button" className="btn btn-secondary small" disabled={restoring} onClick={() => setConfirmId('')}>
                              {t('txt_cancel')}
                            </button>
                            <button type="button" className="btn btn-primary small" disabled={restoring} onClick={() => void restore(version.id)}>
                              <RotateCcw size={14} className="btn-icon" /> {t('txt_restore')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="item-history-actions">
                          <button type="button" className="btn btn-secondary small" disabled={!changes.length} onClick={() => setConfirmId(version.id)}>
                            <RotateCcw size={14} className="btn-icon" /> {t('txt_restore')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>,
    document.body
  );
}
