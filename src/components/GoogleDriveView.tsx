import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  HardDrive,
  LogOut,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  DriveFileItem,
  DriveMediaFilter,
  classifyDriveFile,
  deleteDriveFile,
  downloadDriveFileAsFile,
  formatDriveFileSize,
  listDriveFiles,
  renameDriveFile,
  uploadBlobToDrive,
} from '../engine/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleDriveViewProps {
  needsAuth: boolean;
  isSigningIn: boolean;
  user: User | null;
  accessToken: string | null;
  authError: string | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onRequireReauth: () => void;
  onImportToStudio: (file: File, kind: 'image' | 'video' | 'audio') => Promise<void> | void;
  onImportOverlay?: (file: File) => Promise<void> | void;
}

type PendingAction =
  | { type: 'delete'; file: DriveFileItem }
  | { type: 'rename'; file: DriveFileItem; nextName: string };

const FILTER_OPTIONS: Array<{ key: DriveMediaFilter; label: string }> = [
  { key: 'all', label: 'ไฟล์ทั้งหมด' },
  { key: 'image', label: 'รูปภาพ' },
  { key: 'video', label: 'วิดีโอ' },
  { key: 'audio', label: 'ไฟล์เพลง / เสียง' },
];

export const GoogleDriveView: React.FC<GoogleDriveViewProps> = ({
  needsAuth,
  isSigningIn,
  user,
  accessToken,
  authError,
  onSignIn,
  onSignOut,
  onRequireReauth,
  onImportToStudio,
  onImportOverlay,
}) => {
  const [filter, setFilter] = useState<DriveMediaFilter>('all');
  const [searchText, setSearchText] = useState<string>('');
  const [submittedSearch, setSubmittedSearch] = useState<string>('');
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>(undefined);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [busyFileId, setBusyFileId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [isConfirmingAction, setIsConfirmingAction] = useState<boolean>(false);

  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const fetchFiles = useCallback(
    async (opts?: { append?: boolean; pageToken?: string }) => {
      if (needsAuth || !accessToken) return;
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await listDriveFiles({
          search: submittedSearch,
          filter,
          pageToken: opts?.pageToken,
          pageSize: 25,
          accessToken,
        });
        setFiles((prev) => (opts?.append ? [...prev, ...res.files] : res.files));
        setNextPageToken(res.nextPageToken);
      } catch (err) {
        if (err instanceof Error && err.message === 'AUTH_REQUIRED') {
          onRequireReauth();
        } else {
          setErrorMsg(
            err instanceof Error ? err.message : 'ไม่สามารถโหลดรายการไฟล์จาก Google Drive ได้'
          );
        }
      } finally {
        setIsLoading(false);
      }
    },
    [accessToken, filter, needsAuth, onRequireReauth, submittedSearch]
  );

  useEffect(() => {
    if (!needsAuth && accessToken) {
      fetchFiles();
    } else {
      setFiles([]);
      setNextPageToken(undefined);
    }
  }, [needsAuth, accessToken, fetchFiles]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedSearch(searchText);
  };

  const handleUploadLocalFile = async (file: File) => {
    if (!accessToken) {
      onRequireReauth();
      return;
    }
    setIsUploading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const created = await uploadBlobToDrive({
        blob: file,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        accessToken,
      });
      setStatusMsg(`อัปโหลด "${created.name}" ไปยัง Google Drive สำเร็จ`);
      await fetchFiles();
    } catch (err) {
      if (err instanceof Error && err.message === 'AUTH_REQUIRED') {
        onRequireReauth();
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'อัปโหลดไฟล์ไปยัง Google Drive ไม่สำเร็จ');
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handleImportClick = async (
    item: DriveFileItem,
    kind: 'image' | 'video' | 'audio' | 'overlay'
  ) => {
    if (!accessToken) {
      onRequireReauth();
      return;
    }
    setBusyFileId(item.id);
    setErrorMsg(null);
    setStatusMsg(`กำลังดาวน์โหลด "${item.name}" เข้าสู่สตูดิโอ...`);
    try {
      const downloadedFile = await downloadDriveFileAsFile(item, accessToken);
      if (kind === 'overlay' && onImportOverlay) {
        await onImportOverlay(downloadedFile);
      } else if (kind !== 'overlay') {
        await onImportToStudio(downloadedFile, kind);
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'AUTH_REQUIRED') {
        onRequireReauth();
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถดึงไฟล์จาก Google Drive ได้');
      }
      setStatusMsg(null);
    } finally {
      setBusyFileId(null);
    }
  };

  const handleExecuteConfirmedAction = async () => {
    if (!pendingAction || !accessToken) return;
    setIsConfirmingAction(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      if (pendingAction.type === 'delete') {
        await deleteDriveFile(pendingAction.file.id, accessToken);
        setFiles((prev) => prev.filter((f) => f.id !== pendingAction.file.id));
        setStatusMsg(`ลบไฟล์ "${pendingAction.file.name}" ออกจาก Google Drive เรียบร้อยแล้ว`);
      } else if (pendingAction.type === 'rename') {
        const cleanName = pendingAction.nextName.trim();
        if (!cleanName) {
          setErrorMsg('กรุณากรอกชื่อไฟล์ใหม่');
          setIsConfirmingAction(false);
          return;
        }
        const updated = await renameDriveFile(pendingAction.file.id, cleanName, accessToken);
        setFiles((prev) =>
          prev.map((f) => (f.id === updated.id ? { ...f, name: updated.name } : f))
        );
        setStatusMsg(`เปลี่ยนชื่อไฟล์เป็น "${updated.name}" สำเร็จ`);
      }
      setPendingAction(null);
    } catch (err) {
      if (err instanceof Error && err.message === 'AUTH_REQUIRED') {
        setPendingAction(null);
        onRequireReauth();
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'ดำเนินการแก้ไขไฟล์บน Google Drive ไม่สำเร็จ'
        );
      }
    } finally {
      setIsConfirmingAction(false);
    }
  };

  const renderTypeIcon = (kind: ReturnType<typeof classifyDriveFile>) => {
    if (kind === 'image') return <FileImage className="w-4 h-4 text-engraved shrink-0" aria-hidden="true" />;
    if (kind === 'video') return <FileVideo className="w-4 h-4 text-engraved shrink-0" aria-hidden="true" />;
    if (kind === 'audio') return <FileAudio className="w-4 h-4 text-engraved shrink-0" aria-hidden="true" />;
    return <FileText className="w-4 h-4 text-engraved-sub shrink-0" aria-hidden="true" />;
  };

  return (
    <section aria-label="คลังไฟล์ Google Drive" className="flex flex-col gap-6">
      {/* Header Panel */}
      <div className="metal-panel-3d rounded-[24px] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-engraved flex items-center gap-2.5">
            <HardDrive className="w-6 h-6 shrink-0" aria-hidden="true" />
            <span>เชื่อมต่อ Google Drive</span>
          </h1>
          <p className="text-sm text-engraved-sub mt-1.5 leading-relaxed">
            ดึงรูปภาพ, คลิปวิดีโอลูป และไฟล์เพลงจาก Google Drive เข้ามาทำวิดีโอซิ้งเบสในสตูดิโอได้โดยตรง
            พร้อมบันทึกไฟล์ .MP4 ที่เรนเดอร์เสร็จกลับขึ้น Google Drive ได้ทันที
          </p>
        </div>

        {needsAuth ? (
          <GoogleSignInButton onClick={onSignIn} disabled={isSigningIn} />
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <div className="metal-well-3d rounded-xl px-3.5 py-2 text-xs">
              <div className="font-bold text-engraved">{user?.displayName || 'บัญชี Google'}</div>
              <div className="text-engraved-sub font-mono text-[11px]">{user?.email || ''}</div>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl metal-btn-3d text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>ออกจากระบบ</span>
            </button>
          </div>
        )}
      </div>

      {(authError || errorMsg) && (
        <p
          role="alert"
          className="text-xs font-medium text-rose-950 bg-rose-200/80 border border-rose-600/50 rounded-2xl px-4 py-3"
        >
          {authError || errorMsg}
        </p>
      )}

      {statusMsg && (
        <p className="text-xs font-semibold text-engraved metal-well-3d rounded-2xl px-4 py-2.5">
          {statusMsg}
        </p>
      )}

      {needsAuth ? (
        <div className="metal-panel-3d rounded-[24px] p-8 flex flex-col items-center text-center gap-4">
          <div className="w-14 h-14 rounded-2xl metal-well-3d flex items-center justify-center text-engraved">
            <HardDrive className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="max-w-lg">
            <h2 className="text-lg font-bold text-engraved">
              เข้าสู่ระบบด้วย Google เพื่อใช้งาน Google Drive
            </h2>
            <p className="text-sm text-engraved-sub mt-1.5 leading-relaxed">
              เมื่อเชื่อมต่อแล้ว คุณสามารถค้นหาไฟล์รูปภาพ, วิดีโอ และเพลงจาก Google Drive
              เพื่อนำมาใช้ในสตูดิโอ รวมถึงอัปโหลดและจัดการไฟล์วิดีโอที่เรนเดอร์เสร็จแล้วได้ทันที
            </p>
          </div>
          <GoogleSignInButton
            onClick={onSignIn}
            disabled={isSigningIn}
            label={isSigningIn ? 'กำลังเชื่อมต่อ...' : 'Sign in with Google'}
          />
        </div>
      ) : (
        <div className="metal-panel-3d rounded-[24px] p-4 sm:p-5 flex flex-col gap-4">
          {/* Toolbar: Filters, Search, Refresh, Upload */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 metal-well-3d rounded-xl flex-wrap">
              {FILTER_OPTIONS.map((opt) => {
                const active = filter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setFilter(opt.key)}
                    aria-pressed={active}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                      active ? 'metal-btn-active' : 'text-engraved-sub hover:text-engraved'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
              <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5 min-w-[210px]">
                <div className="relative flex-1">
                  <Search
                    className="w-3.5 h-3.5 text-engraved-sub absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="ค้นหาชื่อไฟล์ใน Drive..."
                    aria-label="ค้นหาชื่อไฟล์ใน Google Drive"
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl metal-well-3d text-xs font-medium text-engraved placeholder:text-slate-600 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-xl metal-btn-3d text-xs font-semibold whitespace-nowrap"
                >
                  ค้นหา
                </button>
              </form>

              <button
                type="button"
                onClick={() => fetchFiles()}
                disabled={isLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl metal-btn-3d text-xs font-semibold whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>รีเฟรช</span>
              </button>

              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                disabled={isUploading}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl metal-btn-active text-xs font-semibold whitespace-nowrap disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isUploading ? 'กำลังอัปโหลด...' : 'อัปโหลดขึ้น Drive'}</span>
              </button>
              <input
                ref={uploadInputRef}
                type="file"
                aria-label="เลือกไฟล์จากเครื่องเพื่ออัปโหลดขึ้น Google Drive"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadLocalFile(f);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          {/* File Table */}
          <div className="metal-well-3d rounded-2xl overflow-hidden">
            {isLoading && files.length === 0 ? (
              <div className="p-8 text-center text-sm font-medium text-engraved-sub">
                กำลังโหลดรายการไฟล์จาก Google Drive...
              </div>
            ) : files.length === 0 ? (
              <div className="p-8 text-center flex flex-col items-center gap-2">
                <p className="text-sm font-bold text-engraved">
                  ไม่พบไฟล์ที่ตรงกับตัวกรองใน Google Drive
                </p>
                <p className="text-xs text-engraved-sub">
                  ลองเปลี่ยนตัวกรอง คำค้นหา หรืออัปโหลดไฟล์ใหม่ขึ้น Google Drive ได้เลย
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-500/35 bg-slate-400/25 text-xs font-bold text-engraved">
                      <th className="py-3 px-4">ชื่อไฟล์</th>
                      <th className="py-3 px-4 whitespace-nowrap">ขนาด</th>
                      <th className="py-3 px-4 whitespace-nowrap">แก้ไขล่าสุด</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">จัดการ / นำเข้าสตูดิโอ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-500/25 text-xs">
                    {files.map((item) => {
                      const kind = classifyDriveFile(item);
                      const isRowBusy = busyFileId === item.id;
                      return (
                        <tr key={item.id} className="hover:bg-white/25 transition-colors">
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {renderTypeIcon(kind)}
                              <div className="min-w-0">
                                <p className="font-semibold text-engraved truncate max-w-[260px] sm:max-w-[360px]">
                                  {item.name}
                                </p>
                                <p className="text-[10px] font-mono text-engraved-sub truncate max-w-[240px]">
                                  {item.mimeType}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-engraved-sub whitespace-nowrap">
                            {formatDriveFileSize(item.size)}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-engraved-sub whitespace-nowrap">
                            {item.modifiedTime
                              ? new Date(item.modifiedTime).toLocaleDateString('th-TH', {
                                  year: 'numeric',
                                  month: 'short',
                                  day: 'numeric',
                                })
                              : '—'}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              {kind === 'image' && (
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() => handleImportClick(item, 'image')}
                                  className="px-2.5 py-1 rounded-lg metal-btn-active text-[11px] font-semibold whitespace-nowrap disabled:opacity-50"
                                >
                                  {isRowBusy ? 'กำลังโหลด...' : 'ใช้เป็นภาพ'}
                                </button>
                              )}
                              {kind === 'video' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isRowBusy}
                                    onClick={() => handleImportClick(item, 'video')}
                                    className="px-2.5 py-1 rounded-lg metal-btn-active text-[11px] font-semibold whitespace-nowrap disabled:opacity-50"
                                  >
                                    {isRowBusy ? 'กำลังโหลด...' : 'ใช้เป็นวิดีโอลูป'}
                                  </button>
                                  {onImportOverlay && (
                                    <button
                                      type="button"
                                      disabled={isRowBusy}
                                      onClick={() => handleImportClick(item, 'overlay')}
                                      title="ซ้อนทับบนภาพ/วิดีโอหลัก (Screen / Add / Alpha WebM)"
                                      className="px-2.5 py-1 rounded-lg metal-btn-3d border border-sky-700/55 text-[11px] font-semibold whitespace-nowrap disabled:opacity-50"
                                    >
                                      ✦ ใช้เป็น 3D Overlay
                                    </button>
                                  )}
                                </>
                              )}
                              {kind === 'audio' && (
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() => handleImportClick(item, 'audio')}
                                  className="px-2.5 py-1 rounded-lg metal-btn-active text-[11px] font-semibold whitespace-nowrap disabled:opacity-50"
                                >
                                  {isRowBusy ? 'กำลังโหลด...' : 'ใช้เป็นเพลง'}
                                </button>
                              )}
                              <button
                                type="button"
                                title="เปลี่ยนชื่อไฟล์"
                                aria-label={`เปลี่ยนชื่อไฟล์ ${item.name}`}
                                onClick={() =>
                                  setPendingAction({
                                    type: 'rename',
                                    file: item,
                                    nextName: item.name,
                                  })
                                }
                                className="p-1.5 rounded-lg metal-btn-3d"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                title="ลบไฟล์"
                                aria-label={`ลบไฟล์ ${item.name}`}
                                onClick={() => setPendingAction({ type: 'delete', file: item })}
                                className="p-1.5 rounded-lg metal-btn-3d text-rose-900"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {nextPageToken && (
            <div className="flex justify-center">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => fetchFiles({ append: true, pageToken: nextPageToken })}
                className="px-4 py-2 rounded-xl metal-btn-3d text-xs font-semibold disabled:opacity-50"
              >
                {isLoading ? 'กำลังโหลดเพิ่มเติม...' : 'โหลดไฟล์เพิ่มเติม'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Explicit Confirmation Dialog for Mutating/Destructive Drive Operations */}
      {pendingAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-confirm-title"
        >
          <div className="metal-panel-3d rounded-[24px] max-w-md w-full p-5 sm:p-6 flex flex-col gap-4">
            <h2 id="drive-confirm-title" className="text-base font-bold text-engraved">
              {pendingAction.type === 'delete'
                ? 'ยืนยันการลบไฟล์จาก Google Drive'
                : 'ยืนยันการเปลี่ยนชื่อไฟล์ใน Google Drive'}
            </h2>

            {pendingAction.type === 'delete' ? (
              <p className="text-xs text-engraved-sub leading-relaxed">
                คุณต้องการลบไฟล์{' '}
                <span className="font-bold text-engraved">"{pendingAction.file.name}"</span>{' '}
                ออกจาก Google Drive ถาวรใช่หรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                <p className="text-xs text-engraved-sub">
                  ชื่อเดิม: <span className="font-semibold text-engraved">{pendingAction.file.name}</span>
                </p>
                <label htmlFor="drive-rename-input" className="text-xs font-bold text-engraved">
                  ชื่อไฟล์ใหม่:
                </label>
                <input
                  id="drive-rename-input"
                  type="text"
                  value={pendingAction.nextName}
                  onChange={(e) =>
                    setPendingAction({
                      type: 'rename',
                      file: pendingAction.file,
                      nextName: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl metal-well-3d text-xs font-semibold text-engraved focus:outline-none focus:border-slate-900"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-500/35">
              <button
                type="button"
                disabled={isConfirmingAction}
                onClick={() => setPendingAction(null)}
                className="px-4 py-2 rounded-xl metal-btn-3d text-xs font-semibold"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isConfirmingAction}
                onClick={handleExecuteConfirmedAction}
                className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all disabled:opacity-50 ${
                  pendingAction.type === 'delete'
                    ? 'bg-rose-800 hover:bg-rose-700 text-white border border-rose-950 shadow-md'
                    : 'metal-btn-active'
                }`}
              >
                {isConfirmingAction
                  ? 'กำลังดำเนินการ...'
                  : pendingAction.type === 'delete'
                    ? 'ยืนยันลบไฟล์'
                    : 'ยืนยันเปลี่ยนชื่อ'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
