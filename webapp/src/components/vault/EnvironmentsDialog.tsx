import { useRef, useState } from 'preact/hooks';
import { Eye, EyeOff, Lock, LockOpen, Plus, X } from 'lucide-preact';
import ConfirmDialog from '@/components/ConfirmDialog';
import EnvEditor from '@/components/vault/EnvEditor';
import { isEnvironmentLocked, type EnvironmentColumn } from '@/components/vault/EnvironmentsView';
import ModalFrame from '@/components/vault/ModalFrame';
import { draftFromCipher } from '@/components/vault/vault-page-helpers';
import { duplicateKeys, envFieldsText, parseDotenv, replaceEnvFields } from '@/lib/dotenv';
import { envColumn, envRows, fieldsKey, invalidEnvLabel, setEnvSecret, setEnvValue, type EnvRow } from '@/lib/env-table';
import type { VaultDraftField } from '@/lib/types';
import { t } from '@/lib/i18n';

interface EnvironmentsDialogProps {
  name: string;
  environments: EnvironmentColumn[];
  // Saves one item's fields if it still holds one of the `expected` states, else throws.
  onSave: (cipherId: string, expected: string[], fields: VaultDraftField[]) => Promise<void>;
  onSaved: () => void;
  onClose: () => void;
}

interface EditState {
  // Each environment's fields as of the last time the table was built from them.
  bases: VaultDraftField[][];
  rows: EnvRow[];
}

const columnsOf = ({ bases, rows }: EditState) => bases.map((base, index) => envColumn(rows, index, base));

// Edits one secret's variables in all its environments at once, as a table or as .env text.
export default function EnvironmentsDialog(props: EnvironmentsDialogProps) {
  // Taken once: a background sync must not replace what is being typed.
  const [columns] = useState(() => props.environments.filter(({ cipher }) => !isEnvironmentLocked(cipher)));
  const [initial] = useState<EditState>(() => {
    const bases = columns.map(({ cipher }) => draftFromCipher(cipher).customFields);
    return { bases, rows: envRows(bases) };
  });
  const [state, setState] = useState(initial);
  // What each item may hold in the vault: its original fields, then whatever was saved here.
  const known = useRef(initial.bases.map((base) => [fieldsKey(base)]));
  const [text, setText] = useState<{ column: number; value: string; initial: string } | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const nextId = useRef(0);

  const patchRow = (id: string, patch: (row: EnvRow) => EnvRow) =>
    setState((current) => ({ ...current, rows: current.rows.map((row) => (row.id === id ? patch(row) : row)) }));

  // The edits so far with the open .env text applied, or null when something needs fixing first.
  function settle(): EditState | null {
    const invalid = invalidEnvLabel(state.rows);
    if (invalid !== null) {
      setError(invalid ? t('txt_env_duplicate_keys', { keys: invalid }) : t('txt_field_label_is_required'));
      return null;
    }
    if (!text || text.value === text.initial) {
      setError('');
      return state;
    }
    const duplicates = duplicateKeys(parseDotenv(text.value));
    const fields = columnsOf(state);
    const replaced = replaceEnvFields(fields[text.column], text.value);
    if (duplicates.length || replaced.invalid.length) {
      setError(duplicates.length
        ? t('txt_env_duplicate_keys', { keys: duplicates.join(', ') })
        : t('txt_env_line_invalid', { line: replaced.invalid[0] }));
      return null;
    }
    setError('');
    const bases = fields.map((field, index) => (index === text.column ? replaced.fields : field));
    return { bases, rows: envRows(bases) };
  }

  function show(column: number | null): void {
    const next = settle();
    if (!next) return;
    setState(next);
    if (column === null) {
      setText(null);
      return;
    }
    const value = envFieldsText(columnsOf(next)[column]);
    setText({ column, value, initial: value });
  }

  async function save(): Promise<void> {
    const next = settle();
    if (!next) return;
    setSaving(true);
    try {
      let saved = false;
      // One item at a time. After a failure, saving again skips what already went through.
      for (const [index, fields] of columnsOf(next).entries()) {
        const states = known.current[index];
        const key = fieldsKey(fields);
        if (key === states[states.length - 1]) continue;
        await props.onSave(columns[index].cipher.id, states, fields);
        states.push(key);
        saved = true;
      }
      if (saved) props.onSaved();
      props.onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSaving(false);
    }
  }

  const dirty = (!!text && text.value !== text.initial)
    || JSON.stringify(state.rows.map((row) => [row.label, row.secret])) !== JSON.stringify(envRows(state.bases).map((row) => [row.label, row.secret]))
    || columnsOf(state).some((fields, index) => fieldsKey(fields) !== known.current[index][known.current[index].length - 1]);
  const requestClose = () => {
    if (saving) return;
    if (dirty) setConfirmDiscard(true);
    else props.onClose();
  };

  return (
    <>
      <ModalFrame
        wide
        title={t('txt_edit_name', { name: props.name })}
        onClose={requestClose}
        onSubmit={() => !saving && void save()}
        headExtra={(
          <div className="segmented" role="group" aria-label={t('txt_view')}>
            <button type="button" aria-pressed={!text} className={text ? '' : 'active'} onClick={() => text && show(null)}>{t('txt_table')}</button>
            <button type="button" aria-pressed={!!text} className={text ? 'active' : ''} onClick={() => !text && show(0)}>{t('txt_env_text')}</button>
          </div>
        )}
        footer={(
          <>
            {error && <span className="local-error" role="alert">{error}</span>}
            <span className="explorer-scope-spacer" />
            <button type="button" className="btn btn-secondary" disabled={saving} onClick={requestClose}>{t('txt_cancel')}</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{t('txt_save')}</button>
          </>
        )}
      >
        {text ? (
          <>
            <div className="segmented env-text-tabs" role="group" aria-label={t('txt_environments')}>
              {columns.map(({ cipher, label }, index) => (
                <button key={cipher.id} type="button" aria-pressed={index === text.column} className={index === text.column ? 'active' : ''} onClick={() => index !== text.column && show(index)}>{label}</button>
              ))}
            </div>
            <EnvEditor key={text.column} label={columns[text.column].label} value={text.value} onChange={(value) => setText({ ...text, value })} />
          </>
        ) : (
          <>
            <div className="env-edit-scroll">
              <table className="env-edit-table" style={{ minWidth: `${(columns.length + 1) * 150 + 70}px` }}>
                <thead>
                  <tr>
                    <th scope="col">{t('txt_variable')}</th>
                    {columns.map(({ cipher, label }) => <th key={cipher.id} scope="col">{label}</th>)}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {state.rows.map((row) => (
                    <tr key={row.id}>
                      <td data-label={t('txt_variable')}>
                        <input className="input" aria-label={t('txt_variable')} value={row.label} spellcheck={false} onInput={(event) => {
                          const label = event.currentTarget.value;
                          patchRow(row.id, (current) => ({ ...current, label }));
                        }} />
                      </td>
                      {columns.map(({ cipher, label }, index) => (
                        <td key={cipher.id} data-label={label}>
                          {/* A textarea, since values such as keys span lines and an input would drop the breaks. */}
                          <textarea
                            rows={1}
                            className={`input env-edit-value ${row.secret && !revealed ? 'masked' : ''}`}
                            aria-label={`${row.label} ${label}`}
                            placeholder={t('txt_not_set')}
                            spellcheck={false}
                            autocomplete="off"
                            value={row.cells[index]?.field.value || ''}
                            onInput={(event) => {
                              const value = event.currentTarget.value;
                              patchRow(row.id, (current) => setEnvValue(current, index, value));
                            }}
                          />
                        </td>
                      ))}
                      <td className="env-edit-actions">
                        <button
                          type="button"
                          className={`explorer-icon-btn ${row.secret ? 'on' : ''}`}
                          aria-pressed={row.secret}
                          aria-label={t('txt_hidden')}
                          title={t('txt_hidden')}
                          onClick={() => patchRow(row.id, (current) => setEnvSecret(current, !current.secret))}
                        >
                          {row.secret ? <Lock size={15} /> : <LockOpen size={15} />}
                        </button>
                        <button
                          type="button"
                          className="explorer-icon-btn"
                          aria-label={`${t('txt_remove')} ${row.label}`}
                          title={t('txt_remove')}
                          onClick={() => setState((current) => ({ ...current, rows: current.rows.filter((item) => item.id !== row.id) }))}
                        >
                          <X size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="modal-add-row">
              <button
                type="button"
                className="btn btn-secondary small"
                onClick={() => setState((current) => ({
                  ...current,
                  rows: [...current.rows, { id: `new-${++nextId.current}`, label: '', secret: true, cells: columns.map(() => null) }],
                }))}
              >
                <Plus size={14} className="btn-icon" /> {t('txt_variable')}
              </button>
              <button type="button" className="btn btn-secondary small" aria-pressed={revealed} onClick={() => setRevealed((value) => !value)}>
                {revealed ? <EyeOff size={14} className="btn-icon" /> : <Eye size={14} className="btn-icon" />}
                {revealed ? t('txt_hide') : t('txt_env_show_values')}
              </button>
            </div>
          </>
        )}
      </ModalFrame>
      <ConfirmDialog
        open={confirmDiscard}
        title={t('txt_discard_changes')}
        message={t('txt_unsaved_changes_message')}
        confirmText={t('txt_discard')}
        cancelText={t('txt_keep_editing')}
        danger
        onConfirm={props.onClose}
        onCancel={() => setConfirmDiscard(false)}
      />
    </>
  );
}
