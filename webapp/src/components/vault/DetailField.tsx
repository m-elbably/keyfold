import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { Clipboard, Eye, EyeOff } from 'lucide-preact';
import { CopyIconButton, SecretText, mask } from '@/components/vault/explorer-shared';
import { t } from '@/lib/i18n';

interface DetailFieldProps {
  label: string;
  value?: string;
  // Shown instead of the value; the value is still what gets copied.
  display?: ComponentChildren;
  secret?: boolean;
  revealed?: boolean;
  onToggleReveal?: () => void;
  mono?: boolean;
  // Reveal as ordinary text, for prose rather than codes.
  plain?: boolean;
  multiline?: boolean;
  copy?: false | (() => string | Promise<string>);
  actions?: ComponentChildren;
  children?: ComponentChildren;
}

// One label/value row of the detail pane. Clicking anywhere on it copies the value; the copy
// button does the same for the keyboard. Empty values render nothing.
export default function DetailField(props: DetailFieldProps) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const value = props.value || '';
  if (!props.display && !value.trim()) return null;
  const revealLabel = props.revealed ? t('txt_hide') : t('txt_reveal');
  let shown: ComponentChildren = props.display ?? value;
  if (!props.display && props.secret) shown = props.revealed ? (props.plain ? value : <SecretText value={value} />) : <span className="secret-mask">{mask(value)}</span>;
  return (
    <div
      ref={rowRef}
      className={`detail-field ${props.copy === false ? '' : 'copyable'}`}
      onClick={(event) => {
        if ((event.target as Element).closest('button, a')) return;
        // Selecting part of a value by hand is not a request to copy all of it.
        if (window.getSelection()?.toString()) return;
        rowRef.current?.querySelector<HTMLButtonElement>('.row-copy')?.click();
      }}
    >
      <span className="detail-field-label">{props.label}</span>
      <div className="detail-field-main">
        <div
          className={`detail-field-value ${props.mono || (props.secret && !props.plain) ? 'mono' : ''} ${props.multiline ? 'multiline' : ''}`}
          title={props.secret && !props.revealed ? undefined : value}
        >
          {shown}
        </div>
        {props.children}
      </div>
      <div className="detail-field-actions">
        {props.copy !== false && (
          <CopyIconButton className="row-copy" showText label={t('txt_copy')} icon={<Clipboard size={14} />} getValue={props.copy || (() => value)} />
        )}
        {props.actions}
        {props.secret && props.onToggleReveal && (
          <button type="button" className="copy-icon-btn" title={revealLabel} aria-label={revealLabel} onClick={props.onToggleReveal}>
            {props.revealed ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        )}
      </div>
    </div>
  );
}

// A bordered group of rows. The title is for screen readers; the rows name themselves.
