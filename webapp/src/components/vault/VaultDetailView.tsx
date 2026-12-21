import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { AlertTriangle, Archive, Check, ChevronRight, Clipboard, Columns3, Layers, Download, Eye, EyeOff, ExternalLink, FileCode2, Lock, MoreHorizontal, RefreshCw, RotateCcw, ShieldCheck, ShieldAlert, Square, Star, Trash2, X } from 'lucide-preact';
import { useDialogLifecycle } from '@/components/ConfirmDialog';
import { looksLikeCipherString } from '@/lib/app-support';
import type { TotpCodeResult } from '@/lib/crypto';
import { checkPasswordLeaked, type PasswordBreachResult } from '@/lib/password-security';
import type { Cipher } from '@/lib/types';
import { t } from '@/lib/i18n';
import { passwordStrengthLevel } from '@/lib/password-strength';
import { anchoredMenu, CopyIconButton, PopoverMenu, SecretText, mask, type MenuEntry, type MenuState } from '@/components/vault/explorer-shared';
import Field from '@/components/vault/DetailField';
import ItemHistoryDialog from '@/components/vault/ItemHistoryDialog';
import type { VaultItemVersion } from '@/hooks/useVaultSendActions';
import {
  CardBrandIcon,
  VaultListIcon,
  cipherDotenv,
  copyToClipboard,
  displayCardBrand,
  formatAttachmentSize,
  formatHistoryTime,
  formatTotp,
  isCipherDeleted,
  openUri,
  parseFieldType,
  toBooleanFieldValue,
} from '@/components/vault/vault-page-helpers';

function isAbortError(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError';
}

interface VaultDetailViewProps {
  selectedCipher: Cipher;
  repromptApprovedCipherId: string | null;
  showPassword: boolean;
  totpLive: TotpCodeResult | null;
  passkeyCreatedAt: string | null;
  hiddenFieldVisibleMap: Record<number, boolean>;
  folderName: (id: string | null | undefined) => string;
  onOpenFolder: (folderId: string) => void;
  downloadingAttachmentKey: string;
  attachmentDownloadPercent: number | null;
  onOpenReprompt: () => void;
  onToggleShowPassword: () => void;
  onToggleHiddenField: (index: number) => void;
  onDownloadAttachment: (cipher: Cipher, attachmentId: string) => void;
  onStartEdit: () => void;
  onDelete: (cipher: Cipher) => void;
  onRestore: (cipher: Cipher) => void | Promise<void>;
  onArchive: (cipher: Cipher) => void | Promise<void>;
  onUnarchive: (cipher: Cipher) => void | Promise<void>;
  onLoadVersions: (cipher: Cipher) => Promise<VaultItemVersion[]>;
  onRestoreVersion: (cipher: Cipher, versionId: string) => Promise<void>;
  environments: Array<{ id: string; label: string }>;
  onOpenEnvironment: (cipherId: string) => void;
  onOpenEnvironments: () => void;
  onCompareEnvironments: () => void;
  onToggleFavorite: (cipher: Cipher) => void;
}

function PasswordHistoryDialog(props: {
  open: boolean;
  entries: Array<{ password: string; lastUsedDate: string | null }>;
  onClose: () => void;
}) {
  useDialogLifecycle(props.open, props.onClose);

  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  useEffect(() => setRevealed({}), [props.open]);

  if (!props.open || typeof document === 'undefined') return null;
  return createPortal(
    <div className="dialog-mask open" onClick={(event) => event.target === event.currentTarget && props.onClose()}>
      <section className="dialog-card password-history-dialog open" role="dialog" aria-modal="true" aria-label={t('txt_password_history')}>
        <div className="password-history-head">
          <h3 className="dialog-title">{t('txt_password_history')}</h3>
          <button type="button" className="password-history-close" aria-label={t('txt_close')} onClick={props.onClose}>
            <X size={18} />
          </button>
        </div>
        <p className="password-history-help">{t('txt_password_history_help')}</p>
        <ol className="password-history-list">
          {props.entries.map((entry, index) => (
            <li key={index}>
              <span className="password-history-value">
                {revealed[index] ? <SecretText value={entry.password} /> : <span className="secret-text">{mask(entry.password)}</span>}
                <small>{t('txt_password_replaced_value', { value: formatHistoryTime(entry.lastUsedDate) })}</small>
              </span>
              <button
                type="button"
                className="copy-icon-btn"
                title={revealed[index] ? t('txt_hide') : t('txt_reveal')}
                aria-label={revealed[index] ? t('txt_hide') : t('txt_reveal')}
                onClick={() => setRevealed((current) => ({ ...current, [index]: !current[index] }))}
              >
                {revealed[index] ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
              <CopyIconButton label={t('txt_copy')} icon={<Clipboard size={15} />} getValue={() => entry.password} />
            </li>
          ))}
        </ol>
      </section>
    </div>,
    document.body
  );
}

function Section(props: { title: string; children: ComponentChildren }) {
  return <section className="detail-card" aria-label={props.title}>{props.children}</section>;
}

const STRENGTH_KEYS = ['txt_password_strength_weak', 'txt_password_strength_fair', 'txt_password_strength_good', 'txt_password_strength_strong'];

export default function VaultDetailView(props: VaultDetailViewProps) {
  const cipher = props.selectedCipher;
  const selectedAttachments = Array.isArray(cipher.attachments) ? cipher.attachments : [];
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [passwordHistoryOpen, setPasswordHistoryOpen] = useState(false);
  const [itemHistoryOpen, setItemHistoryOpen] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [breachResult, setBreachResult] = useState<PasswordBreachResult | null>(null);
  const [checkingBreach, setCheckingBreach] = useState(false);
  const breachControllerRef = useRef<AbortController | null>(null);
  const isArchived = !!(cipher.archivedDate || (cipher as { archivedAt?: string | null }).archivedAt);
  const isDeleted = isCipherDeleted(cipher);
  const locked = Number(cipher.reprompt || 0) === 1 && props.repromptApprovedCipherId !== cipher.id;
  const passwordHistoryEntries = useMemo(
    () =>
      (cipher.passwordHistory || [])
        .map((entry) => ({
          password: String(entry?.decPassword || entry?.password || ''),
          lastUsedDate: entry?.lastUsedDate ?? null,
        }))
        .filter((entry) => entry.password.trim()),
    [cipher.passwordHistory]
  );
  useEffect(() => {
    breachControllerRef.current?.abort();
    breachControllerRef.current = null;
    setRevealed({});
    setPasswordHistoryOpen(false);
    setBreachResult(null);
    setCheckingBreach(false);
    return () => {
      breachControllerRef.current?.abort();
      breachControllerRef.current = null;
    };
  }, [cipher.id, cipher.login?.decPassword]);
  const checkBreach = async () => {
    const password = String(cipher.login?.decPassword || '');
    if (!password) return;
    breachControllerRef.current?.abort();
    const controller = new AbortController();
    breachControllerRef.current = controller;
    setCheckingBreach(true);
    setBreachResult(null);
    try {
      const result = await checkPasswordLeaked(password, fetch, controller.signal);
      if (controller.signal.aborted) return;
      setBreachResult(result);
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      setBreachResult({ count: null, available: false });
    } finally {
      if (breachControllerRef.current === controller) {
        breachControllerRef.current = null;
        setCheckingBreach(false);
      }
    }
  };
  const formatDownloadLabel = (attachmentId: string) => {
    const downloadKey = `${cipher.id}:${attachmentId}`;
    if (props.downloadingAttachmentKey !== downloadKey) return t('txt_download');
    return props.attachmentDownloadPercent == null
      ? t('txt_downloading')
      : t('txt_downloading_percent', { percent: props.attachmentDownloadPercent });
  };
  // Props for a secret whose reveal state lives in this view.
  const secret = (key: string) => ({
    secret: true,
    revealed: !!revealed[key],
    onToggleReveal: () => setRevealed((current) => ({ ...current, [key]: !current[key] })),
  });

  const folderPath = cipher.folderId ? props.folderName(cipher.folderId) : '';
  const password = cipher.login?.decPassword || '';
  const strength = passwordStrengthLevel(password);
  const card = cipher.card;
  const identity = cipher.identity;
  const ssh = cipher.sshKey;
  const bank = cipher.bankAccount;
  const license = cipher.driversLicense;
  const passport = cipher.passport;
  const fields = (cipher.fields || []).filter((field) => parseFieldType(field.type) !== 3);
  const uris = (cipher.login?.uris || []).map((uri) => uri.decUri || uri.uri || '').filter((value) => value.trim());

  const menuEntries: MenuEntry[] = [];
  if (!locked && password) {
    menuEntries.push({ label: t('txt_check_password_breach'), icon: <ShieldCheck size={15} />, group: 'use', onSelect: () => void checkBreach() });
  }
  if (!locked && fields.length) {
    menuEntries.push({ label: t('txt_copy_as_env'), icon: <FileCode2 size={15} />, group: 'use', onSelect: () => copyToClipboard(cipherDotenv(cipher)) });
  }
  if (!locked && props.environments.length > 1) {
    menuEntries.push({ label: t('txt_compare'), icon: <Columns3 size={15} />, group: 'use', onSelect: props.onCompareEnvironments });
  }
  if (!isDeleted) {
    menuEntries.push(isArchived
      ? { label: t('txt_unarchive'), icon: <RotateCcw size={15} />, group: 'organize', onSelect: () => void props.onUnarchive(cipher) }
      : { label: t('txt_archive'), icon: <Archive size={15} />, group: 'organize', onSelect: () => void props.onArchive(cipher) });
  }
  menuEntries.push({
    label: isDeleted ? t('txt_delete_permanently') : t('txt_delete'),
    icon: <Trash2 size={15} />,
    danger: true,
    group: 'delete',
    onSelect: () => props.onDelete(cipher),
  });

  return (
    <div className="detail-doc">
      <header className="detail-hero">
        <span className="detail-hero-icon" aria-hidden="true">
          <VaultListIcon cipher={cipher} />
        </span>
        <div className="detail-hero-main">
          <h2 className="detail-hero-title">{cipher.decName || t('txt_no_name')}</h2>
          <div className="detail-hero-meta">
            {folderPath ? (
              <button type="button" className="detail-crumbs" title={folderPath} onClick={() => props.onOpenFolder(cipher.folderId!)}>
                {folderPath.split('/').map((part, index) => (
                  <span key={index} className="detail-crumb">
                    {index > 0 && <ChevronRight size={12} aria-hidden="true" />}
                    {part}
                  </span>
                ))}
              </button>
            ) : (
              <span className="detail-crumbs muted">{t('txt_no_folder')}</span>
            )}
            {isArchived && <span className="list-badge archive-badge">{t('txt_archived')}</span>}
          </div>
        </div>
        <div className="detail-toolbar" role="toolbar" aria-label={t('txt_more_actions')}>
          {isDeleted ? (
            <button type="button" className="btn btn-secondary small" onClick={() => void props.onRestore(cipher)}>
              <RotateCcw size={14} className="btn-icon" /> {t('txt_restore')}
            </button>
          ) : (
            <>
              <button
                type="button"
                className={`explorer-icon-btn detail-star ${cipher.favorite ? 'on' : ''}`}
                title={t('txt_favorite')}
                aria-label={t('txt_favorite')}
                aria-pressed={!!cipher.favorite}
                onClick={() => props.onToggleFavorite(cipher)}
              >
                <Star size={16} />
              </button>
              <button type="button" className="btn btn-secondary small detail-edit" onClick={props.onStartEdit}>{t('txt_edit')}</button>
            </>
          )}
          <button
            type="button"
            className="explorer-icon-btn"
            title={t('txt_more_actions')}
            aria-label={t('txt_more_actions')}
            aria-haspopup="menu"
            onClick={(event) => setMenu(anchoredMenu(event as unknown as MouseEvent, menuEntries))}
          >
            <MoreHorizontal size={17} />
          </button>
        </div>
      </header>

      {props.environments.length > 1 && (
        <nav className="detail-envs" aria-label={t('txt_environments')}>
          <button type="button" className="explorer-icon-btn" title={t('txt_environments')} aria-label={t('txt_environments')} onClick={props.onOpenEnvironments}>
            <Layers size={15} />
          </button>
          {props.environments.map((env) => (
            <button
              key={env.id}
              type="button"
              className={`detail-env ${env.id === cipher.id ? 'active' : ''}`}
              aria-current={env.id === cipher.id ? 'page' : undefined}
              onClick={() => env.id !== cipher.id && props.onOpenEnvironment(env.id)}
            >
              {env.label}
            </button>
          ))}
        </nav>
      )}

      {locked && (
        <section className="detail-locked">
          <div className="detail-empty-icon" aria-hidden="true"><Lock size={22} /></div>
          <strong>{t('txt_master_password_reprompt_2')}</strong>
          <span>{t('txt_this_item_requires_master_password_every_time_before_viewing_details')}</span>
          <button type="button" className="btn btn-primary small" onClick={props.onOpenReprompt}>
            <Eye size={14} className="btn-icon" /> {t('txt_unlock_details')}
          </button>
        </section>
      )}

      {!locked && (
        <>
          {cipher.login && (
            <Section title={t('txt_login_credentials')}>
              <Field label={t('txt_username')} value={cipher.login.decUsername || ''} />
              <Field
                label={t('txt_password')}
                value={password}
                secret
                revealed={props.showPassword}
                onToggleReveal={props.onToggleShowPassword}
                actions={checkingBreach
                  ? <span className="detail-field-note" role="status"><RefreshCw size={13} className="spin" /> {t('txt_checking_password_security')}</span>
                  : strength > 0 && <span className={`detail-strength level-${strength}`} title={t('txt_password_strength')}>{t(STRENGTH_KEYS[strength - 1])}</span>}
              >
                {breachResult && (
                  <div className={`password-breach-inline ${breachResult.available ? (breachResult.count ? 'danger' : 'safe') : 'warning'}`} role="status">
                    {breachResult.available ? (breachResult.count ? <ShieldAlert size={15} /> : <ShieldCheck size={15} />) : <AlertTriangle size={15} />}
                    <span>{breachResult.available ? (breachResult.count ? t('txt_password_exposed_count', { count: breachResult.count }) : t('txt_password_not_found_in_breaches')) : t('txt_password_security_check_failed')}</span>
                  </div>
                )}
              </Field>
              {!!cipher.login.decTotp && (
                <Field
                  label={t('txt_code')}
                  value={props.totpLive?.code || ''}
                  copy={() => props.totpLive?.code || ''}
                  display={<strong className="totp-code">{props.totpLive ? formatTotp(props.totpLive.code) : t('txt_text_3')}</strong>}
                  actions={<span className="detail-field-note">{t('txt_seconds_left', { seconds: props.totpLive?.remain ?? 0 })}</span>}
                />
              )}
              {uris.map((value, index) => {
                const unreadable = looksLikeCipherString(value);
                return (
                  <Field
                    key={`uri-${index}`}
                    label={t('txt_website')}
                    value={unreadable ? t('txt_decrypt_failed_2') : value}
                    copy={unreadable ? false : undefined}
                    actions={!unreadable && (
                      <button type="button" className="copy-icon-btn" title={t('txt_open')} aria-label={t('txt_open')} onClick={() => openUri(value)}>
                        <ExternalLink size={14} />
                      </button>
                    )}
                  />
                );
              })}
            </Section>
          )}

          {card && (
            <Section title={t('txt_card_details')}>
              <Field label={t('txt_cardholder_name')} value={card.decCardholderName || ''} />
              <Field label={t('txt_number')} value={card.decNumber || ''} {...secret('cardNumber')} />
              <Field
                label={t('txt_brand')}
                value={card.decBrand || ''}
                display={card.decBrand ? <span className="card-brand-detail"><CardBrandIcon brand={card.decBrand} />{displayCardBrand(card.decBrand)}</span> : undefined}
                copy={false}
              />
              <Field label={t('txt_expiry')} value={card.decExpMonth || card.decExpYear ? `${card.decExpMonth || ''}/${card.decExpYear || ''}` : ''} mono />
              <Field label={t('txt_security_code')} value={card.decCode || ''} {...secret('cardCode')} />
            </Section>
          )}

          {identity && (
            <Section title={t('txt_identity_details')}>
              <Field label={t('txt_name')} value={`${identity.decFirstName || ''} ${identity.decLastName || ''}`.trim()} />
              <Field label={t('txt_username')} value={identity.decUsername || ''} />
              <Field label={t('txt_email')} value={identity.decEmail || ''} />
              <Field label={t('txt_phone')} value={identity.decPhone || ''} />
              <Field label={t('txt_company')} value={identity.decCompany || ''} />
              <Field
                label={t('txt_address')}
                value={[identity.decAddress1, identity.decAddress2, identity.decAddress3, identity.decCity, identity.decState, identity.decPostalCode, identity.decCountry].filter(Boolean).join(', ')}
              />
            </Section>
          )}

          {ssh && (
            <Section title={t('txt_ssh_key')}>
              <Field label={t('txt_private_key')} value={ssh.decPrivateKey || ''} {...secret('sshPrivate')} multiline />
              <Field label={t('txt_public_key')} value={ssh.decPublicKey || ''} mono multiline />
              <Field label={t('txt_fingerprint')} value={ssh.decFingerprint || ''} mono />
            </Section>
          )}

          {bank && (
            <Section title={t('txt_bank_account_details')}>
              <Field label={t('txt_bank_name')} value={bank.decBankName || ''} />
              <Field label={t('txt_name_on_account')} value={bank.decNameOnAccount || ''} />
              <Field label={t('txt_account_type')} value={bank.decAccountType || ''} />
              <Field label={t('txt_account_number')} value={bank.decAccountNumber || ''} {...secret('bankAccount')} />
              <Field label={t('txt_routing_number')} value={bank.decRoutingNumber || ''} mono />
              <Field label={t('txt_branch_number')} value={bank.decBranchNumber || ''} mono />
              <Field label={t('txt_pin')} value={bank.decPin || ''} {...secret('bankPin')} />
              <Field label={t('txt_swift_code')} value={bank.decSwiftCode || ''} mono />
              <Field label={t('txt_iban')} value={bank.decIban || ''} mono />
              <Field label={t('txt_bank_contact_phone')} value={bank.decBankContactPhone || ''} />
            </Section>
          )}

          {license && (
            <Section title={t('txt_drivers_license_details')}>
              <Field label={t('txt_name')} value={[license.decFirstName, license.decMiddleName, license.decLastName].filter(Boolean).join(' ')} />
              <Field label={t('txt_date_of_birth')} value={license.decDateOfBirth || ''} />
              <Field label={t('txt_license_number')} value={license.decLicenseNumber || ''} mono />
              <Field label={t('txt_issuing_country')} value={license.decIssuingCountry || ''} />
              <Field label={t('txt_issuing_state')} value={license.decIssuingState || ''} />
              <Field label={t('txt_issue_date')} value={license.decIssueDate || ''} />
              <Field label={t('txt_expiration_date')} value={license.decExpirationDate || ''} />
              <Field label={t('txt_issuing_authority')} value={license.decIssuingAuthority || ''} />
              <Field label={t('txt_license_class')} value={license.decLicenseClass || ''} />
            </Section>
          )}

          {passport && (
            <Section title={t('txt_passport_details')}>
              <Field label={t('txt_name')} value={[passport.decGivenName, passport.decSurname].filter(Boolean).join(' ')} />
              <Field label={t('txt_date_of_birth')} value={passport.decDateOfBirth || ''} />
              <Field label={t('txt_sex')} value={passport.decSex || ''} />
              <Field label={t('txt_birth_place')} value={passport.decBirthPlace || ''} />
              <Field label={t('txt_nationality')} value={passport.decNationality || ''} />
              <Field label={t('txt_issuing_country')} value={passport.decIssuingCountry || ''} />
              <Field label={t('txt_passport_number')} value={passport.decPassportNumber || ''} mono />
              <Field label={t('txt_passport_type')} value={passport.decPassportType || ''} />
              <Field label={t('txt_national_id_number')} value={passport.decNationalIdentificationNumber || ''} mono />
              <Field label={t('txt_issuing_authority')} value={passport.decIssuingAuthority || ''} />
              <Field label={t('txt_issue_date')} value={passport.decIssueDate || ''} />
              <Field label={t('txt_expiration_date')} value={passport.decExpirationDate || ''} />
            </Section>
          )}

          <Section title={t('txt_more_fields')}>
            {fields.map((field, index) => {
              const fieldType = parseFieldType(field.type);
              const label = field.decName || t('txt_field');
              const raw = field.decValue || '';
              if (fieldType === 2) {
                const checked = toBooleanFieldValue(raw);
                return (
                  <Field
                    key={`field-${index}`}
                    label={label}
                    value={raw}
                    display={<span className="detail-bool">{checked ? <Check size={14} /> : <Square size={14} />} {checked ? t('txt_checked') : t('txt_unchecked')}</span>}
                  />
                );
              }
              // An empty custom field is a placeholder to fill in later (added from the compare view).
              if (!raw) return <Field key={`field-${index}`} label={label} copy={false} display={<span className="detail-field-empty">—</span>} />;
              return (
                <Field
                  key={`field-${index}`}
                  label={label}
                  value={raw}
                  secret={fieldType === 1}
                  revealed={!!props.hiddenFieldVisibleMap[index]}
                  onToggleReveal={() => props.onToggleHiddenField(index)}
                  multiline={fieldType !== 1}
                />
              );
            })}
            {!!props.passkeyCreatedAt && (
              <Field label={t('txt_passkey')} value={t('txt_passkey_created_at_value', { value: formatHistoryTime(props.passkeyCreatedAt) })} copy={false} />
            )}
            {selectedAttachments.map((attachment) => {
              const attachmentId = String(attachment?.id || '').trim();
              if (!attachmentId) return null;
              const fileName = String(attachment.decFileName || attachment.fileName || attachmentId).trim() || attachmentId;
              return (
                <Field
                  key={`view-attachment-${attachmentId}`}
                  label={t('txt_attachment')}
                  value={[fileName, formatAttachmentSize(attachment)].filter(Boolean).join(', ')}
                  copy={false}
                  actions={(
                    <button
                      type="button"
                      className="detail-field-link"
                      aria-label={`${formatDownloadLabel(attachmentId)}: ${fileName}`}
                      disabled={props.downloadingAttachmentKey === `${cipher.id}:${attachmentId}`}
                      onClick={() => props.onDownloadAttachment(cipher, attachmentId)}
                    >
                      <Download size={13} /> {formatDownloadLabel(attachmentId)}
                    </button>
                  )}
                />
              );
            })}
            <Field label={t('txt_notes')} value={cipher.decNotes || ''} {...secret('notes')} plain multiline />
          </Section>

          <p className="detail-hint">
            {t('txt_click_row_to_copy')}{' '}
            <button type="button" className="password-history-link" onClick={() => setItemHistoryOpen(true)}>{t('txt_item_history')}</button>
            {passwordHistoryEntries.length > 0 && (
              <>
                {' · '}
                <button type="button" className="password-history-link" onClick={() => setPasswordHistoryOpen(true)}>{t('txt_password_history')}</button>
              </>
            )}
          </p>
          {(cipher.creationDate || cipher.revisionDate) && (
            <footer className="detail-meta">
              <span>{t('txt_last_edited_value', { value: formatHistoryTime(cipher.revisionDate) })}</span>
              <span>{t('txt_created_value', { value: formatHistoryTime(cipher.creationDate) })}</span>
              {!!cipher.login?.passwordRevisionDate && (
                <span>{t('txt_password_updated_value', { value: formatHistoryTime(cipher.login.passwordRevisionDate) })}</span>
              )}
            </footer>
          )}
        </>
      )}
      {itemHistoryOpen && (
        <ItemHistoryDialog
          items={[{ cipher, label: '' }]}
          onClose={() => setItemHistoryOpen(false)}
          onLoad={props.onLoadVersions}
          onRestore={props.onRestoreVersion}
        />
      )}
      {menu && <PopoverMenu {...menu} onClose={() => setMenu(null)} />}
      <PasswordHistoryDialog
        open={passwordHistoryOpen}
        entries={passwordHistoryEntries}
        onClose={() => setPasswordHistoryOpen(false)}
      />
    </div>
  );
}
