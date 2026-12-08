import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  FileSpreadsheet,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Link,
  Unlink,
  ArrowDownToLine,
  ArrowUpFromLine,
  Database,
  Sparkles,
  Lock,
  LogOut,
  Check,
  Eye,
  FolderSearch,
  Copy,
  Code2,
  Globe,
} from 'lucide-react';
import { WorkCategory, WorkItem, VesselSpec, ProjectSchedule } from '../types';
import { countWorkItems } from '../utils/workItemCounting';
import {
  googleSignIn,
  googleSignOut,
  initGoogleAuth,
  getGoogleAccessToken,
  hasGoogleAccessToken,
  getCachedGoogleUser,
} from '../services/googleAuthService';
import {
  googleSheetsService,
  LinkedSpreadsheet,
  DriveSpreadsheetItem,
  getSafeGoogleSheetUrl,
  getSafeAppsScriptUrl,
} from '../services/googleSheetsService';
import appsScriptTemplateCode from '../services/appsScriptTemplate.gs?raw';
import { User } from 'firebase/auth';

interface GoogleSheetsSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  vessel: VesselSpec;
  schedule?: ProjectSchedule;
  categories: WorkCategory[];
  workItems: WorkItem[];
  opnameItems?: WorkItem[];
  projectId?: string;
  onApplyImportedItems: (items: WorkItem[], mode: 'replace' | 'append') => void;
  onShowToast?: (msg: string) => void;
}

export const GoogleSheetsSyncModal: React.FC<GoogleSheetsSyncModalProps> = ({
  isOpen,
  onClose,
  vessel,
  schedule,
  categories,
  workItems,
  opnameItems,
  projectId = 'proj-f049',
  onApplyImportedItems,
  onShowToast,
}) => {
  const [googleUser, setGoogleUser] = useState<User | null>(getCachedGoogleUser());
  const [hasActiveToken, setHasActiveToken] = useState<boolean>(hasGoogleAccessToken());
  const [isAuthLoading, setIsAuthLoading] = useState(false);

  const [linkedSheet, setLinkedSheet] = useState<LinkedSpreadsheet | null>(null);
  const [sheetUrlInput, setSheetUrlInput] = useState('');
  const [appsScriptUrlInput, setAppsScriptUrlInput] = useState('');
  const [isLinkingAppsScript, setIsLinkingAppsScript] = useState(false);
  const [showAppsScriptCode, setShowAppsScriptCode] = useState(false);
  const [copiedAppsScript, setCopiedAppsScript] = useState(false);
  const [availableSheets, setAvailableSheets] = useState<string[]>([]);
  const [isLoadingTabs, setIsLoadingTabs] = useState(false);

  // Google Drive Spreadsheet Picker
  const [driveSpreadsheets, setDriveSpreadsheets] = useState<DriveSpreadsheetItem[]>([]);
  const [isLoadingDriveSheets, setIsLoadingDriveSheets] = useState(false);
  const [showDrivePicker, setShowDrivePicker] = useState(false);

  // Live Sheet Preview
  const [showPreview, setShowPreview] = useState(false);
  const [previewRows, setPreviewRows] = useState<string[][]>([]);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);

  const [isCreatingSheet, setIsCreatingSheet] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Pull Preview & Confirmation State
  const [pulledResult, setPulledResult] = useState<{
    items: WorkItem[];
    sheetTitle: string;
    totalWeightKg: number;
    totalCost: number;
    areaCount: number;
  } | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState<'pull' | 'push' | null>(null);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');

  const refreshMetadataForLinked = useCallback(
    async (linked: LinkedSpreadsheet) => {
      if (linked.appsScriptUrl) {
        setIsLoadingTabs(true);
        try {
          const data = await googleSheetsService.fetchFromAppsScriptWebApp(
            linked.appsScriptUrl,
            linked.sheetName
          );
          const tabNames = data.availableSheets.length > 0 ? data.availableSheets : [data.sheetTitle];
          setAvailableSheets(tabNames);
          const activeTabName =
            linked.sheetName && tabNames.includes(linked.sheetName)
              ? linked.sheetName
              : tabNames[0] || data.sheetTitle;
          const updated: LinkedSpreadsheet = {
            ...linked,
            spreadsheetId: data.spreadsheetId || linked.spreadsheetId,
            spreadsheetUrl: data.spreadsheetUrl || linked.spreadsheetUrl,
            title: data.documentTitle || linked.title,
            sheetName: activeTabName,
            availableSheets: tabNames,
          };
          googleSheetsService.saveLinkedSpreadsheet(projectId, updated);
          setLinkedSheet(updated);
        } catch {
          // Non-fatal; keep existing linked metadata
        } finally {
          setIsLoadingTabs(false);
        }
        return;
      }

      if (!hasGoogleAccessToken()) return;
      setIsLoadingTabs(true);
      try {
        const meta = await googleSheetsService.fetchSpreadsheetMetadata(linked.spreadsheetId);
        const tabNames = meta.sheets.map((s) => s.title);
        setAvailableSheets(tabNames);
        const activeTabName =
          linked.sheetName && tabNames.includes(linked.sheetName)
            ? linked.sheetName
            : tabNames[0] || linked.sheetName;
        const updated: LinkedSpreadsheet = {
          ...linked,
          title: meta.documentTitle || linked.title,
          sheetName: activeTabName,
          availableSheets: tabNames,
          spreadsheetUrl: meta.spreadsheetUrl,
        };
        googleSheetsService.saveLinkedSpreadsheet(projectId, updated);
        setLinkedSheet(updated);
      } catch {
        // Non-fatal; keep existing linked metadata
      } finally {
        setIsLoadingTabs(false);
      }
    },
    [projectId]
  );

  useEffect(() => {
    if (isOpen) {
      const saved = googleSheetsService.getLinkedSpreadsheet(projectId);
      setLinkedSheet(saved);
      setAvailableSheets(saved?.availableSheets || (saved?.sheetName ? [saved.sheetName] : []));
      if (saved) {
        setSheetUrlInput(saved.spreadsheetUrl);
        setAppsScriptUrlInput(saved.appsScriptUrl || '');
        refreshMetadataForLinked(saved);
      } else {
        setAppsScriptUrlInput('');
      }
      setGoogleUser(getCachedGoogleUser());
      setHasActiveToken(hasGoogleAccessToken());
      setSyncStatusMsg(null);
      setErrorMessage(null);
      setPulledResult(null);
      setShowPreview(false);
      setPreviewRows([]);
    }
  }, [isOpen, projectId, refreshMetadataForLinked]);

  useEffect(() => {
    const unsub = initGoogleAuth((user, token) => {
      setGoogleUser(user);
      setHasActiveToken(Boolean(token));
    });
    return () => unsub();
  }, []);

  if (!isOpen) return null;

  const ensureAuthorized = async (): Promise<boolean> => {
    const token = await getGoogleAccessToken();
    if (token) {
      setHasActiveToken(true);
      return true;
    }
    return await handleGoogleLogin();
  };

  const handleGoogleLogin = async (): Promise<boolean> => {
    setIsAuthLoading(true);
    setErrorMessage(null);
    try {
      const res = await googleSignIn();
      if (res) {
        setGoogleUser(res.user);
        setHasActiveToken(true);
        onShowToast?.('Berhasil terhubung ke Google Sheets & Google Drive!');
        if (linkedSheet) {
          refreshMetadataForLinked(linkedSheet);
        }
        return true;
      }
      return false;
    } catch (e: any) {
      if (e?.code === 'auth/popup-blocked') {
        setErrorMessage('Jendela login Google diblokir browser. Izinkan pop-up untuk situs ini lalu coba lagi.');
      } else {
        setErrorMessage(e?.message || 'Gagal menghubungkan akun Google.');
      }
      return false;
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleGoogleLogout = async () => {
    try {
      await googleSignOut();
      setGoogleUser(null);
      setHasActiveToken(false);
      setDriveSpreadsheets([]);
      setShowDrivePicker(false);
      onShowToast?.('Sesi Google telah ditutup.');
    } catch (e: any) {
      console.error('Logout error', e);
    }
  };

  const handleLoadDriveSpreadsheets = async () => {
    setErrorMessage(null);
    const ok = await ensureAuthorized();
    if (!ok) return;

    setShowDrivePicker(true);
    setIsLoadingDriveSheets(true);
    try {
      const list = await googleSheetsService.listUserSpreadsheets(20);
      setDriveSpreadsheets(list);
    } catch (e: any) {
      setErrorMessage(e?.message || 'Gagal memuat daftar Google Sheets dari Drive.');
    } finally {
      setIsLoadingDriveSheets(false);
    }
  };

  const handleCreateNewSpreadsheet = async () => {
    setErrorMessage(null);
    setSyncStatusMsg(null);

    const ok = await ensureAuthorized();
    if (!ok) return;

    setIsCreatingSheet(true);
    try {
      const newLinked = await googleSheetsService.createRepairListSpreadsheet(
        vessel,
        categories,
        workItems,
        schedule,
        opnameItems
      );
      googleSheetsService.saveLinkedSpreadsheet(projectId, newLinked);
      setLinkedSheet(newLinked);
      setAvailableSheets(newLinked.availableSheets || [newLinked.sheetName]);
      setSheetUrlInput(newLinked.spreadsheetUrl);
      setSyncStatusMsg(
        'Google Spreadsheet baru berhasil dibuat lengkap dengan formula tonase, RAB, dan ringkasan kapal!'
      );
      onShowToast?.('Google Spreadsheet siap diedit langsung secara online!');
    } catch (e: any) {
      console.error('Create Sheet Failed', e);
      setErrorMessage(e?.message || 'Gagal membuat Google Spreadsheet.');
    } finally {
      setIsCreatingSheet(false);
    }
  };

  const linkSpreadsheetById = async (spreadsheetId: string, preferredUrl?: string) => {
    setErrorMessage(null);
    setSyncStatusMsg(null);
    try {
      const { documentTitle, sheetTitle, availableSheets: tabs } =
        await googleSheetsService.fetchSpreadsheetRawData(spreadsheetId);
      const sheetList = tabs.length > 0 ? tabs : [sheetTitle];
      const linked: LinkedSpreadsheet = {
        spreadsheetId,
        spreadsheetUrl: getSafeGoogleSheetUrl(spreadsheetId, preferredUrl),
        title: documentTitle || sheetTitle || `Spreadsheet (${spreadsheetId.slice(0, 8)})`,
        sheetName: sheetTitle,
        availableSheets: sheetList,
        lastSyncedAt: new Date().toISOString(),
      };
      googleSheetsService.saveLinkedSpreadsheet(projectId, linked);
      setLinkedSheet(linked);
      setAvailableSheets(sheetList);
      setSheetUrlInput(linked.spreadsheetUrl);
      setShowDrivePicker(false);
      setSyncStatusMsg(`Spreadsheet "${linked.title}" berhasil ditautkan.`);
      onShowToast?.('Spreadsheet berhasil ditautkan!');
    } catch (e: any) {
      console.error('Link sheet failed', e);
      setErrorMessage(e?.message || 'Gagal mengakses Google Spreadsheet yang dipilih.');
    }
  };

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(appsScriptTemplateCode);
      setCopiedAppsScript(true);
      onShowToast?.('Kode Apps Script (Code.gs) berhasil disalin!');
      setTimeout(() => setCopiedAppsScript(false), 2500);
    } catch {
      setErrorMessage('Gagal menyalin otomatis. Silakan blok dan salin kode secara manual.');
    }
  };

  const handleLinkAppsScriptWebApp = async () => {
    setErrorMessage(null);
    setSyncStatusMsg(null);
    const safeUrl = getSafeAppsScriptUrl(appsScriptUrlInput);
    if (!safeUrl) {
      setErrorMessage(
        'URL Web App Apps Script tidak valid. Pastikan berawalan https://script.google.com/macros/s/... dan berakhiran /exec'
      );
      return;
    }

    setIsLinkingAppsScript(true);
    try {
      const data = await googleSheetsService.fetchFromAppsScriptWebApp(safeUrl);
      const sheetList =
        data.availableSheets.length > 0 ? data.availableSheets : [data.sheetTitle];
      const linked: LinkedSpreadsheet = {
        spreadsheetId: data.spreadsheetId,
        spreadsheetUrl: data.spreadsheetUrl,
        appsScriptUrl: safeUrl,
        title: data.documentTitle,
        sheetName: data.sheetTitle,
        availableSheets: sheetList,
        lastSyncedAt: new Date().toISOString(),
      };
      googleSheetsService.saveLinkedSpreadsheet(projectId, linked);
      setLinkedSheet(linked);
      setAvailableSheets(sheetList);
      setSheetUrlInput(linked.spreadsheetUrl);
      setAppsScriptUrlInput(safeUrl);
      setSyncStatusMsg(
        `Terhubung langsung ke "${linked.title}" via Google Apps Script Web App (tanpa pop-up login).`
      );
      onShowToast?.('Apps Script Web App berhasil terhubung!');
    } catch (e: any) {
      setErrorMessage(e?.message || 'Gagal terhubung ke URL Web App Apps Script.');
    } finally {
      setIsLinkingAppsScript(false);
    }
  };

  const handleLinkExistingSheet = async () => {
    setErrorMessage(null);
    const parsedId = googleSheetsService.parseSpreadsheetId(sheetUrlInput);
    if (!parsedId) {
      setErrorMessage('URL atau ID Google Spreadsheet tidak valid.');
      return;
    }
    await linkSpreadsheetById(parsedId, sheetUrlInput.includes('http') ? sheetUrlInput : undefined);
  };

  const handleChangeSelectedTab = (newTab: string) => {
    if (!linkedSheet) return;
    const updated: LinkedSpreadsheet = { ...linkedSheet, sheetName: newTab };
    googleSheetsService.saveLinkedSpreadsheet(projectId, updated);
    setLinkedSheet(updated);
    setPreviewRows([]);
    setSyncStatusMsg(`Tab aktif diubah ke "${newTab}".`);
  };

  const handleLoadLivePreview = async () => {
    if (!linkedSheet) return;
    setIsLoadingPreview(true);
    setErrorMessage(null);
    try {
      const { rows, availableSheets: tabs, documentTitle } = linkedSheet.appsScriptUrl
        ? await googleSheetsService.fetchFromAppsScriptWebApp(
            linkedSheet.appsScriptUrl,
            linkedSheet.sheetName
          )
        : await googleSheetsService.fetchSpreadsheetRawData(
            linkedSheet.spreadsheetId,
            linkedSheet.sheetName
          );
      setPreviewRows(rows.slice(0, 25));
      if (tabs.length > 0) {
        setAvailableSheets(tabs);
      }
      if (documentTitle && documentTitle !== linkedSheet.title) {
        const updated = { ...linkedSheet, title: documentTitle, availableSheets: tabs };
        googleSheetsService.saveLinkedSpreadsheet(projectId, updated);
        setLinkedSheet(updated);
      }
      setShowPreview(true);
    } catch (e: any) {
      setErrorMessage(e?.message || 'Gagal memuat pratinjau Google Sheets.');
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleUnlink = () => {
    googleSheetsService.unlinkSpreadsheet(projectId);
    setLinkedSheet(null);
    setSheetUrlInput('');
    setAppsScriptUrlInput('');
    setAvailableSheets([]);
    setPulledResult(null);
    setPreviewRows([]);
    setShowPreview(false);
    setSyncStatusMsg('Tautan Google Spreadsheet telah dilepas.');
  };

  const handleStartPull = async () => {
    if (!linkedSheet) return;
    setIsPulling(true);
    setErrorMessage(null);
    try {
      const { parseResult, sheetTitle, documentTitle, availableSheets: tabs } =
        linkedSheet.appsScriptUrl
          ? await googleSheetsService.pullAndParseViaAppsScript(
              linkedSheet.appsScriptUrl,
              categories,
              linkedSheet.sheetName
            )
          : await googleSheetsService.pullAndParseWorkItems(
              linkedSheet.spreadsheetId,
              projectId,
              categories,
              linkedSheet.sheetName
            );

      if (!parseResult.success) {
        throw new Error(parseResult.errors.join('\n'));
      }

      if (tabs.length > 0) {
        setAvailableSheets(tabs);
      }
      if (documentTitle && linkedSheet.title !== documentTitle) {
        const updated = { ...linkedSheet, title: documentTitle, availableSheets: tabs };
        googleSheetsService.saveLinkedSpreadsheet(projectId, updated);
        setLinkedSheet(updated);
      }

      setPulledResult({
        items: parseResult.importedItems,
        sheetTitle,
        totalWeightKg: parseResult.summary.totalWeightKg,
        totalCost: parseResult.summary.totalCost,
        areaCount: parseResult.summary.areaHeadersCount,
      });

      setShowConfirmModal('pull');
    } catch (e: any) {
      console.error('Pull failed', e);
      setErrorMessage(e?.message || 'Gagal menarik data dari Google Sheets.');
    } finally {
      setIsPulling(false);
    }
  };

  const handleConfirmPull = () => {
    if (!pulledResult || !linkedSheet) return;
    const projectScopedItems = pulledResult.items.map((item) => ({
      ...item,
      projectId,
    }));
    onApplyImportedItems(projectScopedItems, importMode);

    const updated: LinkedSpreadsheet = {
      ...linkedSheet,
      lastSyncedAt: new Date().toISOString(),
      totalRows: pulledResult.items.length,
    };
    googleSheetsService.saveLinkedSpreadsheet(projectId, updated);
    setLinkedSheet(updated);

    setShowConfirmModal(null);
    setPulledResult(null);
    setSyncStatusMsg(
      `Sukses! ${countWorkItems(pulledResult.items)} item pekerjaan (${pulledResult.items.length} baris) berhasil disinkronkan dari Google Sheets.`
    );
    onShowToast?.('Data Repair List berhasil diperbarui dari Google Sheets!');
  };

  const handleStartPush = async () => {
    if (!linkedSheet) return;
    setErrorMessage(null);
    if (!linkedSheet.appsScriptUrl) {
      const ok = await ensureAuthorized();
      if (!ok) return;
    }
    setShowConfirmModal('push');
  };

  const handleConfirmPush = async () => {
    if (!linkedSheet) return;
    setShowConfirmModal(null);
    setIsPushing(true);
    setErrorMessage(null);
    try {
      const res = linkedSheet.appsScriptUrl
        ? await googleSheetsService.pushToAppsScriptWebApp(
            linkedSheet.appsScriptUrl,
            linkedSheet.sheetName,
            categories,
            workItems,
            vessel
          )
        : await googleSheetsService.pushWorkItemsToSpreadsheet(
            linkedSheet.spreadsheetId,
            linkedSheet.sheetName,
            categories,
            workItems,
            vessel
          );

      const updated: LinkedSpreadsheet = {
        ...linkedSheet,
        sheetName: res.targetSheetName,
        lastSyncedAt: new Date().toISOString(),
        totalRows: workItems.length,
      };
      googleSheetsService.saveLinkedSpreadsheet(projectId, updated);
      setLinkedSheet(updated);

      setSyncStatusMsg(
        `Berhasil mengirim ${countWorkItems(workItems)} item pekerjaan (${workItems.length} baris) ke tab "${res.targetSheetName}" di Google Sheets!`
      );
      onShowToast?.('Data aplikasi berhasil dikirim ke Google Sheets!');
    } catch (e: any) {
      console.error('Push failed', e);
      setErrorMessage(e?.message || 'Gagal mengirim data ke Google Sheets.');
    } finally {
      setIsPushing(false);
    }
  };

  const safeSheetHref = linkedSheet
    ? getSafeGoogleSheetUrl(linkedSheet.spreadsheetId, linkedSheet.spreadsheetUrl)
    : '#';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden border border-slate-200 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-[#03442C] text-white flex items-center justify-between border-b-2 border-emerald-950">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-800/80 border border-emerald-600/60 text-amber-300">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white leading-tight flex items-center gap-2">
                <span>Google Sheets Live Sync</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-950 border border-emerald-700 font-mono text-emerald-200">
                  Two-Way Edit
                </span>
              </h2>
              <p className="text-xs text-emerald-100/90 mt-0.5">
                Edit repair list &amp; RAB langsung di Google Spreadsheet lalu sinkronkan dua arah ke aplikasi &amp; cloud.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800/80 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5">
          {/* 1. Google Account Connection Card */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/80 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                1. Koneksi Akun Google Cloud / Workspace
              </span>
              {linkedSheet?.appsScriptUrl ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[11px] font-semibold">
                  <Globe className="w-3 h-3 text-emerald-600" />
                  Aktif via Apps Script Web App
                </span>
              ) : googleUser && hasActiveToken ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[11px] font-semibold">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  Terhubung &amp; Siap Edit
                </span>
              ) : googleUser ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[11px] font-semibold">
                  Perlu Otorisasi Ulang Sesi
                </span>
              ) : (
                <span className="text-[11px] text-slate-500">Opsional jika pakai Apps Script</span>
              )}
            </div>

            {googleUser && hasActiveToken ? (
              <div className="flex items-center justify-between gap-3 bg-white p-3 rounded-lg border border-slate-200">
                <div className="flex items-center gap-3 min-w-0">
                  {googleUser.photoURL ? (
                    <img
                      src={googleUser.photoURL}
                      alt={googleUser.displayName || 'Google User'}
                      className="w-9 h-9 rounded-full border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-emerald-700 text-white font-bold flex items-center justify-center text-xs shrink-0">
                      {googleUser.email?.substring(0, 2).toUpperCase() || 'G'}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">
                      {googleUser.displayName || 'Pengguna Google'}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono truncate">{googleUser.email}</div>
                  </div>
                </div>
                <button
                  onClick={handleGoogleLogout}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5 text-slate-400" />
                  <span>Keluar</span>
                </button>
              </div>
            ) : (
              <div className="bg-white p-3.5 rounded-lg border border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
                <p className="text-xs text-slate-600 text-center sm:text-left">
                  {googleUser
                    ? `Sesi browser untuk ${googleUser.email} perlu izin akses baru agar dapat membuat Google Sheets.`
                    : 'Masuk dengan Google OAuth untuk membuat spreadsheet baru, atau langsung gunakan Apps Script Web App di bagian bawah tanpa pop-up login.'}
                </p>
                <button
                  onClick={handleGoogleLogin}
                  disabled={isAuthLoading}
                  className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl shadow-xs font-semibold text-xs inline-flex items-center gap-2 transition-all cursor-pointer shrink-0"
                >
                  <svg className="w-4 h-4" viewBox="0 0 48 48">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                  <span>
                    {isAuthLoading
                      ? 'Menghubungkan...'
                      : googleUser
                      ? 'Hubungkan Ulang Google'
                      : 'Sign in with Google'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* 2. Linked Google Spreadsheet Section */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                2. Google Spreadsheet Proyek
              </span>
              {linkedSheet && (
                <button
                  onClick={handleUnlink}
                  className="text-slate-400 hover:text-rose-600 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Unlink className="w-3 h-3" />
                  <span>Putuskan Tautan</span>
                </button>
              )}
            </div>

            {linkedSheet ? (
              <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-xs sm:text-sm font-bold text-emerald-950 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                      <span className="truncate">{linkedSheet.title}</span>
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-emerald-800">
                      <span className="font-mono">Tab Sheet:</span>
                      {availableSheets.length > 1 ? (
                        <select
                          value={linkedSheet.sheetName}
                          onChange={(e) => handleChangeSelectedTab(e.target.value)}
                          disabled={isLoadingTabs}
                          className="px-2 py-0.5 rounded-md bg-white border border-emerald-300 text-emerald-950 font-semibold text-[11px] focus:outline-hidden focus:ring-1 focus:ring-emerald-600"
                        >
                          {availableSheets.map((tab) => (
                            <option key={tab} value={tab}>
                              {tab}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <strong className="text-emerald-950 font-mono">{linkedSheet.sheetName}</strong>
                      )}
                      {linkedSheet.appsScriptUrl && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 border border-emerald-300 text-emerald-900 font-semibold text-[10px]">
                          Apps Script Web App
                        </span>
                      )}
                    </div>
                    {linkedSheet.lastSyncedAt && (
                      <p className="text-[10px] text-slate-500">
                        Terakhir sinkron: {new Date(linkedSheet.lastSyncedAt).toLocaleString('id-ID')}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleLoadLivePreview}
                      disabled={isLoadingPreview}
                      className="px-2.5 py-1.5 bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Eye className={`w-3.5 h-3.5 ${isLoadingPreview ? 'animate-spin' : ''}`} />
                      <span>{isLoadingPreview ? 'Memuat...' : 'Pratinjau'}</span>
                    </button>

                    <a
                      href={safeSheetHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold shadow-xs inline-flex items-center gap-1.5 transition-colors"
                    >
                      <span>Edit di Google Sheets</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                {/* Live Preview Table */}
                {showPreview && previewRows.length > 0 && (
                  <div className="bg-white border border-emerald-200 rounded-lg overflow-hidden">
                    <div className="px-3 py-1.5 bg-emerald-900/5 border-b border-emerald-200 flex items-center justify-between text-[11px] font-semibold text-emerald-950">
                      <span>Pratinjau Langsung dari Tab "{linkedSheet.sheetName}" (maks. 25 baris)</span>
                      <button
                        type="button"
                        onClick={() => setShowPreview(false)}
                        className="text-slate-500 hover:text-slate-800 text-[10px] cursor-pointer"
                      >
                        Tutup Pratinjau
                      </button>
                    </div>
                    <div className="max-h-52 overflow-auto">
                      <table className="w-full text-[10px] border-collapse">
                        <tbody>
                          {previewRows.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className={
                                rIdx === 3
                                  ? 'bg-[#03442C] text-white font-bold'
                                  : rIdx % 2 === 0
                                  ? 'bg-white'
                                  : 'bg-slate-50/70'
                              }
                            >
                              {row.slice(0, 17).map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="px-2 py-1 border border-slate-200/70 whitespace-nowrap max-w-[180px] truncate"
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Two-Way Sync Buttons */}
                <div className="pt-2 border-t border-emerald-200/60 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    onClick={handleStartPull}
                    disabled={isPulling || isPushing}
                    className="p-2.5 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold shadow-2xs inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                  >
                    <ArrowDownToLine className={`w-4 h-4 text-emerald-700 ${isPulling ? 'animate-bounce' : ''}`} />
                    <div className="text-left">
                      <div className="leading-tight">
                        {isPulling ? 'Menarik Data...' : 'Tarik Editan dari Google Sheets (Pull)'}
                      </div>
                      <div className="text-[10px] text-slate-500 font-normal">
                        Perbarui tabel aplikasi dari hasil edit spreadsheet
                      </div>
                    </div>
                  </button>

                  <button
                    onClick={handleStartPush}
                    disabled={isPulling || isPushing}
                    className="p-2.5 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold shadow-2xs inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                  >
                    <ArrowUpFromLine className={`w-4 h-4 text-emerald-700 ${isPushing ? 'animate-bounce' : ''}`} />
                    <div className="text-left">
                      <div className="leading-tight">
                        {isPushing ? 'Mengirim Data...' : 'Kirim Data ke Google Sheets (Push)'}
                      </div>
                      <div className="text-[10px] text-slate-500 font-normal">
                        Simpan perubahan aplikasi ke tab Google Sheets
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Option 0 (Firewall-safe): Connect via Google Apps Script Web App */}
                <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-300/80 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-amber-700" />
                        <span>Hubungkan via Google Apps Script Web App (Tanpa Login Pop-up)</span>
                      </h4>
                      <p className="text-[11px] text-slate-700 mt-0.5">
                        Cocok jika jaringan kantor memblokir pop-up Google/Firebase. Mendukung Pull &amp; Push dua arah langsung ke Spreadsheet Anda.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAppsScriptCode((prev) => !prev)}
                      className="px-2.5 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>{showAppsScriptCode ? 'Sembunyikan Code.gs' : 'Lihat & Salin Code.gs'}</span>
                    </button>
                  </div>

                  {showAppsScriptCode && (
                    <div className="bg-slate-900 text-slate-100 rounded-xl p-3 space-y-2 border border-slate-700">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-amber-300 font-semibold">
                          1. Tempel ke Code.gs &rarr; 2. Deploy Web App (Who has access: Anyone) &rarr; 3. Tempel URL /exec di bawah
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyAppsScript}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          {copiedAppsScript ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedAppsScript ? 'Tersalin!' : 'Salin Kode Code.gs'}</span>
                        </button>
                      </div>
                      <pre className="text-[10px] font-mono text-emerald-200 max-h-40 overflow-auto whitespace-pre-wrap bg-slate-950/70 p-2.5 rounded-lg border border-slate-800">
                        {appsScriptTemplateCode}
                      </pre>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={appsScriptUrlInput}
                      onChange={(e) => setAppsScriptUrlInput(e.target.value)}
                      placeholder="Tempel URL Web App (https://script.google.com/macros/s/.../exec)"
                      className="flex-1 px-3 py-1.5 text-xs bg-white border border-amber-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-amber-500 font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleLinkAppsScriptWebApp}
                      disabled={isLinkingAppsScript}
                      className="px-3.5 py-1.5 bg-[#03442C] hover:bg-[#04593A] text-white rounded-lg text-xs font-bold cursor-pointer shrink-0 inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {isLinkingAppsScript ? (
                        <>
                          <RefreshCw className="w-3 h-3 animate-spin text-amber-300" />
                          <span>Menghubungkan...</span>
                        </>
                      ) : (
                        <>
                          <Link className="w-3 h-3 text-amber-300" />
                          <span>Hubungkan Web App</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Option A: Create New Sheet */}
                <div className="p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="text-xs font-bold text-emerald-950">Buat Google Spreadsheet Baru (via OAuth)</h4>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        Membuat workbook Google Sheets lengkap dengan formula tonase BKI, kalkulasi RAB, tab Ringkasan Kapal, dan Opname untuk {vessel.name}.
                      </p>
                    </div>
                    <button
                      onClick={handleCreateNewSpreadsheet}
                      disabled={isCreatingSheet}
                      className="px-3.5 py-2 bg-[#03442C] hover:bg-[#04593A] text-white rounded-xl text-xs font-bold shadow-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors disabled:opacity-50"
                    >
                      {isCreatingSheet ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-300" />
                          <span>Membuat...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                          <span>Buat Spreadsheet</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Option B: Pick from Google Drive or Paste URL */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-slate-800">
                      Tautkan Google Spreadsheet yang Sudah Ada
                    </h4>
                    <button
                      type="button"
                      onClick={handleLoadDriveSpreadsheets}
                      disabled={isLoadingDriveSheets}
                      className="px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <FolderSearch className="w-3.5 h-3.5" />
                      <span>{isLoadingDriveSheets ? 'Memuat Drive...' : 'Pilih dari Google Drive'}</span>
                    </button>
                  </div>

                  {showDrivePicker && (
                    <div className="bg-white border border-slate-200 rounded-lg max-h-40 overflow-y-auto divide-y divide-slate-100">
                      {isLoadingDriveSheets ? (
                        <div className="p-3 text-center text-xs text-slate-500">Memuat daftar spreadsheet...</div>
                      ) : driveSpreadsheets.length === 0 ? (
                        <div className="p-3 text-center text-xs text-slate-500">
                          Belum ada Google Spreadsheet di Drive Anda.
                        </div>
                      ) : (
                        driveSpreadsheets.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => linkSpreadsheetById(item.id, item.webViewLink)}
                            className="w-full px-3 py-2 text-left hover:bg-emerald-50 flex items-center justify-between gap-2 text-xs cursor-pointer"
                          >
                            <span className="font-medium text-slate-800 truncate">{item.name}</span>
                            <span className="text-[10px] text-emerald-700 font-semibold shrink-0">
                              Pilih &rarr;
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={sheetUrlInput}
                      onChange={(e) => setSheetUrlInput(e.target.value)}
                      placeholder="Tempel URL atau ID Spreadsheet (https://docs.google.com/spreadsheets/d/...)"
                      className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                    />
                    <button
                      onClick={handleLinkExistingSheet}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-semibold cursor-pointer shrink-0 inline-flex items-center gap-1"
                    >
                      <Link className="w-3 h-3" />
                      <span>Tautkan</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Feedback & Error Messages */}
          {syncStatusMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{syncStatusMsg}</span>
            </div>
          )}

          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <div className="text-[11px] text-slate-500 flex items-center gap-1">
            <Database className="w-3.5 h-3.5 text-emerald-600" />
            <span>Terhubung ke SQLite Lokal, Cloud Firestore &amp; Google Sheets API v4</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold transition-colors cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>

      {/* Confirmation Modal for Workspace Mutating Actions */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-full bg-amber-100 text-amber-800 shrink-0">
                <AlertCircle className="w-6 h-6 text-amber-700" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {showConfirmModal === 'pull'
                    ? 'Konfirmasi Terapkan Editan Google Sheets'
                    : 'Konfirmasi Kirim Data ke Google Sheets'}
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  {showConfirmModal === 'pull'
                    ? `Apakah Anda yakin ingin menerapkan ${countWorkItems(pulledResult?.items || [])} item pekerjaan dari tab "${pulledResult?.sheetTitle}" ke database aplikasi?`
                    : `Apakah Anda yakin ingin memperbarui tab "${linkedSheet?.sheetName}" di "${linkedSheet?.title}" dengan ${countWorkItems(workItems)} item pekerjaan dari aplikasi saat ini?`}
                </p>
              </div>
            </div>

            {showConfirmModal === 'pull' && pulledResult && (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2 text-xs">
                <div className="font-bold text-slate-700">Ringkasan Data yang Ditarik:</div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>Total Item: <strong>{countWorkItems(pulledResult.items)}</strong></div>
                  <div>Area Header: <strong>{pulledResult.areaCount}</strong></div>
                  <div>Tonase: <strong>{(pulledResult.totalWeightKg / 1000).toFixed(2)} Ton</strong></div>
                  <div>Nilai RAB: <strong>Rp {pulledResult.totalCost.toLocaleString('id-ID')}</strong></div>
                </div>

                <div className="pt-2 border-t border-slate-200">
                  <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                    Mode Penerapan:
                  </label>
                  <div className="flex gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-slate-800 cursor-pointer">
                      <input
                        type="radio"
                        checked={importMode === 'replace'}
                        onChange={() => setImportMode('replace')}
                        className="text-emerald-600"
                      />
                      <span>Gantikan Semua (Replace)</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-slate-800 cursor-pointer ml-3">
                      <input
                        type="radio"
                        checked={importMode === 'append'}
                        onChange={() => setImportMode('append')}
                        className="text-emerald-600"
                      />
                      <span>Tambahkan (Append)</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setShowConfirmModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                onClick={showConfirmModal === 'pull' ? handleConfirmPull : handleConfirmPush}
                className="px-4 py-2 rounded-xl bg-[#03442C] hover:bg-[#04593A] text-white text-xs font-bold shadow-xs cursor-pointer inline-flex items-center gap-1.5"
              >
                <Check className="w-4 h-4 text-amber-300" />
                <span>{showConfirmModal === 'pull' ? 'Terapkan ke Aplikasi' : 'Kirim ke Spreadsheet'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
