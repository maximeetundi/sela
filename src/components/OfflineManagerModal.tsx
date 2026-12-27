import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  HardDrive,
  HardDriveDownload,
  Loader2,
  Square,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import { api, formatBytes, hasServerAudio, SERVER_AUDIO_VERSIONS } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { AudioMode, AudioStatsResponse, DownloadState } from "../lib/types";

interface OfflineManagerModalProps {
  open: boolean;
  defaultVersionId?: string;
  audioMode: AudioMode;
  onChangeAudioMode: (mode: AudioMode) => void;
  onAudioChanged: () => void;
  onClose: () => void;
}

export const OfflineManagerModal: React.FC<OfflineManagerModalProps> = ({
  open,
  defaultVersionId = "ls1910",
  audioMode,
  onChangeAudioMode,
  onAudioChanged,
  onClose,
}) => {
  const { t } = useI18n();
  const [selectedVersionId, setSelectedVersionId] = useState<string>(
    hasServerAudio(defaultVersionId) ? defaultVersionId : "ls1910",
  );
  const [stats, setStats] = useState<AudioStatsResponse | null>(null);
  const [progress, setProgress] = useState<DownloadState | null>(null);
  const [tab, setTab] = useState<"NT" | "AT">("NT");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const loadStats = async (vid = selectedVersionId) => {
    try {
      const s = await api.getAudioStats(vid);
      setStats(s);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Erreur de chargement");
    }
  };

  useEffect(() => {
    if (!open) return;
    const nextVid = hasServerAudio(defaultVersionId) ? defaultVersionId : "ls1910";
    setSelectedVersionId(nextVid);
    setErrorMsg(null);
    setStatusMsg(null);
    setConfirmClearAll(false);
    loadStats(nextVid);
    api.getDownloadProgress().then(setProgress).catch(() => {});
  }, [open, defaultVersionId]);

  useEffect(() => {
    if (!open) return;
    setConfirmClearAll(false);
    loadStats(selectedVersionId);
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
    const timer = window.setInterval(async () => {
      try {
        const p = await api.getDownloadProgress();
        setProgress(p);
        await loadStats(selectedVersionId);
        if (!p.active) {
          onAudioChanged();
        }
      } catch {
        // ignore
      }
    }, 900);
    return () => window.clearInterval(timer);
  }, [open, progress?.active, selectedVersionId, onAudioChanged]);

  if (!open) return null;

  const startDownload = async (bookNrs: number[], label: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.downloadBooksAudio(bookNrs, selectedVersionId);
      const p = await api.getDownloadProgress();
      setProgress(p);
      setStatusMsg(`Téléchargement lancé : ${label}`);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Impossible de lancer le téléchargement");
    }
  };

  const handleCancel = async () => {
    try {
      await api.cancelAudioDownload();
      setStatusMsg("Arrêt demandé...");
    } catch {
      // ignore
    }
  };

  const handleDeleteBook = async (bookNr: number, name: string) => {
    try {
      await api.deleteBookAudio(bookNr, selectedVersionId);
      setStatusMsg(`Audios locaux supprimés pour ${name}.`);
      await loadStats(selectedVersionId);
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
      setStatusMsg("Tous les fichiers audio locaux ont été supprimés pour libérer la mémoire.");
      await loadStats(selectedVersionId);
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
            <HardDriveDownload className="h-5 w-5" style={{ color: "var(--green)" }} />
            <h2 className="text-base font-bold">{t("audio.managerTitle")}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full"
            style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-secondary)" }}
            aria-label="Fermer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Choix du mode de lecture audio */}
          <div
            className="rounded-2xl border p-4 space-y-2.5"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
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
                <span className="flex items-center gap-2 text-sm font-bold" style={{ color: audioMode === "online" ? "var(--blue)" : "var(--text-primary)" }}>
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
                <span className="flex items-center gap-2 text-sm font-bold" style={{ color: audioMode === "offline" ? "var(--green)" : "var(--text-primary)" }}>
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
                    ? `${stats.downloaded_tracks} / ${stats.total_tracks} chapitres en local (${pctGlobal}%)`
                    : "Chargement..."}
                </div>
                <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                  {stats
                    ? `${formatBytes(stats.total_bytes_local)} utilisés • Serveur Sela`
                    : ""}
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  Téléchargements directs depuis le serveur Sela (https://sela.wdmanager.store).
                  Tu peux choisir d&apos;écouter en ligne ou de sauvegarder les livres voulus en local.
                </p>
              </div>
              {stats && !progress?.active && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => startDownload(ntBookNrs, "Nouveau Testament (260 chapitres)")}
                    className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                    style={{ backgroundColor: "var(--blue)" }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t("audio.newTestament")}
                  </button>
                  <button
                    type="button"
                    onClick={() => startDownload([], t("audio.wholeBible"))}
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
                      title="Supprimer les MP3 locaux pour libérer de l'espace disque (le streaming reste actif)"
                    >
                      {clearingAll ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      {confirmClearAll ? "Confirmer ?" : t("audio.clearAll")}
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

          {/* Barre de progression active */}
          {progress?.active && (
            <div
              className="rounded-2xl border p-3.5"
              style={{
                backgroundColor: "var(--blue-soft)",
                borderColor: "var(--blue)",
              }}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Loader2 className="h-4 w-4 animate-spin" style={{ color: "var(--blue)" }} />
                  <span>
                    {progress.current_label} ({progress.completed}/{progress.total})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-white"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  <Square className="h-3 w-3 fill-current" />
                  {t("audio.stop")}
                </button>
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
              {progress.failed > 0 && (
                <p className="mt-1.5 text-xs" style={{ color: "var(--accent)" }}>
                  {progress.failed} échec(s) — {progress.last_error}
                </p>
              )}
            </div>
          )}

          {statusMsg && (
            <div
              className="rounded-xl px-3 py-2 text-xs font-medium"
              style={{ backgroundColor: "var(--green-soft)", color: "var(--green)" }}
            >
              {statusMsg}
            </div>
          )}
          {errorMsg && (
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
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--green)" }} />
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
                        onClick={() => startDownload([b.book_nr], b.book_name)}
                        className="flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-40"
                        style={{ backgroundColor: "var(--bg-elevated)", color: "var(--blue)" }}
                        title={`Télécharger ${b.book_name}`}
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
                        title={`Supprimer les audios locaux de ${b.book_name}`}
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
