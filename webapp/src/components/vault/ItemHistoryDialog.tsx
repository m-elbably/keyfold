import { useEffect, useMemo, useState } from 'preact/hooks';
import { Eye, EyeOff, History, RotateCcw } from 'lucide-preact';
import ModalFrame from '@/components/vault/ModalFrame';
import { SecretText, mask } from '@/components/vault/explorer-shared';
import { formatHistoryTime } from '@/components/vault/vault-page-helpers';
import type { VaultItemVersion } from '@/hooks/useVaultSendActions';
import { cipherFieldValues, diffCipherFields, itemHistoryStates, lineDiff, type CipherFieldChange } from '@/lib/cipher-diff';
import type { Cipher } from '@/lib/types';
import { t } from '@/lib/i18n';

interface ItemHistoryDialogProps {
  // One item, or the same secret in several environments to switch between.
  items: Array<{ cipher: Cipher; label: string }>;
  onClose: () => void;
  onLoad: (cipher: Cipher) => Promise<VaultItemVersion[]>;
  onRestore: (cipher: Cipher, versionId: string) => Promise<void>;
}

// Notes are hidden in the item view until revealed, so they are here too.
const isHidden = (field: { key: string; secret: boolean }) => field.secret || field.key === 'notes';

function Value(props: { value: string; hidden: boolean; secret: boolean }) {
  if (!props.value) return <span className="item-history-empty-value">—</span>;
  if (props.hidden) return <span className="secret-text">{mask(props.value)}</span>;
  return props.secret ? <SecretText value={props.value} /> : <span className="item-history-text">{props.value}</span>;
}

function ChangeLines({ change, hidden }: { change: CipherFieldChange; hidden: boolean }) {
  // Hidden values still show whether something was added, removed or replaced.
  const lines = hidden
    ? [
        ...(change.before ? [{ kind: 'removed' as const, text: mask(change.before) }] : []),
        ...(change.after ? [{ kind: 'added' as const, text: mask(change.after) }] : []),
      ]
    : lineDiff(change.before, change.after);
  return (
    <div className="history-diff">
      {lines.map((line, index) => {
        const text = line.text || ' ';
        if (line.kind === 'removed') return <del key={index}>{text}</del>;
        if (line.kind === 'added') return <ins key={index}>{text}</ins>;
        return <span key={index}>{line.kind === 'gap' ? '⋯' : text}</span>;
      })}
    </div>
  );
}

// Every kept state of an item, newest first: what each save changed, and the fields as they were.
export default function ItemHistoryDialog(props: ItemHistoryDialogProps) {
  const [itemIndex, setItemIndex] = useState(0);
  const [versions, setVersions] = useState<VaultItemVersion[] | null>(null);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const { cipher } = props.items[itemIndex] || props.items[0];

  useEffect(() => {
    let active = true;
    setVersions(null);
    setError('');
    setSelectedId('');
    setConfirming(false);
    props.onLoad(cipher)
      .then((list) => active && setVersions(list))
      .catch((err) => active && setError(err instanceof Error ? err.message : t('txt_item_history_load_failed')));
    return () => { active = false; };
  }, [cipher.id]);

  const states = useMemo(() => {
    const labels = { name: t('txt_name'), notes: t('txt_notes'), websites: t('txt_websites') };
    return itemHistoryStates([
      // The id '' stands for the item as it is now.
      { id: '', savedAt: cipher.revisionDate, fields: cipherFieldValues(cipher, labels) },
      ...(versions || []).map((version) => ({ id: version.id, savedAt: version.createdAt, fields: cipherFieldValues(version.cipher, labels) })),
    ]);
  }, [versions, cipher]);
  const selected = states.find((state) => state.id === selectedId) || states[0];
  const changedKeys = new Set(selected.changes?.map((change) => change.key));
  const unchanged = selected.fields.filter((field) => field.value && !changedKeys.has(field.key));
  const canReveal = [...(selected.changes || []), ...unchanged].some(isHidden);
  // A copy can match the item again after a restore; there is nothing to bring back then.
  const canRestore = !!selected.id && diffCipherFields(selected.fields, states[0].fields).length > 0;

  async function restore() {
    setRestoring(true);
    try {
      await props.onRestore(cipher, selected.id);
      props.onClose();
    } catch {
      // The action already showed the error; keep the dialog open to try again.
      setRestoring(false);
    }
  }

  const fieldList = unchanged.length > 0 && (
    <dl className="history-fields">
      {unchanged.map((field) => (
        <div key={field.key}>
          <dt>{field.label}</dt>
          <dd><Value value={field.value} hidden={isHidden(field) && !revealed} secret={field.secret} /></dd>
        </div>
      ))}
    </dl>
  );

  const ready = !error && !!versions && states.length > 1;
  return (
    <ModalFrame
      wide
      title={t('txt_item_history')}
      onClose={() => !restoring && props.onClose()}
      onSubmit={() => undefined}
      headExtra={props.items.length > 1 ? (
        <div className="segmented" role="group" aria-label={t('txt_environments')}>
          {props.items.map((item, index) => (
            <button key={item.cipher.id} type="button" disabled={restoring} aria-pressed={index === itemIndex} className={index === itemIndex ? 'active' : ''} onClick={() => setItemIndex(index)}>
              {item.label}
            </button>
          ))}
        </div>
      ) : <span className="history-item-name">{cipher.decName}</span>}
      footer={confirming ? (
        <>
          <span className="history-confirm" role="alert">{t('txt_restore_version_confirm')}</span>
          <button type="button" className="btn btn-secondary" disabled={restoring} onClick={() => setConfirming(false)}>{t('txt_cancel')}</button>
          <button type="button" className="btn btn-primary" disabled={restoring} onClick={() => void restore()}>{t('txt_restore')}</button>
        </>
      ) : (
        <>
          {ready && canReveal && (
            <button type="button" className="btn btn-secondary" aria-pressed={revealed} onClick={() => setRevealed((value) => !value)}>
              {revealed ? <EyeOff size={14} className="btn-icon" /> : <Eye size={14} className="btn-icon" />}
              {revealed ? t('txt_hide') : t('txt_env_show_values')}
            </button>
          )}
          <span className="explorer-scope-spacer" />
          {ready && canRestore && (
            <button type="button" className="btn btn-primary" onClick={() => setConfirming(true)}>
              <RotateCcw size={14} className="btn-icon" /> {t('txt_restore_this_version')}
            </button>
          )}
        </>
      )}
    >
      {!ready ? (
        <div className={`item-history-state ${error ? 'error' : ''}`} role={error ? 'alert' : undefined}>
          {!error && versions && <History size={20} aria-hidden="true" />}
          <span>{error || (versions ? t('txt_item_history_empty') : t('txt_loading'))}</span>
        </div>
      ) : (
        <div className="history-panes">
          <ol className="history-versions">
            {states.map((state) => (
              <li key={state.id}>
                <button
                  type="button"
                  aria-current={state === selected ? 'true' : undefined}
                  disabled={restoring}
                  onClick={() => { setSelectedId(state.id); setConfirming(false); }}
                >
                  <strong>{state.id ? formatHistoryTime(state.savedAt) : t('txt_current_version')}</strong>
                  {!state.id && <span>{formatHistoryTime(state.savedAt)}</span>}
                  <span>{state.changes ? state.changes.map((change) => change.label).join(', ') : t('txt_item_history_oldest')}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="history-detail">
            {selected.changes ? (
              <>
                <h3>{t('txt_item_history_changed')}</h3>
                {selected.changes.map((change) => (
                  <section key={change.key} aria-label={change.label}>
                    <h4>{change.label}</h4>
                    <ChangeLines change={change} hidden={isHidden(change) && !revealed} />
                  </section>
                ))}
                {unchanged.length > 0 && (
                  <details key={selected.id}>
                    <summary>{t('txt_item_history_unchanged', { count: unchanged.length })}</summary>
                    {fieldList}
                  </details>
                )}
              </>
            ) : (
              <>
                <h3>{t('txt_item_history_oldest')}</h3>
                {fieldList}
              </>
            )}
          </div>
        </div>
      )}
    </ModalFrame>
  );
}
