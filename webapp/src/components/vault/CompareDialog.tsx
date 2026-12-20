import { createPortal } from 'preact/compat';
import { useMemo, useState } from 'preact/hooks';
import { Clipboard, Columns3, Eye, EyeOff, Lock, Plus, X } from 'lucide-preact';
import { useDialogLifecycle } from '@/components/ConfirmDialog';
import { CopyIconButton, PopoverMenu, SecretText, anchoredMenu, type MenuState } from '@/components/vault/explorer-shared';
import { cipherFieldValues, compareCipherFields, missingFieldFillOptions, type CompareStatus } from '@/lib/cipher-diff';
import type { Cipher, CustomFieldType } from '@/lib/types';
import { t } from '@/lib/i18n';

export interface CompareColumn {
  cipher: Cipher;
  label: string;
}

interface CompareDialogProps {
  title: string;
  columns: CompareColumn[];
  // The one item already unlocked with the master password; other reprompt items stay hidden.
  unlockedCipherId: string | null;
  onOpenItem: (cipherId: string) => void;
  // Adds a custom field to each listed item; resolves once all are saved.
  onAddField: (cipherIds: string[], field: { label: string; value: string; type: CustomFieldType }) => Promise<void>;
  onClose: () => void;
}

const STATUS_KEYS: Record<CompareStatus, string> = {
  same: 'txt_compare_same',
  differs: 'txt_compare_differs',
  missing: 'txt_compare_missing',
};

// Items side by side, one row per field, marking what differs or is missing between them.
export default function CompareDialog(props: CompareDialogProps) {
  useDialogLifecycle(true, props.onClose);
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const [revealAll, setRevealAll] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [filling, setFilling] = useState(false);

  const locked = props.columns.map(({ cipher }) => Number(cipher.reprompt || 0) === 1 && cipher.id !== props.unlockedCipherId);
  const rows = useMemo(() => {
    const labels = { name: t('txt_name'), notes: t('txt_notes'), websites: t('txt_websites') };
    // Locked items take no part: comparing them would tell whether their hidden values match.
    const open = props.columns.filter((_, index) => !locked[index]);
    return compareCipherFields(open.map(({ cipher }) => cipherFieldValues(cipher, labels))).map((row) => {
      let next = 0;
      return { ...row, values: locked.map((isLocked) => (isLocked ? undefined : row.values[next++])) };
    });
  }, [props.columns, props.unlockedCipherId]);
  const shown = onlyDifferences ? rows.filter((row) => row.status !== 'same') : rows;
  const differing = rows.filter((row) => row.status !== 'same').length;
  const ciphers = props.columns.map((column) => column.cipher);

  // Deleted items are not edited from here; restore them first.
  const fillable = (index: number) => !ciphers[index].deletedDate;

  function openFillMenu(event: MouseEvent, row: (typeof rows)[number], targets: number[]) {
    const name = row.label;
    const entries = missingFieldFillOptions(row, ciphers).map((option) => ({
      label: option.from === null
        ? t('txt_compare_fill_empty')
        : t('txt_compare_fill_from', { env: props.columns[option.from].label }),
      icon: <Plus size={14} />,
      onSelect: () => {
        setFilling(true);
        props.onAddField(targets.map((index) => ciphers[index].id), { label: name, value: option.value, type: option.type })
          .catch(() => { /* The action already showed the error. */ })
          .finally(() => setFilling(false));
      },
    }));
    setMenu(anchoredMenu(event, entries));
  }

  return createPortal(
    <div className="dialog-mask open" onClick={(event) => event.target === event.currentTarget && props.onClose()}>
      <section className="dialog-card compare-dialog open" role="dialog" aria-modal="true" aria-label={props.title}>
        <div className="password-history-head">
          <h3 className="dialog-title">{props.title}</h3>
          <button type="button" className="password-history-close" aria-label={t('txt_close')} onClick={props.onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="compare-toolbar">
          <span className="compare-summary">
            {differing ? t('txt_compare_summary', { count: differing, total: rows.length }) : t('txt_compare_all_same')}
          </span>
          <label className="compare-toggle">
            <input type="checkbox" checked={onlyDifferences} onInput={(e) => setOnlyDifferences((e.currentTarget as HTMLInputElement).checked)} />
            {t('txt_compare_only_differences')}
          </label>
          <button type="button" className="btn btn-secondary small" onClick={() => setRevealAll((value) => !value)}>
            {revealAll ? <EyeOff size={14} className="btn-icon" /> : <Eye size={14} className="btn-icon" />}
            {revealAll ? t('txt_hide') : t('txt_reveal')}
          </button>
        </div>

        <div className="compare-scroll">
          <table className="item-history-table compare-table">
            <thead>
              <tr>
                <th />
                {props.columns.map(({ cipher, label }, index) => (
                  <th key={cipher.id}>
                    <button type="button" className="compare-column-link" title={t('txt_open')} onClick={() => props.onOpenItem(cipher.id)}>
                      {locked[index] && <Lock size={12} />} {label}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.key} className={`compare-row ${row.status}`}>
                  <th scope="row"><div className="compare-row-head">
                    <span className="compare-field-label">{row.label}</span>
                    <span className={`compare-badge ${row.status}`}>{t(STATUS_KEYS[row.status])}</span>
                    {(() => {
                      const targets = row.values.flatMap((value, index) => (value === null && fillable(index) ? [index] : []));
                      if (targets.length < 2 || !missingFieldFillOptions(row, ciphers).length) return null;
                      return (
                        <button type="button" className="compare-fill-all" disabled={filling} onClick={(event) => openFillMenu(event as unknown as MouseEvent, row, targets)}>
                          {t('txt_compare_fill_all', { count: targets.length })}
                        </button>
                      );
                    })()}
                  </div></th>
                  {row.values.map((value, index) => (
                    <td key={props.columns[index].cipher.id} className={value === null ? 'compare-cell-missing' : undefined}>
                      {value === undefined ? (
                        <span className="item-history-empty-value" title={t('txt_master_password_reprompt_2')}><Lock size={12} /></span>
                      ) : value === null ? (
                        fillable(index) && missingFieldFillOptions(row, ciphers).length ? (
                          <button
                            type="button"
                            className="compare-fill"
                            disabled={filling}
                            aria-label={t('txt_compare_add_to', { name: row.label, env: props.columns[index].label })}
                            onClick={(event) => openFillMenu(event as unknown as MouseEvent, row, [index])}
                          >
                            <Plus size={12} /> {t('txt_add')}
                          </button>
                        ) : <span className="item-history-empty-value">—</span>
                      ) : value === '' ? (
                        <span className="item-history-empty-value compare-empty">{t('txt_compare_empty')}</span>
                      ) : (
                        <span className="compare-cell">
                          {row.secret && !revealAll
                            ? <span className="secret-text">{'•'.repeat(10)}</span>
                            : row.secret ? <SecretText value={value} /> : <span className="item-history-text">{value}</span>}
                          <CopyIconButton label={t('txt_copy')} icon={<Clipboard size={12} />} getValue={() => value} />
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && (
            <div className="item-history-state">
              <Columns3 size={20} />
              <span>{t('txt_compare_all_same')}</span>
            </div>
          )}
        </div>
      </section>
      {menu && <PopoverMenu {...menu} onClose={() => setMenu(null)} />}
    </div>,
    document.body
  );
}
