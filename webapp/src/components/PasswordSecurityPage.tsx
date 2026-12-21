import { useEffect, useMemo, useState } from 'preact/hooks';
import { CheckCircle2, ShieldCheck, Unplug } from 'lucide-preact';
import { Link } from 'wouter';
import ConfirmDialog from '@/components/ConfirmDialog';
import { buildCipherDuplicateSignatures, isCipherVisibleInNormalVault, VaultListIcon } from '@/components/vault/vault-page-helpers';
import { getPasswordSecurityState, readPasswordSecurityState, startPasswordSecurityScan, subscribePasswordSecurityState } from '@/lib/password-security-cache';
import { isEligibleCipher, isWeakPassword } from '@/lib/password-security';
import { groupBySignature } from '@/lib/vault-list';
import { t } from '@/lib/i18n';
import type { Cipher } from '@/lib/types';

interface PasswordSecurityPageProps {
  ciphers: Cipher[];
  loading: boolean;
  onDelete: (cipher: Cipher) => Promise<void>;
}

type SecurityTab = 'reused' | 'exposed' | 'weak' | 'duplicates';

interface RiskGroup {
  title: string;
  help: string;
  ciphers: Cipher[];
  // Copies of one login: all but the first can go to the trash.
  copies: boolean;
}

const sharesSignature = (ciphers: Cipher[], mode: 'exact' | 'login-site') =>
  groupBySignature(ciphers, (cipher) => buildCipherDuplicateSignatures(cipher, mode)).some((group) => group.length === ciphers.length);

// Says why these items belong together, from the most to the least obvious fix.
function describeGroup(ciphers: Cipher[]): RiskGroup {
  if (sharesSignature(ciphers, 'exact')) return { title: t('txt_identical_copies'), help: t('txt_identical_copies_help'), ciphers, copies: true };
  if (sharesSignature(ciphers, 'login-site')) return { title: t('txt_same_login_saved_twice'), help: t('txt_same_login_saved_twice_help'), ciphers, copies: true };
  return { title: t('txt_same_password_on', { count: ciphers.length }), help: t('txt_same_password_on_help'), ciphers, copies: false };
}

function vaultFingerprint(ciphers: Cipher[]): string {
  return JSON.stringify(ciphers.map((cipher) => ({
    id: cipher.id,
    type: cipher.type,
    revisionDate: cipher.revisionDate || '',
    deletedDate: cipher.deletedDate || (cipher as { deletedAt?: string | null }).deletedAt || '',
  })));
}

function formatCheckedAt(value: number): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(value);
}

export default function PasswordSecurityPage(props: PasswordSecurityPageProps) {
  const fingerprint = vaultFingerprint(props.ciphers);
  const [securityState, setSecurityState] = useState(() => getPasswordSecurityState(fingerprint));
  const [pickedTab, setPickedTab] = useState<SecurityTab | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Cipher | null>(null);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    setSecurityState(getPasswordSecurityState(fingerprint));
    return subscribePasswordSecurityState(() => {
      const next = readPasswordSecurityState(fingerprint);
      if (next) setSecurityState(next);
    });
  }, [fingerprint]);

  const { report, scannedAt, scanning, progress, scanError } = securityState;

  // Logins changed since the scan have not been looked up in the breach database.
  const outdated = !!report && securityState.reportFingerprint !== fingerprint;
  const eligible = useMemo(() => props.ciphers.filter(isEligibleCipher), [props.ciphers]);
  const eligibleCount = eligible.length;
  const risks = useMemo(() => {
    if (!report) return { reusedGroups: [], reused: [], exposed: [], weak: [] };
    const passwordOf = (cipher: Cipher) => String(cipher.login?.decPassword || '');
    const checked = new Map(report.items.map((item) => [item.cipherId, item]));
    const exposureOf = (cipher: Cipher) => {
      const item = checked.get(cipher.id);
      return item?.password === passwordOf(cipher) ? item.exposedCount || 0 : 0;
    };
    // Reuse and weakness follow the vault as it is now, so a fixed login leaves the list at once.
    const reusedGroups = groupBySignature(eligible, (cipher) => [passwordOf(cipher)]);
    return {
      reusedGroups: reusedGroups.map(describeGroup),
      reused: reusedGroups.flat(),
      exposed: eligible.filter(exposureOf).map((cipher) => ({ cipher, count: exposureOf(cipher) })).sort((a, b) => b.count - a.count),
      weak: eligible.filter((cipher) => isWeakPassword(passwordOf(cipher), String(cipher.login?.decUsername || ''))),
    };
  }, [report, eligible]);
  const duplicateGroups = useMemo(() => {
    const visible = props.ciphers.filter(isCipherVisibleInNormalVault);
    return groupBySignature(visible, (cipher) => [...buildCipherDuplicateSignatures(cipher, 'exact'), ...buildCipherDuplicateSignatures(cipher, 'login-site')]).map(describeGroup);
  }, [props.ciphers]);

  const counts = { reused: risks.reused.length, exposed: risks.exposed.length, weak: risks.weak.length, duplicates: duplicateGroups.length };
  const toFix = new Set([...risks.reused, ...risks.exposed.map((item) => item.cipher), ...risks.weak]).size;
  const tabs: Array<{ id: SecurityTab; label: string }> = [
    { id: 'reused', label: t('txt_reused_passwords') },
    { id: 'exposed', label: t('txt_exposed_passwords') },
    { id: 'weak', label: t('txt_weak_passwords') },
    { id: 'duplicates', label: t('txt_duplicates') },
  ];
  // Open on the first tab that has something in it.
  const tab = pickedTab || tabs.find(({ id }) => id !== 'duplicates' && counts[id])?.id || 'reused';

  const renderItem = (cipher: Cipher, options: { note?: string; action: 'change' | 'trash' | null }) => (
    <div key={cipher.id} className="security-item">
      <span className="list-row-icon" aria-hidden="true"><VaultListIcon cipher={cipher} /></span>
      <Link href={`/vault?cipher=${encodeURIComponent(cipher.id)}`} className="security-item-text" title={t('txt_password_security_jump')}>
        <strong>{cipher.decName || t('txt_no_name')}</strong>
        <span>{[cipher.login?.decUsername, options.note].filter(Boolean).join(' · ')}</span>
      </Link>
      {options.action === 'change' && (
        <Link href={`/vault?edit=${encodeURIComponent(cipher.id)}`} className="btn btn-secondary small">{t('txt_change_password')}</Link>
      )}
      {options.action === 'trash' && (
        <button type="button" className="btn btn-secondary small" onClick={() => setPendingDelete(cipher)}>{t('txt_move_to_trash')}</button>
      )}
    </div>
  );
  const renderGroups = (groups: RiskGroup[]) => groups.map((group) => (
    <section key={group.ciphers.map((cipher) => cipher.id).join()} className="settings-rows security-group">
      <header>
        <strong>{group.title}</strong>
        <span>{group.help}</span>
      </header>
      {group.ciphers.map((cipher, index) => renderItem(cipher, { action: !group.copies ? 'change' : index ? 'trash' : null }))}
    </section>
  ));

  const title = scanning
    ? t('txt_checking_password_security')
    : report && toFix ? t('txt_passwords_to_fix', { count: toFix }) : report && !outdated ? t('txt_no_password_risks') : t('txt_password_security');

  return (
    <section className="security-page" aria-label={t('txt_password_security')}>
      <header className="security-head">
        <div>
          <h1 aria-live="polite">{title}{scanning && ` ${progress.checked} / ${progress.total}`}</h1>
          <p>
            {report && !scanning && `${t('txt_logins_checked', { count: report.checkedCount })} `}
            {t('txt_password_security_privacy')}
          </p>
          {scannedAt && <p>{t('txt_password_security_last_checked', { value: formatCheckedAt(scannedAt) })}</p>}
        </div>
        <button
          type="button"
          className={`btn small ${report && !outdated ? 'btn-secondary' : 'btn-primary'}`}
          disabled={props.loading || scanning || eligibleCount === 0}
          onClick={() => {
            setPickedTab(null);
            startPasswordSecurityScan(fingerprint, props.ciphers);
          }}
        >
          {report ? t('txt_recheck_password_security') : t('txt_check_password_security')}
        </button>
      </header>

      {scanError && <div className="password-security-notice warning" role="alert"><Unplug size={16} />{t('txt_password_security_check_failed')}</div>}
      {!!report?.unavailableCount && (
        <div className="password-security-notice warning"><Unplug size={16} />{t('txt_password_security_unavailable', { count: report.unavailableCount })}</div>
      )}

      <div className="security-tabs" role="tablist" aria-label={t('txt_password_security')}>
        {tabs.map(({ id, label }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setPickedTab(id)}>
            {label}{(report || id === 'duplicates') && ` ${counts[id]}`}
          </button>
        ))}
        {tab === 'duplicates' && counts.duplicates > 0 && <Link href="/vault?show=duplicates" className="modal-link">{t('txt_open_vault')}</Link>}
      </div>

      {tab !== 'duplicates' && !report ? !scanning && !props.loading && (
        <div className="password-security-empty">
          <ShieldCheck size={26} aria-hidden="true" />
          <strong>{eligibleCount ? t('txt_password_security_ready') : t('txt_password_security_no_login')}</strong>
          <span>{eligibleCount ? t('txt_password_security_manual') : t('txt_password_security_no_login_help')}</span>
        </div>
      ) : !counts[tab] ? (
        <div className="password-security-empty"><CheckCircle2 size={25} aria-hidden="true" /><strong>{t('txt_no_password_risks_in_filter')}</strong></div>
      ) : tab === 'duplicates' ? renderGroups(duplicateGroups)
        : tab === 'reused' ? renderGroups(risks.reusedGroups)
          : (
            <section className="settings-rows">
              {tab === 'weak'
                ? risks.weak.map((cipher) => renderItem(cipher, { action: 'change' }))
                : risks.exposed.map(({ cipher, count }) => renderItem(cipher, { note: t('txt_password_security_exposed_short', { count }), action: 'change' }))}
            </section>
          )}

      <ConfirmDialog
        open={!!pendingDelete}
        title={t('txt_delete_item')}
        message={t('txt_are_you_sure_you_want_to_delete_this_item')}
        danger
        confirmDisabled={deleting}
        cancelDisabled={deleting}
        onConfirm={() => {
          if (!pendingDelete) return;
          setDeleting(true);
          props.onDelete(pendingDelete)
            .then(() => setPendingDelete(null))
            .catch(() => { /* the action layer already shows the error toast */ })
            .finally(() => setDeleting(false));
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  );
}
