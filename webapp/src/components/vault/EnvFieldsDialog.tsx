import { useRef, useState } from 'preact/hooks';
import { FolderOpen } from 'lucide-preact';
import EnvEditor from '@/components/vault/EnvEditor';
import ModalFrame from '@/components/vault/ModalFrame';
import { envFieldChanges, envFieldsText, mergeEnvFields, replaceEnvFields, type EnvChanges } from '@/lib/dotenv';
import type { VaultDraftField } from '@/lib/types';
import { t } from '@/lib/i18n';

const MAX_FILE_BYTES = 1024 * 1024;

// What applying would do, by key. Values are left out, since they are secrets.
function ChangeList({ changes }: { changes: EnvChanges }) {
  const groups = [
    { kind: 'removed', keys: changes.removed, title: t('txt_env_removed', { count: changes.removed.length }) },
    { kind: 'changed', keys: changes.changed, title: t('txt_env_changed', { count: changes.changed.length }) },
    { kind: 'added', keys: changes.added, title: t('txt_env_added', { count: changes.added.length }) },
  ].filter((group) => group.keys.length);
  return (
    <aside className="env-changes" aria-label={t('txt_changes')}>
      {!groups.length && <p>{t('txt_env_no_changes')}</p>}
      {groups.map(({ kind, keys, title }) => (
        <section key={kind} className={kind}>
          <h3>{title}</h3>
          <ul>{keys.map((key) => <li key={key} title={key}>{key}</li>)}</ul>
        </section>
      ))}
    </aside>
  );
}

interface EnvFieldsDialogProps {
  // Import merges into the fields. Bulk edit replaces them: the text is the whole list.
  mode: 'import' | 'bulk';
  fields: VaultDraftField[];
  onApply: (fields: VaultDraftField[]) => void;
  onClose: () => void;
}

export default function EnvFieldsDialog(props: EnvFieldsDialogProps) {
  const bulk = props.mode === 'bulk';
  const title = bulk ? t('txt_bulk_edit') : t('txt_import_env');
  const [text, setText] = useState(() => (bulk ? envFieldsText(props.fields) : ''));
  const [fileError, setFileError] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const replaced = bulk ? replaceEnvFields(props.fields, text) : null;
  const merged = bulk ? null : mergeEnvFields(props.fields, text);
  const changes = merged ? merged.changes : envFieldChanges(props.fields, text);
  const invalid = replaced?.invalid[0];
  const error = fileError || (invalid ? t('txt_env_line_invalid', { line: invalid }) : '');
  const blocked = bulk ? !!invalid : !text.trim();

  async function readFile(file: File | undefined): Promise<void> {
    if (!file) return;
    try {
      const content = file.size <= MAX_FILE_BYTES ? await file.text() : '\0';
      // A binary or huge file is not a .env file.
      if (content.includes('\0')) throw new Error();
      setText((current) => (current.trim() ? `${current.trimEnd()}\n${content}` : content));
      setFileError('');
    } catch {
      setFileError(t('txt_env_file_unreadable', { name: file.name }));
    }
  }

  return (
    <ModalFrame
      wide
      title={title}
      onClose={props.onClose}
      onSubmit={() => !blocked && props.onApply((replaced || merged!).fields)}
      footer={(
        <>
          {error && <span className="local-error" role="alert">{error}</span>}
          <span className="explorer-scope-spacer" />
          <button type="button" className="btn btn-secondary" onClick={props.onClose}>{t('txt_cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={blocked}>{bulk ? t('txt_apply') : t('txt_import')}</button>
        </>
      )}
    >
      <div
        className="env-fields"
        onDragOver={(event) => event.dataTransfer?.types.includes('Files') && event.preventDefault()}
        onDrop={(event) => {
          const file = event.dataTransfer?.files[0];
          if (!file) return;
          event.preventDefault();
          void readFile(file);
        }}
      >
        <p className="env-fields-help">{bulk ? t('txt_bulk_edit_fields_help') : t('txt_paste_env_content')}</p>
        <EnvEditor
          label={title}
          placeholder={'API_KEY=...\nDATABASE_URL="postgres://..."'}
          value={text}
          onChange={(value) => { setText(value); setFileError(''); }}
          tools={!bulk && (
            <button type="button" className="env-tool" onClick={() => fileRef.current?.click()}><FolderOpen size={14} /> {t('txt_open_file')}</button>
          )}
        />
        <ChangeList changes={changes} />
        <input
          ref={fileRef}
          type="file"
          hidden
          onChange={(event) => {
            const input = event.currentTarget;
            void readFile(input.files?.[0]);
            input.value = '';
          }}
        />
      </div>
    </ModalFrame>
  );
}
