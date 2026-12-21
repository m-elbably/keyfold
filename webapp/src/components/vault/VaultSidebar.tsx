import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { Archive, KeyRound, Star, Trash2 } from 'lucide-preact';
import { Link } from 'wouter';
import ConfirmDialog from '@/components/ConfirmDialog';
import VaultFolderTree from '@/components/vault/VaultFolderTree';
import { isCipherVisibleInNormalVault, type SidebarFilter } from '@/components/vault/vault-page-helpers';
import { folderPath } from '@/components/vault/explorer-shared';
import { folderDescendants, renamedPath, rolledUpCounts } from '@/lib/folder-tree';
import type { Cipher, Folder } from '@/lib/types';
import { t } from '@/lib/i18n';

export interface SidebarPage {
  href: string;
  label: string;
  active: boolean;
  icon: ComponentChildren;
  count?: number;
}

interface VaultSidebarProps {
  ciphers: Cipher[];
  folders: Folder[];
  pages: SidebarPage[];
  filter: SidebarFilter;
  vaultActive: boolean;
  onSelect: (filter: SidebarFilter) => void;
  // The shown folder is gone: fall back to all items without leaving the current page.
  onResetFilter: () => void;
  onNavigate: (path: string) => void;
  onNotify: (type: 'success' | 'error' | 'warning', text: string) => void;
  onCreateFolder: (name: string) => Promise<void>;
  onRenameFolder: (folderId: string, name: string, children?: Array<{ id: string; name: string }>) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onBulkDeleteFolders: (folderIds: string[]) => Promise<void>;
  onBulkMove: (ids: string[], folderId: string | null) => Promise<void>;
}

// What every page shares on the left: the vault's scopes, the other pages, the folder tree,
// and the folder actions with their dialogs. Phones open it as a sheet, without the pages.
export default function VaultSidebar(props: VaultSidebarProps) {
  const [busy, setBusy] = useState(false);
  // null = dialog closed
  const [newFolderName, setNewFolderName] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Folder | null>(null);
  const pendingSubfolders = useMemo(
    () => (pendingDelete ? folderDescendants(props.folders, folderPath(pendingDelete)) : []),
    [pendingDelete, props.folders]
  );

  // Counts cover the normal vault, not archive or trash.
  const counts = useMemo(() => {
    const folderIds = new Set(props.folders.map((folder) => folder.id));
    const direct = new Map<string, number>();
    let all = 0;
    let favorite = 0;
    let noFolder = 0;
    for (const cipher of props.ciphers) {
      if (!isCipherVisibleInNormalVault(cipher)) continue;
      all++;
      if (cipher.favorite) favorite++;
      if (cipher.folderId && folderIds.has(cipher.folderId)) direct.set(cipher.folderId, (direct.get(cipher.folderId) || 0) + 1);
      else noFolder++;
    }
    return { all, favorite, noFolder, byFolder: rolledUpCounts(props.folders, direct) };
  }, [props.ciphers, props.folders]);

  // Failures are already shown as a toast by the action layer.
  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    try {
      await action();
    } catch {
      // see above
    } finally {
      setBusy(false);
    }
  }

  // Renaming or moving a folder rewrites the path of every folder beneath it.
  function changePath(folder: Folder, nextPath: string): void {
    const oldPath = folderPath(folder);
    if (nextPath === oldPath) return;
    const children = folderDescendants(props.folders, oldPath).map((child) => ({
      id: child.id,
      name: renamedPath(folderPath(child), oldPath, nextPath),
    }));
    void run(() => props.onRenameFolder(folder.id, nextPath, children));
  }

  const scope = (kind: 'all' | 'favorite' | 'archive' | 'trash', label: string, icon: ComponentChildren, count?: number) => {
    const active = props.vaultActive && props.filter.kind === kind;
    return (
      <button type="button" className={`nav-row ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => props.onSelect({ kind })}>
        <span className="nav-row-icon">{icon}</span>
        <span className="nav-row-label">{label}</span>
        {!!count && <span className="nav-row-count">{count}</span>}
      </button>
    );
  };

  return (
    <nav className="side-nav" aria-label={t('txt_menu')}>
      {scope('all', t('txt_all_items'), <KeyRound size={15} />, counts.all)}
      {scope('favorite', t('txt_favorites'), <Star size={15} />, counts.favorite)}
      {props.pages.map((page) => (
        <Link key={page.href} href={page.href} className={`nav-row ${page.active ? 'active' : ''}`} aria-current={page.active ? 'page' : undefined}>
          <span className="nav-row-icon">{page.icon}</span>
          <span className="nav-row-label">{page.label}</span>
          {!!page.count && <span className="nav-row-count">{page.count}</span>}
        </Link>
      ))}
      <VaultFolderTree
        busy={busy}
        folders={props.folders}
        activeFilter={props.vaultActive ? props.filter : null}
        counts={counts}
        onChangeFilter={props.onSelect}
        onStartCreate={(type, folderId) => props.onNavigate(`/vault?folder=${encodeURIComponent(folderId)}&new=${type}`)}
        onOpenCreateFolder={(parent) => setNewFolderName(parent ? `${folderPath(parent)}/` : '')}
        onRenameFolder={changePath}
        onOpenDeleteFolder={setPendingDelete}
        onMoveFolder={(folder, parent) => {
          const path = folderPath(folder);
          const leaf = path.slice(path.lastIndexOf('/') + 1);
          changePath(folder, parent ? `${folderPath(parent)}/${leaf}` : leaf);
        }}
        onMoveItems={(ids, folderId) => void run(() => props.onBulkMove(ids, folderId))}
      />
      <div className="side-nav-gap" />
      {scope('archive', t('txt_archive'), <Archive size={15} />)}
      {scope('trash', t('txt_trash'), <Trash2 size={15} />)}

      <ConfirmDialog
        open={newFolderName !== null}
        title={t('txt_create_folder')}
        confirmText={t('txt_create')}
        cancelText={t('txt_cancel')}
        confirmDisabled={busy}
        cancelDisabled={busy}
        onConfirm={() => {
          const name = (newFolderName || '').trim();
          if (!name || name.endsWith('/')) {
            props.onNotify('error', t('txt_folder_name_is_required'));
            return;
          }
          void run(async () => {
            await props.onCreateFolder(name);
            setNewFolderName(null);
          });
        }}
        onCancel={() => setNewFolderName(null)}
      >
        <label className="field">
          <span>{t('txt_folder_name')}</span>
          <input className="input" value={newFolderName || ''} onInput={(e) => setNewFolderName(e.currentTarget.value)} />
          <span className="field-help">{t('txt_nested_folder_help')}</span>
        </label>
      </ConfirmDialog>

      <ConfirmDialog
        open={!!pendingDelete}
        title={t('txt_delete_folder')}
        message={t(pendingSubfolders.length ? 'txt_delete_folder_with_subfolders' : 'txt_delete_folder_message', {
          name: pendingDelete ? folderPath(pendingDelete) : '',
          count: pendingSubfolders.length,
        })}
        confirmText={t('txt_delete')}
        cancelText={t('txt_cancel')}
        danger
        confirmDisabled={busy}
        cancelDisabled={busy}
        onConfirm={() => {
          if (!pendingDelete) return;
          const ids = [pendingDelete.id, ...pendingSubfolders.map((folder) => folder.id)];
          void run(async () => {
            if (ids.length > 1) await props.onBulkDeleteFolders(ids);
            else await props.onDeleteFolder(ids[0]);
            if (props.filter.kind === 'folder' && ids.includes(props.filter.folderId || '')) props.onResetFilter();
            setPendingDelete(null);
          });
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </nav>
  );
}
