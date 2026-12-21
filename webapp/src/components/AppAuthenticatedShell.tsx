import {
  ArrowDownUp,
  Clock3,
  DatabaseBackup,
  ChevronDown,
  ChevronLeft,
  ChevronsUpDown,
  CodeXml,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Monitor,
  MonitorSmartphone,
  ScrollText,
  Search,
  Send as SendIcon,
  Settings as SettingsIcon,
  ShieldCheck,
  ShieldEllipsis,
  ShieldUser,
  Sparkles,
  UserRound,
  X,
} from 'lucide-preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getAvatar, onAvatarChange } from '@/lib/avatar';
import { Link } from 'wouter';
import AppMainRoutes from '@/components/AppMainRoutes';
import CommandPalette from '@/components/CommandPalette';
import NetworkStatusBadge from '@/components/NetworkStatusBadge';
import { PopoverMenu, type MenuState } from '@/components/vault/explorer-shared';
import VaultSidebar, { type SidebarPage } from '@/components/vault/VaultSidebar';
import { isCipherVisibleInNormalVault, vaultScopeTitle, type SidebarFilter } from '@/components/vault/vault-page-helpers';
import type { AppMainRoutesProps } from '@/components/AppMainRoutes';
import { t } from '@/lib/i18n';
import { APP_VERSION } from '@shared/app-version';
import type { Profile } from '@/lib/types';
import { BRAND } from '@shared/brand';

interface AppAuthenticatedShellProps {
  profile: Profile | null;
  location: string;
  mobilePrimaryRoute: string;
  currentPageTitle: string;
  settingsAccountRoute: string;
  importRoute: string;
  isImportRoute: boolean;
  darkMode: boolean;
  themeToggleTitle: string;
  onLock: () => void;
  onLogout: () => void;
  onToggleTheme: () => void;
  mainRoutesProps: AppMainRoutesProps;
}

function isAdminProfile(profile: Profile | null): boolean {
  return String(profile?.role || '').toLowerCase() === 'admin';
}

const DEVICE_MANAGEMENT_ROUTE = '/settings/security/device-management';
const LEGACY_DEVICE_MANAGEMENT_ROUTE = '/security/devices';

export default function AppAuthenticatedShell(props: AppAuthenticatedShellProps) {
  const routeAnimationKey = props.isImportRoute ? props.importRoute : props.location;
  const isDomainRulesRoute = props.location === '/settings/domain-rules';
  const isLogRoute = props.location === '/logs';
  // Table pages open straight on their toolbar (no page title) and get the wider column.
  const isVaultRoute = props.location === '/vault';
  const isSendsRoute = props.location === '/sends';
  const isTableRoute = props.location === '/sends' || props.location.startsWith('/vault');
  const isAdmin = isAdminProfile(props.profile);
  const deviceManagementActive = props.location === DEVICE_MANAGEMENT_ROUTE || props.location === LEGACY_DEVICE_MANAGEMENT_ROUTE;
  const [paletteOpen, setPaletteOpen] = useState(false);
  // What the vault list shows. It lives here so the sidebar works from every page.
  const [vaultFilter, setVaultFilter] = useState<SidebarFilter>({ kind: 'all' });
  const [foldersOpen, setFoldersOpen] = useState(false);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const { mobileLayout, decryptedCiphers, decryptedFolders } = props.mainRoutesProps;

  // Ctrl/Cmd+K opens the command palette from anywhere, including text fields.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
  useEffect(() => setPaletteOpen(false), [props.location]);

  // The phone folder sheet closes on navigation and Escape.
  useEffect(() => setFoldersOpen(false), [props.location, mobileLayout]);
  useEffect(() => {
    if (!foldersOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('.dialog-mask')) setFoldersOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [foldersOpen]);

  const codeCount = useMemo(
    () => decryptedCiphers.filter((cipher) => isCipherVisibleInNormalVault(cipher) && !!cipher.login?.decTotp).length,
    [decryptedCiphers]
  );
  const pages: SidebarPage[] = [
    { href: '/vault/totp', label: t('txt_codes'), active: props.location === '/vault/totp', icon: <Clock3 size={15} />, count: codeCount },
    { href: '/sends', label: t('nav_sends'), active: props.location === '/sends', icon: <SendIcon size={15} /> },
    { href: '/generator', label: t('nav_generator'), active: props.location === '/generator', icon: <Sparkles size={15} /> },
    { href: '/security/password-health', label: t('txt_security'), active: props.location === '/security/password-health', icon: <ShieldCheck size={15} /> },
  ];

  const accountSection = (path: string, label: string, icon: SidebarPage['icon']): SidebarPage => {
    const href = props.settingsAccountRoute + path;
    return { href, label, active: props.location === href, icon };
  };
  const settingsLinks: SidebarPage[] = [
    accountSection('', t('txt_profile'), <UserRound size={15} />),
    accountSection('/two-step', t('txt_two_step_login'), <ShieldEllipsis size={15} />),
    accountSection('/browser', t('txt_this_browser'), <Monitor size={15} />),
    { href: DEVICE_MANAGEMENT_ROUTE, label: t('txt_devices'), active: deviceManagementActive, icon: <MonitorSmartphone size={15} /> },
    { href: '/settings/domain-rules', label: t('nav_domain_rules'), active: isDomainRulesRoute, icon: <Globe size={15} /> },
    { href: props.importRoute, label: t('nav_import_export'), active: props.isImportRoute, icon: <ArrowDownUp size={15} /> },
    accountSection('/developer', t('txt_developer'), <CodeXml size={15} />),
  ];
  const adminLinks: SidebarPage[] = isAdmin
    ? [
        { href: '/backup', label: t('nav_backup_strategy'), active: props.location === '/backup', icon: <DatabaseBackup size={15} /> },
        { href: '/admin', label: t('txt_users'), active: props.location === '/admin', icon: <ShieldUser size={15} /> },
        { href: '/logs', label: t('nav_log_center'), active: isLogRoute, icon: <ScrollText size={15} /> },
      ]
    : [];
  const settingsActive = [...settingsLinks, ...adminLinks].some((link) => link.active);
  // Settings pages and password security open with their own title.
  const showPageHeader = !isTableRoute && !settingsActive && props.location !== '/security/password-health';
  // Where Back in the settings sidebar returns to.
  const lastMainPath = useRef('/vault');
  if (!settingsActive && props.location !== '/settings') lastMainPath.current = props.location;
  const [accountMenu, setAccountMenu] = useState<MenuState | null>(null);
  const email = props.profile?.email || '';
  const [avatar, setAvatar] = useState<string | null>(() => getAvatar(email));
  useEffect(() => {
    const sync = () => setAvatar(getAvatar(email));
    sync();
    return onAvatarChange(sync);
  }, [email]);
  const paletteShortcut = isMac ? '⌘K' : 'Ctrl K';

  const sidebar = (
    <VaultSidebar
      ciphers={decryptedCiphers}
      folders={decryptedFolders}
      pages={mobileLayout ? [] : pages}
      filter={vaultFilter}
      vaultActive={isVaultRoute}
      onSelect={(filter) => {
        setVaultFilter(filter);
        setFoldersOpen(false);
        if (!isVaultRoute) props.mainRoutesProps.onNavigate('/vault');
      }}
      onResetFilter={() => setVaultFilter({ kind: 'all' })}
      onNavigate={(path) => {
        setFoldersOpen(false);
        props.mainRoutesProps.onNavigate(path);
      }}
      onNotify={props.mainRoutesProps.onNotify}
      onCreateFolder={props.mainRoutesProps.onCreateFolder}
      onRenameFolder={props.mainRoutesProps.onRenameFolder}
      onDeleteFolder={props.mainRoutesProps.onDeleteFolder}
      onBulkDeleteFolders={props.mainRoutesProps.onBulkDeleteFolders}
      onBulkMove={props.mainRoutesProps.onBulkMoveVaultItems}
    />
  );
  const settingsLink = (link: SidebarPage) => (
    <Link key={link.href} href={link.href} className={`nav-row ${link.active ? 'active' : ''}`} aria-current={link.active ? 'page' : undefined}>
      <span className="nav-row-icon">{link.icon}</span>
      <span className="nav-row-label">{link.label}</span>
    </Link>
  );
  const mainRoutes = <AppMainRoutes {...props.mainRoutesProps} vaultFilter={vaultFilter} onVaultFilterChange={setVaultFilter} />;

  return (
    <div className="app-page">
      <div className="app-shell">
        {!mobileLayout && (
          <aside className="app-sidebar">
            <div className="app-sidebar-head">
              {settingsActive ? (
                <Link href={lastMainPath.current} className="app-sidebar-back">
                  <ChevronLeft size={16} aria-hidden="true" />
                  <span>{t('txt_back')}</span>
                </Link>
              ) : (
                <Link href="/vault" className="app-sidebar-brand">
                  <img src="/brand-mark.svg" alt="" />
                  <span>{BRAND.name}</span>
                </Link>
              )}
              <button type="button" className="explorer-icon-btn" title={`${t('txt_search_everything')} (${paletteShortcut})`} aria-label={t('txt_search_everything')} onClick={() => setPaletteOpen(true)}>
                <Search size={15} />
              </button>
            </div>
            {settingsActive ? (
              <nav className="side-nav" aria-label={t('txt_settings')}>
                <h1 className="settings-nav-title">{t('txt_settings')}</h1>
                {settingsLinks.map(settingsLink)}
                {adminLinks.length > 0 && <h2 className="settings-nav-group">{t('nav_group_system_management')}</h2>}
                {adminLinks.map(settingsLink)}
                <span className="settings-version">{BRAND.name} {APP_VERSION}</span>
              </nav>
            ) : sidebar}
            <div className="app-sidebar-foot">
              <button
                type="button"
                className="nav-row app-sidebar-account"
                title={email}
                aria-haspopup="menu"
                aria-expanded={!!accountMenu}
                onClick={(event) => {
                  const anchor = event.currentTarget;
                  const rect = anchor.getBoundingClientRect();
                  setAccountMenu(accountMenu ? null : {
                    anchor,
                    x: rect.left,
                    y: rect.top - 4,
                    entries: [
                      { label: t('txt_settings'), icon: <SettingsIcon size={15} />, group: 'settings', onSelect: () => props.mainRoutesProps.onNavigate(props.settingsAccountRoute) },
                      { label: t('txt_sign_out'), icon: <LogOut size={15} />, group: 'session', danger: true, onSelect: props.onLogout },
                    ],
                  });
                }}
              >
                <span className="app-sidebar-avatar" aria-hidden="true">{avatar ? <img src={avatar} alt="" /> : (email[0] || '?').toUpperCase()}</span>
                <span className="nav-row-label">{props.profile?.name || email}</span>
                <ChevronsUpDown size={14} className="app-sidebar-account-arrow" aria-hidden="true" />
              </button>
              <NetworkStatusBadge />
              <button type="button" className="explorer-icon-btn" title={t('txt_lock')} aria-label={t('txt_lock')} onClick={props.onLock}>
                <Lock size={15} />
              </button>
            </div>
          </aside>
        )}
        {/* Phones have a top bar instead; on the vault its title opens the folders. */}
        {mobileLayout && (
          <header className="topbar">
            {isVaultRoute ? (
              <button type="button" className="topbar-scope" aria-haspopup="dialog" aria-expanded={foldersOpen} onClick={() => setFoldersOpen(true)}>
                <span className="mobile-page-title">{vaultScopeTitle(vaultFilter, decryptedFolders)}</span>
                <ChevronDown size={18} aria-hidden="true" />
              </button>
            ) : (
              <span className="mobile-page-title">{props.currentPageTitle}</span>
            )}
            <div className="topbar-actions">
              <NetworkStatusBadge />
              {(isVaultRoute || isSendsRoute) && <span id="topbar-create" />}
              <button type="button" className="topbar-btn" aria-label={t('txt_lock')} title={t('txt_lock')} onClick={props.onLock}>
                <Lock size={19} />
              </button>
            </div>
          </header>
        )}
        {mobileLayout && isVaultRoute && (
          <>
            {foldersOpen && <div className="folder-sheet-mask" aria-hidden="true" onClick={() => setFoldersOpen(false)} />}
            <section className={`folder-sheet ${foldersOpen ? 'open' : ''}`} role="dialog" aria-label={t('txt_folders')}>
              <div className="folder-sheet-head">
                <h2>{t('txt_vault')}</h2>
                <button type="button" className="topbar-btn" aria-label={t('txt_close')} onClick={() => setFoldersOpen(false)}>
                  <X size={19} />
                </button>
              </div>
              {sidebar}
            </section>
          </>
        )}
        <div className="app-main">
          <main className={`content ${isVaultRoute || isSendsRoute ? 'content-flush' : ''}`}>
            <div key={routeAnimationKey} className={`route-stage route-stage-centered ${isTableRoute ? 'route-stage-roomy' : ''}`}>
              {showPageHeader && (
                <header className="page-header">
                  <h1>{props.currentPageTitle}</h1>
                </header>
              )}
              {mainRoutes}
            </div>
          </main>
        </div>
        <nav className="mobile-tabbar" aria-label={t('txt_menu')}>
          <Link href="/vault" className={`mobile-tab ${props.mobilePrimaryRoute === '/vault' ? 'active' : ''}`}>
            <KeyRound size={18} />
            <span>{t('nav_my_vault')}</span>
          </Link>
          <Link href="/vault/totp" className={`mobile-tab ${props.mobilePrimaryRoute === '/vault/totp' ? 'active' : ''}`}>
            <Clock3 size={18} />
            <span>{t('txt_codes')}</span>
          </Link>
          <Link href="/generator" className={`mobile-tab ${props.mobilePrimaryRoute === '/generator' ? 'active' : ''}`}>
            <Sparkles size={18} />
            <span>{t('nav_generator')}</span>
          </Link>
          <Link href="/sends" className={`mobile-tab ${props.mobilePrimaryRoute === '/sends' ? 'active' : ''}`}>
            <SendIcon size={18} />
            <span>{t('nav_sends')}</span>
          </Link>
          <Link href="/settings" className={`mobile-tab ${props.mobilePrimaryRoute === '/settings' ? 'active' : ''}`}>
            <SettingsIcon size={18} />
            <span>{t('txt_settings')}</span>
          </Link>
        </nav>
      </div>
      {accountMenu && <PopoverMenu {...accountMenu} onClose={() => setAccountMenu(null)} />}
      <CommandPalette
        open={paletteOpen}
        ciphers={props.mainRoutesProps.decryptedCiphers}
        folders={props.mainRoutesProps.decryptedFolders}
        pages={[{ href: '/vault', label: t('nav_vault_items'), icon: <KeyRound size={15} /> }, ...pages, ...settingsLinks, ...adminLinks]}
        darkMode={props.darkMode}
        themeToggleTitle={props.themeToggleTitle}
        onClose={() => setPaletteOpen(false)}
        onNavigate={props.mainRoutesProps.onNavigate}
        onLock={props.onLock}
        onToggleTheme={props.onToggleTheme}
      />
    </div>
  );
}
