import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Heading3,
  Lightbulb,
  List,
  ListOrdered,
  Loader2,
  Maximize2,
  Minimize2,
  Pin,
  Quote,
  Save,
  Sparkles,
  StickyNote,
  Trash2,
  X,
} from "./Icons";
import { Bookmark, HighlightColor } from "../lib/types";
import { useI18n } from "../lib/i18n";

export interface NoteEditorTarget {
  versionId: string;
  versionShort: string;
  bookNr: number;
  bookName: string;
  chapter: number;
  verses: number[];
  verseText: string;
  existingBookmark?: Bookmark;
}

interface NoteEditorModalProps {
  target: NoteEditorTarget | null;
  onSave: (target: NoteEditorTarget, note: string, color: HighlightColor) => Promise<void>;
  onDelete?: (bookmarkId: number) => Promise<void>;
  onClose: () => void;
}

const HIGHLIGHT_OPTIONS: { id: HighlightColor; key: "note.colorNone" | "note.colorYellow" | "note.colorGreen" | "note.colorBlue" | "note.colorPeach" | "note.colorPink"; dot: string }[] = [
  { id: "", key: "note.colorNone", dot: "transparent" },
  { id: "yellow", key: "note.colorYellow", dot: "#FFFE00" },
  { id: "green", key: "note.colorGreen", dot: "#5DFF79" },
  { id: "blue", key: "note.colorBlue", dot: "#00D6FF" },
  { id: "purple", key: "note.colorPeach", dot: "#FFC66F" },
  { id: "pink", key: "note.colorPink", dot: "#FF95EF" },
];

function formatVerseRange(nums: number[]): string {
  if (nums.length === 0) return "";
  const sorted = [...nums].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  ranges.push(start === end ? `${start}` : `${start}-${end}`);
  return ranges.join(",");
}

function formatDateLocale(iso: string | undefined, locale: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(locale || undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function normalizeColor(raw?: string): HighlightColor {
  if (
    raw === "yellow" ||
    raw === "green" ||
    raw === "blue" ||
    raw === "purple" ||
    raw === "pink"
  ) {
    return raw;
  }
  return "";
}

export const NoteEditorModal: React.FC<NoteEditorModalProps> = ({
  target,
  onSave,
  onDelete,
  onClose,
}) => {
  const { t, lang } = useI18n();
  const [text, setText] = useState("");
  const [color, setColor] = useState<HighlightColor>("");
  const [expanded, setExpanded] = useState(false);
  const [showQuote, setShowQuote] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!target) return;
    setText(target.existingBookmark?.note ?? "");
    setColor(normalizeColor(target.existingBookmark?.color));
    setExpanded(false);
    setShowQuote(typeof window === "undefined" ? true : window.innerWidth >= 640);
    setSaving(false);
    setDeleting(false);
    setError(null);
    const t = window.setTimeout(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 40);
    return () => window.clearTimeout(t);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        handleSubmit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const stats = useMemo(() => {
    const trimmed = text.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    return { words, chars: text.length };
  }, [text]);

  if (!target) return null;

  const refLabel = `${target.bookName} ${target.chapter}:${formatVerseRange(target.verses)}`;
  const activeDot = HIGHLIGHT_OPTIONS.find((h) => h.id === color)?.dot ?? "transparent";
  const lastEdited = formatDateLocale(target.existingBookmark?.created_at, lang);

  const insertSnippet = (snippet: string, ensureLeadingNewline = false) => {
    const el = textareaRef.current;
    if (!el) {
      setText((prev) => `${prev}${ensureLeadingNewline && prev && !prev.endsWith("\n") ? "\n" : ""}${snippet}`);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const prefix =
      ensureLeadingNewline && before.length > 0 && !before.endsWith("\n") ? "\n" : "";
    const insertion = `${prefix}${snippet}`;
    const next = `${before}${insertion}${after}`;
    setText(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + insertion.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSubmit = async () => {
    if (saving || deleting) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(target, text, color);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("note.saveErr"));
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!target.existingBookmark || !onDelete || deleting || saving) return;
    setDeleting(true);
    setError(null);
    try {
      await onDelete(target.existingBookmark.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("note.deleteErr"));
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 pt-[env(safe-area-inset-top,0px)] backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Note sur ${refLabel}`}
    >
      <div
        className={`flex h-full max-h-full w-full flex-col overflow-hidden rounded-none border-0 transition-all sm:rounded-3xl sm:border ${
          expanded
            ? "sm:h-[90vh] sm:max-w-[1060px]"
            : "sm:h-[78vh] sm:max-h-[760px] sm:max-w-[740px]"
        }`}
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
          boxShadow: "var(--shadow-soft)",
        }}
      >
        {/* En-tête */}
        <div
          className="relative z-10 flex shrink-0 items-center justify-between gap-3 border-b px-3.5 py-2.5 sm:px-6 sm:py-3.5"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
            >
              <StickyNote className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-bold sm:text-lg">{refLabel}</h2>
                <span
                  className="rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {target.versionShort}
                </span>
              </div>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {lastEdited
                  ? t("note.editedLocal", { date: lastEdited })
                  : t("note.newLocal")}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="hidden h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/10 sm:flex"
              style={{ color: "var(--text-secondary)" }}
              title={expanded ? t("note.shrinkEditor") : t("note.expandEditor")}
              aria-label={expanded ? t("note.shrinkEditor") : t("note.expandEditor")}
            >
              {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/10"
              style={{ color: "var(--text-secondary)" }}
              aria-label={t("ai.close")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Corps scrollable / éditeur flexible */}
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain p-3.5 sm:gap-3 sm:p-5">
          {/* Citation du verset (repliable) */}
          {target.verseText && (
            <div
              className="shrink-0 overflow-hidden rounded-2xl border"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--bg-canvas)",
              }}
            >
              <button
                type="button"
                onClick={() => setShowQuote((q) => !q)}
                className="flex w-full items-center justify-between px-3.5 py-2 text-left text-[11px] font-semibold"
                style={{ color: "var(--text-secondary)" }}
              >
                <span className="flex items-center gap-1.5">
                  <Quote className="h-3 w-3" />
                  <span>{t("note.quotedPassage", { ref: refLabel })}</span>
                </span>
                {showQuote ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
              {showQuote && (
                <div
                  className="max-h-[104px] overflow-y-auto border-t px-4 py-2.5 font-serif-reader text-sm leading-relaxed"
                  style={{
                    borderColor: "var(--border-subtle)",
                    borderLeftWidth: "3px",
                    borderLeftColor: color ? activeDot : "var(--border-strong)",
                    color: "var(--text-body)",
                  }}
                >
                  « {target.verseText} »
                </div>
              )}
            </div>
          )}

          {/* Sélecteur de couleur + Barre d'outils rapide */}
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            {/* Pastilles surlignage */}
            <div className="flex items-center gap-1.5">
              <span
                className="mr-1 text-[11px] font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                {t("note.colorLabel")}
              </span>
              {HIGHLIGHT_OPTIONS.map((opt) => {
                const active = color === opt.id;
                const optLabel = t(opt.key);
                return (
                  <button
                    key={opt.id || "none"}
                    type="button"
                    onClick={() => setColor(opt.id)}
                    className="flex h-6 w-6 items-center justify-center rounded-full border transition-transform hover:scale-110"
                    style={{
                      backgroundColor: opt.dot === "transparent" ? "var(--bg-secondary)" : opt.dot,
                      borderColor: active ? "var(--inverse-bg-pure)" : "var(--border-subtle)",
                      boxShadow: active
                        ? "0 0 0 2px var(--bg-elevated), 0 0 0 3.5px var(--inverse-bg-pure)"
                        : "none",
                    }}
                    title={opt.id ? t("note.highlightIn", { color: optLabel }) : t("note.noHighlight")}
                    aria-label={optLabel}
                  >
                    {!opt.id && <X className="h-3 w-3" style={{ color: "var(--text-muted)" }} />}
                  </button>
                );
              })}
            </div>

            {/* Raccourcis d'insertion */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0">
              {[
                {
                  label: t("note.toolHeading"),
                  icon: Heading3,
                  action: () => insertSnippet("### ", true),
                },
                {
                  label: t("note.toolList"),
                  icon: List,
                  action: () => insertSnippet("• ", true),
                },
                {
                  label: t("note.toolNumber"),
                  icon: ListOrdered,
                  action: () => insertSnippet("1. ", true),
                },
                {
                  label: t("note.toolKeyIdea"),
                  icon: Lightbulb,
                  action: () => insertSnippet(`💡 ${t("note.toolKeyIdea")} : `, true),
                },
                {
                  label: t("note.toolApply"),
                  icon: Pin,
                  action: () => insertSnippet(`📌 ${t("note.toolApply")} : `, true),
                },
                {
                  label: t("note.toolPrayer"),
                  icon: Sparkles,
                  action: () => insertSnippet(`🙏 ${t("note.toolPrayer")} : `, true),
                },
                {
                  label: t("note.toolQuote"),
                  icon: Quote,
                  action: () => insertSnippet(`« ${target.verseText} » (${refLabel})\n`, true),
                },
              ].map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.label}
                    type="button"
                    onClick={tool.action}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition-colors hover:opacity-90 sm:h-7 sm:px-2"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      color: "var(--text-primary)",
                    }}
                    title={t("note.insertTip", { label: tool.label })}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" />
                    <span>{tool.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grande zone d'écriture */}
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("note.placeholder", { ref: refLabel })}
            className="min-h-[120px] w-full flex-1 resize-none rounded-2xl border p-3.5 text-[15px] leading-relaxed outline-none transition-colors focus:border-white/40 sm:min-h-[240px] sm:p-4"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-body)",
            }}
          />

          {error && (
            <p className="text-xs font-medium" style={{ color: "var(--accent)" }}>
              {error}
            </p>
          )}
        </div>

        {/* Pied de modale */}
        <div
          className="relative z-10 flex shrink-0 flex-col gap-2 border-t px-3.5 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-6 sm:py-3"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="flex items-center justify-between gap-2 sm:justify-start sm:gap-3">
            <span className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
              {t("note.stats", { words: stats.words, chars: stats.chars })}
            </span>
            {target.existingBookmark && onDelete && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting || saving}
                className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-colors hover:bg-white/10 disabled:opacity-50"
                style={{ color: "var(--accent)" }}
              >
                {deleting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                <span>{t("ai.delete")}</span>
              </button>
            )}
          </div>

          <div className="flex items-center justify-end gap-2">
            <span
              className="hidden text-[11px] sm:inline"
              style={{ color: "var(--text-muted)" }}
            >
              Ctrl+Enter
            </span>
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-full border px-4 text-xs font-semibold transition-colors hover:bg-white/10"
              style={{
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            >
              {t("ai.cancel")}
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving || deleting}
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-5 text-xs font-bold transition-transform active:scale-95 disabled:opacity-50"
              style={{
                backgroundColor: "var(--inverse-bg)",
                color: "var(--inverse-fg)",
              }}
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>{t("ai.save")}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
