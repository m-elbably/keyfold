import type { ComponentChildren } from 'preact';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-preact';
import { t } from '@/lib/i18n';

// The building blocks every settings page is made of: a titled page of grouped rows.

export function formatSettingsDate(value: string | null | undefined): string {
  const date = new Date(value || '');
  return Number.isNaN(date.getTime()) ? t('txt_dash') : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function SettingsFrame(props: {
  title: string;
  description?: string;
  actions?: ComponentChildren;
  // Set on a page opened from another settings page.
  back?: { label: string; onClick: () => void };
  children: ComponentChildren;
}) {
  return (
    <div className="settings-account is-section">
      {props.back && (
        <button type="button" className="settings-crumb" onClick={props.back.onClick}>
          <ChevronLeft size={15} aria-hidden="true" />
          {props.back.label}
        </button>
      )}
      <header className="settings-page-head">
        <div>
          <h1>{props.title}</h1>
          {props.description && <p>{props.description}</p>}
        </div>
        {props.actions && <div className="settings-row-actions">{props.actions}</div>}
      </header>
      {props.children}
    </div>
  );
}

export function SettingsGroup(props: { title: string; help?: string; action?: ComponentChildren; children: ComponentChildren }) {
  return (
    <section className="settings-group" aria-label={props.title}>
      <div className="settings-group-head">
        <div>
          <h2>{props.title}</h2>
          {props.help && <p>{props.help}</p>}
        </div>
        {props.action && <div className="settings-row-actions">{props.action}</div>}
      </div>
      <div className="settings-rows">{props.children}</div>
    </section>
  );
}

function RowText(props: { title: ComponentChildren; help?: ComponentChildren; tags?: ComponentChildren }) {
  return (
    <span className="settings-row-text">
      <strong>{props.title}{props.tags}</strong>
      {props.help && <span>{props.help}</span>}
    </span>
  );
}

export function SettingsRow(props: {
  title: ComponentChildren;
  help?: ComponentChildren;
  enabled?: boolean;
  tags?: ComponentChildren;
  // Shown before the text: an icon, avatar or checkbox.
  lead?: ComponentChildren;
  children?: ComponentChildren;
}) {
  return (
    <div className="settings-row">
      {props.lead}
      <RowText title={props.title} help={props.help} tags={<>{props.enabled && <span className="settings-on">{t('txt_enabled')}</span>}{props.tags}</>} />
      {props.children && <div className="settings-row-actions">{props.children}</div>}
    </div>
  );
}

// A row that opens something.
export function SettingsLinkRow(props: { title: string; help?: string; tags?: ComponentChildren; lead?: ComponentChildren; value?: string; onClick: () => void }) {
  return (
    <button type="button" className="settings-row settings-link-row" onClick={props.onClick}>
      {props.lead}
      <RowText title={props.title} help={props.help} tags={props.tags} />
      <span className="settings-row-actions">
        {props.value && <span className="settings-value">{props.value}</span>}
        <ChevronRight size={16} aria-hidden="true" />
      </span>
    </button>
  );
}

// A row whose label belongs to the one control in it.
export function SettingsField(props: { title: string; help?: string; children: ComponentChildren }) {
  return (
    <label className="settings-row settings-field">
      <RowText title={props.title} help={props.help} />
      <span className="settings-row-actions">{props.children}</span>
    </label>
  );
}

export function SettingsSwitch(props: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      className="settings-switch"
      aria-label={props.label}
      aria-checked={props.checked}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.checked)}
    />
  );
}

export function SettingsTag(props: { tone?: 'ok' | 'warn' | 'bad' | 'accent'; children: ComponentChildren }) {
  return <span className={`settings-tag ${props.tone || ''}`}>{props.children}</span>;
}

export function SettingsEmpty(props: { children: ComponentChildren }) {
  return <div className="settings-empty">{props.children}</div>;
}

export function RefreshButton(props: { busy?: boolean; label?: string; disabled?: boolean; onClick: () => void }) {
  const label = props.label || t('txt_refresh');
  return (
    <button type="button" className="explorer-icon-btn" disabled={props.busy || props.disabled} title={label} aria-label={label} onClick={props.onClick}>
      <RefreshCw size={15} className={props.busy ? 'spin' : ''} />
    </button>
  );
}
