import React, { useEffect, useRef, useState } from "react";
import { Loader2, LogIn, Search, Sparkles, X } from "./Icons";
import { api } from "../lib/api";
import { AiSearchPassage, cloudApi, CloudQuota } from "../lib/cloud";
import { SearchResult } from "../lib/types";
import { useI18n } from "../lib/i18n";

interface SearchModalProps {
  open: boolean;
  versionId: string;
  versionShortName: string;
  isSignedIn?: boolean;
  onOpenAuth?: () => void;
  onQuotaUpdated?: (quota: CloudQuota) => void;
  onJump: (bookNr: number, chapter: number, verse: number) => void;
  onClose: () => void;
}

const AI_EXAMPLES_FR = [
  "Paix dans l'angoisse",
  "Pardonner aux autres",
  "Foi et persévérance",
  "Sagesse dans les décisions",
];

const AI_EXAMPLES_EN = [
  "Peace in anxiety",
  "Forgiving others",
  "Faith and perseverance",
  "Wisdom for decisions",
];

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
  isSignedIn = false,
  onOpenAuth,
  onQuotaUpdated,
  onJump,
  onClose,
}) => {
  const { lang, meta, t } = useI18n();
  const isFr = lang === "fr";
  const [mode, setMode] = useState<"exact" | "ai">("exact");
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<"all" | "AT" | "NT">("all");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiSummary, setAiSummary] = useState("");
  const [aiPassages, setAiPassages] = useState<AiSearchPassage[]>([]);
  const [aiCached, setAiCached] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSearched, setAiSearched] = useState(false);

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
    if (!open || mode !== "exact") return;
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
  }, [open, mode, query, scope, versionId]);

  const runAiSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (q.length < 3) return;
    if (overrideQuery !== undefined) setQuery(overrideQuery);
    setMode("ai");
    setAiError(null);
    if (!isSignedIn) {
      setAiSearched(false);
      return;
    }
    setAiLoading(true);
    try {
      const res = await cloudApi.aiSearch({
        query: q,
        version_id: versionId,
        version_name: versionShortName,
        scope,
        language: meta.aiLanguage,
      });
      setAiSummary(res.summary);
      setAiPassages(res.passages);
      setAiCached(res.cached);
      setAiSearched(true);
      if (res.quota && onQuotaUpdated) onQuotaUpdated(res.quota);
    } catch (e) {
      setAiError(e instanceof Error ? e.message : isFr ? "Erreur de recherche IA." : "AI search error.");
      setAiPassages([]);
      setAiSummary("");
      setAiSearched(true);
    } finally {
      setAiLoading(false);
    }
  };

  if (!open) return null;

  const examples = isFr ? AI_EXAMPLES_FR : AI_EXAMPLES_EN;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-0 pt-0 sm:p-4 sm:pt-16"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex h-full w-full flex-col overflow-hidden border sm:h-auto sm:max-h-[80vh] sm:max-w-2xl sm:rounded-3xl"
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
          {mode === "ai" ? (
            <Sparkles className="h-5 w-5 shrink-0" style={{ color: "var(--blue)" }} />
          ) : (
            <Search className="h-5 w-5 shrink-0" style={{ color: "var(--text-muted)" }} />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && mode === "ai") {
                e.preventDefault();
                void runAiSearch();
              }
            }}
            placeholder={
              mode === "ai"
                ? isFr
                  ? "Pose un thème ou une question biblique…"
                  : "Search by Bible theme or question…"
                : t("search.placeholder", { version: versionShortName })
            }
            className="w-full bg-transparent text-sm outline-none sm:text-base"
            style={{ color: "var(--text-primary)" }}
          />
          {mode === "ai" && (
            <button
              type="button"
              onClick={() => void runAiSearch()}
              disabled={aiLoading || query.trim().length < 3}
              className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
              style={{ backgroundColor: "var(--blue)" }}
            >
              {isFr ? "Chercher" : "Search"}
            </button>
          )}
          {(loading || aiLoading) && (
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin"
              style={{ color: mode === "ai" ? "var(--blue)" : "var(--accent)" }}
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

        {/* Mode Texte exact / Recherche IA + Filtres AT/NT */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              className="mr-1 inline-flex rounded-full p-0.5"
              style={{ backgroundColor: "var(--bg-surface)" }}
            >
              <button
                type="button"
                onClick={() => setMode("exact")}
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors"
                style={{
                  backgroundColor: mode === "exact" ? "var(--bg-elevated)" : "transparent",
                  color: mode === "exact" ? "var(--text-primary)" : "var(--text-muted)",
                }}
              >
                <Search className="h-3.5 w-3.5" />
                <span>{isFr ? "Texte exact" : "Exact"}</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("ai")}
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors"
                style={{
                  backgroundColor: mode === "ai" ? "var(--blue-soft)" : "transparent",
                  color: mode === "ai" ? "var(--blue)" : "var(--text-muted)",
                }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{isFr ? "Recherche IA" : "AI Search"}</span>
              </button>
            </div>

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
          {mode === "exact" && searched && (
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
              {t("search.resultsCount", { count: results.length })}
              {results.length === 80 ? "+" : ""}
            </span>
          )}
          {mode === "ai" && aiSearched && aiPassages.length > 0 && (
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
              {aiPassages.length} {isFr ? "passages" : "passages"}
              {aiCached ? (isFr ? " • cache" : " • cached") : ""}
            </span>
          )}
        </div>

        {/* Résultats */}
        <div className="flex-1 overflow-y-auto p-3">
          {mode === "exact" ? (
            <>
              {!searched && !loading && (
                <div className="py-14 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                  {t("search.hint")}
                </div>
              )}

              {searched && results.length === 0 && !loading && (
                <div className="py-12 text-center">
                  <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                    {t("search.empty", { q: query })}
                  </p>
                  {query.trim().length >= 4 && (
                    <button
                      type="button"
                      onClick={() => void runAiSearch(query.trim())}
                      className="mt-4 inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold text-white"
                      style={{ backgroundColor: "var(--blue)" }}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {isFr
                          ? `Essayer la Recherche IA pour « ${query.trim()} »`
                          : `Try AI Search for “${query.trim()}”`}
                      </span>
                    </button>
                  )}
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
                      <span className="text-xs font-bold" style={{ color: "var(--blue)" }}>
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
            </>
          ) : (
            <div className="space-y-3">
              {!isSignedIn && (
                <div
                  className="rounded-2xl border p-5 text-center"
                  style={{
                    borderColor: "rgba(91, 151, 223, 0.3)",
                    backgroundColor: "var(--blue-soft)",
                  }}
                >
                  <Sparkles className="mx-auto mb-2 h-6 w-6" style={{ color: "var(--blue)" }} />
                  <p className="text-sm font-bold">
                    {isFr
                      ? "Connecte-toi pour utiliser la Recherche IA"
                      : "Sign in to use AI Bible Search"}
                  </p>
                  <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                    {isFr
                      ? "Décris une situation, un thème ou une question et obtiens les passages bibliques correspondants vérifiés."
                      : "Describe a situation, topic, or question to get verified matching Bible passages."}
                  </p>
                  {onOpenAuth && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAuth();
                      }}
                      className="mt-4 inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold text-white"
                      style={{ backgroundColor: "var(--blue)" }}
                    >
                      <LogIn className="h-3.5 w-3.5" />
                      <span>{isFr ? "Se connecter" : "Sign in"}</span>
                    </button>
                  )}
                </div>
              )}

              {isSignedIn && !aiSearched && !aiLoading && (
                <div className="py-6 text-center">
                  <p className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
                    {isFr
                      ? "Trouve des passages par thème, émotion ou question spirituelle"
                      : "Find passages by theme, feeling, or spiritual question"}
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {examples.map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => void runAiSearch(ex)}
                        className="rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors hover:opacity-90"
                        style={{
                          borderColor: "var(--border-subtle)",
                          backgroundColor: "var(--bg-surface)",
                          color: "var(--text-primary)",
                        }}
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {aiLoading && (
                <div className="flex flex-col items-center gap-2 py-12 text-sm" style={{ color: "var(--text-muted)" }}>
                  <Loader2 className="h-6 w-6 animate-spin" style={{ color: "var(--blue)" }} />
                  <span>{isFr ? "Recherche sémantique dans les Écritures…" : "Searching Scripture semantically…"}</span>
                </div>
              )}

              {aiError && !aiLoading && (
                <div
                  className="rounded-2xl border p-4 text-xs"
                  style={{
                    borderColor: "rgba(240,76,89,0.35)",
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--accent)",
                  }}
                >
                  {aiError}
                </div>
              )}

              {aiSearched && !aiLoading && !aiError && aiSummary && (
                <div
                  className="rounded-2xl border p-3.5 text-sm leading-relaxed"
                  style={{
                    borderColor: "rgba(91, 151, 223, 0.3)",
                    backgroundColor: "var(--blue-soft)",
                    color: "var(--text-body)",
                  }}
                >
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold" style={{ color: "var(--blue)" }}>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{isFr ? "Synthèse biblique" : "Biblical summary"}</span>
                  </div>
                  <p>{aiSummary}</p>
                </div>
              )}

              {aiSearched && !aiLoading && !aiError && aiPassages.length === 0 && (
                <div className="py-6 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                  {isFr
                    ? "Aucun passage exact retourné. Essaie de reformuler ta question."
                    : "No verified passages returned. Try rephrasing your question."}
                </div>
              )}

              <div className="space-y-2">
                {aiPassages.map((p, i) => (
                  <button
                    key={`${p.book_nr}-${p.chapter}-${p.verse}-${i}`}
                    type="button"
                    onClick={() => {
                      onJump(p.book_nr, p.chapter, p.verse);
                      onClose();
                    }}
                    className="w-full rounded-2xl border p-3.5 text-left transition-colors hover:opacity-95"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold" style={{ color: "var(--blue)" }}>
                        {p.reference}
                      </span>
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: "var(--bg-elevated)",
                          color: "var(--text-muted)",
                        }}
                      >
                        {p.testament}
                      </span>
                    </div>
                    {p.text && (
                      <p
                        className="font-serif-reader text-sm leading-relaxed"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {p.text}
                      </p>
                    )}
                    {p.reason && (
                      <p className="mt-1.5 text-[11px] italic" style={{ color: "var(--text-secondary)" }}>
                        {p.reason}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
