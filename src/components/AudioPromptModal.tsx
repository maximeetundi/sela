import React, { useEffect, useState } from "react";
import { Download, FolderInput, Headphones, Loader2, Play, VolumeX, X } from "lucide-react";
import { isWebRuntime } from "../lib/api";
import { useI18n } from "../lib/i18n";

export interface AudioPromptState {
  kind: "download_needed" | "unavailable";
  versionId: string;
  versionShort: string;
  versionName: string;
  bookNr: number;
  bookName: string;
  chapter: number;
  startVerse?: number;
}

interface AudioPromptModalProps {
  state: AudioPromptState | null;
  hasLsg1910: boolean;
  onDownloadAndPlay: (bookNr: number, chapter: number, startVerse?: number) => Promise<void>;
  onStreamNow: (startVerse?: number) => void;
  onSwitchToOnlineAndPlay?: (startVerse?: number) => void;
  onSwitchToLsgAndPlay: (startVerse?: number) => void;
  onOpenOfflineManager: () => void;
  onClose: () => void;
}

export const AudioPromptModal: React.FC<AudioPromptModalProps> = ({
  state,
  hasLsg1910,
  onDownloadAndPlay,
  onStreamNow,
  onSwitchToOnlineAndPlay,
  onSwitchToLsgAndPlay,
  onOpenOfflineManager,
  onClose,
}) => {
  const { t } = useI18n();
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDownloading(false);
    setError(null);
  }, [state]);

  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !downloading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, downloading, onClose]);

  if (!state) return null;

  const refLabel = `${state.bookName} ${state.chapter}${
    state.startVerse && state.startVerse > 1 ? `:${state.startVerse}` : ""
  }`;

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    setError(null);
    try {
      await onDownloadAndPlay(state.bookNr, state.chapter, state.startVerse);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Échec du téléchargement.");
      setDownloading(false);
    }
  };

  const isWeb = isWebRuntime();
  const isDownloadNeeded = !isWeb && state.kind === "download_needed";

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !downloading) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={
        isDownloadNeeded
          ? t("audioPrompt.downloadTitle")
          : t("audioPrompt.unavailableTitle", { version: state.versionShort })
      }
    >
      <div
        className="w-full overflow-hidden rounded-t-3xl border sm:max-w-[460px] sm:rounded-3xl"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
          boxShadow: "var(--shadow-soft)",
        }}
      >
        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
              style={{
                backgroundColor: isDownloadNeeded ? "var(--blue-soft)" : "var(--accent-soft)",
                color: isDownloadNeeded ? "var(--blue)" : "var(--accent)",
              }}
            >
              {isDownloadNeeded ? (
                <Download className="h-5 w-5" />
              ) : (
                <VolumeX className="h-5 w-5" />
              )}
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold leading-tight">
                {isDownloadNeeded
                  ? t("audioPrompt.downloadTitle")
                  : t("audioPrompt.unavailableTitle", { version: state.versionShort })}
              </h2>
              <p className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                {refLabel} • {state.versionShort}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={downloading}
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-40"
            style={{ color: "var(--text-secondary)" }}
            aria-label={t("ai.close")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 p-5">
          <p className="text-sm leading-relaxed" style={{ color: "var(--text-body)" }}>
            {isDownloadNeeded
              ? t("audioPrompt.downloadDesc", {
                  ref: refLabel,
                  version: state.versionShort,
                })
              : isWeb
                ? `L'audio n'est pas encore disponible pour le moment pour la version ${
                    state.versionName || state.versionShort
                  }.`
                : t("audioPrompt.unavailableDesc", {
                    versionName: state.versionName || state.versionShort,
                  })}
          </p>

          {error && (
            <div
              className="rounded-xl border px-3 py-2 text-xs font-semibold"
              style={{
                backgroundColor: "var(--accent-soft)",
                borderColor: "var(--accent)",
                color: "var(--accent)",
              }}
            >
              {error}
            </div>
          )}

          {isDownloadNeeded ? (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleDownload()}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                style={{ backgroundColor: "var(--blue)" }}
              >
                {downloading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{t("audioPrompt.downloading")}</span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" />
                    <span>{t("audioPrompt.downloadChapter")}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={downloading}
                onClick={() => {
                  onClose();
                  onOpenOfflineManager();
                }}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition-colors hover:bg-white/10 disabled:opacity-50"
                style={{
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                <FolderInput className="h-3.5 w-3.5" />
                <span>{t("audioPrompt.openOfflineManager")}</span>
              </button>

              <button
                type="button"
                disabled={downloading}
                onClick={() => (onSwitchToOnlineAndPlay ?? onStreamNow)(state.startVerse)}
                className="mt-1 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors hover:bg-white/5 disabled:opacity-50"
                style={{ color: "var(--blue)" }}
              >
                <Play className="h-3 w-3" />
                <span>Passer en mode En ligne et écouter</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {!isWeb && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenOfflineManager();
                  }}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: "var(--inverse-bg)",
                    color: "var(--inverse-fg)",
                  }}
                >
                  <FolderInput className="h-4 w-4" />
                  <span>{t("audioPrompt.importLocal")}</span>
                </button>
              )}

              {hasLsg1910 && (
                <button
                  type="button"
                  onClick={() => onSwitchToLsgAndPlay(state.startVerse)}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition-colors hover:bg-white/10"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--blue)",
                  }}
                >
                  <Headphones className="h-3.5 w-3.5" />
                  <span>{t("audioPrompt.switchToLsgAudio")}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="mt-1 h-9 w-full rounded-xl text-xs font-semibold hover:bg-white/5"
                style={{ color: "var(--text-secondary)" }}
              >
                {t("ai.close")}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
