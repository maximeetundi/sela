import React, { useEffect, useRef } from "react";
import { AlignLeft, BookText, Minus, Plus } from "lucide-react";
import { ReaderSettings, ThemeMode } from "../lib/types";

interface AppearancePopoverProps {
  settings: ReaderSettings;
  onUpdate: (patch: Partial<ReaderSettings>) => void;
  onClose: () => void;
}

const THEMES: { id: ThemeMode; label: string; bg: string; fg: string; border: string }[] = [
  { id: "light", label: "Clair", bg: "#ffffff", fg: "#121212", border: "#dddbdb" },
  { id: "sepia", label: "Sépia", bg: "#f8f3e8", fg: "#2b241c", border: "#dcd0ba" },
  { id: "dark", label: "Sombre", bg: "#121212", fg: "#f1efef", border: "#353333" },
];

export const AppearancePopover: React.FC<AppearancePopoverProps> = ({
  settings,
  onUpdate,
  onClose,
}) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        // Ignorer le clic sur le bouton Aa lui-même (géré par parent)
        const target = e.target as HTMLElement;
        if (target.closest('button[aria-label="Apparence"]')) return;
        onClose();
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="fixed right-3 top-16 z-40 w-[290px] rounded-2xl border p-4 sm:absolute sm:right-0 sm:top-full sm:mt-2"
      style={{
        backgroundColor: "var(--bg-elevated)",
        borderColor: "var(--border-subtle)",
        boxShadow: "var(--shadow-soft)",
      }}
    >
      {/* Thème */}
      <div className="mb-4">
        <div
          className="mb-2 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--text-muted)" }}
        >
          Thème de lecture
        </div>
        <div className="grid grid-cols-3 gap-2">
          {THEMES.map((t) => {
            const active = settings.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onUpdate({ theme: t.id })}
                className="flex flex-col items-center gap-1 rounded-xl border-2 py-2 text-xs font-semibold transition-all"
                style={{
                  backgroundColor: t.bg,
                  color: t.fg,
                  borderColor: active ? "var(--accent)" : t.border,
                }}
              >
                <span className="font-serif-reader text-base font-bold">Aa</span>
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Taille du texte */}
      <div className="mb-4">
        <div className="mb-2 flex items-center justify-between">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: "var(--text-muted)" }}
          >
            Taille du texte
          </span>
          <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
            {settings.fontSize}px
          </span>
        </div>
        <div
          className="grid grid-cols-2 gap-1 rounded-xl p-1"
          style={{ backgroundColor: "var(--bg-surface)" }}
        >
          <button
            type="button"
            onClick={() => onUpdate({ fontSize: Math.max(14, settings.fontSize - 1) })}
            className="flex h-9 items-center justify-center rounded-lg transition-colors hover:opacity-80"
            style={{ backgroundColor: "var(--bg-elevated)", color: "var(--text-primary)" }}
            aria-label="Réduire la taille"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ fontSize: Math.min(30, settings.fontSize + 1) })}
            className="flex h-9 items-center justify-center rounded-lg transition-colors hover:opacity-80"
            style={{ backgroundColor: "var(--bg-elevated)", color: "var(--text-primary)" }}
            aria-label="Augmenter la taille"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Police */}
      <div className="mb-4">
        <div
          className="mb-2 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--text-muted)" }}
        >
          Police
        </div>
        <div
          className="grid grid-cols-2 gap-1 rounded-xl p-1"
          style={{ backgroundColor: "var(--bg-surface)" }}
        >
          <button
            type="button"
            onClick={() => onUpdate({ font: "serif" })}
            className="rounded-lg py-1.5 font-serif-reader text-sm font-semibold"
            style={{
              backgroundColor: settings.font === "serif" ? "var(--bg-elevated)" : "transparent",
              color:
                settings.font === "serif" ? "var(--text-primary)" : "var(--text-secondary)",
            }}
          >
            Source Serif
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ font: "sans" })}
            className="rounded-lg py-1.5 text-sm font-semibold"
            style={{
              backgroundColor: settings.font === "sans" ? "var(--bg-elevated)" : "transparent",
              color:
                settings.font === "sans" ? "var(--text-primary)" : "var(--text-secondary)",
            }}
          >
            Inter Sans
          </button>
        </div>
      </div>

      {/* Interlignage */}
      <div className="mb-4">
        <div
          className="mb-2 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--text-muted)" }}
        >
          Interlignage
        </div>
        <div
          className="grid grid-cols-3 gap-1 rounded-xl p-1"
          style={{ backgroundColor: "var(--bg-surface)" }}
        >
          {[
            { label: "Compact", value: 1.55 },
            { label: "Confort", value: 1.85 },
            { label: "Aéré", value: 2.15 },
          ].map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => onUpdate({ lineHeight: opt.value })}
              className="rounded-lg py-1.5 text-xs font-semibold"
              style={{
                backgroundColor:
                  Math.abs(settings.lineHeight - opt.value) < 0.1
                    ? "var(--bg-elevated)"
                    : "transparent",
                color:
                  Math.abs(settings.lineHeight - opt.value) < 0.1
                    ? "var(--text-primary)"
                    : "var(--text-secondary)",
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Disposition */}
      <div>
        <div
          className="mb-2 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--text-muted)" }}
        >
          Mise en page
        </div>
        <div
          className="grid grid-cols-2 gap-1 rounded-xl p-1"
          style={{ backgroundColor: "var(--bg-surface)" }}
        >
          <button
            type="button"
            onClick={() => onUpdate({ layout: "paragraph" })}
            className="flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold"
            style={{
              backgroundColor:
                settings.layout === "paragraph" ? "var(--bg-elevated)" : "transparent",
              color:
                settings.layout === "paragraph"
                  ? "var(--text-primary)"
                  : "var(--text-secondary)",
            }}
          >
            <BookText className="h-3.5 w-3.5" />
            Continu
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ layout: "verses" })}
            className="flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold"
            style={{
              backgroundColor:
                settings.layout === "verses" ? "var(--bg-elevated)" : "transparent",
              color:
                settings.layout === "verses" ? "var(--text-primary)" : "var(--text-secondary)",
            }}
          >
            <AlignLeft className="h-3.5 w-3.5" />
            Verset / ligne
          </button>
        </div>
      </div>
    </div>
  );
};
