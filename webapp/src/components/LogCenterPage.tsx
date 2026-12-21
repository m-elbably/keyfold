import { useEffect, useState } from 'preact/hooks';
import { ChevronDown, ChevronLeft, ChevronRight, Database, Search, Server, ShieldAlert, Smartphone, UserRound } from 'lucide-preact';
import ConfirmDialog from '@/components/ConfirmDialog';
import LoadingState from '@/components/LoadingState';
import { RefreshButton, SettingsEmpty, SettingsFrame, SettingsTag, formatSettingsDate } from '@/components/SettingsLayout';
import type { AuditLogFilters } from '@/lib/api/admin';
import { t } from '@/lib/i18n';
import type { AuditLogCategory, AuditLogEntry, AuditLogLevel, AuditLogListResult, AuditLogSettings } from '@/lib/types';

interface LogCenterPageProps {
  onLoadLogs: (filters: AuditLogFilters) => Promise<AuditLogListResult>;
  onLoadSettings: () => Promise<AuditLogSettings>;
  onSaveSettings: (settings: AuditLogSettings) => Promise<AuditLogSettings>;
  onClearLogs: () => Promise<number>;
  onNotify: (type: 'success' | 'error' | 'warning', text: string) => void;
}

type TimeRange = '24h' | '7d' | '30d' | 'all';
type FilterCategory = AuditLogCategory | 'all';
type FilterLevel = AuditLogLevel | 'all';
type RetentionMode = 'days' | 'entries';

const PAGE_SIZE = 50;
const CATEGORY_OPTIONS: Array<{ value: FilterCategory; labelKey: string }> = [
  { value: 'all', labelKey: 'txt_all_logs' },
  { value: 'auth', labelKey: 'txt_log_category_auth' },
  { value: 'security', labelKey: 'txt_log_category_security' },
  { value: 'device', labelKey: 'txt_log_category_device' },
  { value: 'data', labelKey: 'txt_log_category_data' },
  { value: 'system', labelKey: 'txt_log_category_system' },
];
const LEVEL_OPTIONS: Array<{ value: FilterLevel; labelKey: string }> = [
  { value: 'all', labelKey: 'txt_all_levels' },
  { value: 'info', labelKey: 'txt_log_level_info' },
  { value: 'warn', labelKey: 'txt_log_level_warn' },
  { value: 'error', labelKey: 'txt_log_level_error' },
  { value: 'security', labelKey: 'txt_log_level_security' },
];
const RANGE_OPTIONS: Array<{ value: TimeRange; labelKey: string }> = [
  { value: '24h', labelKey: 'txt_last_24_hours' },
  { value: '7d', labelKey: 'txt_last_7_days' },
  { value: '30d', labelKey: 'txt_last_30_days' },
  { value: 'all', labelKey: 'txt_all_time' },
];
const RETENTION_OPTIONS: Array<{ value: string; labelKey: string }> = [
  { value: '7', labelKey: 'txt_log_retention_7d' },
  { value: '30', labelKey: 'txt_log_retention_30d' },
  { value: '90', labelKey: 'txt_log_retention_90d' },
  { value: '180', labelKey: 'txt_log_retention_180d' },
  { value: '365', labelKey: 'txt_log_retention_365d' },
  { value: '0', labelKey: 'txt_log_retention_forever' },
];
const MAX_ENTRY_OPTIONS: Array<{ value: string; labelKey: string }> = [
  { value: '1000', labelKey: 'txt_log_max_1000' },
  { value: '5000', labelKey: 'txt_log_max_5000' },
  { value: '10000', labelKey: 'txt_log_max_10000' },
  { value: '50000', labelKey: 'txt_log_max_50000' },
  { value: '0', labelKey: 'txt_log_max_unlimited' },
];

function parseMetadata(log: AuditLogEntry): Record<string, unknown> {
  if (!log.metadata) return {};
  try {
    const parsed = JSON.parse(log.metadata);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return { raw: log.metadata };
  }
}

function inferCategory(log: AuditLogEntry, metadata: Record<string, unknown>): AuditLogCategory {
  if (log.category === 'auth' || log.category === 'security' || log.category === 'device' || log.category === 'data' || log.category === 'system') {
    return log.category;
  }
  const category = metadata.category;
  if (category === 'auth' || category === 'security' || category === 'device' || category === 'data' || category === 'system') {
    return category;
  }
  if (log.action.startsWith('auth.')) return 'auth';
  if (log.action.startsWith('device.')) return 'device';
  if (log.action.startsWith('admin.backup.')) return 'data';
  if (log.action.startsWith('account.') || log.action.startsWith('user.password.') || log.action.startsWith('user.register.') || log.action.startsWith('admin.user.')) return 'security';
  return 'system';
}

function inferLevel(log: AuditLogEntry, metadata: Record<string, unknown>): AuditLogLevel {
  if (log.level === 'info' || log.level === 'warn' || log.level === 'error' || log.level === 'security') {
    return log.level;
  }
  const level = metadata.level;
  if (level === 'info' || level === 'warn' || level === 'error' || level === 'security') return level;
  if (log.action.includes('.failed') || log.action.includes('.error')) return 'error';
  if (log.action.includes('password') || log.action.includes('totp') || log.action.includes('delete') || log.action.includes('ban')) return 'security';
  return 'info';
}

function humanizeIdentifier(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split('.')
    .flatMap((part) => part.split('_'))
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' / ');
}

function keyFor(prefix: string, value: string): string {
  return `${prefix}${value.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}`;
}

function translatedOrHumanized(key: string, fallback: string): string {
  const translated = t(key);
  return translated === key ? humanizeIdentifier(fallback) : translated;
}

function formatAction(action: string): string {
  if (action.startsWith('auth.refresh.failed.')) {
    const reason = formatReason(action.slice('auth.refresh.failed.'.length));
    return t('txt_log_action_auth_refresh_failed', { reason });
  }
  return translatedOrHumanized(keyFor('txt_log_action_', action), action);
}

function formatMetaKey(key: string): string {
  return translatedOrHumanized(keyFor('txt_log_meta_', key), key);
}

function formatReason(reason: string): string {
  return translatedOrHumanized(keyFor('txt_log_reason_', reason), reason);
}

function formatTargetType(type: string): string {
  return translatedOrHumanized(keyFor('txt_log_target_type_', type), type);
}

function formatMetaValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return t('txt_dash');
  if (typeof value === 'boolean') return value ? t('txt_yes') : t('txt_no');
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

function formatMetaValueForKey(key: string, value: unknown): string {
  if (key === 'reason' && typeof value === 'string') return formatReason(value);
  if (key === 'trigger' && typeof value === 'string') {
    return translatedOrHumanized(keyFor('txt_log_trigger_', value), value);
  }
  if (key === 'type' && typeof value === 'string') {
    return formatTargetType(value);
  }
  return formatMetaValue(value);
}

function formatLogTarget(log: AuditLogEntry, metadata: Record<string, unknown>): string {
  const targetEmail = typeof metadata.targetEmail === 'string' ? metadata.targetEmail : '';
  return log.targetUserEmail || targetEmail || log.targetId || (log.targetType ? formatTargetType(log.targetType) : t('txt_dash'));
}

function iconForCategory(category: AuditLogCategory) {
  if (category === 'auth') return <ShieldAlert size={16} />;
  if (category === 'security') return <UserRound size={16} />;
  if (category === 'device') return <Smartphone size={16} />;
  if (category === 'data') return <Database size={16} />;
  return <Server size={16} />;
}

function buildRange(range: TimeRange): { from?: string; to?: string } {
  if (range === 'all') return {};
  const now = Date.now();
  const hours = range === '24h' ? 24 : range === '7d' ? 24 * 7 : 24 * 30;
  return {
    from: new Date(now - hours * 60 * 60 * 1000).toISOString(),
    to: new Date(now).toISOString(),
  };
}

function inferRetentionMode(settings: AuditLogSettings): RetentionMode {
  return settings.retentionDays === null && settings.maxEntries !== null ? 'entries' : 'days';
}

export default function LogCenterPage(props: LogCenterPageProps) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<FilterCategory>('all');
  const [level, setLevel] = useState<FilterLevel>('all');
  const [range, setRange] = useState<TimeRange>('7d');
  const [loading, setLoading] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [retentionMode, setRetentionMode] = useState<RetentionMode>('days');
  const [settings, setSettings] = useState<AuditLogSettings>({ retentionDays: 90, maxEntries: null });
  const [error, setError] = useState('');


  async function load(nextOffset: number): Promise<void> {
    setLoading(true);
    setError('');
    try {
      const rangeFilter = buildRange(range);
      const result = await props.onLoadLogs({
        limit: PAGE_SIZE,
        offset: nextOffset,
        category,
        level,
        q: search,
        ...rangeFilter,
      });
      setLogs(result.logs);
      setTotal(result.total);
      setHasMore(result.hasMore);
      setOffset(result.offset);
    } catch {
      setError(t('txt_load_logs_failed'));
      props.onNotify('error', t('txt_load_logs_failed'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(0);
  }, [category, level, range]);

  useEffect(() => {
    let cancelled = false;
    setSettingsLoading(true);
    props.onLoadSettings()
      .then((next) => {
        if (!cancelled) {
          setSettings(next);
          setRetentionMode(inferRetentionMode(next));
        }
      })
      .catch(() => {
        if (!cancelled) props.onNotify('error', t('txt_load_log_settings_failed'));
      })
      .finally(() => {
        if (!cancelled) setSettingsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function submitFilters(event: Event): void {
    event.preventDefault();
    void load(0);
  }

  async function saveSettings(): Promise<void> {
    setSettingsSaving(true);
    try {
      const next = await props.onSaveSettings(settings);
      setSettings(next);
      setRetentionMode(inferRetentionMode(next));
      setSettingsOpen(false);
      props.onNotify('success', t('txt_log_settings_saved'));
      void load(0);
    } catch {
      props.onNotify('error', t('txt_log_settings_save_failed'));
    } finally {
      setSettingsSaving(false);
    }
  }

  async function clearLogs(): Promise<void> {
    setSettingsSaving(true);
    try {
      await props.onClearLogs();
      setLogs([]);
      setTotal(0);
      setHasMore(false);
      setOffset(0);
      setClearConfirmOpen(false);
      props.onNotify('success', t('txt_logs_cleared'));
    } catch {
      props.onNotify('error', t('txt_clear_logs_failed'));
    } finally {
      setSettingsSaving(false);
    }
  }

  function selectRetentionMode(nextMode: RetentionMode): void {
    setRetentionMode(nextMode);
    setSettings((current) => nextMode === 'days'
      ? { retentionDays: current.retentionDays ?? 90, maxEntries: null }
      : { retentionDays: null, maxEntries: current.maxEntries ?? 10_000 });
  }

  const settingsBusy = settingsLoading || settingsSaving;

  return (
    <SettingsFrame
      title={t('nav_log_center')}
      description={t('txt_log_center_description')}
      actions={(
        <>
          <button type="button" className="btn btn-secondary small" onClick={() => setSettingsOpen(true)}>{t('txt_log_retention_settings')}</button>
          <button type="button" className="btn btn-danger small" onClick={() => setClearConfirmOpen(true)}>{t('txt_clear_all_logs')}</button>
        </>
      )}
    >
      <form className="log-filters" onSubmit={submitFilters}>
        <label className="log-search">
          <Search size={15} aria-hidden="true" />
          <input
            className="input"
            type="search"
            value={search}
            placeholder={t('txt_search')}
            title={t('txt_log_search_placeholder')}
            aria-label={t('txt_log_search_placeholder')}
            onInput={(event) => setSearch(event.currentTarget.value)}
          />
        </label>
        <select className="input" aria-label={t('txt_log_category')} value={category} onChange={(event) => setCategory(event.currentTarget.value as FilterCategory)}>
          {CATEGORY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{t(option.labelKey)}</option>)}
        </select>
        <select className="input" aria-label={t('txt_log_level')} value={level} onChange={(event) => setLevel(event.currentTarget.value as FilterLevel)}>
          {LEVEL_OPTIONS.map((option) => <option key={option.value} value={option.value}>{t(option.labelKey)}</option>)}
        </select>
        <select className="input" aria-label={t('txt_time_range')} value={range} onChange={(event) => setRange(event.currentTarget.value as TimeRange)}>
          {RANGE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{t(option.labelKey)}</option>)}
        </select>
        <RefreshButton busy={loading} onClick={() => void load(offset)} />
      </form>

      {!!error && <div className="settings-error" role="alert">{error}</div>}
      <div className="settings-rows">
        {logs.map((log) => {
          const metadata = parseMetadata(log);
          const logCategory = inferCategory(log, metadata);
          const logLevel = inferLevel(log, metadata);
          const details: Array<[string, string]> = [
            [t('txt_log_category'), t(`txt_log_category_${logCategory}`)],
            [t('txt_actor'), log.actorEmail || log.actorUserId || t('txt_dash')],
            [t('txt_target'), formatLogTarget(log, metadata)],
            ...Object.entries(metadata)
              .filter(([key]) => key !== 'category' && key !== 'level')
              .map(([key, value]): [string, string] => [formatMetaKey(key), formatMetaValueForKey(key, value)]),
          ];
          return (
            <details key={log.id} className="log-entry">
              <summary className="settings-row settings-link-row">
                <span className="settings-icon" aria-hidden="true">{iconForCategory(logCategory)}</span>
                <span className="settings-row-text">
                  <strong>
                    {formatAction(log.action)}
                    {logLevel !== 'info' && <SettingsTag tone={logLevel === 'warn' ? 'warn' : 'bad'}>{t(`txt_log_level_${logLevel}`)}</SettingsTag>}
                  </strong>
                  <span>{[log.actorEmail, formatSettingsDate(log.createdAt)].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="settings-row-actions"><ChevronDown size={16} aria-hidden="true" /></span>
              </summary>
              <dl>
                {details.map(([label, value], index) => (
                  <div key={index}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
                <div>
                  <dt>{t('txt_type')}</dt>
                  <dd><code>{log.action}</code></dd>
                </div>
              </dl>
            </details>
          );
        })}
        {!logs.length && (loading ? <LoadingState lines={5} compact /> : <SettingsEmpty>{t('txt_no_logs_found')}</SettingsEmpty>)}
      </div>
      {total > PAGE_SIZE && (
        <div className="settings-pager">
          <button type="button" className="explorer-icon-btn" disabled={loading || offset <= 0} title={t('txt_prev')} aria-label={t('txt_prev')} onClick={() => void load(Math.max(0, offset - PAGE_SIZE))}>
            <ChevronLeft size={16} />
          </button>
          <span>{offset + 1}–{offset + logs.length} / {total}</span>
          <button type="button" className="explorer-icon-btn" disabled={loading || !hasMore} title={t('txt_next')} aria-label={t('txt_next')} onClick={() => void load(offset + PAGE_SIZE)}>
            <ChevronRight size={16} />
          </button>
        </div>
      )}

      <ConfirmDialog
        open={settingsOpen}
        title={t('txt_log_retention_settings')}
        message={t('txt_log_retention_hint')}
        confirmText={settingsSaving ? t('txt_saving') : t('txt_save')}
        cancelText={t('txt_cancel')}
        confirmDisabled={settingsBusy}
        cancelDisabled={settingsSaving}
        onConfirm={() => void saveSettings()}
        onCancel={() => setSettingsOpen(false)}
      >
        <label className="field">
          <span>{t('txt_log_retention_mode')}</span>
          <select className="input" value={retentionMode} disabled={settingsBusy} onChange={(event) => selectRetentionMode(event.currentTarget.value as RetentionMode)}>
            <option value="days">{t('txt_log_retention_mode_days')}</option>
            <option value="entries">{t('txt_log_retention_mode_entries')}</option>
          </select>
        </label>
        <label className="field">
          <span>{retentionMode === 'days' ? t('txt_log_retention_days') : t('txt_log_max_entries')}</span>
          <select
            key={retentionMode}
            className="input"
            value={String((retentionMode === 'days' ? settings.retentionDays : settings.maxEntries) ?? 0)}
            disabled={settingsBusy}
            onChange={(event) => {
              const value = Number(event.currentTarget.value) || null;
              setSettings(retentionMode === 'days' ? { retentionDays: value, maxEntries: null } : { retentionDays: null, maxEntries: value });
            }}
          >
            {(retentionMode === 'days' ? RETENTION_OPTIONS : MAX_ENTRY_OPTIONS).map((option) => <option key={option.value} value={option.value}>{t(option.labelKey)}</option>)}
          </select>
        </label>
      </ConfirmDialog>

      <ConfirmDialog
        open={clearConfirmOpen}
        title={t('txt_clear_all_logs')}
        message={t('txt_clear_logs_confirm')}
        confirmText={t('txt_clear_all_logs')}
        cancelText={t('txt_cancel')}
        danger
        confirmDisabled={settingsSaving}
        cancelDisabled={settingsSaving}
        onConfirm={() => void clearLogs()}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </SettingsFrame>
  );
}
