import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignJustify,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Globe,
  Headphones,
  Link2,
  Loader2,
  Plus,
  Sparkles,
  StickyNote,
  X,
} from "lucide-react";
import {
  Bookmark,
  ChapterRef,
  ChapterResponse,
  HighlightColor,
  ReaderSettings,
  VersionInfo,
} from "../lib/types";
import { useI18n } from "../lib/i18n";

interface ReaderProps {
  chapter: ChapterResponse | null;
  parallelChapters: ChapterResponse[];
  parallelLoading: boolean;
  parallelEnabled: boolean;
  versions: VersionInfo[];
  loading: boolean;
  settings: ReaderSettings;
  bookmarksByVerse: Map<number, Bookmark>;
  flashVerse: number | null;
  selectAllSignal?: number;
  activeAudioVerse?: number | null;
  audioVisible: boolean;
  onNavigate: (target: ChapterRef) => void;
  onOpenCrossRefs: (verse: number) => void;
  onOpenNoteEditor: (verses: number[]) => void;
  onOpenAiStudy: (verses: number[]) => void;
  onOpenAiStudyChapter: () => void;
  onPlayFromVerse: (verse: number) => void;
  onCompareVerses: (verses: number[]) => void;
  onSaveBookmark: (verseNum: number, note?: string, color?: HighlightColor) => Promise<void>;
  onChangeVersion: (id: string) => void;
  onChangeParallelVersion: (extraIndex: number, id: string) => void;
  onAddParallelVersion: () => void;
  onRemoveParallelVersion: (extraIndex: number) => void;
  onMoveColumnLeft: (colIndex: number) => void;
  onCloseParallel: () => void;
  onOpenVersionsModal: () => void;
  activeGoalFooter?: {
    title: string;
    isDone: boolean;
    nextLabel: string | null;
    onCompleteAndNext: () => void;
  } | null;
}

const COLUMN_ACCENTS = [
  "var(--accent)",
  "var(--blue)",
  "var(--green)",
  "#c084fc",
  "#f59e0b",
  "#06b6d4",
  "#ec4899",
  "#84cc16",
];

const HIGHLIGHT_SWATCHES: { id: Exclude<HighlightColor, "">; key: "note.colorYellow" | "note.colorGreen" | "note.colorBlue" | "note.colorPeach" | "note.colorPink"; dot: string }[] = [
  { id: "yellow", key: "note.colorYellow", dot: "#FFFE00" },
  { id: "green", key: "note.colorGreen", dot: "#5DFF79" },
  { id: "blue", key: "note.colorBlue", dot: "#00D6FF" },
  { id: "purple", key: "note.colorPeach", dot: "#FFC66F" },
  { id: "pink", key: "note.colorPink", dot: "#FF95EF" },
];

function formatVerseSelection(nums: number[]): string {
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

export const Reader: React.FC<ReaderProps> = ({
  chapter,
  parallelChapters,
  parallelLoading,
  parallelEnabled,
  versions,
  loading,
  settings,
  bookmarksByVerse,
  flashVerse,
  selectAllSignal = 0,
  activeAudioVerse,
  audioVisible,
  onNavigate,
  onOpenCrossRefs,
  onOpenNoteEditor,
  onOpenAiStudy,
  onOpenAiStudyChapter,
  onPlayFromVerse,
  onCompareVerses,
  onSaveBookmark,
  onChangeVersion,
  onChangeParallelVersion,
  onAddParallelVersion,
  onRemoveParallelVersion,
  onMoveColumnLeft,
  onCloseParallel,
  onOpenVersionsModal,
  activeGoalFooter,
}) => {
  const { t } = useI18n();
  const [selectedVerses, setSelectedVerses] = useState<number[]>([]);
  const [parallelViewMode, setParallelViewMode] = useState<"aligned" | "columns">("aligned");
  const [copied, setCopied] = useState(false);
  const [scrollNav, setScrollNav] = useState({ canLeft: false, canRight: false });

  const parallelScrollRef = useRef<HTMLDivElement>(null);
  const selectedSet = useMemo(() => new Set(selectedVerses), [selectedVerses]);
  const allVerseNums = useMemo(
    () => (chapter ? chapter.verses.map((v) => v.verse) : []),
    [chapter],
  );
  const isWholeChapterSelected =
    allVerseNums.length > 0 && selectedVerses.length === allVerseNums.length;

  const toggleSelectAllChapter = useCallback(() => {
    if (allVerseNums.length === 0) return;
    setSelectedVerses((prev) => (prev.length === allVerseNums.length ? [] : allVerseNums));
  }, [allVerseNums]);

  const isParallelReady = parallelEnabled && Boolean(chapter) && parallelChapters.length > 0;
  const parallelCols = useMemo(
    () => (isParallelReady && chapter ? [chapter, ...parallelChapters] : []),
    [isParallelReady, chapter, parallelChapters],
  );

  const updateScrollNav = useCallback(() => {
    const el = parallelScrollRef.current;
    if (!el) {
      setScrollNav({ canLeft: false, canRight: false });
      return;
    }
    const maxScroll = el.scrollWidth - el.clientWidth;
    setScrollNav({
      canLeft: el.scrollLeft > 4,
      canRight: maxScroll - el.scrollLeft > 4,
    });
  }, []);

  useEffect(() => {
    const raf = window.requestAnimationFrame(updateScrollNav);
    window.addEventListener("resize", updateScrollNav);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", updateScrollNav);
    };
  }, [updateScrollNav, parallelCols.length, parallelViewMode]);

  const scrollParallelBy = (delta: number) => {
    parallelScrollRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  const scrollToColumn = (idx: number) => {
    const container = parallelScrollRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-parallel-col="${idx}"]`);
    target?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
  };

  useEffect(() => {
    setSelectedVerses([]);
  }, [chapter?.version_id, chapter?.book_nr, chapter?.chapter]);

  useEffect(() => {
    if (selectAllSignal <= 0 || allVerseNums.length === 0) return;
    setSelectedVerses(allVerseNums);
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // ignore
    }
  }, [selectAllSignal, allVerseNums]);

  useEffect(() => {
    if (selectedVerses.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedVerses([]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedVerses.length]);

  useEffect(() => {
    if (!flashVerse || !chapter) return;
    const t = window.setTimeout(() => {
      const el = document.getElementById(`verse-${flashVerse}`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
    return () => window.clearTimeout(t);
  }, [flashVerse, chapter]);

  const toggleVerse = (vNum: number) => {
    setSelectedVerses((prev) =>
      prev.includes(vNum) ? prev.filter((x) => x !== vNum) : [...prev, vNum].sort((a, b) => a - b),
    );
  };

  const handleCopy = async () => {
    if (!chapter || selectedVerses.length === 0) return;
    const sorted = [...selectedVerses].sort((a, b) => a - b);
    const joinVerses = (col: ChapterResponse) =>
      sorted
        .map((vn) => {
          const t = col.verses.find((v) => v.verse === vn)?.text;
          if (!t) return null;
          return isWholeChapterSelected ? `${vn}. ${t}` : t;
        })
        .filter(Boolean)
        .join(" ");
    const leftLines = joinVerses(chapter);
    const refLabel = isWholeChapterSelected
      ? `${chapter.book_name} ${chapter.chapter}`
      : `${chapter.book_name} ${chapter.chapter}:${formatVerseSelection(sorted)}`;

    let text = `« ${leftLines} » — ${refLabel} (${chapter.version_short_name})`;
    if (parallelCols.length > 1) {
      const blocks = parallelCols
        .map((col) => {
          const lines = joinVerses(col);
          return lines ? `• ${col.version_short_name} : « ${lines} »` : null;
        })
        .filter(Boolean);
      if (blocks.length > 0) {
        text = `${refLabel}\n${blocks.join("\n")}`;
      }
    }

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleHighlight = async (color: Exclude<HighlightColor, "">) => {
    if (selectedVerses.length === 0) return;
    const firstColor = bookmarksByVerse.get(selectedVerses[0])?.color ?? "";
    const nextColor: HighlightColor = firstColor === color ? "" : color;
    for (const vn of selectedVerses) {
      await onSaveBookmark(vn, undefined, nextColor);
    }
  };

  const alignedRows = useMemo(() => {
    if (parallelCols.length < 2) return [];
    const maps = parallelCols.map((col) => new Map(col.verses.map((v) => [v.verse, v.text])));
    const allNums = new Set<number>();
    for (const m of maps) {
      for (const k of m.keys()) allNums.add(k);
    }
    return Array.from(allNums)
      .sort((a, b) => a - b)
      .map((num) => ({
        verse: num,
        texts: maps.map((m) => m.get(num) ?? ""),
      }));
  }, [parallelCols]);

  const fontClass = settings.font === "serif" ? "font-serif-reader" : "font-sans-reader";

  const renderVersesBlock = (data: ChapterResponse, interactive: boolean) => {
    const isRtl = data.direction?.toUpperCase() === "RTL";
    return (
      <div
        dir={isRtl ? "rtl" : "ltr"}
        className={`${fontClass} ${isRtl ? "text-right" : ""} ${
          settings.layout === "paragraph" && !isRtl ? "indent-6" : ""
        }`}
        style={{
          fontSize: `${settings.fontSize}px`,
          lineHeight: settings.lineHeight,
          color: "var(--text-body)",
        }}
      >
        {data.verses.map((v) => {
          const isSelected = interactive && selectedSet.has(v.verse);
          const bm = interactive ? bookmarksByVerse.get(v.verse) : undefined;
          const hlClass = bm?.color ? `hl-${bm.color}` : "";
          const isFlashing = interactive && flashVerse === v.verse;
          const isAudioActive = interactive && activeAudioVerse === v.verse;

          const cls = [
            interactive ? "verse-item" : "",
            hlClass,
            isAudioActive ? "verse-audio-active" : "",
            isSelected ? "verse-selected" : "",
            isFlashing ? "verse-flash" : "",
            settings.layout === "verses" ? "block py-1.5" : "inline",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <span
              key={v.verse}
              id={interactive ? `verse-${v.verse}` : undefined}
              className={cls}
              onClick={interactive ? () => toggleVerse(v.verse) : undefined}
            >
              {settings.showVerseNumbers && <sup className="verse-number">{v.verse}</sup>}
              <span>{v.text}</span>
              {bm?.note?.trim() && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenNoteEditor([v.verse]);
                  }}
                  className="ml-1 inline-flex h-4 w-4 -translate-y-0.5 items-center justify-center rounded align-middle transition-transform hover:scale-110"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--accent)",
                  }}
                  title="Lire / modifier la note"
                  aria-label={`Ouvrir la note du verset ${v.verse}`}
                >
                  <StickyNote className="h-2.5 w-2.5" />
                </button>
              )}
              {settings.layout === "paragraph" ? " " : null}
            </span>
          );
        })}
      </div>
    );
  };

  const activeColor =
    selectedVerses.length > 0 ? (bookmarksByVerse.get(selectedVerses[0])?.color ?? "") : "";
  const parallelTemplate = `repeat(${Math.max(1, parallelCols.length)}, minmax(0, 1fr))`;
  const parallelInnerMinWidth = `calc(${Math.max(1, parallelCols.length)} * var(--parallel-col-min, 275px))`;
  const parallelMaxWidthClass =
    parallelCols.length >= 4
      ? "max-w-[1460px]"
      : parallelCols.length === 3
        ? "max-w-[1260px]"
        : "max-w-[980px]";
  const parallelArrowsMaxWidthClass =
    parallelCols.length >= 4
      ? "max-w-[1520px]"
      : parallelCols.length === 3
        ? "max-w-[1320px]"
        : "max-w-[1040px]";

  const renderColumnControls = (col: ChapterResponse, idx: number) => (
    <div className="flex min-w-0 items-center gap-1.5">
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: COLUMN_ACCENTS[idx % COLUMN_ACCENTS.length] }}
      />
      <select
        value={col.version_id}
        onChange={(e) =>
          idx === 0 ? onChangeVersion(e.target.value) : onChangeParallelVersion(idx - 1, e.target.value)
        }
        className="h-8 min-w-0 flex-1 rounded-lg border px-2 text-xs font-semibold outline-none"
        style={{
          backgroundColor: "var(--bg-secondary)",
          borderColor: "var(--border-subtle)",
          color: "var(--text-primary)",
        }}
        aria-label={`Version de la colonne ${idx + 1}`}
      >
        {versions.map((v) => (
          <option key={v.id} value={v.id}>
            [{v.language.toUpperCase()}] {v.short_name} — {v.name}
          </option>
        ))}
      </select>
      {idx > 0 && (
        <>
          <button
            type="button"
            onClick={() => onMoveColumnLeft(idx)}
            className="flex h-8 w-7 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/10"
            style={{ backgroundColor: "var(--bg-secondary)", color: "var(--text-secondary)" }}
            title={t("reader.moveLeftTip")}
            aria-label={t("reader.moveLeftTip")}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onRemoveParallelVersion(idx - 1)}
            className="flex h-8 w-7 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/10"
            style={{ backgroundColor: "var(--bg-secondary)", color: "var(--text-secondary)" }}
            title={t("reader.removeColTip")}
            aria-label={t("reader.removeColTip")}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </div>
  );

  return (
    <main
      className={`relative flex-1 min-w-0 px-3 sm:px-6 ${
        audioVisible ? "pb-40 lg:pb-36" : "pb-20 lg:pb-16"
      }`}
    >
      <div
        className={`mx-auto w-full min-w-0 transition-all ${
          isParallelReady ? parallelMaxWidthClass : "max-w-[600px]"
        }`}
      >
        {loading && !chapter ? (
          <div className="flex flex-col items-center justify-center py-28 gap-3">
            <Loader2 className="h-7 w-7 animate-spin" style={{ color: "var(--accent)" }} />
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              {t("reader.loading")}
            </p>
          </div>
        ) : !chapter ? (
          <div className="py-28 text-center">
            <p className="text-base font-semibold">{t("reader.noChapter")}</p>
          </div>
        ) : (
          <>
            {/* Grand titre serif centré (cliquable pour sélectionner tout le chapitre) */}
            <div className="flex justify-center">
              <button
                type="button"
                onClick={toggleSelectAllChapter}
                className={`font-serif-reader rounded-2xl px-4 py-1.5 text-center font-bold leading-[1.15] tracking-tight transition-colors hover:bg-white/5 ${
                  isParallelReady
                    ? "my-6 text-[28px] sm:my-8 sm:text-[34px]"
                    : "my-8 text-[32px] sm:my-12 sm:text-[39px]"
                }`}
                style={{
                  color: "var(--text-body)",
                  backgroundColor: isWholeChapterSelected ? "var(--blue-soft)" : "transparent",
                }}
                title={
                  isWholeChapterSelected
                    ? t("reader.deselectAllTip")
                    : t("reader.selectAllTip")
                }
                aria-pressed={isWholeChapterSelected}
              >
                {chapter.book_name} {chapter.chapter}
              </button>
            </div>

            {/* Barre sticky de contrôle du Mode Parallèle (épurée, 2 fines rangées alignées) */}
            {isParallelReady && parallelCols.length > 1 && (
              <div
                className="sticky top-[56px] z-20 mb-4 overflow-hidden rounded-2xl border backdrop-blur-md lg:top-[76px]"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--bg-elevated) 94%, transparent)",
                  borderColor: "var(--border-subtle)",
                  boxShadow: "0 10px 28px rgba(0,0,0,0.24)",
                }}
              >
                {/* Rangée 1 : Titre + badge compteur | Actions harmonisées en pilules */}
                <div className="flex items-center justify-between gap-2 px-3 py-2 sm:px-4">
                  <div className="flex min-w-0 items-center gap-2">
                    <Columns2
                      className="h-4 w-4 shrink-0"
                      style={{ color: "var(--text-secondary)" }}
                    />
                    <span
                      className="truncate text-xs font-bold tracking-tight sm:text-[13px]"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {t("reader.comparison")}
                    </span>
                    <span
                      className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums"
                      style={{
                        backgroundColor: "var(--bg-secondary)",
                        color: "var(--text-primary)",
                      }}
                    >
                      {parallelCols.length}
                    </span>
                    {parallelLoading && (
                      <Loader2
                        className="h-3.5 w-3.5 shrink-0 animate-spin"
                        style={{ color: "var(--accent)" }}
                      />
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {/* Switch segmenté Verset | Continu */}
                    <div
                      className="flex h-8 items-center rounded-full p-0.5"
                      style={{ backgroundColor: "var(--bg-secondary)" }}
                    >
                      <button
                        type="button"
                        onClick={() => setParallelViewMode("aligned")}
                        className="flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold transition-all"
                        style={{
                          backgroundColor:
                            parallelViewMode === "aligned"
                              ? "var(--inverse-bg-pure)"
                              : "transparent",
                          color:
                            parallelViewMode === "aligned"
                              ? "var(--inverse-fg)"
                              : "var(--text-secondary)",
                        }}
                        title={t("reader.alignedTip")}
                        aria-label={t("reader.alignedTip")}
                      >
                        <AlignJustify className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">{t("reader.verse")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setParallelViewMode("columns")}
                        className="flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold transition-all"
                        style={{
                          backgroundColor:
                            parallelViewMode === "columns"
                              ? "var(--inverse-bg-pure)"
                              : "transparent",
                          color:
                            parallelViewMode === "columns"
                              ? "var(--inverse-fg)"
                              : "var(--text-secondary)",
                        }}
                        title={t("reader.columnsTip")}
                        aria-label={t("reader.columnsTip")}
                      >
                        <Columns2 className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">{t("reader.continuous")}</span>
                      </button>
                    </div>

                    {/* Ajouter une version */}
                    <button
                      type="button"
                      onClick={onAddParallelVersion}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-bold transition-transform hover:opacity-90 active:scale-95 sm:px-3"
                      style={{
                        backgroundColor: "var(--inverse-bg)",
                        color: "var(--inverse-fg)",
                      }}
                      title={t("reader.addVersionTip")}
                      aria-label={t("reader.addVersionTip")}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{t("reader.add")}</span>
                    </button>

                    {/* Catalogue langues */}
                    <button
                      type="button"
                      onClick={onOpenVersionsModal}
                      className="inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-full border text-xs font-semibold transition-colors hover:bg-white/10 sm:w-auto sm:px-3"
                      style={{
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                      }}
                      title={t("topbar.changeVersionTip")}
                      aria-label={t("topbar.versionsAndLangs")}
                    >
                      <Globe className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{t("reader.languages")}</span>
                    </button>

                    {/* Fermer */}
                    <button
                      type="button"
                      onClick={onCloseParallel}
                      className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/10"
                      style={{ color: "var(--text-secondary)" }}
                      title={t("topbar.exitParallel")}
                      aria-label={t("topbar.exitParallel")}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Rangée 2 : Bandeau horizontal défilable des versions + flèches */}
                <div
                  className="flex items-center gap-2 border-t px-3 py-1.5 sm:px-4"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "color-mix(in srgb, var(--bg-canvas) 45%, transparent)",
                  }}
                >
                  <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
                    {parallelCols.map((col, idx) => (
                      <button
                        key={`${col.version_id}-${idx}`}
                        type="button"
                        onClick={() => scrollToColumn(idx)}
                        className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-semibold transition-colors hover:border-white/30"
                        style={{
                          borderColor: "var(--border-subtle)",
                          backgroundColor: "var(--bg-elevated)",
                          color: "var(--text-primary)",
                        }}
                        title={col.version_name}
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: COLUMN_ACCENTS[idx % COLUMN_ACCENTS.length] }}
                        />
                        <span>{col.version_short_name}</span>
                      </button>
                    ))}
                  </div>

                  {(scrollNav.canLeft || scrollNav.canRight) && (
                    <div
                      className="flex shrink-0 items-center gap-1 border-l pl-2"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <button
                        type="button"
                        onClick={() => scrollParallelBy(-340)}
                        disabled={!scrollNav.canLeft}
                        className="flex h-7 w-7 items-center justify-center rounded-full border transition-colors hover:bg-white/10 disabled:opacity-30"
                        style={{
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-primary)",
                        }}
                        title={t("reader.scrollLeftTip")}
                        aria-label={t("reader.scrollLeftTip")}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollParallelBy(340)}
                        disabled={!scrollNav.canRight}
                        className="flex h-7 w-7 items-center justify-center rounded-full border transition-colors hover:bg-white/10 disabled:opacity-30"
                        style={{
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-primary)",
                        }}
                        title={t("reader.scrollRightTip")}
                        aria-label={t("reader.scrollRightTip")}
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Texte (simple ou parallèle 2 à 4 colonnes avec scroll horizontal fluide) */}
            {isParallelReady && parallelCols.length > 1 ? (
              parallelViewMode === "aligned" ? (
                /* Comparaison synchronisée verset par verset */
                <div
                  ref={parallelScrollRef}
                  onScroll={updateScrollNav}
                  className="parallel-scroll parallel-grid rounded-2xl border"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "color-mix(in srgb, var(--bg-elevated) 42%, transparent)",
                  }}
                >
                  <div className="w-full" style={{ minWidth: parallelInnerMinWidth }}>
                    {/* En-tête des colonnes aligné à la grille des versets */}
                    <div
                      className="grid border-b"
                      style={{
                        gridTemplateColumns: parallelTemplate,
                        backgroundColor: "var(--bg-elevated)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      {parallelCols.map((col, idx) => (
                        <div
                          key={`${col.version_id}-${idx}`}
                          data-parallel-col={idx}
                          className={`min-w-0 px-3.5 py-2.5 ${idx > 0 ? "border-l" : ""}`}
                          style={{ borderColor: "var(--border-subtle)" }}
                        >
                          {renderColumnControls(col, idx)}
                        </div>
                      ))}
                    </div>

                    <div>
                      {alignedRows.map((row) => {
                        const isSelected = selectedSet.has(row.verse);
                        const bm = bookmarksByVerse.get(row.verse);
                        const hlClass = bm?.color ? `hl-${bm.color}` : "";
                        const isFlashing = flashVerse === row.verse;
                        const isAudioActive = activeAudioVerse === row.verse;

                        return (
                          <div
                            key={row.verse}
                            id={`verse-${row.verse}`}
                            onClick={() => toggleVerse(row.verse)}
                            className={`grid cursor-pointer border-b transition-colors last:border-b-0 ${
                              isFlashing ? "verse-flash" : ""
                            } ${isAudioActive ? "verse-audio-active" : ""} ${hlClass}`}
                            style={{
                              gridTemplateColumns: parallelTemplate,
                              borderColor: "var(--border-subtle)",
                              backgroundColor: isSelected ? "rgba(255,255,255,0.06)" : undefined,
                            }}
                          >
                            {parallelCols.map((col, idx) => {
                              const isRtl = col.direction?.toUpperCase() === "RTL";
                              return (
                                <div
                                  key={`${col.version_id}-${idx}-${row.verse}`}
                                  dir={isRtl ? "rtl" : "ltr"}
                                  className={`min-w-0 px-3 py-2.5 sm:px-4 sm:py-3 ${
                                    idx > 0 ? "border-l" : ""
                                  } ${fontClass} ${isRtl ? "text-right" : ""} ${
                                    isSelected ? "verse-selected" : ""
                                  }`}
                                  style={{
                                    borderColor: "var(--border-subtle)",
                                    fontSize: `${settings.fontSize}px`,
                                    lineHeight: Math.min(settings.lineHeight, 1.75),
                                    color: "var(--text-body)",
                                  }}
                                >
                                  {settings.showVerseNumbers && (
                                    <sup className="verse-number">{row.verse}</sup>
                                  )}
                                  <span>{row.texts[idx] || "—"}</span>
                                  {idx === 0 && bm?.note?.trim() && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenNoteEditor([row.verse]);
                                      }}
                                      className="ml-1 inline-flex h-4 w-4 -translate-y-0.5 items-center justify-center rounded align-middle transition-transform hover:scale-110"
                                      style={{
                                        backgroundColor: "var(--accent-soft)",
                                        color: "var(--accent)",
                                      }}
                                      title="Lire / modifier la note"
                                      aria-label={`Ouvrir la note du verset ${row.verse}`}
                                    >
                                      <StickyNote className="h-2.5 w-2.5" />
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                /* Mode colonnes continues avec scroll horizontal */
                <div
                  ref={parallelScrollRef}
                  onScroll={updateScrollNav}
                  className="parallel-scroll parallel-grid pb-2"
                >
                  <div
                    className="grid w-full gap-3.5"
                    style={{
                      minWidth: parallelInnerMinWidth,
                      gridTemplateColumns: parallelTemplate,
                    }}
                  >
                    {parallelCols.map((col, idx) => (
                      <section
                        key={`${col.version_id}-${idx}`}
                        data-parallel-col={idx}
                        className="min-w-0 rounded-2xl border p-4 sm:p-5"
                        style={{
                          borderColor: "var(--border-subtle)",
                          backgroundColor: "color-mix(in srgb, var(--bg-elevated) 40%, transparent)",
                        }}
                      >
                        <div
                          className="mb-3 border-b pb-2.5"
                          style={{ borderColor: "var(--border-subtle)" }}
                        >
                          {renderColumnControls(col, idx)}
                        </div>
                        {renderVersesBlock(col, idx === 0)}
                      </section>
                    ))}
                  </div>
                </div>
              )
            ) : (
              <article>{renderVersesBlock(chapter, true)}</article>
            )}

            {/* Validation discrète de fin de chapitre pour l'objectif actif */}
            {activeGoalFooter && (
              <div
                className="mt-10 flex flex-col items-center gap-2 rounded-2xl border p-4 text-center sm:flex-row sm:justify-between sm:text-left"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--green)",
                }}
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: "var(--green)" }}>
                    {t("reader.goalLabel", { title: activeGoalFooter.title })}
                  </div>
                  <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    {activeGoalFooter.isDone
                      ? t("reader.goalAlreadyRead")
                      : t("reader.goalFinishHint")}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={activeGoalFooter.onCompleteAndNext}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-bold text-white transition-transform hover:opacity-90 active:scale-95"
                  style={{ backgroundColor: "var(--green)" }}
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>
                    {activeGoalFooter.nextLabel
                      ? activeGoalFooter.isDone
                        ? t("reader.goalGoNext", { next: activeGoalFooter.nextLabel })
                        : t("reader.goalMarkNext", { next: activeGoalFooter.nextLabel })
                      : t("reader.goalComplete")}
                  </span>
                </button>
              </div>
            )}

            {/* Carte discrète d'étude IA du chapitre entier */}
            <div
              className="mt-6 flex flex-col items-center gap-3 rounded-2xl border p-4 text-center sm:flex-row sm:justify-between sm:text-left"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
                >
                  <Sparkles className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold" style={{ color: "var(--text-primary)" }}>
                    {t("reader.studyChapterTitle")}
                  </div>
                  <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    {t("reader.studyChapterSub", {
                      ref: `${chapter.book_name} ${chapter.chapter}`,
                      count: chapter.verses.length,
                    })}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenAiStudyChapter}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-bold text-white transition-transform hover:opacity-90 active:scale-95"
                style={{ backgroundColor: "var(--blue)" }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t("reader.studyChapterBtn")}</span>
              </button>
            </div>

            {/* Pied de chapitre sobre */}
            <footer
              className="mt-14 border-t pt-6 text-center text-[13px] space-y-1.5"
              style={{
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <p>
                {isParallelReady && parallelCols.length > 1
                  ? `${parallelCols.map((c) => c.version_short_name).join(" • ")} — ${t("reader.footerParallel")}`
                  : `${chapter.version_name} — ${t("reader.footerPublicDomain")}`}
              </p>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {chapter.version_short_name} &gt; {chapter.book_name} &gt; {t("reader.chapterLabel")} {chapter.chapter}
              </p>
            </footer>
          </>
        )}
      </div>

      {/* Flèches sticky < et > */}
      {chapter && (chapter.prev || chapter.next) && (
        <div
          className={`pointer-events-none sticky z-20 mx-auto -mt-12 flex w-full items-center justify-between px-1 sm:px-2 transition-all ${
            isParallelReady ? parallelArrowsMaxWidthClass : "max-w-[776px]"
          } ${audioVisible ? "bottom-[110px] lg:bottom-[98px]" : "bottom-5 lg:bottom-6"}`}
        >
          {chapter.prev ? (
            <button
              type="button"
              onClick={() => onNavigate(chapter.prev!)}
              className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-xl transition-transform hover:scale-105 active:scale-95"
              style={{
                backgroundColor: "var(--bg-secondary)",
                color: "var(--text-primary)",
                boxShadow: "0 4px 14px rgba(0,0,0,0.28)",
              }}
              title={`${chapter.prev.book_name} ${chapter.prev.chapter}`}
              aria-label={t("reader.prevChapter")}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          ) : (
            <span />
          )}

          {chapter.next ? (
            <button
              type="button"
              onClick={() => onNavigate(chapter.next!)}
              className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-xl transition-transform hover:scale-105 active:scale-95"
              style={{
                backgroundColor: "var(--bg-secondary)",
                color: "var(--text-primary)",
                boxShadow: "0 4px 14px rgba(0,0,0,0.28)",
              }}
              title={`${chapter.next.book_name} ${chapter.next.chapter}`}
              aria-label={t("reader.nextChapter")}
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          ) : (
            <span />
          )}
        </div>
      )}

      {/* Action sheet flottante quand 1+ versets sont sélectionnés */}
      {selectedVerses.length > 0 && chapter && (
        <div
          className={`fixed left-1/2 z-30 w-[calc(100%-24px)] max-w-[460px] -translate-x-1/2 rounded-2xl border p-4 transition-all ${
            audioVisible ? "bottom-[112px] lg:bottom-[96px]" : "bottom-5 lg:bottom-6"
          }`}
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            boxShadow: "var(--shadow-soft)",
          }}
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
              {isWholeChapterSelected
                ? `${chapter.book_name} ${chapter.chapter} (${t("reader.wholeChapter")} • ${allVerseNums.length} v.)`
                : `${chapter.book_name} ${chapter.chapter}:${formatVerseSelection(selectedVerses)}`}{" "}
              <span className="font-normal" style={{ color: "var(--text-secondary)" }}>
                {isParallelReady && parallelCols.length > 1
                  ? parallelCols.map((c) => c.version_short_name).join(" • ")
                  : chapter.version_short_name}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setSelectedVerses([])}
              className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10"
              style={{ color: "var(--text-secondary)" }}
              aria-label={t("ai.cancel")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            className="mb-3 flex items-center justify-around rounded-xl px-3 py-2.5"
            style={{ backgroundColor: "var(--bg-secondary)" }}
          >
            {HIGHLIGHT_SWATCHES.map((sw) => {
              const active = activeColor === sw.id;
              const swLabel = t(sw.key);
              return (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() => handleHighlight(sw.id)}
                  className="h-7 w-7 rounded-full transition-transform hover:scale-110"
                  style={{
                    backgroundColor: sw.dot,
                    boxShadow: active
                      ? "0 0 0 2px var(--bg-secondary), 0 0 0 4px var(--inverse-bg-pure)"
                      : "none",
                  }}
                  title={t("note.highlightIn", { color: swLabel })}
                  aria-label={t("note.highlightIn", { color: swLabel })}
                />
              );
            })}
          </div>

          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            <button
              type="button"
              onClick={() => {
                const startV = selectedVerses[0];
                setSelectedVerses([]);
                onPlayFromVerse(startV);
              }}
              className="flex h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: "var(--accent-soft)",
                color: "var(--accent)",
              }}
              title={t("reader.playFromVerseTip")}
            >
              <Headphones className="h-4 w-4" />
              <span>{t("reader.listen")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (isWholeChapterSelected) {
                  setSelectedVerses([]);
                  onOpenAiStudyChapter();
                } else {
                  const copy = [...selectedVerses];
                  setSelectedVerses([]);
                  onOpenAiStudy(copy);
                }
              }}
              className="flex h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: "var(--blue-soft)",
                color: "var(--blue)",
              }}
              title={t("reader.aiStudyTip")}
            >
              <Sparkles className="h-4 w-4" />
              <span>{t("reader.ai")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const copy = [...selectedVerses];
                setSelectedVerses([]);
                onOpenNoteEditor(copy);
              }}
              className="flex h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: "var(--bg-tile)",
                color: bookmarksByVerse.get(selectedVerses[0])?.note?.trim()
                  ? "var(--accent)"
                  : "var(--text-primary)",
              }}
            >
              <StickyNote className="h-4 w-4" />
              <span>
                {bookmarksByVerse.get(selectedVerses[0])?.note?.trim()
                  ? t("reader.edit")
                  : t("reader.note")}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenCrossRefs(selectedVerses[0])}
              className="flex h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: "var(--bg-tile)", color: "var(--text-primary)" }}
            >
              <Link2 className="h-4 w-4" />
              <span>{t("reader.refs")}</span>
            </button>
            <button
              type="button"
              onClick={() => onCompareVerses(selectedVerses)}
              className="flex h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: "var(--bg-tile)", color: "var(--text-primary)" }}
            >
              <Columns2 className="h-4 w-4" />
              <span>{t("reader.compare")}</span>
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="flex h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: "var(--bg-tile)",
                color: copied ? "var(--green)" : "var(--text-primary)",
              }}
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              <span>{copied ? t("reader.copied") : t("reader.copy")}</span>
            </button>
          </div>
        </div>
      )}
    </main>
  );
};
