import React, { useEffect, useRef } from "react";
import {
  ChevronsDown,
  Minus,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { ReaderSettings } from "../lib/types";
import { useI18n } from "../lib/i18n";

interface AutoScrollPopoverProps {
  open: boolean;
  enabled: boolean;
  manualPaused: boolean;
  effectiveSpeed: number;
  audioPlaying: boolean;
  audioVisible: boolean;
  settings: ReaderSettings;
  onToggleEnabled: () => void;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onClose: () => void;
}

const PRESETS = [
  { key: "scroll.slow" as const, speed: 18 },
  { key: "scroll.normal" as const, speed: 32 },
  { key: "scroll.fast" as const, speed: 55 },
  { key: "scroll.veryFast" as const, speed: 85 },
];

export const AutoScrollPopover: React.FC<AutoScrollPopoverProps> = ({
  open,
  enabled,
  manualPaused,
  effectiveSpeed,
  audioPlaying,
  audioVisible,
  settings,
  onToggleEnabled,
  onUpdateSettings,
  onClose,
}) => {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        const target = e.target as HTMLElement;
        if (target.closest("[data-autoscroll-trigger]")) return;
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const isSyncActive = settings.autoScrollMode === "sync_audio" && audioPlaying;
  const fineFactor = (settings.autoScrollSpeed / 32).toFixed(1);

  return (
    <div
      ref={ref}
      className={`fixed right-3 z-40 w-[310px] max-w-[calc(100vw-24px)] rounded-[22px] border p-4 sm:right-6 ${
        audioVisible ? "bottom-[108px] lg:bottom-[96px]" : "bottom-5 lg:bottom-6"
      }`}
      style={{
        backgroundColor: "var(--bg-elevated)",
        borderColor: "var(--border-subtle)",
        boxShadow: "var(--shadow-soft)",
      }}
    >
      {/* Header */}
      <div className="mb-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ChevronsDown
            className="h-4 w-4"
            style={{ color: enabled ? "var(--accent)" : "var(--text-primary)" }}
          />
          <h3 className="text-[15px] font-bold">{t("nav.autoScroll")}</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10"
          style={{ color: "var(--text-secondary)" }}
          aria-label={t("ai.close")}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Gros bouton Démarrer / Arrêter */}
      <button
        type="button"
        onClick={onToggleEnabled}
        className="mb-4 flex h-11 w-full items-center justify-center gap-2 rounded-full border-0 text-sm font-bold shadow-sm outline-none transition-transform focus:outline-none active:scale-[0.98]"
        style={{
          backgroundColor: enabled ? "var(--accent)" : "var(--inverse-bg-pure)",
          color: enabled ? "#ffffff" : "var(--inverse-fg)",
        }}
      >
        {enabled ? (
          <>
            <Pause className="h-4 w-4 fill-current" />
            <span>{manualPaused ? t("scroll.pausedStop") : t("scroll.stop")}</span>
          </>
        ) : (
          <>
            <Play className="h-4 w-4 fill-current" />
            <span>{t("scroll.start")}</span>
          </>
        )}
      </button>

      {/* Mode segmenté */}
      <div
        className="mb-4 grid grid-cols-2 rounded-full p-1"
        style={{ backgroundColor: "var(--bg-secondary)" }}
      >
        {(
          [
            ["sync_audio", t("scroll.followAudio")],
            ["manual", t("scroll.fixedSpeed")],
          ] as const
        ).map(([id, label]) => {
          const active = settings.autoScrollMode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onUpdateSettings({ autoScrollMode: id })}
              className="h-8 rounded-full text-xs font-semibold transition-all"
              style={{
                backgroundColor: active ? "var(--inverse-bg-pure)" : "transparent",
                color: active ? "var(--inverse-fg)" : "var(--text-primary)",
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Vitesse & préréglages */}
      <div className="mb-4 space-y-2.5">
        <div className="flex items-center justify-between text-xs gap-2">
          <span className="font-semibold" style={{ color: "var(--text-secondary)" }}>
            {isSyncActive ? t("scroll.fineTune") : t("scroll.speedLabel")}
          </span>
          <span className="flex items-center gap-1.5 font-bold tabular-nums" style={{ color: "var(--text-primary)" }}>
            {audioPlaying && settings.playbackRate !== 1 && (
              <span
                className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
              >
                Audio {settings.playbackRate}x
              </span>
            )}
            <span>{isSyncActive ? `${fineFactor}x (${effectiveSpeed} px/s)` : `${effectiveSpeed} px/s`}</span>
          </span>
        </div>

        <input
          type="range"
          min={8}
          max={240}
          step={2}
          value={settings.autoScrollSpeed}
          onChange={(e) => onUpdateSettings({ autoScrollSpeed: Number(e.target.value) })}
          className="audio-range w-full"
          style={{
            background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${
              ((settings.autoScrollSpeed - 8) / (240 - 8)) * 100
            }%, var(--border-subtle) ${
              ((settings.autoScrollSpeed - 8) / (240 - 8)) * 100
            }%, var(--border-subtle) 100%)`,
          }}
          aria-label={t("scroll.speedLabel")}
        />

        <div className="grid grid-cols-4 gap-1.5">
          {PRESETS.map((p) => {
            const active = Math.abs(settings.autoScrollSpeed - p.speed) <= 3;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => onUpdateSettings({ autoScrollSpeed: p.speed })}
                className="rounded-lg py-1.5 text-[11px] font-semibold transition-colors"
                style={{
                  backgroundColor: active ? "var(--bg-tile)" : "var(--bg-secondary)",
                  color: active ? "var(--text-primary)" : "var(--text-secondary)",
                  border: active ? "1px solid var(--border-strong)" : "1px solid transparent",
                }}
              >
                {t(p.key)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interrupteurs style iOS */}
      <div
        className="overflow-hidden rounded-2xl"
        style={{ backgroundColor: "var(--bg-secondary)" }}
      >
        <button
          type="button"
          onClick={() =>
            onUpdateSettings({ autoScrollStopOnManual: !settings.autoScrollStopOnManual })
          }
          className="flex h-12 w-full items-center justify-between gap-2 border-b px-3.5 text-left text-xs font-medium"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <span>{t("scroll.stopOnManual")}</span>
          <span
            className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors"
            style={{
              backgroundColor: settings.autoScrollStopOnManual
                ? "var(--inverse-bg-pure)"
                : "var(--bg-tile)",
            }}
          >
            <span
              className={`h-4 w-4 rounded-full transition-transform ${
                settings.autoScrollStopOnManual ? "translate-x-6" : "translate-x-1"
              }`}
              style={{
                backgroundColor: settings.autoScrollStopOnManual
                  ? "var(--inverse-fg)"
                  : "#ffffff",
              }}
            />
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            onUpdateSettings({ autoScrollNextChapter: !settings.autoScrollNextChapter })
          }
          className="flex h-12 w-full items-center justify-between gap-2 px-3.5 text-left text-xs font-medium"
        >
          <span>{t("scroll.nextChapterBottom")}</span>
          <span
            className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors"
            style={{
              backgroundColor: settings.autoScrollNextChapter
                ? "var(--inverse-bg-pure)"
                : "var(--bg-tile)",
            }}
          >
            <span
              className={`h-4 w-4 rounded-full transition-transform ${
                settings.autoScrollNextChapter ? "translate-x-6" : "translate-x-1"
              }`}
              style={{
                backgroundColor: settings.autoScrollNextChapter
                  ? "var(--inverse-fg)"
                  : "#ffffff",
              }}
            />
          </span>
        </button>
      </div>
    </div>
  );
};

interface AutoScrollMiniPillProps {
  visible: boolean;
  manualPaused: boolean;
  effectiveSpeed: number;
  speedSetting: number;
  audioVisible: boolean;
  onChangeSpeed: (nextSpeed: number) => void;
  onOpenSettings: () => void;
  onStop: () => void;
}

export const AutoScrollMiniPill: React.FC<AutoScrollMiniPillProps> = ({
  visible,
  manualPaused,
  effectiveSpeed,
  speedSetting,
  audioVisible,
  onChangeSpeed,
  onOpenSettings,
  onStop,
}) => {
  const { t } = useI18n();
  if (!visible) return null;

  return (
    <div
      className={`fixed left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border px-2 py-1.5 backdrop-blur-md transition-all ${
        audioVisible ? "bottom-[108px] lg:bottom-[94px]" : "bottom-5 lg:bottom-5"
      }`}
      style={{
        backgroundColor: "var(--bg-elevated)",
        borderColor: "var(--border-subtle)",
        boxShadow: "var(--shadow-soft)",
      }}
    >
      <span className="flex items-center gap-1.5 pl-2 pr-1 text-[11px] font-semibold">
        <span
          className={`h-2 w-2 rounded-full ${manualPaused ? "" : "animate-pulse"}`}
          style={{ backgroundColor: manualPaused ? "#f59e0b" : "var(--accent)" }}
        />
        <span className="hidden sm:inline" style={{ color: "var(--text-secondary)" }}>
          {manualPaused ? t("scroll.manualPaused") : t("scroll.short")}
        </span>
        <span className="tabular-nums font-bold">{effectiveSpeed} px/s</span>
      </span>

      <button
        type="button"
        onClick={() => onChangeSpeed(Math.max(8, speedSetting - 8))}
        className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10"
        style={{ backgroundColor: "var(--bg-secondary)", color: "var(--text-primary)" }}
        title={t("scroll.slower")}
        aria-label={t("scroll.slower")}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={() => onChangeSpeed(Math.min(240, speedSetting + 8))}
        className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10"
        style={{ backgroundColor: "var(--bg-secondary)", color: "var(--text-primary)" }}
        title={t("scroll.faster")}
        aria-label={t("scroll.faster")}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        data-autoscroll-trigger
        onClick={onOpenSettings}
        className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10"
        style={{ color: "var(--text-primary)" }}
        title={t("scroll.settingsTip")}
        aria-label={t("scroll.settingsTip")}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={onStop}
        className="flex h-7 w-7 items-center justify-center rounded-full text-white hover:opacity-90"
        style={{ backgroundColor: "var(--accent)" }}
        title={`${t("scroll.stop")} (S)`}
        aria-label={t("scroll.stop")}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
