import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { ArrowDownAZ, Copy, Eye, EyeOff, Hash } from 'lucide-preact';
import { duplicateKeys, scanDotenv, toDotenv, type EnvChanges, type EnvLineKind } from '@/lib/dotenv';
import { copyTextToClipboard } from '@/lib/clipboard';
import { t } from '@/lib/i18n';

interface EnvEditorProps {
  value: string;
  label: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Shown at the end of the status bar, e.g. what applying would change. */
  status?: ComponentChildren;
}

const PARTS = /^(\s*)(export\s+)?([^\s=]+)(\s*=\s*)(.*)$/;
// ponytail: '*' because every monospace font has it at full width; a bullet may fall back and drift.
const mask = (text: string) => text.replace(/[^\s"']/g, '*');

function Line(props: { text: string; kind: EnvLineKind; duplicate: boolean; masked: boolean }) {
  const { text, kind, masked } = props;
  if (kind === 'comment') return <span className="tok-comment">{text}</span>;
  if (kind === 'invalid') return <span className="tok-invalid">{text}</span>;
  if (kind === 'continued') return <span className="tok-string">{masked ? mask(text) : text}</span>;
  const parts = kind === 'pair' ? PARTS.exec(text) : null;
  if (!parts) return <>{text}</>;
  const [, indent, exported, key, eq, rest] = parts;
  const quoted = /^["']/.test(rest);
  // An unquoted value ends at " #": the rest of the line is a comment.
  const hash = quoted ? -1 : rest.search(/\s#/);
  const value = hash < 0 ? rest : rest.slice(0, hash);
  return (
    <>
      {indent}
      {exported && <span className="tok-keyword">{exported}</span>}
      <span className={props.duplicate ? 'tok-key tok-duplicate' : 'tok-key'}>{key}</span>
      <span className="tok-punct">{eq}</span>
      <span className={quoted ? 'tok-string' : 'tok-value'}>{masked ? mask(value) : value}</span>
      {hash >= 0 && <span className="tok-comment">{rest.slice(hash)}</span>}
    </>
  );
}

// Counts of what applying would do; hovering a count lists its keys. Removals are the risky part.
export function EnvChangeSummary({ changes }: { changes: EnvChanges }) {
  const { added, changed, removed } = changes;
  if (!added.length && !changed.length && !removed.length) return <span>{t('txt_env_no_changes')}</span>;
  return (
    <>
      {added.length > 0 && <span className="env-change added" title={added.join('\n')}>{t('txt_env_added', { count: added.length })}</span>}
      {changed.length > 0 && <span className="env-change changed" title={changed.join('\n')}>{t('txt_env_changed', { count: changed.length })}</span>}
      {removed.length > 0 && <span className="env-change removed" title={removed.join('\n')}>{t('txt_env_removed', { count: removed.length })}</span>}
    </>
  );
}

// Replaces a range through the browser's editing command, so Ctrl+Z can undo it.
function replaceRange(textarea: HTMLTextAreaElement, start: number, end: number, text: string): void {
  textarea.focus();
  textarea.setSelectionRange(start, end);
  if (document.execCommand('insertText', false, text)) return;
  textarea.setRangeText(text, start, end, 'end');
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

// A textarea over a highlighted copy of its text: the textarea keeps native editing, selection
// and undo, its text is transparent, and the copy behind it shows colors and line numbers.
export default function EnvEditor(props: EnvEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const codeRef = useRef<HTMLDivElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const [masked, setMasked] = useState(false);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const scan = useMemo(() => scanDotenv(props.value), [props.value]);
  const dupes = useMemo(() => new Set(duplicateKeys(scan.pairs)), [scan]);
  const dupeLines = new Set(scan.pairs.filter((pair) => dupes.has(pair.key)).map((pair) => pair.line));
  const hasInvalid = scan.kinds.includes('invalid');

  useEffect(() => {
    const onSelectionChange = () => {
      const textarea = textareaRef.current;
      if (!textarea || document.activeElement !== textarea) return;
      const before = textarea.value.slice(0, textarea.selectionStart).split('\n');
      setCursor({ line: before.length, col: before[before.length - 1].length + 1 });
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, []);

  function syncScroll() {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const { scrollTop: top, scrollLeft: left } = textarea;
    if (codeRef.current) codeRef.current.style.transform = `translate(${-left}px, ${-top}px)`;
    if (gutterRef.current) gutterRef.current.style.transform = `translateY(${-top}px)`;
  }

  // Comments out the selected lines, or uncomments them when every non-blank one is a comment.
  function toggleComment() {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const { value, selectionStart, selectionEnd } = textarea;
    const start = value.lastIndexOf('\n', selectionStart - 1) + 1;
    const endBreak = value.indexOf('\n', selectionEnd > selectionStart && value[selectionEnd - 1] === '\n' ? selectionEnd - 1 : selectionEnd);
    const end = endBreak < 0 ? value.length : endBreak;
    const lines = value.slice(start, end).split('\n');
    const uncomment = lines.every((line) => !line.trim() || /^\s*#/.test(line));
    const next = lines
      .map((line) => (!line.trim() ? line : uncomment ? line.replace(/^(\s*)# ?/, '$1') : `# ${line}`))
      .join('\n');
    replaceRange(textarea, start, end, next);
    textarea.setSelectionRange(start, start + next.length);
  }

  function sortKeys() {
    const textarea = textareaRef.current;
    if (!textarea || hasInvalid) return;
    const sorted = [...scan.pairs].sort((a, b) => a.key.localeCompare(b.key));
    replaceRange(textarea, 0, textarea.value.length, toDotenv(sorted));
  }

  function onKeyDown(event: KeyboardEvent) {
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key === '/') {
      event.preventDefault();
      toggleComment();
    } else if (mod && event.key === 'Enter') {
      // Ctrl/Cmd+Enter submits the dialog's form; plain Enter stays a newline.
      event.preventDefault();
      textareaRef.current?.form?.requestSubmit();
    }
  }

  return (
    <div className="env-editor">
      <div className="env-editor-toolbar">
        <button type="button" className="btn btn-secondary small" onClick={sortKeys} disabled={hasInvalid || scan.pairs.length < 2}>
          <ArrowDownAZ size={14} className="btn-icon" /> {t('txt_env_sort')}
        </button>
        <button type="button" className="btn btn-secondary small" onClick={toggleComment} title="Ctrl+/">
          <Hash size={14} className="btn-icon" /> {t('txt_env_toggle_comment')}
        </button>
        <button type="button" className="btn btn-secondary small" onClick={() => setMasked(!masked)} aria-pressed={masked}>
          {masked ? <Eye size={14} className="btn-icon" /> : <EyeOff size={14} className="btn-icon" />}
          {' '}{masked ? t('txt_env_show_values') : t('txt_env_hide_values')}
        </button>
        <button type="button" className="btn btn-secondary small" onClick={() => void copyTextToClipboard(props.value)}>
          <Copy size={14} className="btn-icon" /> {t('txt_copy')}
        </button>
      </div>
      <div className="env-editor-body">
        <div className="env-editor-gutter" aria-hidden="true">
          <div ref={gutterRef}>
            {scan.lines.map((_, i) => (
              <div
                key={i}
                className={`${scan.kinds[i] === 'invalid' ? 'invalid' : ''} ${i + 1 === cursor.line ? 'current' : ''}`}
              >
                {i + 1}
              </div>
            ))}
          </div>
        </div>
        <div className="env-editor-code">
          <div className="env-editor-highlight" aria-hidden="true">
            <div ref={codeRef}>
              {scan.lines.map((text, i) => (
                <div key={i}>
                  <Line text={text} kind={scan.kinds[i]} duplicate={dupeLines.has(i)} masked={masked} />
                </div>
              ))}
            </div>
          </div>
          <textarea
            ref={textareaRef}
            spellcheck={false}
            autoComplete="off"
            autoCapitalize="off"
            wrap="off"
            aria-label={props.label}
            placeholder={props.placeholder}
            value={props.value}
            onInput={(e) => props.onChange((e.currentTarget as HTMLTextAreaElement).value)}
            onScroll={syncScroll}
            onKeyDown={onKeyDown}
          />
        </div>
      </div>
      <div className="env-editor-status">
        <span>{t('txt_env_cursor', { line: cursor.line, col: cursor.col })}</span>
        <span className="env-editor-hint">{t('txt_env_shortcuts')}</span>
        {props.status && <span className="env-editor-status-end">{props.status}</span>}
      </div>
      {dupes.size > 0 && (
        <p className="env-editor-warning" role="status">{t('txt_env_duplicate_keys', { keys: [...dupes].join(', ') })}</p>
      )}
    </div>
  );
}
