import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  HardDrive,
  HardDriveDownload,
  Loader2,
  Play,
  ShieldCheck,
  Square,
  Trash2,
  Wifi,
  X,
} from "./Icons";
import { api, formatBytes, hasServerAudio, SERVER_AUDIO_VERSIONS } from "../lib/api";
import { useI18n } from "../lib/i18n";
import {
  AudioMode,
  AudioStatsResponse,
  DownloadState,
  PendingAudioDownloadJob,
  StorageCheckResult,
} from "../lib/types";

interface OfflineManagerModalProps {
  open: boolean;
  defaultVersionId?: string;
  audioMode: AudioMode;
  progress: DownloadState | null;
  pendingJob: PendingAudioDownloadJob | null;
  onStartDownload: (bookNrs: number[], versionId: string, label: string) => Promise<void>;
  onCancelDownload: () => Promise<void>;
  onClearPendingJob: () => void;
  onChangeAudioMode: (mode: AudioMode) => void;
  onAudioChanged: () => void;
  onClose: () => void;
}

export const OfflineManagerModal: React.FC<OfflineManagerModalProps> = ({
  open,
  defaultVersionId = "ls1910",
  audioMode,
  progress,
  pendingJob,
  onStartDownload,
  onCancelDownload,
  onClearPendingJob,
  onChangeAudioMode,
  onAudioChanged,
  onClose,
}) => {
  const { t } = useI18n();
  const [selectedVersionId, setSelectedVersionId] = useState<string>(
    hasServerAudio(defaultVersionId) ? defaultVersionId : "ls1910",
  );
  const [stats, setStats] = useState<AudioStatsResponse | null>(null);
  const [storageInfo, setStorageInfo] = useState<StorageCheckResult | null>(null);
  const [lastCheckWarning, setLastCheckWarning] = useState<StorageCheckResult | null>(null);
  const [remainingAfterText, setRemainingAfterText] = useState<string | null>(null);
  const [tab, setTab] = useState<"NT" | "AT">("NT");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const loadStatsAndStorage = async (vid = selectedVersionId) => {
    try {
      const [s, info] = await Promise.all([
        api.getAudioStats(vid),
        api.checkDownloadStorage("info", vid).catch(() => null),
      ]);
      setStats(s);
      if (info) setStorageInfo(info);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t("common.errorLoad"));
    }
  };

  useEffect(() => {
    if (!open) return;
    const nextVid = hasServerAudio(defaultVersionId) ? defaultVersionId : "ls1910";
    setSelectedVersionId(nextVid);
    setErrorMsg(null);
    setStatusMsg(null);
    setLastCheckWarning(null);
    setRemainingAfterText(null);
    setConfirmClearAll(false);
    void loadStatsAndStorage(nextVid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultVersionId]);

  useEffect(() => {
    if (!open) return;
    setConfirmClearAll(false);
    setLastCheckWarning(null);
    void loadStatsAndStorage(selectedVersionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedVersionId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !progress?.active) return;
    const timer = window.setInterval(() => {
      void loadStatsAndStorage(selectedVersionId);
    }, 1800);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, progress?.active, selectedVersionId]);

  if (!open) return null;

  const startDownload = async (bookNrs: number[], label: string, versionId = selectedVersionId) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setLastCheckWarning(null);
    setRemainingAfterText(null);
    try {
      const check = await api.checkDownloadStorage("audio", versionId, bookNrs).catch(() => null);
      if (check) {
        setStorageInfo((prev) =>
          check.supported
            ? {
                ...check,
                estimated_download_bytes: 0,
              }
            : prev,
        );
        if (check.supported && !check.enough_space) {
          setLastCheckWarning(check);
          setErrorMsg(t("storage.insufficientTitle"));
          return;
        }
        if (check.supported && check.estimated_download_bytes > 0) {
          setRemainingAfterText(
            t("storage.remainingAfter", { after: formatBytes(check.remaining_after_bytes) }),
          );
        }
      }

      await onStartDownload(bookNrs, versionId, label);
      setStatusMsg(t("audio.downloadStarted", { label }));
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t("audio.downloadStartErr"));
    }
  };

  const handleCancel = async () => {
    try {
      await onCancelDownload();
      setStatusMsg(t("audio.stopRequested"));
    } catch {
      // ignore
    }
  };

  const handleDeleteBook = async (bookNr: number, name: string) => {
    try {
      await api.deleteBookAudio(bookNr, selectedVersionId);
      setStatusMsg(t("audio.deletedBook", { name }));
      setLastCheckWarning(null);
      await loadStatsAndStorage(selectedVersionId);
      onAudioChanged();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Erreur suppression");
    }
  };

  const handleClearAllAudio = async () => {
    if (!stats || clearingAll) return;
    if (!confirmClearAll) {
      setConfirmClearAll(true);
      return;
    }
    setClearingAll(true);
    setErrorMsg(null);
    try {
      const booksWithAudio = stats.books.filter((b) => b.downloaded_chapters > 0);
      for (const b of booksWithAudio) {
        await api.deleteBookAudio(b.book_nr, selectedVersionId);
      }
      setConfirmClearAll(false);
      setLastCheckWarning(null);
      setStatusMsg(t("audio.deletedAll"));
      await loadStatsAndStorage(selectedVersionId);
      onAudioChanged();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Erreur lors de la suppression globale");
    } finally {
      setClearingAll(false);
    }
  };

  const filteredBooks = stats?.books.filter((b) => b.testament === tab) ?? [];
  const ntBookNrs = stats?.books.filter((b) => b.testament === "NT").map((b) => b.book_nr) ?? [];
  const pctGlobal =
    stats && stats.total_tracks > 0
      ? Math.round((stats.downloaded_tracks / stats.total_tracks) * 100)
      : 0;
  const pctBatch =
    progress && progress.total > 0
      ? Math.round(((progress.completed + progress.failed) / progress.total) * 100)
      : 0;

  const usableBytes =
    storageInfo && storageInfo.supported
      ? Math.max(0, storageInfo.available_bytes - storageInfo.reserve_bytes)
      : 0;
  const usedPct =
    storageInfo && storageInfo.supported && storageInfo.total_bytes > 0
      ? Math.min(
          100,
          Math.round(
            ((storageInfo.total_bytes - storageInfo.available_bytes) / storageInfo.total_bytes) *
              100,
          ),
        )
      : 0;
  const showLowSpaceBanner =
    storageInfo?.supported && storageInfo.available_bytes < storageInfo.reserve_bytes;

  const showResumeCard =
    !progress?.active &&
    pendingJob &&
    pendingJob.total > 0 &&
    pendingJob.completed < pendingJob.total;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-3xl border sm:max-w-2xl sm:rounded-3xl"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
          boxShadow: "var(--shadow-soft)",
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-4 py-3.5"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2">
            <HardDriveDownload
              className={`h-5 w-5 ${progress?.active ? "animate-pulse" : ""}`}
              style={{ color: progress?.active ? "var(--blue)" : "var(--green)" }}
            />
            <h2 className="text-base font-bold">{t("audio.managerTitle")}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full"
            style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-secondary)" }}
            aria-label={t("ai.close")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Carte Stockage de l'appareil + réserve de sécurité 500 Mo */}
          {storageInfo?.supported && (
            <div
              className="space-y-2 rounded-2xl border p-3.5"
              style={{
                backgroundColor: showLowSpaceBanner ? "var(--accent-soft)" : "var(--bg-surface)",
                borderColor: showLowSpaceBanner ? "var(--accent)" : "var(--border-subtle)",
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                  <ShieldCheck
                    className="h-4 w-4 shrink-0"
                    style={{ color: showLowSpaceBanner ? "var(--accent)" : "var(--green)" }}
                  />
                  <span style={{ color: "var(--text-primary)" }}>{t("storage.deviceTitle")}</span>
                </div>
                <span
                  className="text-xs font-bold tabular-nums"
                  style={{ color: showLowSpaceBanner ? "var(--accent)" : "var(--text-primary)" }}
                >
                  {t("storage.freeAvailable", {
                    free: formatBytes(storageInfo.available_bytes),
                    total: formatBytes(storageInfo.total_bytes),
                  })}
                </span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: "var(--border-subtle)" }}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${usedPct}%`,
                    backgroundColor: showLowSpaceBanner
                      ? "var(--accent)"
                      : usedPct > 85
                        ? "#f5b544"
                        : "var(--blue)",
                  }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span style={{ color: "var(--text-secondary)" }}>
                  {t("storage.reserveExplain", {
                    reserve: formatBytes(storageInfo.reserve_bytes),
                  })}
                </span>
                <span
                  className="shrink-0 font-bold"
                  style={{ color: showLowSpaceBanner ? "var(--accent)" : "var(--green)" }}
                >
                  {t("storage.usableForSela", { usable: formatBytes(usableBytes) })}
                </span>
              </div>
            </div>
          )}

          {/* Carte de reprise d'un téléchargement interrompu */}
          {showResumeCard && pendingJob && (
            <div
              className="space-y-2.5 rounded-2xl border p-3.5"
              style={{
                backgroundColor: pendingJob.pausedLowStorage
                  ? "var(--accent-soft)"
                  : "var(--blue-soft)",
                borderColor: pendingJob.pausedLowStorage ? "var(--accent)" : "var(--blue)",
              }}
            >
              <div>
                <div className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                  {t("storage.resumeTitle", { label: pendingJob.label })}
                </div>
                <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                  {t("storage.resumeSub", {
                    done: pendingJob.completed,
                    total: pendingJob.total,
                  })}
                </p>
                {pendingJob.pausedLowStorage && (
                  <p className="mt-1 text-xs font-semibold" style={{ color: "var(--accent)" }}>
                    {t("storage.pausedLowSpace", {
                      reserve: formatBytes(storageInfo?.reserve_bytes ?? 500 * 1024 * 1024),
                    })}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void startDownload(pendingJob.bookNrs, pendingJob.label, pendingJob.versionId)
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-bold text-white"
                  style={{ backgroundColor: "var(--blue)" }}
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{t("storage.resumeBtn")}</span>
                </button>
                <button
                  type="button"
                  onClick={onClearPendingJob}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold hover:bg-white/10"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {t("storage.discardResume")}
                </button>
              </div>
            </div>
          )}

          {/* Barre de progression active (continue en arrière-plan si fermée) */}
          {progress?.active && (
            <div
              className="space-y-2.5 rounded-2xl border p-3.5"
              style={{
                backgroundColor: "var(--blue-soft)",
                borderColor: "var(--blue)",
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" style={{ color: "var(--blue)" }} />
                  <span className="truncate">
                    {progress.label || progress.current_label} — {progress.completed}/{progress.total} ({pctBatch}%)
                  </span>
                </div>
                <span className="text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
                  {progress.current_label}
                </span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: "var(--bg-elevated)" }}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${pctBatch}%`, backgroundColor: "var(--blue)" }}
                />
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                {t("storage.bgHint")}
              </p>
              {remainingAfterText && (
                <p className="text-[11px] font-semibold" style={{ color: "var(--green)" }}>
                  {remainingAfterText}
                </p>
              )}
              {progress.failed > 0 && (
                <p className="text-xs" style={{ color: "var(--accent)" }}>
                  {t("audio.failedCount", { count: progress.failed, err: progress.last_error ?? "" })}
                </p>
              )}
              <div className="flex flex-wrap gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold text-white"
                  style={{ backgroundColor: "var(--blue)" }}
                >
                  {t("storage.continueInBg")}
                </button>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-white"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  <Square className="h-3 w-3" />
                  {t("storage.pauseDownload")}
                </button>
              </div>
            </div>
          )}

          {/* Bannière détaillée si espace insuffisant */}
          {lastCheckWarning && (
            <div
              className="rounded-2xl border p-3.5 text-xs leading-relaxed"
              style={{
                backgroundColor: "var(--accent-soft)",
                borderColor: "var(--accent)",
                color: "var(--text-primary)",
              }}
            >
              <div className="font-extrabold" style={{ color: "var(--accent)" }}>
                {t("storage.insufficientTitle")}
              </div>
              <p className="mt-1">
                {t("storage.insufficientBody", {
                  needed: formatBytes(lastCheckWarning.estimated_download_bytes),
                  reserve: formatBytes(lastCheckWarning.reserve_bytes),
                  free: formatBytes(lastCheckWarning.available_bytes),
                  shortfall: formatBytes(lastCheckWarning.shortfall_bytes),
                })}
              </p>
            </div>
          )}

          {/* Choix du mode de lecture audio */}
          <div
            className="space-y-2.5 rounded-2xl border p-4"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <div
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: "var(--text-muted)" }}
            >
              {t("audio.mode")}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onChangeAudioMode("online")}
                className="flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors"
                style={{
                  backgroundColor: audioMode === "online" ? "var(--blue-soft)" : "var(--bg-elevated)",
                  borderColor: audioMode === "online" ? "var(--blue)" : "var(--border-subtle)",
                }}
              >
                <span
                  className="flex items-center gap-2 text-sm font-bold"
                  style={{ color: audioMode === "online" ? "var(--blue)" : "var(--text-primary)" }}
                >
                  <Wifi className="h-4 w-4 shrink-0" />
                  <span>{t("audio.online")}</span>
                </span>
                <span className="text-[11px] leading-snug" style={{ color: "var(--text-secondary)" }}>
                  {t("audio.onlineDesc")}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onChangeAudioMode("offline")}
                className="flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors"
                style={{
                  backgroundColor: audioMode === "offline" ? "var(--green-soft)" : "var(--bg-elevated)",
                  borderColor: audioMode === "offline" ? "var(--green)" : "var(--border-subtle)",
                }}
              >
                <span
                  className="flex items-center gap-2 text-sm font-bold"
                  style={{ color: audioMode === "offline" ? "var(--green)" : "var(--text-primary)" }}
                >
                  <HardDrive className="h-4 w-4 shrink-0" />
                  <span>{t("audio.offline")}</span>
                </span>
                <span className="text-[11px] leading-snug" style={{ color: "var(--text-secondary)" }}>
                  {t("audio.offlineDesc")}
                </span>
              </button>
            </div>

            <div className="pt-2">
              <div
                className="mb-1.5 text-[11px] font-bold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                {t("audio.serverVersions")}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SERVER_AUDIO_VERSIONS.map((v) => {
                  const active = selectedVersionId === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVersionId(v.id)}
                      className="rounded-full border px-3 py-1.5 text-xs font-bold transition-colors"
                      style={{
                        backgroundColor: active ? "var(--inverse-bg)" : "var(--bg-elevated)",
                        borderColor: active ? "var(--inverse-bg)" : "var(--border-subtle)",
                        color: active ? "var(--inverse-fg)" : "var(--text-primary)",
                      }}
                    >
                      {v.short} ({v.language.toUpperCase()})
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Résumé global */}
          <div
            className="rounded-2xl border p-4"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold">
                  {stats
                    ? t("audio.localCount", {
                        done: stats.downloaded_tracks,
                        total: stats.total_tracks,
                        pct: pctGlobal,
                      })
                    : t("reader.loading")}
                </div>
                <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                  {stats
                    ? t("audio.usedServer", { size: formatBytes(stats.total_bytes_local) })
                    : ""}
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  {t("audio.serverExplanation")}
                </p>
              </div>
              {stats && !progress?.active && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void startDownload(
                        ntBookNrs,
                        `${selectedVersionId.toUpperCase()} — ${t("audio.newTestament")}`,
                      )
                    }
                    className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                    style={{ backgroundColor: "var(--blue)" }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t("audio.newTestament")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void startDownload(
                        [],
                        `${selectedVersionId.toUpperCase()} — ${t("audio.wholeBible")}`,
                      )
                    }
                    className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                    style={{ backgroundColor: "var(--accent)" }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t("audio.wholeBible")}
                  </button>
                  {stats.downloaded_tracks > 0 && (
                    <button
                      type="button"
                      disabled={clearingAll}
                      onClick={handleClearAllAudio}
                      className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-white/10 disabled:opacity-50"
                      style={{
                        borderColor: confirmClearAll ? "var(--accent)" : "var(--border-subtle)",
                        color: confirmClearAll ? "var(--accent)" : "var(--text-secondary)",
                      }}
                      title={t("audio.clearAllTip")}
                    >
                      {clearingAll ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      {confirmClearAll ? t("common.confirmQ") : t("audio.clearAll")}
                    </button>
                  )}
                </div>
              )}
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--border-subtle)" }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${pctGlobal}%`, backgroundColor: "var(--green)" }}
              />
            </div>
          </div>

          {statusMsg && (
            <div
              className="rounded-xl px-3 py-2 text-xs font-medium"
              style={{ backgroundColor: "var(--green-soft)", color: "var(--green)" }}
            >
              {statusMsg}
            </div>
          )}
          {errorMsg && !lastCheckWarning && (
            <div
              className="rounded-xl px-3 py-2 text-xs font-medium"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
            >
              {errorMsg}
            </div>
          )}

          {/* Onglets AT / NT */}
          <div
            className="grid grid-cols-2 rounded-xl p-1"
            style={{ backgroundColor: "var(--bg-surface)" }}
          >
            {(["NT", "AT"] as const).map((testament) => (
              <button
                key={testament}
                type="button"
                onClick={() => setTab(testament)}
                className="rounded-lg py-1.5 text-xs font-semibold sm:text-sm"
                style={{
                  backgroundColor: tab === testament ? "var(--bg-elevated)" : "transparent",
                  color: tab === testament ? "var(--text-primary)" : "var(--text-secondary)",
                }}
              >
                {testament === "NT" ? t("audio.newTestament") : t("audio.oldTestament")}
              </button>
            ))}
          </div>

          {/* Liste des livres */}
          <div className="space-y-1.5">
            {filteredBooks.map((b) => {
              const complete = b.total_chapters > 0 && b.downloaded_chapters >= b.total_chapters;
              const pct =
                b.total_chapters > 0
                  ? Math.round((b.downloaded_chapters / b.total_chapters) * 100)
                  : 0;
              return (
                <div
                  key={b.book_nr}
                  className="flex items-center gap-3 rounded-xl border px-3 py-2.5"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold">{b.book_name}</span>
                      {complete && (
                        <CheckCircle2
                          className="h-3.5 w-3.5 shrink-0"
                          style={{ color: "var(--green)" }}
                        />
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div
                        className="h-1.5 flex-1 overflow-hidden rounded-full"
                        style={{ backgroundColor: "var(--border-subtle)" }}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: "var(--green)" }}
                        />
                      </div>
                      <span className="shrink-0 text-[11px]" style={{ color: "var(--text-muted)" }}>
                        {b.downloaded_chapters}/{b.total_chapters}
                        {b.bytes_local > 0 ? ` • ${formatBytes(b.bytes_local)}` : ""}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {!complete && (
                      <button
                        type="button"
                        disabled={Boolean(progress?.active)}
                        onClick={() =>
                          void startDownload(
                            [b.book_nr],
                            `${selectedVersionId.toUpperCase()} — ${b.book_name}`,
                          )
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-40"
                        style={{ backgroundColor: "var(--bg-elevated)", color: "var(--blue)" }}
                        title={t("audio.downloadBookTip", { book: b.book_name })}
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    )}
                    {b.downloaded_chapters > 0 && (
                      <button
                        type="button"
                        disabled={Boolean(progress?.active)}
                        onClick={() => handleDeleteBook(b.book_nr, b.book_name)}
                        className="flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-40"
                        style={{ backgroundColor: "var(--bg-elevated)", color: "var(--accent)" }}
                        title={t("audio.deleteBookTip", { book: b.book_name })}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
