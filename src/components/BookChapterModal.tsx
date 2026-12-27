import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, Headphones, Info, Search, X } from "lucide-react";
import { BookInfo } from "../lib/types";
import { useI18n } from "../lib/i18n";

interface BookChapterModalProps {
  open: boolean;
  books: BookInfo[];
  currentBookNr: number;
  currentChapter: number;
  onSelect: (bookNr: number, chapter: number) => void;
  onOpenBookInfo?: () => void;
  onClose: () => void;
}

export const BookChapterModal: React.FC<BookChapterModalProps> = ({
  open,
  books,
  currentBookNr,
  currentChapter,
  onSelect,
  onOpenBookInfo,
  onClose,
}) => {
  const { t } = useI18n();
  const [filter, setFilter] = useState("");
  const [selectedBookNr, setSelectedBookNr] = useState<number>(currentBookNr);
  const [mobileShowChapters, setMobileShowChapters] = useState(false);
  const activeBookBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) {
      setSelectedBookNr(currentBookNr);
      setFilter("");
      setMobileShowChapters(false);
      setTimeout(() => {
        activeBookBtnRef.current?.scrollIntoView({ block: "center", behavior: "instant" });
      }, 30);
    }
  }, [open, currentBookNr]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const { atBooks, ntBooks } = useMemo(() => {
    const q = filter
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const match = (b: BookInfo) => {
      if (!q) return true;
      return b.name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .includes(q);
    };
    return {
      atBooks: books.filter((b) => b.testament === "AT" && match(b)),
      ntBooks: books.filter((b) => b.testament === "NT" && match(b)),
    };
  }, [books, filter]);

  const selectedBook = books.find((b) => b.book_nr === selectedBookNr) ?? books[0] ?? null;

  if (!open) return null;

  const renderBookGroup = (title: string, list: BookInfo[]) => {
    if (list.length === 0) return null;
    return (
      <div className="mb-4">
        <div
          className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider"
          style={{ color: "var(--text-muted)" }}
        >
          {title}
        </div>
        <div className="space-y-0.5">
          {list.map((b) => {
            const active = selectedBook?.book_nr === b.book_nr;
            return (
              <button
                key={b.book_nr}
                ref={active ? activeBookBtnRef : undefined}
                type="button"
                onClick={() => {
                  setSelectedBookNr(b.book_nr);
                  setMobileShowChapters(true);
                }}
                className="flex h-10 w-full items-center justify-between rounded-full px-4 text-left text-sm font-medium transition-colors"
                style={{
                  backgroundColor: active ? "var(--inverse-bg-pure)" : "transparent",
                  color: active ? "var(--inverse-fg)" : "var(--text-primary)",
                  fontWeight: active ? 700 : 500,
                }}
              >
                <span className="truncate">{b.name}</span>
                {b.audio_downloaded > 0 && (
                  <Headphones
                    className="ml-2 h-3.5 w-3.5 shrink-0"
                    style={{ color: active ? "var(--inverse-fg)" : "var(--green)" }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 md:items-center md:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex h-[88vh] w-full flex-col overflow-hidden rounded-t-3xl md:grid md:h-[672px] md:max-w-[800px] md:grid-cols-[300px_1fr] md:rounded-3xl"
        style={{
          backgroundColor: "var(--bg-elevated)",
          border: "1px solid var(--border-subtle)",
          boxShadow: "var(--shadow-soft)",
        }}
      >
        {/* Colonne gauche : Livres (#353333 exact bible.com) */}
        <div
          className={`flex h-full flex-col overflow-hidden ${
            mobileShowChapters ? "hidden md:flex" : "flex"
          }`}
          style={{ backgroundColor: "var(--bg-secondary)" }}
        >
          <div className="flex items-center justify-between gap-2 p-4 pb-2">
            <div
              className="flex h-10 flex-1 items-center gap-2 rounded-full px-3.5"
              style={{
                backgroundColor: "var(--bg-elevated)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder={t("books.filterPlaceholder")}
                className="w-full bg-transparent text-sm outline-none"
                style={{ color: "var(--text-primary)" }}
              />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full md:hidden"
              style={{ backgroundColor: "var(--bg-elevated)", color: "var(--text-primary)" }}
              aria-label={t("ai.close")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-3 pb-5 pt-2">
            {renderBookGroup(t("companion.oldTestament"), atBooks)}
            {renderBookGroup(t("companion.newTestament"), ntBooks)}
          </div>
        </div>

        {/* Colonne droite : Chapitres (#232121 exact bible.com, grille 6 colonnes) */}
        <div
          className={`flex h-full flex-col overflow-hidden ${
            mobileShowChapters ? "flex" : "hidden md:flex"
          }`}
          style={{ backgroundColor: "var(--bg-elevated)" }}
        >
          <div className="flex items-center justify-between px-6 py-5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileShowChapters(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full md:hidden"
                style={{ backgroundColor: "var(--bg-secondary)" }}
                aria-label={t("common.back")}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <h2 className="text-xl font-bold" style={{ color: "var(--text-primary)" }}>
                {selectedBook?.name ?? t("books.bookFallback")}
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
              style={{ color: "var(--text-secondary)" }}
              aria-label={t("ai.close")}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {selectedBook && (
            <div className="flex-1 overflow-y-auto px-6 pb-6">
              {onOpenBookInfo && (
                <button
                  type="button"
                  onClick={() => {
                    onSelect(selectedBook.book_nr, 1);
                    onOpenBookInfo();
                    onClose();
                  }}
                  className="mb-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors hover:opacity-90"
                  style={{
                    backgroundColor: "var(--bg-tile)",
                    color: "var(--text-primary)",
                  }}
                >
                  <Info className="h-4 w-4" />
                  <span>{t("books.aboutBook", { book: selectedBook.name })}</span>
                </button>
              )}

              <div className="grid grid-cols-5 gap-2.5 sm:grid-cols-6">
                {Array.from({ length: selectedBook.chapter_count }, (_, i) => i + 1).map((ch) => {
                  const isCurrent =
                    selectedBook.book_nr === currentBookNr && ch === currentChapter;
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => {
                        onSelect(selectedBook.book_nr, ch);
                        onClose();
                      }}
                      className="flex h-12 items-center justify-center rounded-xl text-[15px] font-bold transition-transform active:scale-95 hover:opacity-90"
                      style={{
                        backgroundColor: isCurrent
                          ? "var(--inverse-bg-pure)"
                          : "var(--bg-tile)",
                        color: isCurrent ? "var(--inverse-fg)" : "var(--text-primary)",
                      }}
                    >
                      {ch}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
