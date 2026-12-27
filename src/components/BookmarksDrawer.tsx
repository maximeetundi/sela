import React, { useEffect, useMemo, useState } from "react";
import { Bookmark as BookmarkIcon, Search, Trash2, X } from "lucide-react";
import { Bookmark } from "../lib/types";
import { useI18n } from "../lib/i18n";

interface BookmarksDrawerProps {
  open: boolean;
  bookmarks: Bookmark[];
  onJump: (versionId: string, bookNr: number, chapter: number, verse: number) => void;
  onDelete: (id: number) => void;
  onClose: () => void;
}

const COLOR_DOT: Record<string, string> = {
  yellow: "#facc15",
  blue: "#60a5fa",
  green: "#4ade80",
  pink: "#fb7185",
  purple: "#c084fc",
};

export const BookmarksDrawer: React.FC<BookmarksDrawerProps> = ({
  open,
  bookmarks,
  onJump,
  onDelete,
  onClose,
}) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<"all" | "notes" | "highlights">("all");
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return bookmarks.filter((bm) => {
      if (tab === "notes" && !bm.note) return false;
      if (tab === "highlights" && !bm.color) return false;
      if (!q) return true;
      return (
        bm.book_name.toLowerCase().includes(q) ||
        bm.verse_text.toLowerCase().includes(q) ||
        bm.note.toLowerCase().includes(q)
      );
    });
  }, [bookmarks, tab, filter]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l"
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
          <div className="flex items-center gap-2">
            <BookmarkIcon className="h-4 w-4" style={{ color: "var(--blue)" }} />
            <div>
              <h2 className="text-base font-bold leading-tight">
                {t("bookmarks.title", { count: bookmarks.length })}
              </h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {t("bookmarks.localSub")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full"
            style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-secondary)" }}
            aria-label={t("ai.close")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5 px-3 pt-3 pb-2">
          <div
            className="flex items-center gap-2 rounded-xl border px-3 py-1.5"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("bookmarks.filterPlaceholder")}
              className="w-full bg-transparent text-xs outline-none sm:text-sm"
              style={{ color: "var(--text-primary)" }}
            />
          </div>

          <div
            className="grid grid-cols-3 rounded-xl p-1"
            style={{ backgroundColor: "var(--bg-surface)" }}
          >
            {(
              [
                ["all", t("companion.all")],
                ["notes", t("companion.notes")],
                ["highlights", t("bookmarks.highlights")],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="rounded-lg py-1 text-xs font-semibold"
                style={{
                  backgroundColor: tab === id ? "var(--bg-elevated)" : "transparent",
                  color: tab === id ? "var(--text-primary)" : "var(--text-secondary)",
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 pt-1">
          {filtered.length === 0 ? (
            <div className="py-16 text-center text-sm" style={{ color: "var(--text-muted)" }}>
              {t("bookmarks.empty")}
              <br />
              {t("bookmarks.emptyHint")}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filtered.map((bm) => (
                <div
                  key={bm.id}
                  className="rounded-2xl border p-3"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onJump(bm.version_id, bm.book_nr, bm.chapter, bm.verse);
                        onClose();
                      }}
                      className="flex items-center gap-1.5 text-left text-sm font-bold hover:underline"
                      style={{ color: "var(--blue)" }}
                    >
                      {bm.color && COLOR_DOT[bm.color] && (
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: COLOR_DOT[bm.color] }}
                        />
                      )}
                      <span>
                        {bm.book_name} {bm.chapter}:{bm.verse}
                      </span>
                      <span
                        className="text-[10px] font-medium uppercase"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {bm.version_id}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(bm.id)}
                      className="flex h-7 w-7 items-center justify-center rounded-full opacity-70 hover:opacity-100"
                      style={{ color: "var(--accent)" }}
                      title={t("ai.delete")}
                      aria-label={t("ai.delete")}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p
                    className={`font-serif-reader text-sm leading-relaxed px-1 ${
                      bm.color ? `hl-${bm.color}` : ""
                    }`}
                    style={{ color: "var(--text-primary)" }}
                  >
                    {bm.verse_text}
                  </p>
                  {bm.note && (
                    <p
                      className="mt-2 rounded-xl px-2.5 py-1.5 text-xs italic"
                      style={{
                        backgroundColor: "var(--bg-elevated)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {bm.note}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
