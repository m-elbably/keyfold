import { ChevronDown, Clock3, Folder as FolderIcon, KeyRound, Lock, LogOut, Send as SendIcon, Settings as SettingsIcon, ShieldUser, Sparkles } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Link } from 'wouter';
import AppMainRoutes from '@/components/AppMainRoutes';
import NetworkStatusBadge from '@/components/NetworkStatusBadge';
import ThemeSwitch from '@/components/ThemeSwitch';
import type { AppMainRoutesProps } from '@/components/AppMainRoutes';
import { t } from '@/lib/i18n';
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
  const menuRef = useRef<HTMLDivElement | null>(null);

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

  const tabs: Array<{ href: string; label: string; active: boolean }> = [
    { href: '/vault', label: t('nav_vault_items'), active: props.location === '/vault' },
    { href: '/vault/totp', label: t('txt_verification_code'), active: props.location === '/vault/totp' },
    { href: '/sends', label: t('nav_sends'), active: props.location === '/sends' },
    { href: '/generator', label: t('nav_generator'), active: props.location === '/generator' },
    { href: '/security/password-health', label: t('nav_password_security'), active: props.location === '/security/password-health' },
  ];

  const menuLinks: Array<{ href: string; label: string; active: boolean }> = [
    { href: props.settingsAccountRoute, label: t('nav_account_settings'), active: props.location === props.settingsAccountRoute },
    { href: DEVICE_MANAGEMENT_ROUTE, label: t('nav_device_management'), active: deviceManagementActive },
    { href: '/settings/domain-rules', label: t('nav_domain_rules'), active: isDomainRulesRoute },
    { href: props.importRoute, label: t('nav_import_export'), active: props.isImportRoute },
  ];
  const adminLinks = isAdmin
    ? [
        { href: '/backup', label: t('nav_backup_strategy'), active: props.location === '/backup' },
        { href: '/admin', label: t('nav_admin_panel'), active: props.location === '/admin' },
        { href: '/logs', label: t('nav_log_center'), active: isLogRoute },
      ]
    : [];
  const menuActive = [...menuLinks, ...adminLinks].some((link) => link.active);

  return (
    <div className="app-page">
      <div className="app-shell">
        <header className="topbar">
          <div className="brand">
            <img src="/brand-mark.svg" alt="" className="brand-logo" />
            <span className="brand-wordmark">{BRAND.name}</span>
            <span className="mobile-page-title">{props.currentPageTitle}</span>
          </div>
          <nav className="top-nav" aria-label={t('txt_menu')}>
            {tabs.map((tab) => (
              <Link key={tab.href} href={tab.href} className={`top-nav-link ${tab.active ? 'active' : ''}`} aria-current={tab.active ? 'page' : undefined}>
                {tab.label}
              </Link>
            ))}
          </nav>
          <div className="topbar-actions">
            <NetworkStatusBadge />
            <ThemeSwitch checked={props.darkMode} title={props.themeToggleTitle} onToggle={props.onToggleTheme} />
            <button type="button" className="btn btn-secondary small topbar-icon-btn" aria-label={t('txt_lock')} title={t('txt_lock')} onClick={props.onLock}>
              <Lock size={15} className="btn-icon" />
            </button>
            <div className="account-menu-wrap" ref={menuRef}>
              <button
                type="button"
                className={`user-chip account-menu-trigger ${menuActive ? 'active' : ''}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
              >
                <ShieldUser size={16} />
                <span>{props.profile?.email}</span>
                <ChevronDown size={14} />
              </button>
              {menuOpen && (
                <div className="account-menu" role="menu">
                  {menuLinks.map((link) => (
                    <Link key={link.href} href={link.href} role="menuitem" className={`account-menu-item ${link.active ? 'active' : ''}`}>
                      {link.label}
                    </Link>
                  ))}
                  {adminLinks.length > 0 && (
                    <>
                      <div className="account-menu-label">{t('nav_group_system_management')}</div>
                      {adminLinks.map((link) => (
                        <Link key={link.href} href={link.href} role="menuitem" className={`account-menu-item ${link.active ? 'active' : ''}`}>
                          {link.label}
                        </Link>
                      ))}
                    </>
                  )}
                  <div className="account-menu-sep" />
                  <button type="button" role="menuitem" className="account-menu-item" onClick={props.onLogout}>
                    <LogOut size={14} /> {t('txt_sign_out')}
                  </button>
                </div>
              )}
            </div>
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
    </div>
  );
}
