import { useState } from 'preact/hooks';
import { Eye, EyeOff, Send as SendIcon, Trash2 } from 'lucide-preact';
import ConfirmDialog from '@/components/ConfirmDialog';
import ModalFrame from '@/components/vault/ModalFrame';
import type { Send, SendDraft } from '@/lib/types';
import { t } from '@/lib/i18n';

const AUTO_COPY_KEY = 'keyfold.send.auto_copy_link.v1';

function daysFromNow(iso: string | null | undefined, fallback: number): string {
  const time = new Date(iso || '').getTime();
  if (!Number.isFinite(time)) return String(fallback);
  return String(Math.max(Math.ceil((time - Date.now()) / (24 * 60 * 60 * 1000)), 0));
}

function draftFor(send: Send | null): SendDraft {
  return {
    id: send?.id,
    type: Number(send?.type) === 1 ? 'file' : 'text',
    name: send?.decName || '',
    notes: send?.decNotes || '',
    text: send?.decText || '',
    file: null,
    deletionDays: daysFromNow(send?.deletionDate, 7),
    expirationDays: daysFromNow(send?.expirationDate, 0),
    maxAccessCount: send?.maxAccessCount == null ? '' : String(send.maxAccessCount),
    password: '',
    hasPassword: !!send?.password,
    disabled: !!send?.disabled,
  };
}

function readAutoCopy(): boolean {
  try {
    return localStorage.getItem(AUTO_COPY_KEY) === '1';
  } catch {
    return false;
  }
}

interface SendEditorProps {
  // The Send being edited, or null for a new one.
  send: Send | null;
  uploadLabel: string;
  onSave: (draft: SendDraft, autoCopyLink: boolean) => Promise<void>;
  onClose: () => void;
}

export default function SendEditor(props: SendEditorProps) {
  // Taken once: a background sync must not replace what is being typed.
  const [initial] = useState(() => draftFor(props.send));
  const [draft, setDraft] = useState(initial);
  const [autoCopyLink, setAutoCopyLink] = useState(readAutoCopy);
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const patch = (change: Partial<SendDraft>) => {
    setDraft((current) => ({ ...current, ...change }));
    setError('');
  };
  const dirty = (Object.keys(draft) as Array<keyof SendDraft>).some((key) => draft[key] !== initial[key]);
  const requestClose = () => {
    if (saving) return;
    if (dirty) setConfirmDiscard(true);
    else props.onClose();
  };

  async function save(): Promise<void> {
    if (saving) return;
    const problem = !draft.name.trim() ? t('txt_name_is_required')
      : draft.type === 'text' && !draft.text.trim() ? t('txt_text_is_required')
      : draft.type === 'file' && !props.send && !draft.file ? t('txt_please_select_a_file')
      : '';
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      await props.onSave(draft, autoCopyLink);
      props.onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setSaving(false);
    }
  }

  return (
    <>
      <ModalFrame
        title={props.send ? t('txt_edit_send') : t('txt_new_send')}
        icon={<SendIcon size={18} />}
        onClose={requestClose}
        onSubmit={() => void save()}
        headExtra={!props.send && (
          <div className="segmented" role="group" aria-label={t('txt_type')}>
            {(['text', 'file'] as const).map((type) => (
              <button key={type} type="button" aria-pressed={draft.type === type} className={draft.type === type ? 'active' : ''} onClick={() => patch({ type })}>
                {type === 'text' ? t('txt_text') : t('txt_file')}
              </button>
            ))}
          </div>
        )}
        footer={(
          <>
            {error ? <span className="local-error" role="alert">{error}</span> : saving && props.uploadLabel && <span className="history-confirm" role="status">{props.uploadLabel}</span>}
            <span className="explorer-scope-spacer" />
            <button type="button" className="btn btn-secondary" disabled={saving} onClick={requestClose}>{t('txt_cancel')}</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? t('txt_saving') : t('txt_save')}</button>
          </>
        )}
      >
        <div className="form-card">
          <label className="field">
            <span>{t('txt_name')}</span>
            <input className="input" value={draft.name} onInput={(event) => patch({ name: event.currentTarget.value })} />
          </label>
          {draft.type === 'text' ? (
            <label className="field is-stacked">
              <span>{t('txt_text')}</span>
              <textarea className="input modal-multiline" rows={5} value={draft.text} onInput={(event) => patch({ text: event.currentTarget.value })} />
            </label>
          ) : (
            <label className="field">
              <span>{t('txt_file')}</span>
              {/* The file of an existing Send cannot be replaced. */}
              {props.send
                ? <input className="input" value={props.send.file?.fileName || t('txt_encrypted_file_2')} disabled />
                : <input className="input" type="file" onInput={(event) => patch({ file: event.currentTarget.files?.[0] || null })} />}
            </label>
          )}
        </div>
        <div className="form-card">
            <label className="field">
              <span>{t('txt_deletion_days')}</span>
              <input className="input" type="number" min="1" max="31" required value={draft.deletionDays} onInput={(event) => patch({ deletionDays: event.currentTarget.value })} />
            </label>
            <label className="field">
              <span>{t('txt_expiration_days_0_never')}</span>
              <input className="input" type="number" min="0" max="3650" value={draft.expirationDays} onInput={(event) => patch({ expirationDays: event.currentTarget.value })} />
            </label>
            <label className="field">
              <span>{t('txt_max_access_count')}</span>
              <input className="input" type="number" min="0" value={draft.maxAccessCount} onInput={(event) => patch({ maxAccessCount: event.currentTarget.value })} />
            </label>
          <label className="field">
            <span>{t('txt_password')}</span>
            {/* A div: `.field > span` styles its labels. */}
            <div className="secret-input">
              <input
                className="input"
                type={showPassword && !draft.hasPassword ? 'text' : 'password'}
                autocomplete="new-password"
                value={draft.hasPassword ? '••••••••' : draft.password}
                disabled={draft.hasPassword}
                onInput={(event) => patch({ password: event.currentTarget.value })}
              />
              {draft.hasPassword ? (
                <button type="button" className="explorer-icon-btn danger" title={t('txt_remove')} aria-label={`${t('txt_remove')}: ${t('txt_password')}`} onClick={() => patch({ hasPassword: false, password: '' })}>
                  <Trash2 size={15} />
                </button>
              ) : (
                <button type="button" className="explorer-icon-btn" title={showPassword ? t('txt_hide') : t('txt_reveal')} aria-label={showPassword ? t('txt_hide') : t('txt_reveal')} onClick={() => setShowPassword((value) => !value)}>
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              )}
            </div>
          </label>
        </div>
        <div className="form-card">
          <label className="field is-stacked">
            <span>{t('txt_notes')}</span>
            <textarea className="input modal-multiline" rows={2} value={draft.notes} onInput={(event) => patch({ notes: event.currentTarget.value })} />
          </label>
        </div>
        <div className="form-card">
          <label className="form-switch">
            <span>{t('txt_disable_this_send')}</span>
            <input type="checkbox" checked={draft.disabled} onInput={(event) => patch({ disabled: event.currentTarget.checked })} />
          </label>
          <label className="form-switch">
            <span>{t('txt_auto_copy_link_after_save')}</span>
            <input
              type="checkbox"
              checked={autoCopyLink}
              onInput={(event) => {
                const checked = event.currentTarget.checked;
                setAutoCopyLink(checked);
                try {
                  localStorage.setItem(AUTO_COPY_KEY, checked ? '1' : '0');
                } catch {
                  // The choice then lasts only for this Send.
                }
              }}
            />
          </label>
        </div>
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
