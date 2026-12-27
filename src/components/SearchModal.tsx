import React, { useEffect, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { api } from "../lib/api";
import { SearchResult } from "../lib/types";
import { useI18n } from "../lib/i18n";

interface SearchModalProps {
  open: boolean;
  versionId: string;
  versionShortName: string;
  onJump: (bookNr: number, chapter: number, verse: number) => void;
  onClose: () => void;
}

function highlightText(text: string, query: string): React.ReactNode {
  const words = query
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((w) => w.length >= 2);
  if (words.length === 0) return text;
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${escaped.join("|")})`, "gi");
  const parts = text.split(re);
  return parts.map((part, idx) =>
    re.test(part) ? (
      <mark
        key={idx}
        className="rounded px-0.5 font-semibold"
        style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
      >
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

export const SearchModal: React.FC<SearchModalProps> = ({
  open,
  versionId,
  versionShortName,
  onJump,
  onClose,
}) => {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<"all" | "AT" | "NT">("all");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearched(false);
      setLoading(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.searchVerses(versionId, q, scope, 80);
        setResults(res);
        setSearched(true);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [open, query, scope, versionId]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-0 pt-0 sm:p-4 sm:pt-16"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex h-full w-full flex-col overflow-hidden border sm:h-auto sm:max-h-[78vh] sm:max-w-2xl sm:rounded-3xl"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
          boxShadow: "var(--shadow-soft)",
        }}
      >
        <div
          className="flex items-center gap-2 border-b px-4 py-3"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <Search className="h-5 w-5 shrink-0" style={{ color: "var(--text-muted)" }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("search.placeholder", { version: versionShortName })}
            className="w-full bg-transparent text-sm outline-none sm:text-base"
            style={{ color: "var(--text-primary)" }}
          />
          {loading && (
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin"
              style={{ color: "var(--accent)" }}
            />
          )}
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

        {/* Filtres */}
        <div
          className="flex items-center justify-between border-b px-4 py-2"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex gap-1.5">
            {(
              [
                ["all", t("search.scopeAll")],
                ["AT", t("search.scopeOT")],
                ["NT", t("search.scopeNT")],
              ] as const
            ).map(([id, label]) => {
              const active = scope === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setScope(id)}
                  className="rounded-full px-3 py-1 text-xs font-semibold transition-colors"
                  style={{
                    backgroundColor: active ? "var(--accent)" : "var(--bg-surface)",
                    color: active ? "#fff" : "var(--text-secondary)",
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {searched && (
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
              {t("search.resultsCount", { count: results.length })}
              {results.length === 80 ? "+" : ""}
            </span>
          )}
        </div>

        {/* Résultats */}
        <div className="flex-1 overflow-y-auto p-3">
          {!searched && !loading && (
            <div className="py-14 text-center text-sm" style={{ color: "var(--text-muted)" }}>
              {t("search.hint")}
            </div>
          )}

          {searched && results.length === 0 && !loading && (
            <div className="py-14 text-center text-sm" style={{ color: "var(--text-muted)" }}>
              {t("search.empty", { q: query })}
            </div>
          )}

          <div className="space-y-1.5">
            {results.map((r, i) => (
              <button
                key={`${r.book_nr}-${r.chapter}-${r.verse}-${i}`}
                type="button"
                onClick={() => {
                  onJump(r.book_nr, r.chapter, r.verse);
                  onClose();
                }}
                className="w-full rounded-2xl p-3 text-left transition-colors"
                style={{ backgroundColor: "var(--bg-surface)" }}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span
                    className="text-xs font-bold"
                    style={{ color: "var(--blue)" }}
                  >
                    {r.book_name} {r.chapter}:{r.verse}
                  </span>
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor: "var(--bg-elevated)",
                      color: "var(--text-muted)",
                    }}
                  >
                    {r.testament}
                  </span>
                </div>
                <p
                  className="font-serif-reader text-sm leading-relaxed"
                  style={{ color: "var(--text-primary)" }}
                >
                  {highlightText(r.text, query)}
                </p>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
