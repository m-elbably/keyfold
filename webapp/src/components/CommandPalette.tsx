import { Fragment, type ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { CornerDownLeft, Folder as FolderIcon, Lock, Moon, Search, Sun } from 'lucide-preact';
import type { Cipher, Folder } from '@/lib/types';
import { t } from '@/lib/i18n';
import { copyToClipboard, CreateTypeIcon, getCreateTypeOptions, isCipherVisibleInNormalVault, VaultListIcon } from '@/components/vault/vault-page-helpers';
import { canQuickCopySecrets } from '@/components/vault/explorer-shared';

export interface PalettePage {
  href: string;
  label: string;
  icon: ComponentChildren;
}

interface CommandPaletteProps {
  open: boolean;
  ciphers: Cipher[];
  folders: Folder[];
  pages: PalettePage[];
  darkMode: boolean;
  themeToggleTitle: string;
  onClose: () => void;
  onNavigate: (path: string) => void;
  onLock: () => void;
  onToggleTheme: () => void;
}

type Group = 'items' | 'folders' | 'pages' | 'actions';

interface Entry {
  key: string;
  group: Group;
  label: string;
  hint?: string;
  icon: ComponentChildren;
  search: string;
  run: () => void;
  copyPassword?: () => void;
  favorite?: boolean;
}

const GROUP_ORDER: Group[] = ['items', 'folders', 'pages', 'actions'];
const GROUP_LIMIT: Record<Group, number> = { items: 8, folders: 5, pages: 20, actions: 20 };

// 0 = label starts with the query, 1 = a word in the label does, 2 = label contains it,
// 3 = only the other searchable text does, -1 = no match.
function score(entry: Entry, query: string): number {
  const label = entry.label.toLowerCase();
  if (label.startsWith(query)) return 0;
  if (label.split(/[\s/._-]+/).some((word) => word.startsWith(query))) return 1;
  if (label.includes(query)) return 2;
  return entry.search.includes(query) ? 3 : -1;
}

// Ctrl/Cmd+K: jump to any item, folder or page, or run an action, from anywhere in the app.
export default function CommandPalette(props: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Focus in the same frame the palette opens, so keys typed right after Ctrl+K are not lost.
  useLayoutEffect(() => {
    if (!props.open) return;
    setQuery('');
    setActive(0);
    inputRef.current?.focus();
  }, [props.open]);

  const entries = useMemo((): Entry[] => {
    if (!props.open) return [];
    const list: Entry[] = [];
    for (const cipher of props.ciphers) {
      if (!isCipherVisibleInNormalVault(cipher)) continue;
      const username = cipher.login?.decUsername || '';
      const uris = (cipher.login?.uris || []).map((uri) => uri.decUri || '').join(' ');
      list.push({
        key: `item:${cipher.id}`,
        group: 'items',
        label: cipher.decName || t('txt_no_name'),
        hint: username,
        icon: <VaultListIcon cipher={cipher} />,
        search: `${username} ${uris}`.toLowerCase(),
        favorite: !!cipher.favorite,
        run: () => props.onNavigate(`/vault?cipher=${encodeURIComponent(cipher.id)}`),
        copyPassword: canQuickCopySecrets(cipher) && cipher.login?.decPassword
          ? () => copyToClipboard(cipher.login?.decPassword || '')
          : undefined,
      });
    }
    for (const folder of props.folders) {
      const path = folder.decName || folder.name || '';
      if (!path) continue;
      list.push({
        key: `folder:${folder.id}`,
        group: 'folders',
        label: path,
        icon: <FolderIcon size={15} />,
        search: path.toLowerCase(),
        run: () => props.onNavigate(`/vault?folder=${encodeURIComponent(folder.id)}`),
      });
    }
    for (const page of props.pages) {
      list.push({ key: `page:${page.href}`, group: 'pages', label: page.label, icon: page.icon, search: page.href, run: () => props.onNavigate(page.href) });
    }
    for (const option of getCreateTypeOptions()) {
      list.push({
        key: `new:${option.type}`,
        group: 'actions',
        label: t('txt_new_type', { type: option.label }),
        icon: <CreateTypeIcon type={option.type} />,
        search: 'new add create',
        run: () => props.onNavigate(`/vault?new=${option.type}`),
      });
    }
    list.push({ key: 'theme', group: 'actions', label: props.themeToggleTitle, icon: props.darkMode ? <Sun size={15} /> : <Moon size={15} />, search: 'theme dark light', run: props.onToggleTheme });
    list.push({ key: 'lock', group: 'actions', label: t('txt_lock'), icon: <Lock size={15} />, search: 'lock', run: props.onLock });
    return list;
  }, [props.open, props.ciphers, props.folders, props.pages, props.darkMode, props.themeToggleTitle]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    // With no query: favorites, then pages and actions.
    const ranked = q
      ? entries.map((entry) => ({ entry, rank: score(entry, q) })).filter((item) => item.rank >= 0)
      : entries
        .filter((entry) => entry.group !== 'folders' && (entry.group !== 'items' || entry.favorite))
        .map((entry) => ({ entry, rank: 0 }));
    const out: Entry[] = [];
    for (const group of GROUP_ORDER) {
      out.push(...ranked
        .filter((item) => item.entry.group === group)
        .sort((a, b) => a.rank - b.rank || a.entry.label.localeCompare(b.entry.label))
        .slice(0, !q && group === 'items' ? 5 : GROUP_LIMIT[group])
        .map((item) => item.entry));
    }
    return out;
  }, [entries, query]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector('.palette-row.active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!props.open || typeof document === 'undefined') return null;

  function run(entry: Entry | undefined, copy = false): void {
    if (!entry) return;
    if (copy && !entry.copyPassword) return;
    props.onClose();
    if (copy) entry.copyPassword?.();
    else entry.run();
  }

  const groupLabel: Record<Group, string> = {
    items: t('txt_items'),
    folders: t('txt_folders'),
    pages: t('txt_pages'),
    actions: t('txt_actions'),
  };

  return createPortal(
    <div className="palette-mask" onMouseDown={(event) => event.target === event.currentTarget && props.onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={t('txt_search_everything')}>
        <div className="palette-input-row">
          <Search size={17} className="palette-input-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            className="palette-input"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={results[active] ? `palette-${results[active].key}` : undefined}
            placeholder={t('txt_palette_placeholder')}
            value={query}
            onInput={(event) => setQuery((event.currentTarget as HTMLInputElement).value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                setActive((index) => (results.length ? (index + step + results.length) % results.length : 0));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                run(results[active], event.shiftKey);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                props.onClose();
              }
            }}
          />
          <kbd>esc</kbd>
        </div>
        <div ref={listRef} id="palette-list" className="palette-list" role="listbox" aria-label={t('txt_search_everything')}>
          {!results.length && <div className="palette-empty">{t('txt_no_matching_items')}</div>}
          {results.map((entry, index) => (
            <Fragment key={entry.key}>
              {(index === 0 || results[index - 1].group !== entry.group) && (
                <div className="palette-group" role="presentation">{groupLabel[entry.group]}</div>
              )}
              <div
                id={`palette-${entry.key}`}
                role="option"
                aria-selected={index === active}
                className={`palette-row ${index === active ? 'active' : ''}`}
                onMouseMove={() => index !== active && setActive(index)}
                onClick={(event) => run(entry, event.shiftKey)}
              >
                <span className="palette-row-icon">{entry.icon}</span>
                <span className="palette-row-label">{entry.label}</span>
                {!!entry.hint && <span className="palette-row-hint">{entry.hint}</span>}
                {index === active && <CornerDownLeft size={14} className="palette-row-enter" aria-hidden="true" />}
              </div>
            </Fragment>
          ))}
        </div>
        <div className="palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> {t('txt_navigate')}</span>
          <span><kbd>↵</kbd> {t('txt_open')}</span>
          <span><kbd>⇧</kbd><kbd>↵</kbd> {t('txt_copy_password')}</span>
        </div>
      </div>
    </div>,
    document.body
  );
}
