import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getAvatar, onAvatarChange, removeAvatar, setAvatarFromFile } from '@/lib/avatar';
import { BRAND } from '@shared/brand';
import { Clipboard, KeyRound, RefreshCw, ShieldCheck, ShieldOff, Trash2 } from 'lucide-preact';
import { copyTextToClipboard } from '@/lib/clipboard';
import qrcode from 'qrcode-generator';
import type { AccountPasskeyCredential, Profile, TwoFactorPasskeyCredential, TwoFactorPasskeySettings, YubiKeyOtpSettings } from '@/lib/types';
import { AVAILABLE_LOCALES, getLocale, setLocale, t, type Locale } from '@/lib/i18n';
import ConfirmDialog from '@/components/ConfirmDialog';
import { SettingsGroup, SettingsRow, formatSettingsDate } from '@/components/SettingsLayout';
import { CopyIconButton } from '@/components/vault/explorer-shared';

interface SettingsPageProps {
  // One part of the page, as picked in the settings sidebar; null shows all of them (phones).
  section: string | null;
  profile: Profile;
  totpEnabled: boolean;
  yubikeyEnabled: boolean;
  passkey2faEnabled: boolean;
  themePreference: ThemePreference;
  lockTimeoutMinutes: 0 | 1 | 5 | 15 | 30;
  sessionTimeoutAction: 'lock' | 'logout';
  onThemePreferenceChange: (preference: ThemePreference) => void;
  onVerifyMasterPassword: (email: string, password: string) => Promise<void>;
  onChangePassword: (currentPassword: string, nextPassword: string, nextPassword2: string) => Promise<void>;
  onSavePasswordHint: (masterPasswordHint: string) => Promise<void>;
  onEnableTotp: (secret: string, token: string, masterPassword: string) => Promise<void>;
  onOpenDisableTotp: () => void;
  onGetYubiKeySettings: (masterPassword: string) => Promise<YubiKeyOtpSettings>;
  onSaveYubiKeySettings: (keys: string[], nfc: boolean, masterPassword: string) => Promise<YubiKeyOtpSettings>;
  onSaveYubiKeyApiCredentials: (clientId: string, secretKey: string, masterPassword: string) => Promise<YubiKeyOtpSettings>;
  onBootstrapYubiKeyApiCredentials: (otp: string, masterPassword: string) => Promise<YubiKeyOtpSettings>;
  onDisableYubiKey: (masterPassword: string) => Promise<void>;
  onGetTwoFactorPasskeySettings: (masterPassword: string) => Promise<TwoFactorPasskeySettings>;
  onCreateTwoFactorPasskey: (name: string, masterPassword: string) => Promise<TwoFactorPasskeySettings>;
  onDeleteTwoFactorPasskey: (id: number, masterPassword: string) => Promise<TwoFactorPasskeySettings>;
  onDisableTwoFactorPasskeys: (masterPassword: string) => Promise<void>;
  onGetRecoveryCode: (masterPassword: string) => Promise<string>;
  onGetApiKey: (masterPassword: string) => Promise<string>;
  onRotateApiKey: (masterPassword: string) => Promise<string>;
  onListAccountPasskeys: () => Promise<AccountPasskeyCredential[]>;
  onCreateAccountPasskey: (name: string, masterPassword: string, directUnlock: boolean) => Promise<AccountPasskeyCredential | null>;
  onEnableAccountPasskeyDirectUnlock: (id: string, masterPassword: string) => Promise<void>;
  onDeleteAccountPasskey: (id: string, masterPassword: string) => Promise<void>;
  onRefreshTwoFactorStatus: () => Promise<void>;
  onLockTimeoutChange: (minutes: 0 | 1 | 5 | 15 | 30) => void;
  onSessionTimeoutActionChange: (action: 'lock' | 'logout') => void;
  onNotify?: (type: 'success' | 'error' | 'warning', text: string) => void;
}

type ThemePreference = 'system' | 'light' | 'dark';

type MasterPasswordPromptAction =
  | 'recovery'
  | 'apiKey'
  | 'rotateApiKey'
  | 'manageTotp'
  | 'manageYubiKey'
  | 'managePasskey2fa'
  | 'createPasskey'
  | 'enablePasskeyDirectUnlock'
  | 'deletePasskey';

const LOCK_TIMEOUT_OPTIONS = [
  { value: 1, labelKey: 'txt_timeout_1_minute' },
  { value: 5, labelKey: 'txt_timeout_5_minutes' },
  { value: 15, labelKey: 'txt_timeout_15_minutes' },
  { value: 30, labelKey: 'txt_timeout_30_minutes' },
  { value: 0, labelKey: 'txt_timeout_never' },
] as const;

const EMPTY_YUBIKEY_KEYS: [string, string, string, string, string] = ['', '', '', '', ''];

function formatStoredYubiKey(value: string): string {
  if (!value) return '';
  if (value.length >= 44) return value;
  return `${value}${'•'.repeat(44 - value.length)}`;
}

function normalizeYubiKeyFieldValue(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase();
}

function randomBase32Secret(length: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let out = '';
  const maxUnbiasedByte = Math.floor(256 / alphabet.length) * alphabet.length;
  while (out.length < length) {
    const random = crypto.getRandomValues(new Uint8Array(length));
    for (const x of random) {
      if (x >= maxUnbiasedByte) continue;
      out += alphabet[x % alphabet.length];
      if (out.length >= length) break;
    }
  }
  return out;
}

function buildOtpUri(email: string, secret: string): string {
  const issuer = BRAND.name;
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${email}`)}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

function clearLegacyTotpSetupSecrets(): void {
  if (typeof window === 'undefined') return;
  const prefix = 'keyfold.totp.secret.';
  const keys: string[] = [];
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  for (const key of keys) {
    window.localStorage.removeItem(key);
  }
}

export default function SettingsPage(props: SettingsPageProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPassword2, setNewPassword2] = useState('');
  const [avatar, setAvatar] = useState<string | null>(() => getAvatar(props.profile.email));
  useEffect(() => {
    const sync = () => setAvatar(getAvatar(props.profile.email));
    sync();
    return onAvatarChange(sync);
  }, [props.profile.email]);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [passwordHint, setPasswordHint] = useState(props.profile.masterPasswordHint || '');
  const [secret, setSecret] = useState(() => randomBase32Secret(32));
  const [token, setToken] = useState('');
  const [totpLocked, setTotpLocked] = useState(props.totpEnabled);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [accountPasskeys, setAccountPasskeys] = useState<AccountPasskeyCredential[]>([]);
  const [accountPasskeysLoading, setAccountPasskeysLoading] = useState(false);
  const [accountPasskeyName, setAccountPasskeyName] = useState(t('txt_account_passkey'));
  const [accountPasskeyDirectUnlock, setAccountPasskeyDirectUnlock] = useState(true);
  const [accountPasskeyPromptId, setAccountPasskeyPromptId] = useState<string | null>(null);
  const [createPasskeyDialogOpen, setCreatePasskeyDialogOpen] = useState(false);
  const [createPasskeyMasterPassword, setCreatePasskeyMasterPassword] = useState('');
  const [rotateApiKeyConfirmOpen, setRotateApiKeyConfirmOpen] = useState(false);
  const [apiKeyDialogOpen, setApiKeyDialogOpen] = useState(false);
  const [totpManageDialogOpen, setTotpManageDialogOpen] = useState(false);
  const [yubiKeyDialogOpen, setYubiKeyDialogOpen] = useState(false);
  const [yubiKeyMasterPassword, setYubiKeyMasterPassword] = useState('');
  const [yubiKeyEnabled, setYubiKeyEnabled] = useState(props.yubikeyEnabled || !!props.profile.yubikeyEnabled);
  const [yubiKeyKeys, setYubiKeyKeys] = useState<[string, string, string, string, string]>(EMPTY_YUBIKEY_KEYS);
  const [yubiKeyStoredKeys, setYubiKeyStoredKeys] = useState<[string, string, string, string, string]>(EMPTY_YUBIKEY_KEYS);
  const [yubiKeyNfc, setYubiKeyNfc] = useState(false);
  const [yubiKeyYubicoConfigured, setYubiKeyYubicoConfigured] = useState(false);
  const [yubiKeyYubicoCanManage, setYubiKeyYubicoCanManage] = useState(false);
  const [yubiKeyYubicoClientId, setYubiKeyYubicoClientId] = useState('');
  const [yubiKeyYubicoSecretKey, setYubiKeyYubicoSecretKey] = useState('');
  const [yubiKeyBootstrapOtp, setYubiKeyBootstrapOtp] = useState('');
  const [yubiKeyConfigOpen, setYubiKeyConfigOpen] = useState(false);
  const [yubiKeySubmitting, setYubiKeySubmitting] = useState(false);
  const [twoFactorPasskeyEnabled, setTwoFactorPasskeyEnabled] = useState(props.passkey2faEnabled);
  const [twoFactorPasskeys, setTwoFactorPasskeys] = useState<TwoFactorPasskeyCredential[]>([]);
  const [twoFactorPasskeyDialogOpen, setTwoFactorPasskeyDialogOpen] = useState(false);
  const [twoFactorPasskeyMasterPassword, setTwoFactorPasskeyMasterPassword] = useState('');
  const [twoFactorPasskeyName, setTwoFactorPasskeyName] = useState(t('txt_passkey'));
  const [twoFactorPasskeySubmitting, setTwoFactorPasskeySubmitting] = useState(false);
  const [twoFactorStatusRefreshing, setTwoFactorStatusRefreshing] = useState(false);
  const [recoveryCodeDialogOpen, setRecoveryCodeDialogOpen] = useState(false);
  const [totpManagePassword, setTotpManagePassword] = useState('');
  const [masterPasswordPrompt, setMasterPasswordPrompt] = useState<MasterPasswordPromptAction | null>(null);
  const [masterPasswordPromptValue, setMasterPasswordPromptValue] = useState('');
  const [masterPasswordPromptSubmitting, setMasterPasswordPromptSubmitting] = useState(false);
  const [selectedLocale, setSelectedLocale] = useState<Locale>(() => getLocale());
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [hintDialogOpen, setHintDialogOpen] = useState(false);

  useEffect(() => {
    clearLegacyTotpSetupSecrets();
  }, []);

  useEffect(() => {
    if (!props.totpEnabled) {
      setTotpLocked(false);
      return;
    }
    setTotpLocked(true);
  }, [props.totpEnabled]);

  useEffect(() => {
    setPasswordHint(props.profile.masterPasswordHint || '');
  }, [props.profile.masterPasswordHint]);

  useEffect(() => {
    setYubiKeyEnabled(props.yubikeyEnabled || !!props.profile.yubikeyEnabled);
  }, [props.yubikeyEnabled, props.profile.yubikeyEnabled]);

  useEffect(() => {
    setTwoFactorPasskeyEnabled(props.passkey2faEnabled);
  }, [props.passkey2faEnabled]);

  useEffect(() => {
    void refreshAccountPasskeys();
  }, [props.profile.id]);

  const qrDataUrl = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(buildOtpUri(props.profile.email, secret));
    qr.make();
    // Keep a visible quiet zone so authenticator apps can scan reliably in both themes.
    const svg = qr.createSvgTag({ scalable: true, margin: 4 });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [props.profile.email, secret]);

  async function refreshAccountPasskeys(): Promise<void> {
    setAccountPasskeysLoading(true);
    try {
      setAccountPasskeys(await props.onListAccountPasskeys());
    } catch (error) {
      props.onNotify?.('error', error instanceof Error ? error.message : t('txt_account_passkeys_load_failed'));
    } finally {
      setAccountPasskeysLoading(false);
    }
  }

  function openMasterPasswordPrompt(action: MasterPasswordPromptAction, credentialId?: string): void {
    setMasterPasswordPrompt(action);
    setAccountPasskeyPromptId(credentialId || null);
    setMasterPasswordPromptValue('');
  }

  function closeMasterPasswordPrompt(): void {
    if (masterPasswordPromptSubmitting) return;
    setMasterPasswordPrompt(null);
    setAccountPasskeyPromptId(null);
    setMasterPasswordPromptValue('');
  }

  async function submitMasterPasswordPrompt(): Promise<void> {
    if (!masterPasswordPrompt || masterPasswordPromptSubmitting) return;
    const masterPassword = masterPasswordPromptValue;
    setMasterPasswordPromptSubmitting(true);
    try {
      if (masterPasswordPrompt === 'recovery') {
        const code = await props.onGetRecoveryCode(masterPassword);
        setRecoveryCode(code);
        setRecoveryCodeDialogOpen(true);
        props.onNotify?.('success', t('txt_recovery_code_loaded'));
      } else if (masterPasswordPrompt === 'apiKey') {
        const key = await props.onGetApiKey(masterPassword);
        setApiKey(key);
        setApiKeyDialogOpen(true);
      } else if (masterPasswordPrompt === 'rotateApiKey') {
        const key = await props.onRotateApiKey(masterPassword);
        setApiKey(key);
        setApiKeyDialogOpen(true);
        props.onNotify?.('success', t('txt_api_key_rotated'));
      } else if (masterPasswordPrompt === 'manageTotp') {
        await props.onVerifyMasterPassword(props.profile.email, masterPassword);
        setTotpManagePassword(masterPassword);
        setTotpManageDialogOpen(true);
      } else if (masterPasswordPrompt === 'manageYubiKey') {
        const settings = await props.onGetYubiKeySettings(masterPassword);
        setYubiKeyMasterPassword(masterPassword);
        applyYubiKeySettings(settings);
        setYubiKeyConfigOpen(false);
        setYubiKeyDialogOpen(true);
      } else if (masterPasswordPrompt === 'managePasskey2fa') {
        const settings = await props.onGetTwoFactorPasskeySettings(masterPassword);
        setTwoFactorPasskeyMasterPassword(masterPassword);
        applyTwoFactorPasskeySettings(settings);
        setTwoFactorPasskeyName(t('txt_passkey'));
        setTwoFactorPasskeyDialogOpen(true);
      } else if (masterPasswordPrompt === 'createPasskey') {
        await props.onVerifyMasterPassword(props.profile.email, masterPassword);
        setCreatePasskeyMasterPassword(masterPassword);
        setCreatePasskeyDialogOpen(true);
      } else if (masterPasswordPrompt === 'enablePasskeyDirectUnlock') {
        if (!accountPasskeyPromptId) throw new Error(t('txt_account_passkey_not_found'));
        await props.onEnableAccountPasskeyDirectUnlock(accountPasskeyPromptId, masterPassword);
        await refreshAccountPasskeys();
      } else if (masterPasswordPrompt === 'deletePasskey') {
        if (!accountPasskeyPromptId) throw new Error(t('txt_account_passkey_not_found'));
        await props.onDeleteAccountPasskey(accountPasskeyPromptId, masterPassword);
        await refreshAccountPasskeys();
      }
      setMasterPasswordPrompt(null);
      setAccountPasskeyPromptId(null);
      setMasterPasswordPromptValue('');
    } catch (error) {
      props.onNotify?.('error', error instanceof Error ? error.message : t('txt_master_password_is_required_2'));
    } finally {
      setMasterPasswordPromptSubmitting(false);
    }
  }

  const masterPasswordPromptTitle =
    masterPasswordPrompt === 'recovery'
      ? t('txt_view_recovery_code')
      : masterPasswordPrompt === 'rotateApiKey'
        ? t('txt_rotate_api_key')
        : masterPasswordPrompt === 'manageTotp'
          ? t('txt_totp')
          : masterPasswordPrompt === 'manageYubiKey'
            ? 'YubiKey'
            : masterPasswordPrompt === 'managePasskey2fa'
              ? t('txt_two_step_passkeys')
            : masterPasswordPrompt === 'createPasskey'
            ? t('txt_add_account_passkey')
            : masterPasswordPrompt === 'enablePasskeyDirectUnlock'
              ? t('txt_enable_passkey_direct_unlock')
              : masterPasswordPrompt === 'deletePasskey'
                ? t('txt_delete_account_passkey')
                : t('txt_view_api_key');

  function accountPasskeyStatusText(credential: AccountPasskeyCredential): string {
    if (credential.prfStatus === 0) return t('txt_direct_unlock');
    if (credential.prfStatus === 1) return t('txt_login_only');
    return t('txt_prf_not_supported');
  }

  async function changeLocale(next: Locale): Promise<void> {
    if (next === getLocale()) return;
    setSelectedLocale(next);
    await setLocale(next);
    window.location.reload();
  }

  function closeTotpManageDialog(): void {
    setTotpManageDialogOpen(false);
    setTotpManagePassword('');
  }

  function applyYubiKeySettings(settings: YubiKeyOtpSettings): void {
    setYubiKeyEnabled(settings.enabled);
    setYubiKeyKeys(settings.keys);
    setYubiKeyStoredKeys(settings.keys);
    setYubiKeyNfc(settings.nfc);
    setYubiKeyYubicoConfigured(settings.yubicoConfigured);
    setYubiKeyYubicoCanManage(settings.yubicoCanManage);
    setYubiKeyYubicoClientId(settings.yubicoClientId);
    setYubiKeyYubicoSecretKey(settings.yubicoSecretKey);
  }

  function closeYubiKeyDialog(): void {
    if (yubiKeySubmitting) return;
    setYubiKeyDialogOpen(false);
    setYubiKeyMasterPassword('');
    setYubiKeyKeys(EMPTY_YUBIKEY_KEYS);
    setYubiKeyStoredKeys(EMPTY_YUBIKEY_KEYS);
    setYubiKeyNfc(false);
    setYubiKeyYubicoConfigured(false);
    setYubiKeyYubicoCanManage(false);
    setYubiKeyYubicoClientId('');
    setYubiKeyYubicoSecretKey('');
    setYubiKeyBootstrapOtp('');
    setYubiKeyConfigOpen(false);
  }

  function updateYubiKey(index: number, value: string): void {
    setYubiKeyKeys((current) => {
      const next = [...current] as [string, string, string, string, string];
      next[index] = value;
      return next;
    });
  }

  async function saveYubiKeyDialog(): Promise<void> {
    if (yubiKeySubmitting) return;
    setYubiKeySubmitting(true);
    try {
      const settings = await props.onSaveYubiKeySettings(yubiKeyKeys.map((value) => value.trim()), yubiKeyNfc, yubiKeyMasterPassword);
      applyYubiKeySettings(settings);
    } catch (error) {
      props.onNotify?.('error', error instanceof Error ? error.message : t('txt_yubikey_update_failed'));
    } finally {
      setYubiKeySubmitting(false);
    }
  }

  async function bootstrapYubiKeyConfigDialog(): Promise<void> {
    if (yubiKeySubmitting || !yubiKeyBootstrapOtp.trim()) return;
    const bootstrapOtp = yubiKeyBootstrapOtp.trim().toLowerCase();
    setYubiKeySubmitting(true);
    try {
      const settings = await props.onBootstrapYubiKeyApiCredentials(bootstrapOtp, yubiKeyMasterPassword);
      applyYubiKeySettings(settings);
      setYubiKeyKeys(settings.keys);
      setYubiKeyBootstrapOtp('');
      setYubiKeyConfigOpen(false);
    } catch (error) {
      props.onNotify?.('error', error instanceof Error ? error.message : t('txt_yubikey_auto_config_failed'));
    } finally {
      setYubiKeySubmitting(false);
    }
  }

  async function saveYubiKeyConfigDialog(): Promise<void> {
    if (yubiKeySubmitting || !yubiKeyYubicoClientId.trim()) return;
    setYubiKeySubmitting(true);
    try {
      const settings = await props.onSaveYubiKeyApiCredentials(yubiKeyYubicoClientId.trim(), yubiKeyYubicoSecretKey.trim(), yubiKeyMasterPassword);
      applyYubiKeySettings(settings);
    } catch (error) {
      props.onNotify?.('error', error instanceof Error ? error.message : t('txt_yubikey_config_update_failed'));
    } finally {
      setYubiKeySubmitting(false);
    }
  }

  async function disableYubiKeyDialog(): Promise<void> {
    if (yubiKeySubmitting || !yubiKeyMasterPassword) return;
    setYubiKeySubmitting(true);
    try {
      await props.onDisableYubiKey(yubiKeyMasterPassword);
      setYubiKeyEnabled(false);
      setYubiKeyKeys(EMPTY_YUBIKEY_KEYS);
      setYubiKeyStoredKeys(EMPTY_YUBIKEY_KEYS);
      setYubiKeyNfc(false);
    } catch (error) {
      props.onNotify?.('error', error instanceof Error ? error.message : t('txt_disable_yubikey_failed'));
    } finally {
      setYubiKeySubmitting(false);
    }
  }

  function applyTwoFactorPasskeySettings(settings: TwoFactorPasskeySettings): void {
    setTwoFactorPasskeyEnabled(settings.enabled);
    setTwoFactorPasskeys(settings.keys);
  }

  function closeTwoFactorPasskeyDialog(): void {
    if (twoFactorPasskeySubmitting) return;
    setTwoFactorPasskeyDialogOpen(false);
    setTwoFactorPasskeyMasterPassword('');
    setTwoFactorPasskeyName(t('txt_passkey'));
  }

  async function createTwoFactorPasskeyDialog(): Promise<void> {
    if (twoFactorPasskeySubmitting || !twoFactorPasskeyMasterPassword) return;
    setTwoFactorPasskeySubmitting(true);
    try {
      const settings = await props.onCreateTwoFactorPasskey(twoFactorPasskeyName, twoFactorPasskeyMasterPassword);
      applyTwoFactorPasskeySettings(settings);
      setTwoFactorPasskeyName(t('txt_passkey'));
    } catch (error) {
      props.onNotify?.('error', error instanceof Error ? error.message : t('txt_passkey_setup_failed'));
    } finally {
      setTwoFactorPasskeySubmitting(false);
    }
  }

  async function deleteTwoFactorPasskeyDialog(id: number): Promise<void> {
    if (twoFactorPasskeySubmitting || !twoFactorPasskeyMasterPassword || twoFactorPasskeys.length < 2) return;
    setTwoFactorPasskeySubmitting(true);
    try {
      applyTwoFactorPasskeySettings(await props.onDeleteTwoFactorPasskey(id, twoFactorPasskeyMasterPassword));
    } catch (error) {
      props.onNotify?.('error', error instanceof Error ? error.message : t('txt_delete_item_failed'));
    } finally {
      setTwoFactorPasskeySubmitting(false);
    }
  }

  async function disableTwoFactorPasskeysDialog(): Promise<void> {
    if (twoFactorPasskeySubmitting || !twoFactorPasskeyMasterPassword || !twoFactorPasskeyEnabled) return;
    setTwoFactorPasskeySubmitting(true);
    try {
      await props.onDisableTwoFactorPasskeys(twoFactorPasskeyMasterPassword);
      applyTwoFactorPasskeySettings({ enabled: false, keys: [] });
      setTwoFactorPasskeyDialogOpen(false);
      setTwoFactorPasskeyMasterPassword('');
      setTwoFactorPasskeyName(t('txt_passkey'));
    } catch (error) {
      props.onNotify?.('error', error instanceof Error ? error.message : t('txt_disable_passkey_two_step_failed'));
    } finally {
      setTwoFactorPasskeySubmitting(false);
    }
  }

  async function refreshTwoFactorStatus(): Promise<void> {
    if (twoFactorStatusRefreshing) return;
    setTwoFactorStatusRefreshing(true);
    try {
      await props.onRefreshTwoFactorStatus();
    } catch (error) {
      props.onNotify?.('error', error instanceof Error ? error.message : t('txt_load_failed'));
    } finally {
      setTwoFactorStatusRefreshing(false);
    }
  }

  async function enableTotpFromManageDialog(): Promise<void> {
    if (totpLocked) return;
    if (!secret.trim() || !token.trim()) {
      props.onNotify?.('error', t('txt_secret_and_code_are_required'));
      return;
    }
    try {
      await props.onEnableTotp(secret, token, totpManagePassword);
      setTotpLocked(true);
    } catch (error) {
      props.onNotify?.('error', error instanceof Error ? error.message : t('txt_enable_totp_failed'));
    }
  }

  function closeCreatePasskeyDialog(): void {
    setCreatePasskeyDialogOpen(false);
    setCreatePasskeyMasterPassword('');
    setAccountPasskeyName(t('txt_account_passkey'));
    setAccountPasskeyDirectUnlock(true);
  }

  async function submitCreatePasskeyDialog(): Promise<void> {
    if (!createPasskeyMasterPassword || masterPasswordPromptSubmitting) return;
    setMasterPasswordPromptSubmitting(true);
    try {
      const credential = await props.onCreateAccountPasskey(accountPasskeyName, createPasskeyMasterPassword, accountPasskeyDirectUnlock);
      if (credential) await refreshAccountPasskeys();
      closeCreatePasskeyDialog();
    } catch (error) {
      props.onNotify?.('error', error instanceof Error ? error.message : t('txt_account_passkeys_load_failed'));
    } finally {
      setMasterPasswordPromptSubmitting(false);
    }
  }

  function closePasswordDialog(): void {
    setPasswordDialogOpen(false);
    setCurrentPassword('');
    setNewPassword('');
    setNewPassword2('');
  }

  const shows = (section: string) => props.section === null || props.section === section;

  return (
    <div className={`settings-account ${props.section ? 'is-section' : ''}`}>
      {shows('profile') && <>
      <SettingsGroup title={t('txt_profile')}>
        <SettingsRow title={t('txt_email')} help={props.profile.email} />
        <SettingsRow title={t('txt_avatar')}>
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => void setAvatarFromFile(props.profile.email, e.currentTarget.files?.[0])}
          />
          {avatar && <button type="button" className="btn btn-secondary small" onClick={() => removeAvatar(props.profile.email)}>{t('txt_remove_avatar')}</button>}
          <button type="button" className="btn btn-secondary small" onClick={() => avatarInputRef.current?.click()}>{t('txt_change_avatar')}</button>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title={t('txt_signing_in')}>
        <SettingsRow title={t('txt_master_password')} help={t('txt_master_password_row_help')}>
          <button type="button" className="btn btn-secondary small" aria-label={t('txt_change_master_password')} onClick={() => setPasswordDialogOpen(true)}>{t('txt_change')}</button>
        </SettingsRow>
        <SettingsRow title={t('txt_password_hint')} help={props.profile.masterPasswordHint || t('txt_not_set')}>
          <button type="button" className="btn btn-secondary small" aria-label={`${t('txt_change')}: ${t('txt_password_hint')}`} onClick={() => setHintDialogOpen(true)}>{t('txt_change')}</button>
        </SettingsRow>
        <SettingsRow title={t('txt_account_passkeys')} help={t('txt_account_passkey_login_only_help')}>
          <button type="button" className="explorer-icon-btn" disabled={accountPasskeysLoading} title={t('txt_refresh')} aria-label={`${t('txt_refresh')}: ${t('txt_account_passkeys')}`} onClick={() => void refreshAccountPasskeys()}>
            <RefreshCw size={14} className={accountPasskeysLoading ? 'spin' : ''} />
          </button>
          <button type="button" className="btn btn-secondary small" disabled={masterPasswordPromptSubmitting} onClick={() => openMasterPasswordPrompt('createPasskey')}>{t('txt_add_two_step_passkey')}</button>
        </SettingsRow>
        {accountPasskeys.map((credential) => (
          <SettingsRow
            key={credential.id}
            title={credential.name || t('txt_account_passkey')}
            help={`${accountPasskeyStatusText(credential)} · ${t('txt_created_value', { value: formatSettingsDate(credential.creationDate) })}`}
          >
            {credential.prfStatus === 1 && (
              <button type="button" className="btn btn-secondary small" disabled={masterPasswordPromptSubmitting} onClick={() => openMasterPasswordPrompt('enablePasskeyDirectUnlock', credential.id)}>{t('txt_enable_passkey_direct_unlock')}</button>
            )}
            <button type="button" className="explorer-icon-btn danger" title={t('txt_delete')} aria-label={`${t('txt_delete')}: ${credential.name || t('txt_account_passkey')}`} disabled={masterPasswordPromptSubmitting} onClick={() => openMasterPasswordPrompt('deletePasskey', credential.id)}>
              <Trash2 size={15} />
            </button>
          </SettingsRow>
        ))}
      </SettingsGroup>
      </>}

      {shows('two-step') && <SettingsGroup
        title={t('txt_two_step_login')}
        action={(
          <button type="button" className="explorer-icon-btn" disabled={twoFactorStatusRefreshing} title={t('txt_refresh_status')} aria-label={t('txt_refresh_status')} onClick={() => void refreshTwoFactorStatus()}>
            <RefreshCw size={14} className={twoFactorStatusRefreshing ? 'spin' : ''} />
          </button>
        )}
      >
        {([
          ['manageTotp', t('txt_authenticator_app'), t('txt_authenticator_app_help'), totpLocked],
          ['managePasskey2fa', t('txt_passkeys'), t('txt_passkey_provider_help'), twoFactorPasskeyEnabled],
          ['manageYubiKey', t('txt_yubico_otp_security_key'), t('txt_yubico_otp_security_key_help'), yubiKeyEnabled],
        ] as const).map(([action, title, help, enabled]) => (
          <SettingsRow key={action} title={title} help={help} enabled={enabled}>
            <button type="button" className="btn btn-secondary small" aria-label={`${enabled ? t('txt_manage') : t('txt_set_up')}: ${title}`} onClick={() => openMasterPasswordPrompt(action)}>{enabled ? t('txt_manage') : t('txt_set_up')}</button>
          </SettingsRow>
        ))}
        <SettingsRow title={t('txt_recovery_code')} help={t('txt_two_step_recovery_code_warning')}>
          <button type="button" className="btn btn-secondary small" aria-label={t('txt_view_recovery_code')} onClick={() => openMasterPasswordPrompt('recovery')}>{t('txt_view')}</button>
        </SettingsRow>
      </SettingsGroup>}

      {shows('browser') && <SettingsGroup title={t('txt_this_browser')}>
        <SettingsRow title={t('txt_session_timeout')}>
          <select
            className="input"
            aria-label={t('txt_timeout_time')}
            value={String(props.lockTimeoutMinutes)}
            onInput={(e) => props.onLockTimeoutChange(Number((e.currentTarget as HTMLSelectElement).value) as 0 | 1 | 5 | 15 | 30)}
          >
            {LOCK_TIMEOUT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{t(option.labelKey)}</option>
            ))}
          </select>
          <select
            className="input"
            aria-label={t('txt_timeout_action')}
            value={props.sessionTimeoutAction}
            onInput={(e) => props.onSessionTimeoutActionChange((e.currentTarget as HTMLSelectElement).value === 'logout' ? 'logout' : 'lock')}
          >
            <option value="logout">{t('txt_timeout_action_logout')}</option>
            <option value="lock">{t('txt_timeout_action_lock')}</option>
          </select>
        </SettingsRow>
        <SettingsRow title={t('txt_theme')}>
          <select
            className="input"
            aria-label={t('txt_theme')}
            value={props.themePreference}
            onInput={(e) => props.onThemePreferenceChange((e.currentTarget as HTMLSelectElement).value as ThemePreference)}
          >
            <option value="system">{t('txt_use_system_theme')}</option>
            <option value="light">{t('txt_light_theme')}</option>
            <option value="dark">{t('txt_dark_theme')}</option>
          </select>
        </SettingsRow>
        <SettingsRow title={t('txt_language')}>
          <select
            className="input"
            aria-label={t('txt_display_language')}
            value={selectedLocale}
            onInput={(e) => void changeLocale((e.currentTarget as HTMLSelectElement).value as Locale)}
          >
            {AVAILABLE_LOCALES.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </SettingsRow>
      </SettingsGroup>}

      {shows('developer') && <SettingsGroup title={t('txt_developer')}>
        <SettingsRow title={t('txt_server_url')} help={window.location.origin}>
          <CopyIconButton label={`${t('txt_copy')}: ${t('txt_server_url')}`} icon={<Clipboard size={15} />} getValue={() => window.location.origin} />
        </SettingsRow>
        <SettingsRow title={t('txt_api_key')} help={t('txt_api_key_dialog_intro')}>
          <button type="button" className="btn btn-secondary small" aria-label={t('txt_view_api_key')} onClick={() => openMasterPasswordPrompt('apiKey')}>{t('txt_view')}</button>
        </SettingsRow>
        <SettingsRow title={t('txt_rotate_api_key')} help={t('txt_rotate_api_key_help')}>
          <button type="button" className="btn btn-danger small" aria-label={t('txt_rotate_api_key')} onClick={() => setRotateApiKeyConfirmOpen(true)}>{t('txt_rotate')}</button>
        </SettingsRow>
      </SettingsGroup>}

      <ConfirmDialog
        open={passwordDialogOpen}
        title={t('txt_change_master_password')}
        confirmText={t('txt_change_password')}
        cancelText={t('txt_cancel')}
        confirmDisabled={!currentPassword || !newPassword || !newPassword2}
        onConfirm={() => void props.onChangePassword(currentPassword, newPassword, newPassword2)}
        onCancel={closePasswordDialog}
      >
        <label className="field">
          <span>{t('txt_current_password')}</span>
          <input className="input" type="password" autoComplete="current-password" value={currentPassword} onInput={(e) => setCurrentPassword((e.currentTarget as HTMLInputElement).value)} />
        </label>
        <label className="field">
          <span>{t('txt_new_password')}</span>
          <input className="input" type="password" autoComplete="new-password" value={newPassword} onInput={(e) => setNewPassword((e.currentTarget as HTMLInputElement).value)} />
        </label>
        <label className="field">
          <span>{t('txt_confirm_password')}</span>
          <input className="input" type="password" autoComplete="new-password" value={newPassword2} onInput={(e) => setNewPassword2((e.currentTarget as HTMLInputElement).value)} />
        </label>
      </ConfirmDialog>
      <ConfirmDialog
        open={hintDialogOpen}
        title={t('txt_password_hint')}
        message={t('txt_password_hint_register_help')}
        confirmText={t('txt_save')}
        cancelText={t('txt_cancel')}
        onConfirm={() => void props.onSavePasswordHint(passwordHint).then(() => setHintDialogOpen(false))}
        onCancel={() => {
          setHintDialogOpen(false);
          setPasswordHint(props.profile.masterPasswordHint || '');
        }}
      >
        <label className="field">
          <span>{t('txt_password_hint_optional')}</span>
          <input
            className="input"
            maxLength={120}
            value={passwordHint}
            placeholder={t('txt_password_hint_placeholder')}
            onInput={(e) => setPasswordHint((e.currentTarget as HTMLInputElement).value)}
          />
        </label>
      </ConfirmDialog>
      <ConfirmDialog
        open={masterPasswordPrompt !== null}
        title={masterPasswordPromptTitle}
        message={t('txt_enter_master_password_to_continue')}
        confirmText={t('txt_continue')}
        cancelText={t('txt_cancel')}
        confirmDisabled={masterPasswordPromptSubmitting || !masterPasswordPromptValue.trim()}
        cancelDisabled={masterPasswordPromptSubmitting}
        onConfirm={() => void submitMasterPasswordPrompt()}
        onCancel={closeMasterPasswordPrompt}
      >
        <label className="field">
          <span>{t('txt_master_password')}</span>
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            value={masterPasswordPromptValue}
            onInput={(e) => setMasterPasswordPromptValue((e.currentTarget as HTMLInputElement).value)}
          />
        </label>
      </ConfirmDialog>
      <ConfirmDialog
        open={totpManageDialogOpen}
        title={t('txt_totp')}
        message={totpLocked ? t('txt_totp_enabled') : t('txt_totp_manage_intro')}
        hideCancel
        hideConfirm
        closeButton
        onConfirm={() => {}}
        onCancel={closeTotpManageDialog}
      >
        <div className="totp-manage-dialog-body">
          <div className="totp-grid">
            <div className="totp-qr">
              <img src={qrDataUrl} alt="TOTP QR" />
            </div>
            <div>
              <label className="field">
                <span>{t('txt_authenticator_key')}</span>
                <div className="totp-secret-input-wrap">
                  <input className="input totp-secret-input" value={secret} disabled={totpLocked} onInput={(e) => setSecret((e.currentTarget as HTMLInputElement).value.toUpperCase())} />
                  <div className="totp-secret-actions">
                    <button
                      type="button"
                      className="btn btn-secondary small totp-secret-icon-btn"
                      disabled={totpLocked}
                      title={t('txt_regenerate')}
                      aria-label={t('txt_regenerate')}
                      onClick={() => setSecret(randomBase32Secret(32))}
                    >
                      <RefreshCw size={14} className="btn-icon" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary small totp-secret-icon-btn"
                      disabled={totpLocked}
                      title={t('txt_copy_secret')}
                      aria-label={t('txt_copy_secret')}
                      onClick={() => {
                        void copyTextToClipboard(secret, { successMessage: t('txt_secret_copied') });
                      }}
                    >
                      <Clipboard size={14} className="btn-icon" />
                    </button>
                  </div>
                </div>
              </label>
              <label className="field">
                <span>{t('txt_verification_code')}</span>
                <input className="input" value={token} disabled={totpLocked} onInput={(e) => setToken((e.currentTarget as HTMLInputElement).value)} />
              </label>
              <div className="actions">
                {totpLocked ? (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      closeTotpManageDialog();
                      props.onOpenDisableTotp();
                    }}
                  >
                    <ShieldOff size={14} className="btn-icon" />
                    {t('txt_disable_totp')}
                  </button>
                ) : (
                  <button type="button" className="btn btn-primary" disabled={!totpManagePassword} onClick={() => void enableTotpFromManageDialog()}>
                    <ShieldCheck size={14} className="btn-icon" />
                    {t('txt_enable_totp')}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={yubiKeyDialogOpen}
        title={`${t('txt_two_step_login')} YubiKey`}
        message={!yubiKeyYubicoConfigured ? '' : yubiKeyEnabled ? t('txt_yubikey_enabled') : t('txt_disabled')}
        hideConfirm
        hideCancel
        closeButton
        onConfirm={() => {
          if (yubiKeySubmitting) return;
          if (yubiKeyYubicoConfigured) {
            void saveYubiKeyDialog();
          } else {
            void bootstrapYubiKeyConfigDialog();
          }
        }}
        onCancel={closeYubiKeyDialog}
        afterActions={(
          <>
            {yubiKeyYubicoConfigured && (
              <button type="button" className="btn btn-primary dialog-btn" disabled={yubiKeySubmitting} onClick={() => void saveYubiKeyDialog()}>
                {t('txt_save')}
              </button>
            )}
            {yubiKeyEnabled && (
              <button type="button" className="btn btn-secondary dialog-btn" disabled={yubiKeySubmitting} onClick={() => void disableYubiKeyDialog()}>
                {t('txt_disable_all_keys')}
              </button>
            )}
          </>
        )}
      >
        <div className="yubikey-manage-dialog-body">
          {!yubiKeyYubicoConfigured && (
            <section className="settings-submodule yubikey-config-panel">
              <h3>{t('txt_yubikey_config_required')}</h3>
              <p className="muted-inline settings-field-note">{t('txt_yubikey_config_required_help')}</p>
              <label className="field">
                <span>{t('txt_otp_from_yubikey')}</span>
                <input
                  className="input"
                  type="password"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  inputMode="verbatim"
                  spellcheck={false}
                  value={yubiKeyBootstrapOtp}
                  onInput={(e) => setYubiKeyBootstrapOtp(normalizeYubiKeyFieldValue((e.currentTarget as HTMLInputElement).value))}
                />
              </label>
              <button type="button" className="btn btn-primary" disabled={yubiKeySubmitting || !yubiKeyBootstrapOtp.trim()} onClick={() => void bootstrapYubiKeyConfigDialog()}>
                {t('txt_yubikey_auto_configure')}
              </button>
            </section>
          )}

          {yubiKeyYubicoConfigured && yubiKeyYubicoCanManage && (
              <section className="settings-submodule yubikey-config-panel">
                <div className="settings-module-head">
                  <h3>{t('txt_yubikey_validation_credentials')}</h3>
                  <button type="button" className="btn btn-secondary small" onClick={() => setYubiKeyConfigOpen((open) => !open)}>
                    {yubiKeyConfigOpen ? t('txt_hide') : t('txt_view')}
                  </button>
                </div>
                {yubiKeyConfigOpen && (
                  <div className="settings-vertical-fields">
                    <label className="field">
                      <span>Client ID</span>
                      <input className="input" value={yubiKeyYubicoClientId} onInput={(e) => setYubiKeyYubicoClientId((e.currentTarget as HTMLInputElement).value)} />
                    </label>
                    <label className="field">
                      <span>Secret key</span>
                      <input className="input" value={yubiKeyYubicoSecretKey} onInput={(e) => setYubiKeyYubicoSecretKey((e.currentTarget as HTMLInputElement).value)} />
                    </label>
                    <label className="field">
                      <span>{t('txt_otp_from_yubikey')}</span>
                      <input
                        className="input"
                        type="password"
                        autoComplete="off"
                        autoCapitalize="none"
                        autoCorrect="off"
                        inputMode="verbatim"
                        spellcheck={false}
                        value={yubiKeyBootstrapOtp}
                        onInput={(e) => setYubiKeyBootstrapOtp(normalizeYubiKeyFieldValue((e.currentTarget as HTMLInputElement).value))}
                      />
                      <div className="field-help">{t('txt_yubikey_reconfigure_help')}</div>
                    </label>
                    <div className="actions">
                      <button type="button" className="btn btn-secondary" disabled={yubiKeySubmitting || !yubiKeyYubicoClientId.trim()} onClick={() => void saveYubiKeyConfigDialog()}>
                        {t('txt_save')}
                      </button>
                      <button type="button" className="btn btn-secondary" disabled={yubiKeySubmitting || !yubiKeyBootstrapOtp.trim()} onClick={() => void bootstrapYubiKeyConfigDialog()}>
                        {t('txt_yubikey_auto_configure_again')}
                      </button>
                    </div>
                  </div>
                )}
              </section>
          )}

          {yubiKeyYubicoConfigured && (
            <>
              <ol className="settings-plain-steps">
                <li>{t('txt_yubikey_plug_in')}</li>
                <li>{t('txt_yubikey_select_empty_field')}</li>
                <li>{t('txt_yubikey_touch_button')}</li>
              </ol>
              <div className="settings-vertical-fields">
                {yubiKeyKeys.map((keyValue, index) => (
                  <label className="field" key={index}>
                    <span>{t('txt_yubikey_x').replace('{index}', String(index + 1))}</span>
                    <div className="yubikey-input-row">
                      {yubiKeyStoredKeys[index] && keyValue === yubiKeyStoredKeys[index] ? (
                        <span className="yubikey-stored-key">{formatStoredYubiKey(keyValue)}</span>
                      ) : (
                        <input
                          className="input"
                          type="password"
                          autoComplete="off"
                          autoCapitalize="none"
                          autoCorrect="off"
                          inputMode="verbatim"
                          spellcheck={false}
                          value={keyValue}
                          onInput={(e) => updateYubiKey(index, normalizeYubiKeyFieldValue((e.currentTarget as HTMLInputElement).value))}
                        />
                      )}
                      {keyValue && (
                        <button
                          type="button"
                          className="btn btn-danger small yubikey-remove-btn"
                          title={t('txt_remove')}
                          aria-label={t('txt_remove')}
                          onClick={() => updateYubiKey(index, '')}
                        >
                          <Trash2 size={14} className="btn-icon" />
                        </button>
                      )}
                    </div>
                  </label>
                ))}
              </div>
              <div className="settings-checkbox-block">
                <strong>{t('txt_nfc_support')}</strong>
                <label className="checkbox-inline">
                  <input type="checkbox" checked={yubiKeyNfc} onInput={(e) => setYubiKeyNfc((e.currentTarget as HTMLInputElement).checked)} />
                  <span>{t('txt_yubikey_supports_nfc')}</span>
                </label>
                {t('txt_yubikey_supports_nfc_desc') && <div className="field-help">{t('txt_yubikey_supports_nfc_desc')}</div>}
              </div>
            </>
          )}
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={twoFactorPasskeyDialogOpen}
        title={t('txt_two_step_passkeys')}
        message={t('txt_two_step_passkeys_help')}
        hideConfirm
        hideCancel
        closeButton
        cancelDisabled={twoFactorPasskeySubmitting}
        onConfirm={() => {}}
        onCancel={closeTwoFactorPasskeyDialog}
      >
        <div className="settings-vertical-fields">
          <div className="field">
            <label htmlFor="two-factor-passkey-name">{t('txt_passkey_name')}</label>
            <div className="two-factor-passkey-register-row">
              <input
                id="two-factor-passkey-name"
                className="input"
                maxLength={128}
                value={twoFactorPasskeyName}
                placeholder={t('txt_two_step_passkey_name_placeholder')}
                onInput={(e) => setTwoFactorPasskeyName((e.currentTarget as HTMLInputElement).value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={twoFactorPasskeySubmitting}
                onClick={() => void createTwoFactorPasskeyDialog()}
              >
                <KeyRound size={14} className="btn-icon" />
                {t('txt_register')}
              </button>
            </div>
          </div>

          <div className="two-factor-passkey-list-block">
            <div className="settings-list-label">{t('txt_key_list')}</div>
            {twoFactorPasskeys.length > 0 ? (
              <div className="account-passkey-list">
                {twoFactorPasskeys.map((credential, index) => (
                  <div key={credential.id} className="account-passkey-row two-factor-passkey-row">
                    <span className="account-passkey-index">{index + 1}</span>
                    <div className="account-passkey-main">
                      <strong>{credential.name || t('txt_dash')}</strong>
                    </div>
                    <button
                      type="button"
                      className="btn btn-danger small icon-only" aria-label={t('txt_delete')}
                      disabled={twoFactorPasskeySubmitting || twoFactorPasskeys.length < 2}
                      title={twoFactorPasskeys.length < 2 ? t('txt_remove_last_passkey_hint') : t('txt_delete')}
                      onClick={() => void deleteTwoFactorPasskeyDialog(credential.id)}
                    >
                      <Trash2 size={14} className="btn-icon" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted-inline settings-field-note">{t('txt_no_two_step_passkeys')}</p>
            )}
          </div>

          <div className="actions two-factor-passkey-danger-actions">
            {twoFactorPasskeyEnabled && (
              <button
                type="button"
                className="btn btn-danger"
                disabled={twoFactorPasskeySubmitting}
                onClick={() => void disableTwoFactorPasskeysDialog()}
              >
                {t('txt_disable_all_keys')}
              </button>
            )}
          </div>
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={recoveryCodeDialogOpen}
        title={`${t('txt_two_step_login')} ${t('txt_recovery_code')}`}
        message={t('txt_your_two_step_recovery_code')}
        hideConfirm
        hideCancel
        closeButton
        onConfirm={() => {}}
        onCancel={() => setRecoveryCodeDialogOpen(false)}
        afterActions={(
          <button
            type="button"
            className="btn btn-primary dialog-btn"
            disabled={!recoveryCode}
            onClick={() => {
              void copyTextToClipboard(recoveryCode, { successMessage: t('txt_recovery_code_copied') });
            }}
          >
            <Clipboard size={14} className="btn-icon" />
            {t('txt_copy_code')}
          </button>
        )}
      >
        <div className="two-step-recovery-code-dialog-value">{recoveryCode}</div>
      </ConfirmDialog>
      <ConfirmDialog
        open={createPasskeyDialogOpen}
        title={t('txt_add_account_passkey')}
        message={t('txt_name_account_passkey_after_verification')}
        confirmText={t('txt_save')}
        cancelText={t('txt_cancel')}
        confirmDisabled={masterPasswordPromptSubmitting}
        cancelDisabled={masterPasswordPromptSubmitting}
        onConfirm={() => void submitCreatePasskeyDialog()}
        onCancel={closeCreatePasskeyDialog}
      >
        <label className="field">
          <span>{t('txt_passkey_name')}</span>
          <input
            className="input"
            maxLength={128}
            value={accountPasskeyName}
            placeholder={t('txt_account_passkey_name_placeholder')}
            onInput={(e) => setAccountPasskeyName((e.currentTarget as HTMLInputElement).value)}
          />
          <div className="field-help">{t('txt_account_passkey_name_help')}</div>
        </label>
        <div className="field account-passkey-mode-field">
          <span>{t('txt_account_passkey_mode')}</span>
          <label className="account-passkey-toggle">
            <input
              type="checkbox"
              checked={accountPasskeyDirectUnlock}
              onInput={(e) => setAccountPasskeyDirectUnlock((e.currentTarget as HTMLInputElement).checked)}
            />
            <span>{t('txt_account_passkey_direct_unlock_mode')}</span>
          </label>
          <div className="field-help">
            {accountPasskeyDirectUnlock ? t('txt_account_passkey_direct_unlock_help') : t('txt_account_passkey_login_only_help')}
          </div>
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={apiKeyDialogOpen}
        title={t('txt_api_key')}
        message={t('txt_api_key_dialog_intro')}
        hideCancel
        confirmText={t('txt_close')}
        onConfirm={() => setApiKeyDialogOpen(false)}
        onCancel={() => setApiKeyDialogOpen(false)}
      >
        <div className="api-key-warning-panel">
          <div className="api-key-warning-title">{t('txt_warning')}</div>
          <div className="api-key-warning-body">{t('txt_api_key_warning_body')}</div>
        </div>

        <div className="api-key-credentials-panel">
          <div className="api-key-credentials-title">
            <KeyRound size={15} />
            <span>{t('txt_oauth_client_credentials')}</span>
          </div>
          {([
            [t('txt_client_id'), `user.${props.profile.id}`],
            [t('txt_client_secret'), apiKey],
            [t('txt_scope'), 'api'],
            [t('txt_grant_type'), 'client_credentials'],
          ] as [string, string][]).map(([label, value]) => (
            <label key={label} className="field">
              <span>{label}</span>
              <div className="api-key-credential-row">
                <input className="input" readOnly value={value} onFocus={(e) => (e.currentTarget as HTMLInputElement).select()} />
                <button
                  type="button"
                  className="btn btn-secondary small"
                  onClick={() => void copyTextToClipboard(value, { successMessage: t('txt_copied') })}
                >
                  <Clipboard size={14} className="btn-icon" />
                  {t('txt_copy')}
                </button>
              </div>
            </label>
          ))}
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={rotateApiKeyConfirmOpen}
        title={t('txt_rotate_api_key')}
        message={t('txt_rotate_api_key_confirm')}
        danger
        onConfirm={() => {
          setRotateApiKeyConfirmOpen(false);
          openMasterPasswordPrompt('rotateApiKey');
        }}
        onCancel={() => setRotateApiKeyConfirmOpen(false)}
      />
    </div>
  );
}
