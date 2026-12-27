import React, { useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Headphones,
  Info,
  Loader2,
  LogIn,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Sparkles,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { api, hasServerAudio, isWebRuntime } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { BookInfo, Bookmark, CrossReferenceItem } from "../lib/types";

interface CompanionPanelProps {
  open: boolean;
  tab: "explorer" | "notes";
  onChangeTab: (tab: "explorer" | "notes") => void;
  showBookInfoSignal: number;
  versionId: string;
  bookNr: number;
  bookName: string;
  bookInfo: BookInfo | null;
  chapter: number;
  chapterCount: number;
  bookmarks: Bookmark[];
  onJump: (bookNr: number, chapter: number, verse?: number) => void;
  onJumpVersion: (versionId: string, bookNr: number, chapter: number, verse: number) => void;
  onDeleteBookmark: (id: number) => void;
  onEditBookmark: (bm: Bookmark) => void;
  onCreateNote: () => void;
  isSignedIn?: boolean;
  onOpenAuth?: () => void;
  onOpenSearch: (initialQuery?: string) => void;
  onOpenExploreModal: () => void;
  onOpenAiStudyChapter: () => void;
  onOpenOffline: () => void;
  onAudioChanged: () => void;
  onClose: () => void;
}

const COLOR_DOT: Record<string, string> = {
  yellow: "#FFFE00",
  green: "#5DFF79",
  blue: "#00D6FF",
  purple: "#FFC66F",
  pink: "#FF95EF",
};

export const CompanionPanel: React.FC<CompanionPanelProps> = ({
  open,
  tab,
  onChangeTab,
  showBookInfoSignal,
  versionId,
  bookNr,
  bookName,
  bookInfo,
  chapter,
  chapterCount,
  bookmarks,
  onJump,
  onJumpVersion,
  onDeleteBookmark,
  onEditBookmark,
  onCreateNote,
  isSignedIn = false,
  onOpenAuth,
  onOpenSearch,
  onOpenExploreModal,
  onOpenAiStudyChapter,
  onOpenOffline,
  onAudioChanged,
  onClose,
}) => {
  const { lang, t } = useI18n();
  const [subview, setSubview] = useState<"main" | "about">("main");
  const [query, setQuery] = useState("");
  const [noteQuery, setNoteQuery] = useState("");
  const [noteFilter, setNoteFilter] = useState<"all" | "notes" | "highlights">("all");
  const [chapterRefs, setChapterRefs] = useState<CrossReferenceItem[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(false);
  const [downloadingBook, setDownloadingBook] = useState(false);

  useEffect(() => {
    if (showBookInfoSignal > 0) {
      onChangeTab("explorer");
      setSubview("about");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showBookInfoSignal]);

  useEffect(() => {
    setSubview("main");
  }, [bookNr, chapter]);

  useEffect(() => {
    if (!open || tab !== "explorer") return;
    let cancelled = false;
    setLoadingRefs(true);
    api
      .getChapterCrossReferences(versionId, bookNr, chapter, 18)
      .then((list) => {
        if (!cancelled) setChapterRefs(list);
      })
      .catch(() => {
        if (!cancelled) setChapterRefs([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingRefs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab, versionId, bookNr, chapter]);

  // Regroupe les meilleures références par verset source
  const groupedRefs = useMemo(() => {
    const map = new Map<number, CrossReferenceItem[]>();
    for (const r of chapterRefs) {
      const arr = map.get(r.from_verse) ?? [];
      if (arr.length < 4) {
        arr.push(r);
        map.set(r.from_verse, arr);
      }
    }
    return Array.from(map.entries()).slice(0, 4);
  }, [chapterRefs]);

  const popularVerses = useMemo(() => {
    const set = new Set<number>();
    for (const r of chapterRefs) {
      set.add(r.from_verse);
      if (set.size >= 4) break;
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [chapterRefs]);

  const filteredBookmarks = useMemo(() => {
    const q = noteQuery.trim().toLowerCase();
    return bookmarks.filter((bm) => {
      const hasNote = Boolean(bm.note?.trim());
      if (noteFilter === "notes" && !hasNote) return false;
      if (noteFilter === "highlights" && (hasNote || !bm.color)) return false;
      if (!q) return true;
      const refStr = `${bm.book_name} ${bm.chapter}:${bm.verse}`.toLowerCase();
      return (
        bm.note.toLowerCase().includes(q) ||
        bm.verse_text.toLowerCase().includes(q) ||
        refStr.includes(q)
      );
    });
  }, [bookmarks, noteQuery, noteFilter]);

  const currentChapterNotes = useMemo(
    () =>
      filteredBookmarks.filter(
        (b) => b.book_nr === bookNr && b.chapter === chapter && b.version_id === versionId,
      ),
    [filteredBookmarks, bookNr, chapter, versionId],
  );
  const otherNotes = useMemo(
    () =>
      filteredBookmarks.filter(
        (b) => !(b.book_nr === bookNr && b.chapter === chapter && b.version_id === versionId),
      ),
    [filteredBookmarks, bookNr, chapter, versionId],
  );

  if (!open) return null;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onOpenSearch(query.trim());
    setQuery("");
  };

  const handleDownloadBookAudio = async () => {
    setDownloadingBook(true);
    try {
      await api.downloadBooksAudio([bookNr], versionId);
      onOpenOffline();
      onAudioChanged();
    } catch {
      onOpenOffline();
    } finally {
      setDownloadingBook(false);
    }
  };

  const innerContent = (
    <div
      className="flex h-full w-full flex-col overflow-hidden rounded-t-3xl xl:rounded-xl"
      style={{
        backgroundColor: "var(--bg-elevated)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      {/* En-tête onglets exact bible.com (Explorer | Notes + ×) */}
      <div
        className="flex h-12 shrink-0 items-center justify-between border-b px-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex h-full items-center gap-5">
          {(
            [
              ["explorer", t("companion.explorer")],
              ["notes", `${t("companion.notes")}${bookmarks.length ? ` (${bookmarks.length})` : ""}`],
            ] as const
          ).map(([id, label]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onChangeTab(id);
                  setSubview("main");
                }}
                className="relative flex h-full items-center text-[13px] font-semibold transition-colors"
                style={{ color: active ? "var(--text-primary)" : "var(--text-secondary)" }}
              >
                {label}
                {active && (
                  <span
                    className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full"
                    style={{ backgroundColor: "var(--inverse-bg-pure)" }}
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10"
          style={{ color: "var(--text-secondary)" }}
          aria-label={t("companion.closePanel")}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Corps scrollable */}
      <div className="flex-1 overflow-y-auto p-4">
        {tab === "explorer" && subview === "about" && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSubview("main")}
                className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10"
                style={{ backgroundColor: "var(--bg-secondary)" }}
                aria-label={t("common.back")}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <h3 className="text-sm font-bold">{t("companion.aboutBook")}</h3>
            </div>

            <div
              className="rounded-xl border p-3.5 space-y-2.5"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <div className="text-base font-bold">{bookName}</div>
              <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                {bookInfo?.testament === "AT"
                  ? t("companion.oldTestament")
                  : t("companion.newTestament")}{" "}
                •{" "}
                {chapterCount > 1
                  ? t("companion.chaptersCount", { count: chapterCount })
                  : t("companion.chapterSingle", { count: chapterCount })}
              </div>

              {!isWebRuntime() && hasServerAudio(versionId) && (
                <>
                  <div
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-xs"
                    style={{ backgroundColor: "var(--bg-secondary)" }}
                  >
                    <span className="flex items-center gap-1.5">
                      <Headphones className="h-3.5 w-3.5" style={{ color: "var(--green)" }} />
                      {t("companion.offlineAudioLsg")}
                    </span>
                    <span className="font-bold">
                      {bookInfo?.audio_downloaded ?? 0}/{bookInfo?.audio_total ?? chapterCount}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={downloadingBook}
                    onClick={handleDownloadBookAudio}
                    className="flex h-9 w-full items-center justify-center gap-1.5 rounded-full text-xs font-bold disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--inverse-bg)",
                      color: "var(--inverse-fg)",
                    }}
                  >
                    {downloadingBook ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    <span>{t("companion.downloadBook", { book: bookName })}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {tab === "explorer" && subview === "main" && (
          <div className="space-y-5">
            {/* Champ recherche pill */}
            <form onSubmit={handleSearchSubmit}>
              <div
                className="flex h-10 items-center gap-2 rounded-full border px-3.5"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("companion.searchVerses")}
                  className="w-full bg-transparent text-xs outline-none"
                  style={{ color: "var(--text-primary)" }}
                />
              </div>
            </form>

            {/* EXPLICATIONS ET PLUS ENCORE */}
            <div>
              <div
                className="mb-2 text-[10px] font-bold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                {t("companion.explanationsAndMore")}
              </div>
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={onOpenAiStudyChapter}
                  className="flex h-10 w-full items-center justify-between rounded-lg px-2 text-left text-[13px] font-semibold hover:bg-white/10"
                  style={{ color: "var(--blue)" }}
                >
                  <span className="flex items-center gap-2.5">
                    <Sparkles className="h-4 w-4" />
                    {t("companion.studyWithAi")}
                  </span>
                  <ChevronRight className="h-4 w-4 opacity-70" />
                </button>
                <button
                  type="button"
                  onClick={() => setSubview("about")}
                  className="flex h-10 w-full items-center justify-between rounded-lg px-2 text-left text-[13px] font-medium hover:bg-white/10"
                >
                  <span className="flex items-center gap-2.5">
                    <Info className="h-4 w-4" style={{ color: "var(--text-secondary)" }} />
                    {t("companion.aboutBook")}
                  </span>
                  <ChevronRight className="h-4 w-4" style={{ color: "var(--text-muted)" }} />
                </button>
                <button
                  type="button"
                  onClick={onOpenExploreModal}
                  className="flex h-10 w-full items-center justify-between rounded-lg px-2 text-left text-[13px] font-medium hover:bg-white/10"
                >
                  <span className="flex items-center gap-2.5">
                    <MoreHorizontal className="h-4 w-4" style={{ color: "var(--text-secondary)" }} />
                    {t("companion.continueExploring")}
                  </span>
                  <ChevronRight className="h-4 w-4" style={{ color: "var(--text-muted)" }} />
                </button>
              </div>
            </div>

            {/* PASSAGES ASSOCIÉS */}
            <div>
              <div
                className="mb-2 text-[10px] font-bold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                {t("companion.relatedPassages")}
              </div>

              {loadingRefs ? (
                <div className="flex justify-center py-6">
                  <Loader2 className="h-4 w-4 animate-spin" style={{ color: "var(--text-muted)" }} />
                </div>
              ) : groupedRefs.length === 0 ? (
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  {t("companion.noRefs")}
                </p>
              ) : (
                <div className="space-y-3">
                  {groupedRefs.map(([fromVerse, refs]) => (
                    <div key={fromVerse}>
                      <div
                        className="mb-1.5 text-[11px] font-medium"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {t("companion.verseN", { n: fromVerse })}
                      </div>
                      <div
                        className="rounded-lg border p-3"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        <button
                          type="button"
                          onClick={() => onJump(bookNr, chapter, fromVerse)}
                          className="mb-2 block text-left text-[13px] font-bold hover:underline"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {bookName} {chapter}:{fromVerse}
                        </button>
                        <div className="flex flex-wrap gap-1.5">
                          {refs.map((r, i) => {
                            const label =
                              r.to_verse_end > r.to_verse_start
                                ? `${r.to_book_name} ${r.to_chapter}:${r.to_verse_start}–${r.to_verse_end}`
                                : `${r.to_book_name} ${r.to_chapter}:${r.to_verse_start}`;
                            return (
                              <button
                                key={`${r.to_book}-${r.to_chapter}-${r.to_verse_start}-${i}`}
                                type="button"
                                onClick={() => onJump(r.to_book, r.to_chapter, r.to_verse_start)}
                                className="rounded-md px-2 py-1 text-[11px] font-medium transition-colors hover:opacity-85"
                                style={{
                                  backgroundColor: "var(--bg-secondary)",
                                  color: "var(--text-primary)",
                                }}
                                title={r.text}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* POPULAIRES / VERSETS CLÉS */}
            {popularVerses.length > 0 && (
              <div>
                <div
                  className="mb-2 text-[10px] font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  {t("companion.popularInChapter")}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {popularVerses.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => onJump(bookNr, chapter, v)}
                      className="rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors hover:opacity-85"
                      style={{
                        backgroundColor: "var(--bg-secondary)",
                        color: "var(--text-primary)",
                      }}
                    >
                      {bookName} {chapter}:{v}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "notes" && (
          isWebRuntime() && !isSignedIn ? (
            <div
              className="mt-2 flex flex-col items-center rounded-2xl border p-5 text-center"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <span
                className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl"
                style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
              >
                <StickyNote className="h-6 w-6" />
              </span>
              <h3 className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                {t("notes.webAuthTitle")}
              </h3>
              <p
                className="mt-1.5 text-xs leading-relaxed"
                style={{ color: "var(--text-secondary)" }}
              >
                {t("notes.webAuthDesc")}
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full px-4 text-xs font-bold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: "var(--inverse-bg)",
                  color: "var(--inverse-fg)",
                }}
              >
                <LogIn className="h-4 w-4 shrink-0" />
                <span>{t("auth.signIn")}</span>
              </button>
            </div>
          ) : (
          <div className="space-y-3.5">
            {/* Actions : nouvelle note + recherche + filtres */}
            <button
              type="button"
              onClick={onCreateNote}
              className="flex h-9 w-full items-center justify-center gap-1.5 rounded-full text-xs font-bold transition-transform hover:opacity-90 active:scale-[0.98]"
              style={{
                backgroundColor: "var(--inverse-bg)",
                color: "var(--inverse-fg)",
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t("companion.newNoteRef", { ref: `${bookName} ${chapter}` })}</span>
            </button>

            {bookmarks.length > 0 && (
              <div className="space-y-2">
                <div
                  className="flex h-9 items-center gap-2 rounded-full border px-3"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <Search className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
                  <input
                    type="text"
                    value={noteQuery}
                    onChange={(e) => setNoteQuery(e.target.value)}
                    placeholder={t("companion.searchNotes")}
                    className="w-full bg-transparent text-xs outline-none"
                    style={{ color: "var(--text-primary)" }}
                  />
                  {noteQuery && (
                    <button
                      type="button"
                      onClick={() => setNoteQuery("")}
                      style={{ color: "var(--text-muted)" }}
                      aria-label={t("ai.close")}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <div
                  className="grid grid-cols-3 rounded-full p-0.5"
                  style={{ backgroundColor: "var(--bg-secondary)" }}
                >
                  {(
                    [
                      ["all", t("companion.all")],
                      ["notes", t("companion.notes")],
                      ["highlights", t("companion.colors")],
                    ] as const
                  ).map(([id, label]) => {
                    const active = noteFilter === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setNoteFilter(id)}
                        className="h-7 rounded-full text-[11px] font-semibold transition-all"
                        style={{
                          backgroundColor: active ? "var(--inverse-bg-pure)" : "transparent",
                          color: active ? "var(--inverse-fg)" : "var(--text-secondary)",
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {bookmarks.length === 0 ? (
              <div className="py-10 text-center">
                <StickyNote
                  className="mx-auto mb-2 h-6 w-6 opacity-40"
                  style={{ color: "var(--text-muted)" }}
                />
                <p className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
                  {t("companion.emptyNotesTitle")}
                </p>
                <p className="mt-2 text-xs" style={{ color: "var(--text-muted)" }}>
                  {t("companion.emptyNotesHint")}
                </p>
              </div>
            ) : filteredBookmarks.length === 0 ? (
              <p className="py-8 text-center text-xs" style={{ color: "var(--text-muted)" }}>
                {t("companion.noFilterMatch")}
              </p>
            ) : (
              <>
                {currentChapterNotes.length > 0 && (
                  <div>
                    <div
                      className="mb-2 text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {t("companion.inChapterNotes", {
                        ref: `${bookName} ${chapter}`,
                        count: currentChapterNotes.length,
                      })}
                    </div>
                    <div className="space-y-2">
                      {currentChapterNotes.map((bm) => (
                        <NoteCard
                          key={bm.id}
                          bm={bm}
                          locale={lang}
                          onJump={() => onJumpVersion(bm.version_id, bm.book_nr, bm.chapter, bm.verse)}
                          onEdit={() => onEditBookmark(bm)}
                          onDelete={() => onDeleteBookmark(bm.id)}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {otherNotes.length > 0 && (
                  <div>
                    <div
                      className="mb-2 text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {t("companion.allYourNotes", { count: otherNotes.length })}
                    </div>
                    <div className="space-y-2">
                      {otherNotes.map((bm) => (
                        <NoteCard
                          key={bm.id}
                          bm={bm}
                          locale={lang}
                          onJump={() => onJumpVersion(bm.version_id, bm.book_nr, bm.chapter, bm.verse)}
                          onEdit={() => onEditBookmark(bm)}
                          onDelete={() => onDeleteBookmark(bm.id)}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          )
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop (>= xl) : carte flottante sticky droite 282px */}
      <aside className="sticky top-[76px] hidden h-[calc(100vh-100px)] w-[282px] shrink-0 xl:flex">
        {innerContent}
      </aside>

      {/* Mobile / Tablette (< xl) : tiroir droit / bottom sheet */}
      <div
        className="fixed inset-0 z-50 flex items-end justify-end bg-black/55 xl:hidden md:items-stretch"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="h-[82vh] w-full md:h-full md:w-[320px]">{innerContent}</div>
      </div>
    </>
  );
};

function formatShortDate(iso: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(locale || "fr", { day: "numeric", month: "short" });
}

const NoteCard: React.FC<{
  bm: Bookmark;
  locale: string;
  onJump: () => void;
  onEdit: () => void;
  onDelete: () => void;
}> = ({ bm, locale, onJump, onEdit, onDelete }) => {
  const { t } = useI18n();
  return (
  <div
    className="rounded-xl border p-2.5 transition-colors hover:border-white/25"
    style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-canvas)" }}
  >
    <div className="mb-1 flex items-center justify-between gap-2">
      <button
        type="button"
        onClick={onJump}
        className="flex min-w-0 items-center gap-1.5 text-left text-xs font-bold hover:underline"
      >
        {bm.color && COLOR_DOT[bm.color] && (
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: COLOR_DOT[bm.color] }}
          />
        )}
        <span className="truncate">
          {bm.book_name} {bm.chapter}:{bm.verse}
        </span>
      </button>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onEdit}
          className="flex h-6 w-6 items-center justify-center rounded-md opacity-70 hover:bg-white/10 hover:opacity-100"
          style={{ color: "var(--text-secondary)" }}
          title={t("companion.openEditor")}
          aria-label={t("companion.openEditor")}
        >
          <Pencil className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="flex h-6 w-6 items-center justify-center rounded-md opacity-60 hover:bg-white/10 hover:opacity-100"
          style={{ color: "var(--text-secondary)" }}
          title={t("ai.delete")}
          aria-label={t("ai.delete")}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>

    <button
      type="button"
      onClick={onEdit}
      className="block w-full text-left"
      title={t("companion.editNoteTip")}
    >
      {bm.note ? (
        <p
          className="line-clamp-5 whitespace-pre-wrap break-words text-xs leading-relaxed"
          style={{ color: "var(--text-body)" }}
        >
          {bm.note}
        </p>
      ) : (
        <p
          className="line-clamp-2 font-serif-reader text-xs"
          style={{ color: "var(--text-secondary)" }}
        >
          {bm.verse_text}
        </p>
      )}
    </button>

    <div
      className="mt-1.5 flex items-center justify-between text-[10px]"
      style={{ color: "var(--text-muted)" }}
    >
      <span className="uppercase">{bm.version_id}</span>
      <span>{formatShortDate(bm.created_at, locale)}</span>
    </div>
  </div>
  );
};
