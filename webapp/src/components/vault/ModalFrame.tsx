import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useRef } from 'preact/hooks';
import { ChevronDown, X } from 'lucide-preact';
import { t } from '@/lib/i18n';

interface ModalFrameProps {
  title: string;
  wide?: boolean;
  // Shown before the title.
  icon?: ComponentChildren;
  // Makes the title a button that opens a menu.
  onTitleClick?: (event: MouseEvent) => void;
  headExtra?: ComponentChildren;
  footer: ComponentChildren;
  children: ComponentChildren;
  // Called for the close button, Escape and a click beside the dialog.
  onClose: () => void;
  onSubmit: () => void;
}

// The edit dialogs: a fixed header and footer around a scrolling body. Fills the screen on phones.
export default function ModalFrame(props: ModalFrameProps) {
  const ref = useRef<HTMLFormElement | null>(null);
  const pressedBackdrop = useRef(false);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;

  useEffect(() => {
    const opener = document.activeElement;
    (ref.current?.querySelector<HTMLElement>('.modal-body :is(input.input, .env-editor textarea)') ?? ref.current)?.focus();
    const onKey = (event: KeyboardEvent) => {
      const card = ref.current;
      // Another dialog (discard prompt, QR scan, .env import) is on top: it owns the keyboard.
      if (!card || [...document.querySelectorAll('.dialog-mask')].pop() !== card.parentElement) return;
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        onClose.current();
      }
      if (event.key !== 'Tab') return;
      const focusable = [...card.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')]
        .filter((element) => element.getClientRects().length);
      const edge = event.shiftKey ? focusable[0] : focusable[focusable.length - 1];
      if (document.activeElement !== edge && card.contains(document.activeElement)) return;
      event.preventDefault();
      (event.shiftKey ? focusable[focusable.length - 1] : focusable[0])?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div
      className="dialog-mask open modal-mask"
      onMouseDown={(event) => { pressedBackdrop.current = event.target === event.currentTarget; }}
      onClick={(event) => {
        // Only a press that starts and ends on the backdrop closes, so drag-selecting text doesn't.
        if (pressedBackdrop.current && event.target === event.currentTarget) props.onClose();
      }}
    >
      <form
        ref={ref}
        className={`modal-frame ${props.wide ? 'wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        tabIndex={-1}
        onSubmit={(event) => {
          event.preventDefault();
          props.onSubmit();
        }}
      >
        <header className="modal-head">
          <div className="modal-title">
            {props.icon && <span className="modal-icon" aria-hidden="true">{props.icon}</span>}
            <h2>
              {props.onTitleClick ? (
                <button type="button" className="modal-title-btn" aria-haspopup="menu" onClick={(event) => props.onTitleClick?.(event as unknown as MouseEvent)}>
                  {props.title} <ChevronDown size={16} aria-hidden="true" />
                </button>
              ) : props.title}
            </h2>
          </div>
          {props.headExtra}
          <button type="button" className="explorer-icon-btn modal-close" aria-label={t('txt_close')} title={t('txt_close')} onClick={props.onClose}>
            <X size={17} />
          </button>
        </header>
        <div className="modal-body">{props.children}</div>
        <footer className="modal-foot">{props.footer}</footer>
      </form>
    </div>,
    document.body
  );
}
