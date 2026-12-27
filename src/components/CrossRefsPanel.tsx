import React, { useEffect, useState } from "react";
import { ArrowRight, Link2, Loader2, X } from "lucide-react";
import { api } from "../lib/api";
import { CrossReferenceItem } from "../lib/types";
import { useI18n } from "../lib/i18n";

interface CrossRefsPanelProps {
  open: boolean;
  versionId: string;
  bookNr: number;
  bookName: string;
  chapter: number;
  verse: number | null;
  onJump: (bookNr: number, chapter: number, verse: number) => void;
  onClose: () => void;
}

export const CrossRefsPanel: React.FC<CrossRefsPanelProps> = ({
  open,
  versionId,
  bookNr,
  bookName,
  chapter,
  verse,
  onJump,
  onClose,
}) => {
  const { t } = useI18n();
  const [refs, setRefs] = useState<CrossReferenceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !verse) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getCrossReferences(versionId, bookNr, chapter, verse, 30)
      .then((list) => {
        if (!cancelled) setRefs(list);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : t("common.errorLoad"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, versionId, bookNr, chapter, verse]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !verse) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-stretch sm:justify-end"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="flex max-h-[82vh] w-full flex-col overflow-hidden rounded-t-3xl border sm:h-full sm:max-h-none sm:max-w-md sm:rounded-none sm:border-l sm:border-t-0"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
          boxShadow: "var(--shadow-soft)",
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3.5"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Link2 className="h-4 w-4 shrink-0" style={{ color: "var(--blue)" }} />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold sm:text-base">
                {t("crossrefs.title", { ref: `${bookName} ${chapter}:${verse}` })}
              </h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {t("crossrefs.sub")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
            style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-secondary)" }}
            aria-label={t("ai.close")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 gap-2">
              <Loader2 className="h-5 w-5 animate-spin" style={{ color: "var(--blue)" }} />
              <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                {t("crossrefs.loading")}
              </span>
            </div>
          ) : error ? (
            <p className="py-12 text-center text-sm" style={{ color: "var(--accent)" }}>
              {error}
            </p>
          ) : refs.length === 0 ? (
            <p className="py-14 text-center text-sm" style={{ color: "var(--text-muted)" }}>
              {t("crossrefs.empty")}
            </p>
          ) : (
            <div className="space-y-2.5">
              {refs.map((r, i) => {
                const label =
                  r.to_verse_end > r.to_verse_start
                    ? `${r.to_book_name} ${r.to_chapter}:${r.to_verse_start}-${r.to_verse_end}`
                    : `${r.to_book_name} ${r.to_chapter}:${r.to_verse_start}`;
                return (
                  <div
                    key={`${r.to_book}-${r.to_chapter}-${r.to_verse_start}-${i}`}
                    className="rounded-2xl border p-3 transition-colors"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold" style={{ color: "var(--blue)" }}>
                        {label}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: "var(--bg-elevated)",
                          color: "var(--text-muted)",
                        }}
                        title="Score de pertinence communautaire"
                      >
                        {t("crossrefs.linksCount", { count: r.votes })}
                      </span>
                    </div>
                    <p
                      className="font-serif-reader text-sm leading-relaxed"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {r.text}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onJump(r.to_book, r.to_chapter, r.to_verse_start);
                        onClose();
                      }}
                      className="mt-2.5 inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-opacity hover:opacity-85"
                      style={{
                        backgroundColor: "var(--blue-soft)",
                        color: "var(--blue)",
                      }}
                    >
                      <span>{t("crossrefs.goToPassage")}</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
