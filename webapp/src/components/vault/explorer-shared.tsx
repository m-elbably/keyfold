import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Check, CheckCheck, X } from 'lucide-preact';
import type { Cipher, Folder } from '@/lib/types';
import { t } from '@/lib/i18n';
import { copyTextToClipboard } from '@/lib/clipboard';
import { dispatchAppNotify } from '@/lib/app-notify';
import { calcTotpNow } from '@/lib/crypto';

export interface MenuEntry {
  label: string;
  icon: ComponentChildren;
  danger?: boolean;
  checked?: boolean;
  // Entries with different groups are split by a divider, in the order given.
  group?: string;
  onSelect: () => void;
}

export interface MenuState {
  x: number;
  y: number;
  entries: MenuEntry[];
  // The button that toggles this menu, when the menu opens above it.
  anchor?: HTMLElement;
}

export function folderPath(folder: Folder): string {
  return folder.decName || folder.name || folder.id;
}

// Drag state shared by the item list (source) and the folder tree (target). dragover
// events cannot read dataTransfer payloads, so the source records what is being dragged here.
export const DRAG_TYPE = 'application/x-vault-explorer';
export type ExplorerDrag = { kind: 'items'; ids: string[] } | { kind: 'folder'; folder: Folder };
export const explorerDrag: { current: ExplorerDrag | null } = { current: null };

export function anchoredMenu(event: MouseEvent, entries: MenuEntry[]): MenuState {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return { x: rect.left, y: rect.bottom + 4, entries };
}

// A small popover menu: fixed-positioned at a point, closed by outside click, Escape or a choice.
export function PopoverMenu(props: MenuState & { onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: props.x, top: props.y });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const { width, height } = node.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(props.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(props.anchor ? props.y - height : props.y, window.innerHeight - height - 8)),
    });
    node.querySelector<HTMLButtonElement>('button')?.focus();
  }, [props.x, props.y]);
  useEffect(() => {
    const onPointerDown = (event: Event) => {
      // A press on the toggle is left to its own click, which would otherwise reopen the menu.
      if (props.anchor?.contains(event.target as Node)) return;
      if (ref.current && !ref.current.contains(event.target as Node)) props.onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        // Close only the menu, not a dialog it was opened from.
        event.stopPropagation();
        props.onClose();
        props.anchor?.focus();
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button') || []);
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', props.onClose);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', props.onClose);
    };
  }, [props.onClose]);
  return createPortal(
    <div ref={ref} className="explorer-menu" role="menu" style={{ left: `${pos.left}px`, top: `${pos.top}px` }}>
      {props.entries.map((entry, index) => [
        index > 0 && entry.group !== props.entries[index - 1].group && <div key={`sep-${index}`} role="separator" className="explorer-menu-separator" />,
        <button
          key={entry.label}
          type="button"
          role={entry.checked === undefined ? 'menuitem' : 'menuitemradio'}
          aria-checked={entry.checked}
          className={`explorer-menu-item ${entry.danger ? 'danger' : ''} ${entry.checked ? 'active' : ''}`}
          onClick={() => {
            props.onClose();
            entry.onSelect();
          }}
        >
          <span className="explorer-menu-icon">{entry.icon}</span>
          <span className="explorer-menu-label">{entry.label}</span>
          {entry.checked && <Check size={14} className="explorer-menu-check" />}
        </button>,
      ])}
    </div>,
    document.body
  );
}

// An icon button that copies a value and shows a check in place for a moment, instead of a toast.
// `getValue` may be async (verification codes are computed at click time).
export function CopyIconButton(props: {
  label: string;
  icon: ComponentChildren;
  getValue: () => string | Promise<string>;
  className?: string;
  tabIndex?: number;
  // Say "Copied" next to the check, where there is room for it.
  showText?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const label = copied ? t('txt_copied') : props.label;
  return (
    <button
      type="button"
      tabIndex={props.tabIndex}
      className={`copy-icon-btn ${copied ? 'copied' : ''} ${props.className || ''}`}
      title={label}
      aria-label={label}
      onClick={async (event) => {
        event.stopPropagation();
        const value = await props.getValue();
        if (!value) return;
        if (!(await copyTextToClipboard(value, { notify: false }))) {
          dispatchAppNotify('error', t('txt_copy_failed'));
          return;
        }
        setCopied(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), 1400);
      }}
    >
      {copied ? <Check size={14} /> : props.icon}
      {copied && props.showText && <span>{label}</span>}
    </button>
  );
}

// Secrets of items behind master-password reprompt are only copied from the unlocked detail view.
export function canQuickCopySecrets(cipher: Cipher): boolean {
  return Number(cipher.reprompt || 0) !== 1;
}

export async function currentTotpCode(cipher: Cipher): Promise<string> {
  const secret = cipher.login?.decTotp || '';
  return secret ? (await calcTotpNow(secret))?.code || '' : '';
}

// Revealed secrets: monospace, with digits and symbols tinted so look-alike characters are easy to tell apart.
export function SecretText(props: { value: string }) {
  return (
    <span className="secret-text">
      {Array.from(props.value).map((char, index) => (
        <span key={index} className={/\d/.test(char) ? 'sc-digit' : /[A-Za-z]/.test(char) ? undefined : 'sc-symbol'}>{char}</span>
      ))}
    </span>
  );
}

export function mask(value: string): string {
  return '•'.repeat(Math.max(8, Math.min(20, value.length)));
}

// Takes the place of the filter row while rows are selected. `children` are the actions.
export function SelectionBar(props: { count: number; onSelectAll: () => void; onClear: () => void; children: ComponentChildren }) {
  const label = t('txt_selected_count', { count: props.count });
  return (
    <div className="selection-bar" role="toolbar" aria-label={label}>
      <button type="button" className="explorer-icon-btn" title={t('txt_cancel')} aria-label={t('txt_cancel')} onClick={props.onClear}><X size={15} /></button>
      <span className="selection-bar-count">{label}</span>
      <button type="button" className="explorer-icon-btn" title={t('txt_select_all')} aria-label={t('txt_select_all')} onClick={props.onSelectAll}><CheckCheck size={15} /></button>
      {props.children}
    </div>
  );
}

// The icon at the start of a list row; it turns into a check mark when hovered or selected.
export function RowIcon(props: { className?: string; children: ComponentChildren }) {
  return (
    <span className={`list-row-icon ${props.className || ''}`}>
      {props.children}
      <span className="list-row-check" aria-hidden="true"><Check size={15} strokeWidth={3} /></span>
    </span>
  );
}
