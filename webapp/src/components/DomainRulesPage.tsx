import { useEffect, useMemo, useState } from 'preact/hooks';
import { Pencil, Trash2 } from 'lucide-preact';
import ConfirmDialog from '@/components/ConfirmDialog';
import LoadingState from '@/components/LoadingState';
import { RefreshButton, SettingsEmpty, SettingsFrame, SettingsGroup, SettingsRow, SettingsSwitch } from '@/components/SettingsLayout';
import { t } from '@/lib/i18n';
import type { CustomEquivalentDomain, DomainRules } from '@/lib/types';
import { normalizeEquivalentDomain } from '@shared/domain-normalize';

interface DomainRulesPageProps {
  rules: DomainRules | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onSave: (customEquivalentDomains: CustomEquivalentDomain[], excludedGlobalEquivalentDomains: number[]) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'warning', text: string) => void;
}

function createDraftId(): string {
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function toEditableCustomRules(rules: DomainRules | null): CustomEquivalentDomain[] {
  const source = rules?.customEquivalentDomains?.length
    ? rules.customEquivalentDomains
    : (rules?.equivalentDomains || []).map((domains, index) => ({
        id: `custom-${index}`,
        domains,
        excluded: false,
      }));
  return source.map((rule, index) => ({
    id: String(rule.id || `custom-${index}`),
    domains: [...rule.domains],
    excluded: !!rule.excluded,
  }));
}

function excludedGlobals(rules: DomainRules | null): Set<number> {
  return new Set((rules?.globalEquivalentDomains || []).filter((entry) => entry.excluded).map((entry) => entry.type));
}

export default function DomainRulesPage(props: DomainRulesPageProps) {
  const [customRules, setCustomRules] = useState<CustomEquivalentDomain[]>(() => toEditableCustomRules(props.rules));
  const [excludedTypes, setExcludedTypes] = useState<Set<number>>(() => excludedGlobals(props.rules));
  // The rule open in the dialog: its id ('' for a new one) and its domains as typed.
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [editError, setEditError] = useState('');
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState('');

  function reset(): void {
    setCustomRules(toEditableCustomRules(props.rules));
    setExcludedTypes(excludedGlobals(props.rules));
  }
  useEffect(reset, [props.rules]);

  const globals = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return (props.rules?.globalEquivalentDomains || [])
      .filter((entry) => !needle || entry.domains.some((domain) => domain.includes(needle)))
      .sort((a, b) => (a.domains[0] || '').localeCompare(b.domains[0] || '', undefined, { sensitivity: 'base' }));
  }, [filter, props.rules]);

  // Every change is saved at once. One save at a time: each sends the whole rule set.
  async function apply(nextRules: CustomEquivalentDomain[], nextExcluded: Set<number>): Promise<boolean> {
    if (saving) return false;
    setCustomRules(nextRules);
    setExcludedTypes(nextExcluded);
    setSaving(true);
    try {
      await props.onSave(
        nextRules,
        (props.rules?.globalEquivalentDomains || []).filter((entry) => nextExcluded.has(entry.type)).map((entry) => entry.type)
      );
      return true;
    } catch (error) {
      reset();
      props.onNotify('error', error instanceof Error ? error.message : t('txt_domain_rules_save_failed'));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function submitEditing(): Promise<void> {
    if (!editing) return;
    const entered = editing.text.split(/[\s,;]+/).filter(Boolean);
    const domains = [...new Set(entered.map(normalizeEquivalentDomain))];
    if (domains.some((domain) => !domain)) {
      setEditError(t('txt_domain_rule_invalid_domains'));
      return;
    }
    if (domains.length < 2) {
      setEditError(t('txt_domain_rule_needs_two_domains'));
      return;
    }
    const nextRules = editing.id
      ? customRules.map((rule) => rule.id === editing.id ? { ...rule, domains } : rule)
      : [{ id: createDraftId(), domains, excluded: false }, ...customRules];
    if (await apply(nextRules, excludedTypes)) setEditing(null);
  }

  function openEditor(rule?: CustomEquivalentDomain): void {
    setEditError('');
    setEditing({ id: rule?.id || '', text: rule?.domains.join('\n') || '' });
  }

  function toggleGlobal(type: number): void {
    const next = new Set(excludedTypes);
    if (!next.delete(type)) next.add(type);
    void apply(customRules, next);
  }

  if (props.loading && !props.rules) {
    return <LoadingState card lines={6} />;
  }

  return (
    <SettingsFrame
      title={t('nav_domain_rules')}
      description={t('txt_domain_rules_description')}
      actions={<RefreshButton label={t('txt_sync')} busy={props.loading} onClick={props.onRefresh} />}
    >
      {props.error && <div className="settings-error" role="alert">{props.error}</div>}
      <SettingsGroup
        title={t('txt_custom_equivalent_domains')}
        action={<button type="button" className="btn btn-primary small" onClick={() => openEditor()}>{t('txt_add')}</button>}
      >
        {customRules.map((rule) => {
          const [first, ...rest] = rule.domains;
          return (
            <SettingsRow key={rule.id} title={first} help={rest.join(', ')}>
              <button type="button" className="explorer-icon-btn" title={t('txt_edit')} aria-label={`${t('txt_edit')}: ${first}`} onClick={() => openEditor(rule)}>
                <Pencil size={15} />
              </button>
              <button type="button" className="explorer-icon-btn danger" title={t('txt_delete')} aria-label={`${t('txt_delete')}: ${first}`} onClick={() => void apply(customRules.filter((other) => other !== rule), excludedTypes)}>
                <Trash2 size={15} />
              </button>
              <SettingsSwitch
                label={first}
                checked={!rule.excluded}
                onChange={(enabled) => void apply(customRules.map((other) => other === rule ? { ...rule, excluded: !enabled } : other), excludedTypes)}
              />
            </SettingsRow>
          );
        })}
        {!customRules.length && <SettingsEmpty>{t('txt_no_custom_domain_rules')}</SettingsEmpty>}
      </SettingsGroup>

      <SettingsGroup
        title={t('txt_global_equivalent_domains')}
        action={(
          <input
            className="input"
            type="search"
            value={filter}
            placeholder={t('txt_search_domains')}
            aria-label={t('txt_search_domains')}
            onInput={(event) => setFilter(event.currentTarget.value)}
          />
        )}
      >
        {globals.map((entry) => (
          <SettingsRow key={entry.type} title={entry.domains[0]} help={entry.domains.slice(1).join(', ')}>
            <SettingsSwitch label={entry.domains[0]} checked={!excludedTypes.has(entry.type)} onChange={() => toggleGlobal(entry.type)} />
          </SettingsRow>
        ))}
        {!globals.length && <SettingsEmpty>{t('txt_no_domain_rules_found')}</SettingsEmpty>}
      </SettingsGroup>

      <ConfirmDialog
        open={!!editing}
        title={t('txt_custom_equivalent_domains')}
        confirmText={saving ? t('txt_saving') : t('txt_save')}
        cancelText={t('txt_cancel')}
        confirmDisabled={saving}
        cancelDisabled={saving}
        onConfirm={() => void submitEditing()}
        onCancel={() => setEditing(null)}
      >
        <label className="field">
          <span>{t('txt_domains')}</span>
          <textarea
            className="input textarea"
            rows={5}
            value={editing?.text || ''}
            placeholder={'example.com\nexample.org'}
            aria-invalid={!!editError}
            onInput={(event) => {
              const text = event.currentTarget.value;
              setEditing((current) => current && { ...current, text });
              setEditError('');
            }}
          />
          {editError
            ? <span className="field-help error" role="alert">{editError}</span>
            : <span className="field-help">{t('txt_domains_one_per_line')}</span>}
        </label>
      </ConfirmDialog>
    </SettingsFrame>
  );
}
