import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useSearch } from 'wouter';
import LoadingState from '@/components/LoadingState';
import VaultDialogs from '@/components/vault/VaultDialogs';
import VaultDetailView from '@/components/vault/VaultDetailView';
import VaultEditor from '@/components/vault/VaultEditor';
import EnvironmentsDialog from '@/components/vault/EnvironmentsDialog';
import EnvironmentsView from '@/components/vault/EnvironmentsView';
import VaultItemList from '@/components/vault/VaultItemList';
import ConfirmDialog from '@/components/ConfirmDialog';
import {
  MOBILE_LAYOUT_QUERY,
  cardListSubtitle,
  VAULT_SORT_STORAGE_KEY,
  bankAccountListSubtitle,
  cipherTypeKey,
  cipherTypeLabel,
  createEmptyDraft,
  creationTimeValue,
  draftFromCipher,
  driversLicenseListSubtitle,
  buildCipherDuplicateSignatures,
  firstCipherUri,
  firstPasskeyCreationTime,
  isCipherVisibleInArchive,
  isCipherVisibleInNormalVault,
  isCipherVisibleInTrash,
  passportListSubtitle,
  sortTimeValue,
  type DuplicateDetectionMode,
  type SidebarFilter,
  type VaultSortMode,
  vaultScopeTitle,
} from '@/components/vault/vault-page-helpers';
import { calcTotpNow, type TotpCodeResult } from '@/lib/crypto';
import { computeSshFingerprint, generateDefaultSshKeyMaterial } from '@/lib/ssh';
import { ChevronLeft, LayoutList, Plus } from 'lucide-preact';
import type { Cipher, CustomFieldType, Folder, VaultDraft, VaultDraftField } from '@/lib/types';
import type { VaultItemVersion } from '@/hooks/useVaultSendActions';
import { t } from '@/lib/i18n';
import { fieldsKey } from '@/lib/env-table';
import { folderDescendants } from '@/lib/folder-tree';
import { addFieldToDraft, environmentSiblings } from '@/lib/cipher-diff';
import CompareDialog, { type CompareColumn } from '@/components/vault/CompareDialog';

interface VaultPageProps {
  ciphers: Cipher[];
  folders: Folder[];
  loading: boolean;
  error: string;
  emailForReprompt: string;
  onRefresh: () => Promise<void>;
  onCreate: (draft: VaultDraft, attachments?: File[]) => Promise<string | void>;
  onUpdate: (cipher: Cipher, draft: VaultDraft, options?: { addFiles?: File[]; removeAttachmentIds?: string[]; silent?: boolean }) => Promise<void>;
  onDelete: (cipher: Cipher) => Promise<void>;
  onArchive: (cipher: Cipher) => Promise<void>;
  onUnarchive: (cipher: Cipher) => Promise<void>;
  onRestore: (ids: string[]) => Promise<void>;
  onBulkDelete: (ids: string[]) => Promise<void>;
  onBulkPermanentDelete: (ids: string[]) => Promise<void>;
  onBulkRestore: (ids: string[]) => Promise<void>;
  onBulkArchive: (ids: string[]) => Promise<void>;
  onBulkUnarchive: (ids: string[]) => Promise<void>;
  onBulkMove: (ids: string[], folderId: string | null) => Promise<void>;
  onVerifyMasterPassword: (email: string, password: string) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'warning', text: string) => void;
  filter: SidebarFilter;
  onFilterChange: (filter: SidebarFilter) => void;
  onDownloadAttachment: (cipher: Cipher, attachmentId: string) => Promise<void>;
  onLoadVersions: (cipher: Cipher) => Promise<VaultItemVersion[]>;
  onRestoreVersion: (cipher: Cipher, versionId: string) => Promise<void>;
  downloadingAttachmentKey: string;
  attachmentDownloadPercent: number | null;
  uploadingAttachmentName: string;
  attachmentUploadPercent: number | null;
}


export default function VaultPage(props: VaultPageProps) {
  const getInitialIsMobileLayout = () =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(MOBILE_LAYOUT_QUERY).matches
      : false;
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchComposing, setSearchComposing] = useState(false);
  const [sortMode, setSortMode] = useState<VaultSortMode>('edited');
  const [duplicateMode, setDuplicateMode] = useState<DuplicateDetectionMode>('exact');
  const { filter: sidebarFilter, onFilterChange: setSidebarFilter } = props;
  const [typeFilter, setTypeFilter] = useState('');
  const [selectedCipherId, setSelectedCipherId] = useState('');
  const [selectedMap, setSelectedMap] = useState<Record<string, boolean>>({});
  const pendingFocusCipherIdRef = useRef<string | null>(null);
  // Edit the focused item right away (from the Security page).
  const pendingEditRef = useRef(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const search = useSearch();
  const [showPassword, setShowPassword] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [draft, setDraft] = useState<VaultDraft | null>(null);
  const [localError, setLocalError] = useState('');
  const [pendingArchive, setPendingArchive] = useState<Cipher | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Cipher | null>(null);
  const [bulkArchiveOpen, setBulkArchiveOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveFolderId, setMoveFolderId] = useState('__none__');
  const [totpLive, setTotpLive] = useState<TotpCodeResult | null>(null);
  const [hiddenFieldVisibleMap, setHiddenFieldVisibleMap] = useState<Record<number, boolean>>({});
  const [attachmentQueue, setAttachmentQueue] = useState<File[]>([]);
  const [removedAttachmentIds, setRemovedAttachmentIds] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [repromptOpen, setRepromptOpen] = useState(false);
  const [repromptPassword, setRepromptPassword] = useState('');
  const [repromptApprovedCipherId, setRepromptApprovedCipherId] = useState<string | null>(null);
  // Ids, not item copies: the columns follow the vault as fields are added from the dialog.
  const [compare, setCompare] = useState<{ title: string; columns: Array<{ id: string; label: string }> } | null>(null);
  const [pendingDeletePasskeyIndex, setPendingDeletePasskeyIndex] = useState<number | null>(null);
  const [isMobileLayout, setIsMobileLayout] = useState(getInitialIsMobileLayout);
  const [mobilePanel, setMobilePanel] = useState<'list' | 'detail' | 'edit'>('list');
  // Environments of one secret open as a side-by-side table until one of them is picked.
  const [environmentsView, setEnvironmentsView] = useState(false);
  const [environmentsEditing, setEnvironmentsEditing] = useState(false);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  // The draft as it was when editing started, to detect unsaved changes.
  const draftBaselineRef = useRef('');
  const [pendingDiscard, setPendingDiscard] = useState<(() => void) | null>(null);

  const sshSeedTicketRef = useRef(0);
  const sshFingerprintTicketRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(MOBILE_LAYOUT_QUERY);
    const sync = () => setIsMobileLayout(media.matches);
    sync();
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', sync);
      return () => media.removeEventListener('change', sync);
    }
    media.addListener(sync);
    return () => media.removeListener(sync);
  }, []);

  useEffect(() => {
    const onQuickAdd = () => {
      startCreate(1);
    };
    window.addEventListener('keyfold:add-item', onQuickAdd);
    return () => window.removeEventListener('keyfold:add-item', onQuickAdd);
  }, []);

  useEffect(() => {
    try {
      const saved = String(localStorage.getItem(VAULT_SORT_STORAGE_KEY) || '').trim() as VaultSortMode;
      if (saved === 'edited' || saved === 'created' || saved === 'name') {
        setSortMode(saved);
      }
    } catch {
      // ignore storage read failures
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(VAULT_SORT_STORAGE_KEY, sortMode);
    } catch {
      // ignore storage write failures
    }
  }, [sortMode]);

  // "/" focuses the explorer search from anywhere outside a text field.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], .dialog-mask')) return;
      event.preventDefault();
      searchInputRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setRepromptApprovedCipherId(null);
    setRepromptPassword('');
    setRepromptOpen(false);
    setShowPassword(false);
    setHiddenFieldVisibleMap({});
  }, [selectedCipherId]);

  useEffect(() => {
    if (isEditing) {
      setMobilePanel('edit');
    } else if (!selectedCipherId) {
      setMobilePanel('list');
    }
  }, [isEditing, selectedCipherId]);

  useEffect(() => {
    if (searchComposing) return;
    const timer = window.setTimeout(() => setSearchQuery(searchInput.trim().toLowerCase()), 90);
    return () => window.clearTimeout(timer);
  }, [searchInput, searchComposing]);

  useEffect(() => {
    if (!isEditing || !draft || draft.type !== 5) return;
    void recalculateSshFingerprint(draft.sshPublicKey);
  }, [isEditing, draft?.id, draft?.type]);

  const cipherMetaById = useMemo(() => {
    const meta = new Map<string, {
      name: string;
      searchText: string;
      firstUri: string;
      typeKey: string;
      sortTime: number;
      creationTime: number;
    }>();
    for (const cipher of props.ciphers) {
      const name = String(cipher.decName || cipher.name || '');
      const username = String(cipher.login?.decUsername || '');
      const uri = firstCipherUri(cipher);
      const typedText = [
        cipher.bankAccount?.decBankName,
        cipher.bankAccount?.decNameOnAccount,
        cipher.bankAccount?.decAccountNumber,
        cipher.driversLicense?.decLicenseNumber,
        cipher.driversLicense?.decFirstName,
        cipher.driversLicense?.decLastName,
        cipher.passport?.decPassportNumber,
        cipher.passport?.decGivenName,
        cipher.passport?.decSurname,
      ].filter(Boolean).join('\n');
      const cipherId = String(cipher.id || '').trim();
      meta.set(cipher.id, {
        name,
        searchText: `${cipherId}\n${cipherId.replace(/-/g, '')}\n${name}\n${username}\n${uri}\n${typedText}`.toLowerCase(),
        firstUri: uri,
        typeKey: cipherTypeKey(Number(cipher.type || 1)),
        sortTime: sortTimeValue(cipher),
        creationTime: creationTimeValue(cipher),
      });
    }
    return meta;
  }, [props.ciphers]);

  const cipherById = useMemo(() => {
    const map = new Map<string, Cipher>();
    for (const cipher of props.ciphers) map.set(cipher.id, cipher);
    return map;
  }, [props.ciphers]);

  const folderById = useMemo(() => {
    const map = new Map<string, Folder>();
    for (const folder of props.folders) map.set(folder.id, folder);
    return map;
  }, [props.folders]);

  const nameCollator = useMemo(
    () => new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }),
    []
  );

  const duplicateSignatureInfo = useMemo(() => {
    if (sidebarFilter.kind !== 'duplicates') return null;
    const byId = new Map<string, string[]>();
    const counts = new Map<string, number>();
    for (const cipher of props.ciphers) {
      if (!isCipherVisibleInNormalVault(cipher)) continue;
      const signatures = Array.from(new Set(buildCipherDuplicateSignatures(cipher, duplicateMode)));
      byId.set(cipher.id, signatures);
      for (const signature of signatures) {
        counts.set(signature, (counts.get(signature) || 0) + 1);
      }
    }
    return { byId, counts };
  }, [props.ciphers, sidebarFilter.kind, duplicateMode]);

  const duplicateGroupIndexById = useMemo(() => {
    if (!duplicateSignatureInfo) return new Map<string, number>();
    const groupKeyById = new Map<string, string>();
    const groupKeys = new Set<string>();
    for (const cipher of props.ciphers) {
      const groupKey = (duplicateSignatureInfo.byId.get(cipher.id) || [])
        .filter((signature) => (duplicateSignatureInfo.counts.get(signature) || 0) >= 2)
        .sort()[0];
      if (!groupKey) continue;
      groupKeyById.set(cipher.id, groupKey);
      groupKeys.add(groupKey);
    }
    const groupIndexByKey = new Map<string, number>();
    Array.from(groupKeys).sort().forEach((groupKey, index) => {
      // Keep indices unique (no modulo): they are used both for group colors and
      // as the group identity when selecting duplicate items to delete.
      groupIndexByKey.set(groupKey, index);
    });
    const byId = new Map<string, number>();
    for (const [cipherId, groupKey] of groupKeyById.entries()) {
      byId.set(cipherId, groupIndexByKey.get(groupKey) || 0);
    }
    return byId;
  }, [props.ciphers, duplicateSignatureInfo]);

  const scopeFolder = sidebarFilter.kind === 'folder' && sidebarFilter.folderId ? folderById.get(sidebarFilter.folderId) || null : null;
  const scopePath = scopeFolder ? scopeFolder.decName || scopeFolder.name || '' : '';
  const filteredCiphers = useMemo(() => {
    // A folder shows everything beneath it, not only the items filed directly in it.
    const scopeIds = new Set([sidebarFilter.kind === 'folder' ? sidebarFilter.folderId : null, ...folderDescendants(props.folders, scopePath).map((folder) => folder.id)]);
    const next = props.ciphers.filter((cipher) => {
      const meta = cipherMetaById.get(cipher.id);
      if (sidebarFilter.kind === 'trash') {
        if (!isCipherVisibleInTrash(cipher)) return false;
      } else if (sidebarFilter.kind === 'archive') {
        if (!isCipherVisibleInArchive(cipher)) return false;
      } else {
        if (!isCipherVisibleInNormalVault(cipher)) return false;
        if (sidebarFilter.kind === 'duplicates') {
          const signatures = duplicateSignatureInfo?.byId.get(cipher.id) || [];
          if (!signatures.some((signature) => (duplicateSignatureInfo?.counts.get(signature) || 0) >= 2)) {
            return false;
          }
        }
        if (sidebarFilter.kind === 'favorite' && !cipher.favorite) return false;
        if (sidebarFilter.kind === 'folder') {
          if (sidebarFilter.folderId === null) {
            if (cipher.folderId && folderById.has(cipher.folderId)) return false;
          } else if (!scopeIds.has(cipher.folderId || '')) {
            return false;
          }
        }
      }
      if (typeFilter && meta?.typeKey !== typeFilter) return false;
      if (!searchQuery) return true;
      return !!meta?.searchText.includes(searchQuery);
    });

    // Pre-compute group min name for duplicates group ordering
    const groupMinName = new Map<string, string>();
    if (sidebarFilter.kind === 'duplicates' && duplicateSignatureInfo) {
      for (const cipher of next) {
        const gk = (duplicateSignatureInfo.byId.get(cipher.id) || [])
          .filter(s => (duplicateSignatureInfo.counts.get(s) || 0) >= 2)
          .sort()[0] || '';
        if (!gk) continue;
        const name = cipherMetaById.get(cipher.id)?.name || '';
        const cur = groupMinName.get(gk);
        if (!cur || nameCollator.compare(name, cur) < 0) groupMinName.set(gk, name);
      }
    }

    next.sort((a, b) => {
      // Duplicates view: group by color, sort A-Z within each group
      if (sidebarFilter.kind === 'duplicates' && duplicateSignatureInfo) {
        const gk = (id: string) => (duplicateSignatureInfo.byId.get(id) || [])
          .filter(s => (duplicateSignatureInfo.counts.get(s) || 0) >= 2)
          .sort()[0] || '';
        const gA = gk(a.id), gB = gk(b.id);
        if (gA !== gB) return !gA ? 1 : !gB ? -1 : nameCollator.compare(
          groupMinName.get(gA) || '', groupMinName.get(gB) || ''
        ) || (gA < gB ? -1 : 1);
        return nameCollator.compare(
          cipherMetaById.get(a.id)?.name || '',
          cipherMetaById.get(b.id)?.name || ''
        ) || String(a.id || '').localeCompare(String(b.id || ''));
      }

      const metaA = cipherMetaById.get(a.id);
      const metaB = cipherMetaById.get(b.id);
      if (sortMode === 'edited') {
        const diff = (metaB?.sortTime || 0) - (metaA?.sortTime || 0);
        if (diff !== 0) return diff;
      } else if (sortMode === 'created') {
        const diff = (metaB?.creationTime || 0) - (metaA?.creationTime || 0);
        if (diff !== 0) return diff;
      } else {
        const nameDiff = nameCollator.compare(metaA?.name || '', metaB?.name || '');
        if (nameDiff !== 0) return nameDiff;
      }

      return String(a.id || '').localeCompare(String(b.id || ''));
    });

    return next;
  }, [props.ciphers, cipherMetaById, sidebarFilter, typeFilter, scopePath, props.folders, folderById, searchQuery, sortMode, duplicateSignatureInfo, nameCollator]);

  const filteredCipherIds = useMemo(() => {
    const ids = new Set<string>();
    for (const cipher of filteredCiphers) ids.add(cipher.id);
    return ids;
  }, [filteredCiphers]);

  useEffect(() => {
    if (sidebarFilter.kind === 'duplicates' && sortMode !== 'name') {
      setSortMode('name');
    }
  }, [sidebarFilter.kind, sortMode]);

  useEffect(() => {
    if (sidebarFilter.kind === 'duplicates') setSelectedMap({});
  }, [sidebarFilter.kind, duplicateMode]);

  // `?cipher=<id>` opens an item, on load or while the vault is open (e.g. from the command palette).
  useEffect(() => {
    const params = new URLSearchParams(search);
    const editId = String(params.get('edit') || '').trim();
    const focusId = String(params.get('cipher') || '').trim() || editId;
    if (!focusId) return;
    pendingEditRef.current = !!editId;
    pendingFocusCipherIdRef.current = focusId;
    setFocusRequest((value) => value + 1);
  }, [search]);

  useEffect(() => {
    const focusId = pendingFocusCipherIdRef.current;
    if (!focusId) return;
    const cipher = cipherById.get(focusId);
    if (!cipher) {
      if (!props.loading && props.ciphers.length > 0) pendingFocusCipherIdRef.current = null;
      return;
    }

    const nextFilter: SidebarFilter = isCipherVisibleInTrash(cipher)
      ? { kind: 'trash' }
      : isCipherVisibleInArchive(cipher)
        ? { kind: 'archive' }
        : { kind: 'all' };
    if (sidebarFilter.kind !== nextFilter.kind) setSidebarFilter(nextFilter);
    setTypeFilter('');
    setSearchInput('');
    setSearchQuery('');
    setIsEditing(false);
    setIsCreating(false);
    setDraft(null);
  }, [cipherById, props.ciphers.length, props.loading, focusRequest]);

  useEffect(() => {
    if (isCreating) return;

    const focusId = pendingFocusCipherIdRef.current;
    if (focusId) {
      if (!filteredCipherIds.has(focusId)) return;
      setSelectedCipherId(focusId);
      setEnvironmentsView(false);
      setRepromptApprovedCipherId(null);
      setShowPassword(false);
      setHiddenFieldVisibleMap({});
      setMobilePanel('detail');
      pendingFocusCipherIdRef.current = null;
      const focused = cipherById.get(focusId);
      // Locked items open locked; editing them starts from the unlocked view.
      if (pendingEditRef.current && focused && !focused.deletedDate && Number(focused.reprompt || 0) !== 1) startEditCipher(focused);
      pendingEditRef.current = false;
      if (typeof window !== 'undefined' && typeof window.history?.replaceState === 'function') {
        const url = new URL(window.location.href);
        if (url.searchParams.has('cipher') || url.searchParams.has('edit')) {
          url.searchParams.delete('cipher');
          url.searchParams.delete('edit');
          const next = `${url.pathname}${url.search}${url.hash}`;
          window.history.replaceState(null, '', next || '/vault');
        }
      }
      return;
    }

    if (selectedCipherId && !filteredCipherIds.has(selectedCipherId)) setSelectedCipherId('');
  }, [filteredCiphers, filteredCipherIds, selectedCipherId, isCreating, focusRequest]);

  const selectedCipher = useMemo(() => cipherById.get(selectedCipherId) || null, [cipherById, selectedCipherId]);
  const environments = useMemo(
    () => (selectedCipher ? environmentSiblings(selectedCipher, props.ciphers, props.folders) : []),
    [selectedCipher, props.ciphers, props.folders]
  );
  const selectedAttachments = useMemo(
    () => (Array.isArray(selectedCipher?.attachments) ? selectedCipher.attachments : []),
    [selectedCipher]
  );
  const editExistingAttachments = useMemo(
    () =>
      selectedAttachments.filter((attachment) => {
        const id = String(attachment?.id || '').trim();
        return !!id;
      }),
    [selectedAttachments]
  );
  const removedAttachmentCount = useMemo(() => Object.values(removedAttachmentIds).filter(Boolean).length, [removedAttachmentIds]);

  useEffect(() => {
    const raw = selectedCipher?.login?.decTotp || '';
    if (!raw) {
      setTotpLive(null);
      return;
    }
    let stopped = false;
    let timer = 0;
    const tick = async () => {
      try {
        const now = await calcTotpNow(raw);
        if (!stopped) setTotpLive(now);
      } catch {
        if (!stopped) setTotpLive(null);
      }
    };
    void tick();
    timer = window.setInterval(() => void tick(), 1000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [selectedCipher?.id, selectedCipher?.login?.decTotp]);

  const selectedCount = useMemo(
    () => Object.values(selectedMap).reduce((sum, v) => sum + (v ? 1 : 0), 0),
    [selectedMap]
  );

const folderName = useCallback((id: string | null | undefined): string => {
  if (!id) return t('txt_no_folder');
  const folder = folderById.get(id);
  return folder?.decName || folder?.name || id;
}, [folderById]);

  const listSubtitle = useCallback((cipher: Cipher): string => {
    if (Number(cipher.type || 1) === 1) {
      return cipher.login?.decUsername || cipherMetaById.get(cipher.id)?.firstUri || '';
    }
    if (Number(cipher.type || 1) === 3) {
      return cardListSubtitle(cipher);
    }
    if (Number(cipher.type || 1) === 6) return bankAccountListSubtitle(cipher);
    if (Number(cipher.type || 1) === 7) return driversLicenseListSubtitle(cipher);
    if (Number(cipher.type || 1) === 8) return passportListSubtitle(cipher);
    return cipherTypeLabel(Number(cipher.type || 1));
  }, [cipherMetaById]);

  const startCreate = useCallback((type: number, folderId?: string | null): void => {
    const nextDraft = { ...createEmptyDraft(type), ...(folderId ? { folderId } : {}) };
    draftBaselineRef.current = JSON.stringify(nextDraft);
    setDraft(nextDraft);
    setIsCreating(true);
    setIsEditing(true);
    setSelectedCipherId('');
    setEnvironmentsView(false);
    setShowPassword(false);
    setHiddenFieldVisibleMap({});
    setLocalError('');
    setAttachmentQueue([]);
    setRemovedAttachmentIds({});
    setMobilePanel('edit');
    if (type === 5) void seedSshDefaults();
  }, []);

  const startEditCipher = useCallback((cipher: Cipher): void => {
    const nextDraft = draftFromCipher(cipher);
    draftBaselineRef.current = JSON.stringify(nextDraft);
    setSelectedCipherId(cipher.id);
    setDraft(nextDraft);
    setIsCreating(false);
    setIsEditing(true);
    setShowPassword(false);
    setHiddenFieldVisibleMap({});
    setLocalError('');
    setAttachmentQueue([]);
    setRemovedAttachmentIds({});
    setMobilePanel('edit');
  }, []);
  const startEdit = useCallback((): void => {
    if (selectedCipher) startEditCipher(selectedCipher);
  }, [selectedCipher, startEditCipher]);

  const cancelEdit = useCallback((): void => {
    const returnToDetail = !isCreating && !!selectedCipher;
    setDraft(null);
    setIsEditing(false);
    setIsCreating(false);
    setShowPassword(false);
    setHiddenFieldVisibleMap({});
    setLocalError('');
    setAttachmentQueue([]);
    setRemovedAttachmentIds({});
    setPendingDeletePasskeyIndex(null);
    setMobilePanel(returnToDetail ? 'detail' : 'list');
  }, [isCreating, selectedCipher]);

  const updateDraft = useCallback((patch: Partial<VaultDraft>): void => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  function confirmDeleteLoginPasskey(): void {
    if (pendingDeletePasskeyIndex == null) return;
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        loginFido2Credentials: prev.loginFido2Credentials.filter((_, index) => index !== pendingDeletePasskeyIndex),
      };
    });
    setPendingDeletePasskeyIndex(null);
  }

  async function seedSshDefaults(force = false): Promise<void> {
    const ticket = ++sshSeedTicketRef.current;
    try {
      const generated = await generateDefaultSshKeyMaterial();
      if (ticket !== sshSeedTicketRef.current) return;
      setDraft((prev) => {
        if (!prev || prev.type !== 5) return prev;
        if (!force && (prev.sshPrivateKey.trim() || prev.sshPublicKey.trim())) return prev;
        return {
          ...prev,
          sshPrivateKey: generated.privateKey,
          sshPublicKey: generated.publicKey,
          sshFingerprint: generated.fingerprint,
        };
      });
    } catch {
      // Browser may not support Ed25519 generation; user can still paste keys manually.
    }
  }

  async function recalculateSshFingerprint(publicKey: string): Promise<void> {
    const ticket = ++sshFingerprintTicketRef.current;
    const fingerprint = await computeSshFingerprint(publicKey);
    if (ticket !== sshFingerprintTicketRef.current) return;
    setDraft((prev) => {
      if (!prev || prev.type !== 5) return prev;
      if (prev.sshPublicKey !== publicKey) return prev;
      if (prev.sshFingerprint === fingerprint) return prev;
      return { ...prev, sshFingerprint: fingerprint };
    });
  }

  function updateSshPublicKey(nextValue: string): void {
    setDraft((prev) => {
      if (!prev || prev.type !== 5) return prev;
      return { ...prev, sshPublicKey: nextValue };
    });
    void recalculateSshFingerprint(nextValue);
  }

  function updateDraftCustomFields(nextFields: VaultDraftField[]): void {
    setDraft((prev) => (prev ? { ...prev, customFields: nextFields } : prev));
  }

  function patchDraftCustomField(index: number, patch: Partial<VaultDraftField>): void {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = [...prev.customFields];
      next[index] = { ...next[index], ...patch };
      return { ...prev, customFields: next };
    });
  }

  function updateDraftLoginUri(index: number, value: string): void {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = [...prev.loginUris];
      next[index] = { ...(next[index] || { uri: '', match: null }), uri: value };
      return { ...prev, loginUris: next };
    });
  }

  function updateDraftLoginUriMatch(index: number, value: number | null): void {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = [...prev.loginUris];
      next[index] = { ...(next[index] || { uri: '', match: null }), match: value };
      return { ...prev, loginUris: next };
    });
  }

  function reorderDraftLoginUri(fromIndex: number, toIndex: number): void {
    setDraft((prev) => {
      if (!prev) return prev;
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= prev.loginUris.length || toIndex >= prev.loginUris.length || fromIndex === toIndex) {
        return prev;
      }
      const next = [...prev.loginUris];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return prev;
      next.splice(toIndex, 0, moved);
      return { ...prev, loginUris: next };
    });
  }

  function queueAttachmentFiles(list: FileList | null): void {
    if (!list || !list.length) return;
    const next = Array.from(list).filter((file) => file && file.size >= 0);
    if (!next.length) return;
    setAttachmentQueue((prev) => [...prev, ...next]);
  }

  function removeQueuedAttachment(index: number): void {
    setAttachmentQueue((prev) => prev.filter((_, i) => i !== index));
  }

  function toggleExistingAttachmentRemoval(attachmentId: string): void {
    const id = String(attachmentId || '').trim();
    if (!id) return;
    setRemovedAttachmentIds((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = true;
      return next;
    });
  }

  async function saveDraft(): Promise<void> {
    if (!draft) return;
    let nextDraft = draft;
    if (nextDraft.type === 5) {
      const computedFingerprint = await computeSshFingerprint(nextDraft.sshPublicKey);
      if (computedFingerprint !== nextDraft.sshFingerprint) {
        nextDraft = { ...nextDraft, sshFingerprint: computedFingerprint };
        setDraft(nextDraft);
      }
    }
    // Rows added but never filled in are dropped; a value without a label is not.
    nextDraft = { ...nextDraft, customFields: nextDraft.customFields.filter((field) => field.type === 3 || field.label.trim() || (field.type !== 2 && field.value)) };
    if (nextDraft.customFields.some((field) => field.type !== 3 && !field.label.trim())) {
      setLocalError(t('txt_field_label_is_required'));
      return;
    }
    if (!nextDraft.name.trim()) {
      setLocalError(t('txt_item_name_is_required'));
      return;
    }
    // Sync may change the current selection while a draft is open. Save only
    // the item that this draft belongs to, and retain it if the item disappeared.
    const editedCipher = isCreating ? null : cipherById.get(nextDraft.id || selectedCipherId);
    if (!isCreating && !editedCipher) {
      setLocalError(t('txt_item_changed_elsewhere'));
      return;
    }
    setBusy(true);
    try {
      if (isCreating) {
        const createdId = await props.onCreate(nextDraft, attachmentQueue);
        if (createdId) setSelectedCipherId(createdId);
      } else if (editedCipher) {
        const removeAttachmentIds = Object.keys(removedAttachmentIds).filter((id) => !!removedAttachmentIds[id]);
        await props.onUpdate(editedCipher, nextDraft, {
          addFiles: attachmentQueue,
          removeAttachmentIds,
        });
      }
      setIsCreating(false);
      setIsEditing(false);
      setDraft(null);
      setLocalError('');
      setAttachmentQueue([]);
      setRemovedAttachmentIds({});
      setMobilePanel('detail');
    } catch {
      // The action layer already shows the user-facing error toast.
    } finally {
      setBusy(false);
    }
  }

  async function deleteSelected(): Promise<void> {
    if (!pendingDelete) return;
    setBusy(true);
    try {
      await props.onDelete(pendingDelete);
      setPendingDelete(null);
      cancelEdit();
      setMobilePanel('list');
    } catch {
      // The action layer already shows the user-facing error toast.
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreSelected(cipher: Cipher): Promise<void> {
    setBusy(true);
    try {
      await props.onRestore([cipher.id]);
      if (selectedCipherId === cipher.id) {
        setMobilePanel('list');
      }
    } catch {
      // The action layer already shows the user-facing error toast.
    } finally {
      setBusy(false);
    }
  }

  async function confirmBulkDelete(): Promise<void> {
    const ids = Object.entries(selectedMap)
      .filter(([, selected]) => selected)
      .map(([id]) => id);
    if (!ids.length) return;
    setBusy(true);
    try {
      if (sidebarFilter.kind === 'trash') {
        await props.onBulkPermanentDelete(ids);
      } else {
        await props.onBulkDelete(ids);
      }
      setSelectedMap({});
      setBulkDeleteOpen(false);
    } catch {
      // The action layer already shows the user-facing error toast.
    } finally {
      setBusy(false);
    }
  }

  async function confirmBulkMove(): Promise<void> {
    const ids = Object.entries(selectedMap)
      .filter(([, selected]) => selected)
      .map(([id]) => id);
    if (!ids.length) return;
    const folderId = moveFolderId === '__none__' ? null : moveFolderId;
    setBusy(true);
    try {
      await props.onBulkMove(ids, folderId);
      setSelectedMap({});
      setMoveOpen(false);
    } catch {
      // The action layer already shows the user-facing error toast.
    } finally {
      setBusy(false);
    }
  }

  async function syncVault(): Promise<void> {
    setBusy(true);
    try {
      await props.onRefresh();
    } catch {
      // The action layer already shows the user-facing error toast.
    } finally {
      setBusy(false);
    }
  }

  async function verifyReprompt(): Promise<void> {
    if (!selectedCipher) return;
    if (!repromptPassword) {
      props.onNotify('error', t('txt_master_password_is_required_2'));
      return;
    }
    setBusy(true);
    try {
      await props.onVerifyMasterPassword(props.emailForReprompt, repromptPassword);
      setRepromptApprovedCipherId(selectedCipher.id);
      setRepromptOpen(false);
      setRepromptPassword('');
    } catch (error) {
      props.onNotify('error', error instanceof Error ? error.message : t('txt_unlock_failed'));
    } finally {
      setBusy(false);
    }
  }

  async function confirmBulkRestore(): Promise<void> {
    const ids = Object.entries(selectedMap)
      .filter(([, selected]) => selected)
      .map(([id]) => id);
    if (!ids.length) return;
    setBusy(true);
    try {
      await props.onBulkRestore(ids);
      setSelectedMap({});
    } catch {
      // The action layer already shows the user-facing error toast.
    } finally {
      setBusy(false);
    }
  }

  async function confirmArchiveSelected(): Promise<void> {
    if (!pendingArchive) return;
    setBusy(true);
    try {
      await props.onArchive(pendingArchive);
      setPendingArchive(null);
      if (selectedCipherId === pendingArchive.id) {
        setMobilePanel('list');
      }
    } catch {
      // The action layer already shows the user-facing error toast.
    } finally {
      setBusy(false);
    }
  }

  async function handleUnarchiveSelected(cipher: Cipher): Promise<void> {
    setBusy(true);
    try {
      await props.onBulkUnarchive([cipher.id]);
      setSelectedMap((prev) => {
        const next = { ...prev };
        delete next[cipher.id];
        return next;
      });
    } catch {
      // The action layer already shows the user-facing error toast.
    } finally {
      setBusy(false);
    }
  }

  async function confirmBulkArchive(): Promise<void> {
    const ids = Object.entries(selectedMap)
      .filter(([, selected]) => selected)
      .map(([id]) => id);
    if (!ids.length) return;
    setBusy(true);
    try {
      await props.onBulkArchive(ids);
      setSelectedMap({});
      setBulkArchiveOpen(false);
    } catch {
      // The action layer already shows the user-facing error toast.
    } finally {
      setBusy(false);
    }
  }

  async function confirmBulkUnarchive(): Promise<void> {
    const ids = Object.entries(selectedMap)
      .filter(([, selected]) => selected)
      .map(([id]) => id);
    if (!ids.length) return;
    setBusy(true);
    try {
      await props.onBulkUnarchive(ids);
      setSelectedMap({});
    } catch {
      // The action layer already shows the user-facing error toast.
    } finally {
      setBusy(false);
    }
  }


  const handleClearSearch = useCallback(() => setSearchInput(''), []);
  const handleSearchCompositionStart = useCallback(() => setSearchComposing(true), []);
  const handleSearchCompositionEnd = useCallback((value: string) => {
    setSearchComposing(false);
    setSearchInput(value);
  }, []);
  const handleSelectSortMode = useCallback((value: VaultSortMode) => setSortMode(value), []);
  const handleSyncVault = useCallback(() => { void syncVault(); }, [props.onRefresh]);
  const handleOpenBulkDelete = useCallback(() => setBulkDeleteOpen(true), []);
  // Adds one custom field to several items, one save each, reading every item fresh so a
  // sync in between is not overwritten.
  async function handleAddFieldToItems(cipherIds: string[], field: { label: string; value: string; type: CustomFieldType }) {
    let added = 0;
    for (const id of cipherIds) {
      const cipher = cipherById.get(id);
      if (!cipher) continue;
      const draft = draftFromCipher(cipher);
      const next = addFieldToDraft(draft, field);
      if (next === draft) continue;
      await props.onUpdate(cipher, next, { silent: true });
      added += 1;
    }
    if (added) props.onNotify('success', t('txt_compare_field_added', { name: field.label, count: added }));
  }
  const handleCompareSelected = useCallback(() => {
    const picked = Object.keys(selectedMap).filter((id) => selectedMap[id]).map((id) => cipherById.get(id)).filter((c): c is Cipher => !!c);
    const nameCount = new Map<string, number>();
    for (const c of picked) nameCount.set(c.decName || '', (nameCount.get(c.decName || '') || 0) + 1);
    setCompare({
      title: t('txt_compare_items'),
      // Same-named items (environments picked by hand) are told apart by folder.
      columns: picked.map((cipher) => ({
        id: cipher.id,
        label: (nameCount.get(cipher.decName || '') || 0) > 1 ? `${cipher.decName || ''} · ${folderName(cipher.folderId) || t('txt_no_folder')}` : cipher.decName || '',
      })),
    });
  }, [selectedMap, cipherById, folderName]);
  const handleSelectUniqueFromDuplicates = useCallback(() => {
    const map: Record<string, boolean> = {};
    const seen = new Set<number>();
    for (const cipher of filteredCiphers) {
      const groupIndex = duplicateGroupIndexById.get(cipher.id);
      if (groupIndex === undefined) continue;
      if (seen.has(groupIndex)) {
        map[cipher.id] = true;
      } else {
        seen.add(groupIndex);
      }
    }
    setSelectedMap(map);
  }, [filteredCiphers, duplicateGroupIndexById]);
  const handleBulkRestore = useCallback(() => { void confirmBulkRestore(); }, [selectedMap, props.onBulkRestore]);
  const handleBulkArchive = useCallback(() => setBulkArchiveOpen(true), []);
  const handleBulkUnarchive = useCallback(() => { void confirmBulkUnarchive(); }, [selectedMap, props.onBulkUnarchive]);
  const handleOpenMove = useCallback(() => {
    setMoveFolderId('__none__');
    setMoveOpen(true);
  }, []);
  // Run `action` now, or after the user agrees to drop unsaved edits.
  const guardUnsaved = useCallback((action: () => void) => {
    if (isEditing && draft && JSON.stringify(draft) !== draftBaselineRef.current) {
      setPendingDiscard(() => action);
      return;
    }
    action();
  }, [isEditing, draft]);
  const handleSelectCipher = useCallback((cipherId: string, asEnvironments = false) => {
    guardUnsaved(() => {
      if (isEditing || isCreating) cancelEdit();
      setSelectedCipherId(cipherId);
      setEnvironmentsView(asEnvironments);
      setRepromptApprovedCipherId(null);
      setShowPassword(false);
      setHiddenFieldVisibleMap({});
      setMobilePanel('detail');
    });
  }, [guardUnsaved, isEditing, isCreating, cancelEdit]);
  const handleEditCipher = useCallback((cipherId: string) => {
    const cipher = cipherById.get(cipherId);
    if (!cipher || cipher.deletedDate) return;
    // Items behind master-password reprompt open locked; editing starts from the unlocked view.
    if (Number(cipher.reprompt || 0) === 1 && repromptApprovedCipherId !== cipher.id) {
      handleSelectCipher(cipherId);
      return;
    }
    guardUnsaved(() => startEditCipher(cipher));
  }, [cipherById, repromptApprovedCipherId, handleSelectCipher, guardUnsaved, startEditCipher]);
  const handleEditEnvironments = useCallback((cipherId: string) => {
    handleSelectCipher(cipherId, true);
    setEnvironmentsEditing(true);
  }, [handleSelectCipher]);
  // One silent save per changed environment, then a single notice.
  const handleSaveEnvironment = useCallback(async (cipherId: string, expected: string[], fields: VaultDraftField[]) => {
    const cipher = cipherById.get(cipherId);
    const current = cipher && draftFromCipher(cipher);
    // Another device changed the fields since the dialog opened: do not overwrite that.
    if (!cipher || !current || cipher.deletedDate || !expected.includes(fieldsKey(current.customFields))) {
      throw new Error(t('txt_item_changed_elsewhere'));
    }
    await props.onUpdate(cipher, { ...current, customFields: fields }, { silent: true });
  }, [cipherById, props.onUpdate]);
  const handleToggleFavorite = useCallback((cipher: Cipher) => {
    props.onUpdate(cipher, { ...draftFromCipher(cipher), favorite: !cipher.favorite }, { silent: true })
      .catch(() => { /* the action layer already shows the error toast */ });
  }, [props.onUpdate]);
  const handleStartCreate = useCallback((type: number, folderId?: string | null) => {
    guardUnsaved(() => startCreate(type, folderId));
  }, [guardUnsaved, startCreate]);

  // `?folder=<id>` and `?show=duplicates` scope the list, `?new=<type>` starts a new item; all are consumed once.
  useEffect(() => {
    const params = new URLSearchParams(search);
    const folderId = params.get('folder');
    const newType = Number(params.get('new') || 0);
    const duplicates = params.get('show') === 'duplicates';
    if (!folderId && !newType && !duplicates) return;
    if (duplicates) {
      setSidebarFilter({ kind: 'duplicates' });
      // Wide enough to show every login the Security page counted.
      setDuplicateMode('login-credentials');
    }
    if (folderId) {
      setSidebarFilter({ kind: 'folder', folderId });
      setSearchInput('');
      setSearchQuery('');
    }
    if (newType) handleStartCreate(newType, folderId);
    params.delete('folder');
    params.delete('new');
    params.delete('show');
    const rest = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
  }, [search]);
  const closeDetailPanel = useCallback(() => {
    if (isEditing) cancelEdit();
    else setMobilePanel('list');
  }, [isEditing, cancelEdit]);
  useEffect(() => {
    if (mobilePanel !== 'detail') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('.dialog-mask')) return;
      setMobilePanel('list');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobilePanel]);
  // A sibling may lie outside the folder being viewed; the sidebar follows it there.
  const openEnvironment = (cipherId: string) => {
    const folderId = cipherById.get(cipherId)?.folderId;
    if (!filteredCipherIds.has(cipherId) && folderId) setSidebarFilter({ kind: 'folder', folderId });
    handleSelectCipher(cipherId);
  };
  const openEnvironmentCompare = () => setCompare({
    title: t('txt_compare_environments_of', { name: selectedCipher?.decName || '' }),
    columns: environments.map((env) => ({ id: env.cipher.id, label: env.label })),
  });

  const editorNode = draft && (
    <VaultEditor
      key={draft.id || 'new'}
      draft={draft}
      isCreating={isCreating}
      busy={busy}
      folders={props.folders}
      selectedCipher={selectedCipher}
      editExistingAttachments={editExistingAttachments}
      removedAttachmentIds={removedAttachmentIds}
      removedAttachmentCount={removedAttachmentCount}
      attachmentQueue={attachmentQueue}
      attachmentInputRef={attachmentInputRef}
      localError={localError}
      onUpdateDraft={updateDraft}
      onSeedSshDefaults={(force) => void seedSshDefaults(force)}
      onUpdateSshPublicKey={updateSshPublicKey}
      onUpdateDraftLoginUri={updateDraftLoginUri}
      onUpdateDraftLoginUriMatch={updateDraftLoginUriMatch}
      onReorderDraftLoginUri={reorderDraftLoginUri}
      onRequestDeleteLoginPasskey={setPendingDeletePasskeyIndex}
      onQueueAttachmentFiles={queueAttachmentFiles}
      onToggleExistingAttachmentRemoval={toggleExistingAttachmentRemoval}
      onRemoveQueuedAttachment={removeQueuedAttachment}
      onDownloadAttachment={(cipher, attachmentId) => void props.onDownloadAttachment(cipher, attachmentId)}
      downloadingAttachmentKey={props.downloadingAttachmentKey}
      attachmentDownloadPercent={props.attachmentDownloadPercent}
      uploadingAttachmentName={props.uploadingAttachmentName}
      attachmentUploadPercent={props.attachmentUploadPercent}
      onPatchDraftCustomField={patchDraftCustomField}
      onUpdateDraftCustomFields={updateDraftCustomFields}
      onSave={() => void saveDraft()}
      onCancel={() => guardUnsaved(cancelEdit)}
      onDeleteSelected={() => selectedCipher && setPendingDelete(selectedCipher)}
    />
  );

  return (
    <>
      <div className={`vault-grid vault-explorer-grid vault-panes ${environmentsView && environments.length > 1 ? 'environments-open' : ''} ${isMobileLayout ? `mobile-panel-${mobilePanel}` : ''}`}>
        <VaultItemList
          busy={busy}
          loading={props.loading}
          error={props.error}
          title={vaultScopeTitle(sidebarFilter, props.folders)}
          folders={props.folders}
          scopePath={scopePath}
          typeFilter={typeFilter}
          onTypeFilterChange={setTypeFilter}
          onSelectFolder={(folderId) => setSidebarFilter({ kind: 'folder', folderId })}
          filteredCiphers={filteredCiphers}
          searchInput={searchInput}
          sortMode={sortMode}
          duplicateMode={duplicateMode}
          duplicateGroupIndexById={duplicateGroupIndexById}
          sidebarFilter={sidebarFilter}
          selectedCipherId={isMobileLayout && mobilePanel === 'list' ? '' : selectedCipherId}
          selectedMap={selectedMap}
          selectedCount={selectedCount}
          isMobileLayout={isMobileLayout}
          searchInputRef={searchInputRef}
          onSearchInput={setSearchInput}
          onClearSearch={handleClearSearch}
          onSearchCompositionStart={handleSearchCompositionStart}
          onSearchCompositionEnd={handleSearchCompositionEnd}
          onSelectSortMode={handleSelectSortMode}
          onDuplicateModeChange={setDuplicateMode}
          onSyncVault={handleSyncVault}
          onSetSelection={setSelectedMap}
          onSelectCipher={handleSelectCipher}
          onEditCipher={handleEditCipher}
          onStartCreate={handleStartCreate}
          onEditEnvironments={handleEditEnvironments}
          onArchiveCipher={setPendingArchive}
          onDeleteCipher={setPendingDelete}
          onOpenMoveSelected={handleOpenMove}
          onOpenBulkArchive={handleBulkArchive}
          onBulkUnarchive={handleBulkUnarchive}
          onBulkRestore={handleBulkRestore}
          onOpenBulkDelete={handleOpenBulkDelete}
          onSelectDuplicates={handleSelectUniqueFromDuplicates}
          onCompareSelected={handleCompareSelected}
          listSubtitle={listSubtitle}
        />

        <section
          className={`detail-col ${isMobileLayout ? `mobile-detail-sheet ${mobilePanel !== 'list' ? 'open' : ''}` : 'detail-pane'}`}
          aria-hidden={isMobileLayout && mobilePanel === 'list'}
        >
          {isMobileLayout && mobilePanel !== 'list' && (
            <div className="mobile-panel-head">
              <button
                type="button"
                className="btn btn-secondary small mobile-panel-back"
                onClick={closeDetailPanel}
              >
                <ChevronLeft size={14} className="btn-icon" />
                {t('txt_back')}
              </button>
            </div>
          )}
          {selectedCipher && environmentsView && environments.length > 1 && (
            <div key={`environments-${selectedCipher.id}`} className="detail-switch-stage">
              <EnvironmentsView
                environments={environments}
                folderName={folderName}
                onBack={() => {
                  setEnvironmentsView(false);
                  setSelectedCipherId('');
                  setMobilePanel('list');
                }}
                onOpenEnvironment={openEnvironment}
                onEdit={() => setEnvironmentsEditing(true)}
                onEditItem={(cipherId) => {
                  setEnvironmentsView(false);
                  handleEditCipher(cipherId);
                }}
                onCompare={openEnvironmentCompare}
                onLoadVersions={props.onLoadVersions}
                onRestoreVersion={props.onRestoreVersion}
              />
            </div>
          )}

          {selectedCipher && !(environmentsView && environments.length > 1) && (
            <div key={`detail-${selectedCipher.id}`} className="detail-switch-stage">
              <VaultDetailView
                selectedCipher={selectedCipher}
                repromptApprovedCipherId={repromptApprovedCipherId}
                showPassword={showPassword}
                totpLive={totpLive}
                passkeyCreatedAt={firstPasskeyCreationTime(selectedCipher)}
                hiddenFieldVisibleMap={hiddenFieldVisibleMap}
                folderName={folderName}
                onOpenFolder={(folderId) => {
                  setSidebarFilter({ kind: 'folder', folderId });
                  setTypeFilter('');
                  setSearchInput('');
                  setSearchQuery('');
                }}
                onOpenReprompt={() => setRepromptOpen(true)}
                onToggleShowPassword={() => setShowPassword((value) => !value)}
                onToggleHiddenField={(index) => setHiddenFieldVisibleMap((prev) => ({ ...prev, [index]: !prev[index] }))}
                onDownloadAttachment={(cipher, attachmentId) => void props.onDownloadAttachment(cipher, attachmentId)}
                downloadingAttachmentKey={props.downloadingAttachmentKey}
                attachmentDownloadPercent={props.attachmentDownloadPercent}
                onStartEdit={startEdit}
                onDelete={setPendingDelete}
                onRestore={(cipher) => void handleRestoreSelected(cipher)}
                onArchive={(cipher) => setPendingArchive(cipher)}
                onUnarchive={(cipher) => void handleUnarchiveSelected(cipher)}
                onLoadVersions={props.onLoadVersions}
                onRestoreVersion={props.onRestoreVersion}
                environments={environments.map((env) => ({ id: env.cipher.id, label: env.label }))}
                onOpenEnvironment={openEnvironment}
                onOpenEnvironments={() => handleSelectCipher(selectedCipher.id, true)}
                onToggleFavorite={handleToggleFavorite}
                onCompareEnvironments={openEnvironmentCompare}
              />
            </div>
          )}

          {!selectedCipher && (
            props.loading
              ? <LoadingState card lines={5} />
              : props.error
                ? (
                  <div className="empty card vault-error-state">
                    <strong>{props.error}</strong>
                    <button type="button" className="btn btn-secondary small" disabled={busy} onClick={handleSyncVault}>
                      {t('txt_retry_sync')}
                    </button>
                  </div>
                )
                : (
                  <div className="detail-empty">
                    <div className="detail-empty-icon" aria-hidden="true"><LayoutList size={22} /></div>
                    <strong>{t('txt_select_an_item')}</strong>
                    <span>{t('txt_vault_items_count', { count: props.ciphers.filter(isCipherVisibleInNormalVault).length, folders: props.folders.length })}</span>
                    <button type="button" className="btn btn-primary small" onClick={() => handleStartCreate(1)}>
                      <Plus size={14} className="btn-icon" /> {t('txt_add_item')}
                    </button>
                    <div className="detail-empty-hints">
                      <span><kbd>/</kbd> {t('txt_search')}</span>
                      <span><kbd>↑</kbd><kbd>↓</kbd> {t('txt_navigate')}</span>
                      <span><kbd>F2</kbd> {t('txt_edit')}</span>
                    </div>
                  </div>
                )
          )}
        </section>
      </div>

      {isEditing && editorNode}

      {environmentsEditing && environmentsView && environments.length > 1 && (
        <EnvironmentsDialog
          name={selectedCipher?.decName || ''}
          environments={environments}
          onSave={handleSaveEnvironment}
          onSaved={() => props.onNotify('success', t('txt_item_updated'))}
          onClose={() => setEnvironmentsEditing(false)}
        />
      )}
      {compare && (
        <CompareDialog
          title={compare.title}
          columns={compare.columns.flatMap((column): CompareColumn[] => {
            const cipher = cipherById.get(column.id);
            return cipher ? [{ cipher, label: column.label }] : [];
          })}
          onAddField={handleAddFieldToItems}
          unlockedCipherId={repromptApprovedCipherId}
          onOpenItem={(cipherId) => { setCompare(null); handleSelectCipher(cipherId); }}
          onClose={() => setCompare(null)}
        />
      )}
      <VaultDialogs
        busy={busy}
        archiveConfirmOpen={!!pendingArchive}
        bulkArchiveOpen={bulkArchiveOpen}
        pendingDeleteOpen={!!pendingDelete}
        bulkDeleteOpen={bulkDeleteOpen}
        sidebarTrashMode={sidebarFilter.kind === 'trash'}
        selectedCount={selectedCount}
        moveOpen={moveOpen}
        moveFolderId={moveFolderId}
        folders={props.folders}
        repromptOpen={repromptOpen}
        repromptPassword={repromptPassword}
        deletePasskeyOpen={pendingDeletePasskeyIndex != null}
        onConfirmArchive={() => void confirmArchiveSelected()}
        onCancelArchive={() => setPendingArchive(null)}
        onConfirmBulkArchive={() => void confirmBulkArchive()}
        onCancelBulkArchive={() => setBulkArchiveOpen(false)}
        onConfirmDelete={() => void deleteSelected()}
        onCancelDelete={() => setPendingDelete(null)}
        onConfirmBulkDelete={() => void confirmBulkDelete()}
        onCancelBulkDelete={() => setBulkDeleteOpen(false)}
        onConfirmMove={() => void confirmBulkMove()}
        onCancelMove={() => setMoveOpen(false)}
        onMoveFolderIdChange={setMoveFolderId}
        onConfirmReprompt={() => void verifyReprompt()}
        onCancelReprompt={() => {
          setRepromptOpen(false);
          setRepromptPassword('');
        }}
        onRepromptPasswordChange={setRepromptPassword}
        onConfirmDeletePasskey={confirmDeleteLoginPasskey}
        onCancelDeletePasskey={() => setPendingDeletePasskeyIndex(null)}
      />
      <ConfirmDialog
        open={!!pendingDiscard}
        title={t('txt_discard_changes')}
        message={t('txt_unsaved_changes_message')}
        confirmText={t('txt_discard')}
        cancelText={t('txt_keep_editing')}
        danger
        onConfirm={() => {
          const action = pendingDiscard;
          setPendingDiscard(null);
          cancelEdit();
          action?.();
        }}
        onCancel={() => setPendingDiscard(null)}
      />
    </>
  );
}

