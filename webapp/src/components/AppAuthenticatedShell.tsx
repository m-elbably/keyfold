import {
  ArrowDownUp,
  Clock3,
  DatabaseBackup,
  Folder as FolderIcon,
  Globe,
  ImageOff,
  ImageUp,
  KeyRound,
  Lock,
  LogOut,
  MonitorSmartphone,
  Moon,
  ScrollText,
  Search,
  Send as SendIcon,
  Settings as SettingsIcon,
  ShieldCheck,
  ShieldUser,
  Sparkles,
  Sun,
  UserCog,
} from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Link } from 'wouter';
import AppMainRoutes from '@/components/AppMainRoutes';
import CommandPalette from '@/components/CommandPalette';
import NetworkStatusBadge from '@/components/NetworkStatusBadge';
import ThemeSwitch from '@/components/ThemeSwitch';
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
  showSidebarToggle: boolean;
  sidebarToggleTitle: string;
  settingsAccountRoute: string;
  importRoute: string;
  isImportRoute: boolean;
  darkMode: boolean;
  themeToggleTitle: string;
  onLock: () => void;
  onLogout: () => void;
  onToggleTheme: () => void;
  onToggleMobileSidebar: () => void;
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
  const isTableRoute = isLogRoute || props.location === '/sends' || props.location.startsWith('/vault');
  // Domain rules and password security already open with their own title block.
  const showPageHeader = !isTableRoute && !isDomainRulesRoute && props.location !== '/security/password-health';
  const isRoomyRoute = isTableRoute || props.location === '/backup' || props.location === DEVICE_MANAGEMENT_ROUTE || props.location === LEGACY_DEVICE_MANAGEMENT_ROUTE;
  const isAdmin = isAdminProfile(props.profile);
  const deviceManagementActive = props.location === DEVICE_MANAGEMENT_ROUTE || props.location === LEGACY_DEVICE_MANAGEMENT_ROUTE;
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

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

  // Close the account menu on navigation, outside click or Escape.
  useEffect(() => setMenuOpen(false), [props.location]);
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  type NavLink = { href: string; label: string; active: boolean; icon: ComponentChildren };
  const tabs: NavLink[] = [
    { href: '/vault', label: t('nav_vault_items'), active: props.location === '/vault', icon: <KeyRound size={19} /> },
    { href: '/vault/totp', label: t('txt_verification_code'), active: props.location === '/vault/totp', icon: <Clock3 size={19} /> },
    { href: '/sends', label: t('nav_sends'), active: props.location === '/sends', icon: <SendIcon size={19} /> },
    { href: '/generator', label: t('nav_generator'), active: props.location === '/generator', icon: <Sparkles size={19} /> },
    { href: '/security/password-health', label: t('nav_password_security'), active: props.location === '/security/password-health', icon: <ShieldCheck size={19} /> },
  ];

  const menuLinks: NavLink[] = [
    { href: props.settingsAccountRoute, label: t('nav_account_settings'), active: props.location === props.settingsAccountRoute, icon: <UserCog size={15} /> },
    { href: DEVICE_MANAGEMENT_ROUTE, label: t('nav_device_management'), active: deviceManagementActive, icon: <MonitorSmartphone size={15} /> },
    { href: '/settings/domain-rules', label: t('nav_domain_rules'), active: isDomainRulesRoute, icon: <Globe size={15} /> },
    { href: props.importRoute, label: t('nav_import_export'), active: props.isImportRoute, icon: <ArrowDownUp size={15} /> },
  ];
  const adminLinks: NavLink[] = isAdmin
    ? [
        { href: '/backup', label: t('nav_backup_strategy'), active: props.location === '/backup', icon: <DatabaseBackup size={15} /> },
        { href: '/admin', label: t('nav_admin_panel'), active: props.location === '/admin', icon: <ShieldUser size={15} /> },
        { href: '/logs', label: t('nav_log_center'), active: isLogRoute, icon: <ScrollText size={15} /> },
      ]
    : [];
  const menuActive = [...menuLinks, ...adminLinks].some((link) => link.active);
  const email = props.profile?.email || '';
  // ponytail: avatar lives in this browser only; move to the account record if it should follow the user across devices.
  const avatarKey = `keyfold.avatar.${email}`;
  const [avatar, setAvatar] = useState<string | null>(() => localStorage.getItem(avatarKey));
  useEffect(() => setAvatar(localStorage.getItem(avatarKey)), [avatarKey]);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  async function pickAvatar(file: File | undefined) {
    if (!file) return;
    // Crop to a small square so the data URL stays well inside localStorage limits.
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) return;
    const size = 96;
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    canvas.getContext('2d')?.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
    const url = canvas.toDataURL('image/png');
    localStorage.setItem(avatarKey, url);
    setAvatar(url);
    setMenuOpen(false);
  }
  function removeAvatar() {
    localStorage.removeItem(avatarKey);
    setAvatar(null);
    setMenuOpen(false);
  }
  const paletteShortcut = isMac ? '⌘K' : 'Ctrl K';

  return (
    <div className="app-page">
      <div className="app-shell">
        <aside className="side-rail" aria-label={t('txt_menu')}>
          <Link href="/vault" className="side-rail-brand" title={BRAND.name} aria-label={BRAND.name}>
            <img src="/brand-mark.svg" alt="" />
          </Link>
          <nav className="side-rail-nav">
            {tabs.map((tab) => (
              <Link key={tab.href} href={tab.href} className={`side-rail-link ${tab.active ? 'active' : ''}`} aria-current={tab.active ? 'page' : undefined} title={tab.label}>
                {tab.icon}
                <span>{tab.label}</span>
              </Link>
            ))}
          </nav>
          <div className="side-rail-foot">
            <button type="button" className="side-rail-btn" title={`${t('txt_search_everything')} (${paletteShortcut})`} aria-label={t('txt_search_everything')} onClick={() => setPaletteOpen(true)}>
              <Search size={18} />
            </button>
            <button type="button" className="side-rail-btn" title={props.themeToggleTitle} aria-label={props.themeToggleTitle} onClick={props.onToggleTheme}>
              {props.darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <button type="button" className="side-rail-btn" title={t('txt_lock')} aria-label={t('txt_lock')} onClick={props.onLock}>
              <Lock size={18} />
            </button>
            {/* One badge at a time: each one polls the server. */}
            {!props.mainRoutesProps.mobileLayout && <NetworkStatusBadge />}
            <div className="account-menu-wrap" ref={menuRef}>
              <button
                type="button"
                className={`side-rail-avatar ${menuActive ? 'active' : ''}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label={email}
                title={email}
                onClick={() => setMenuOpen((open) => !open)}
              >
                {avatar ? <img src={avatar} alt="" /> : (email[0] || '?').toUpperCase()}
              </button>
              {menuOpen && (
                <div className="account-menu" role="menu">
                  <div className="account-menu-email">{email}</div>
                  <div className="account-menu-sep" />
                  {menuLinks.map((link) => (
                    <Link key={link.href} href={link.href} role="menuitem" className={`account-menu-item ${link.active ? 'active' : ''}`}>
                      {link.icon} {link.label}
                    </Link>
                  ))}
                  {adminLinks.length > 0 && (
                    <>
                      <div className="account-menu-label">{t('nav_group_system_management')}</div>
                      {adminLinks.map((link) => (
                        <Link key={link.href} href={link.href} role="menuitem" className={`account-menu-item ${link.active ? 'active' : ''}`}>
                          {link.icon} {link.label}
                        </Link>
                      ))}
                    </>
                  )}
                  <div className="account-menu-sep" />
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(event) => void pickAvatar(event.currentTarget.files?.[0])}
                  />
                  <button type="button" role="menuitem" className="account-menu-item" onClick={() => avatarInputRef.current?.click()}>
                    <ImageUp size={15} /> {t('txt_change_avatar')}
                  </button>
                  {avatar && (
                    <button type="button" role="menuitem" className="account-menu-item" onClick={removeAvatar}>
                      <ImageOff size={15} /> {t('txt_remove_avatar')}
                    </button>
                  )}
                  <button type="button" role="menuitem" className="account-menu-item" onClick={props.onLogout}>
                    <LogOut size={15} /> {t('txt_sign_out')}
                  </button>
                </div>
              )}
            </div>
            <span className="side-rail-version" title={`${BRAND.name} ${APP_VERSION}`}>v{APP_VERSION}</span>
          </div>
        </aside>
        {/* Phones keep a top bar with the page title; the side rail replaces it on wider screens. */}
        <header className="topbar">
          <div className="brand">
            <img src="/brand-mark.svg" alt="" className="brand-logo" />
            <span className="mobile-page-title">{props.currentPageTitle}</span>
          </div>
          <div className="topbar-actions">
            {props.mainRoutesProps.mobileLayout && <NetworkStatusBadge />}
            {props.showSidebarToggle && (
              <button
                type="button"
                className="btn btn-secondary small mobile-sidebar-toggle"
                aria-label={props.sidebarToggleTitle}
                title={props.sidebarToggleTitle}
                onClick={props.onToggleMobileSidebar}
              >
                <FolderIcon size={16} className="btn-icon" />
              </button>
            )}
            <div className="mobile-theme-btn">
              <ThemeSwitch checked={props.darkMode} title={props.themeToggleTitle} onToggle={props.onToggleTheme} />
            </div>
            <button type="button" className="btn btn-secondary small mobile-lock-btn" aria-label={t('txt_lock')} title={t('txt_lock')} onClick={props.onLock}>
              <Lock size={14} className="btn-icon" />
            </button>
          </div>
        </header>
        <div className="app-main">
          <main className="content">
            <div key={routeAnimationKey} className={`route-stage ${isDomainRulesRoute ? 'route-stage-fixed' : ''} ${isLogRoute ? 'route-stage-log-fixed' : ''} route-stage-centered ${isRoomyRoute ? 'route-stage-roomy' : ''}`}>
              {showPageHeader && (
                <header className="page-header">
                  <h1>{props.currentPageTitle}</h1>
                </header>
              )}
              <AppMainRoutes {...props.mainRoutesProps} />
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
            <span>{t('txt_verification_code')}</span>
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
      <CommandPalette
        open={paletteOpen}
        ciphers={props.mainRoutesProps.decryptedCiphers}
        folders={props.mainRoutesProps.decryptedFolders}
        pages={[...tabs, ...menuLinks, ...adminLinks]}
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
