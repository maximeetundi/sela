import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronsDown,
  Columns2,
  Globe,
  HardDriveDownload,
  Headphones,
  Info,
  Keyboard,
  LogIn,
  Maximize2,
  Menu,
  Minus,
  Moon,
  MoreHorizontal,
  PanelRight,
  Plus,
  Search,
  Sparkles,
  Sun,
  X,
} from "./Icons";
import { BookInfo, DownloadState, ReaderSettings, SearchResult, ThemeMode, VersionInfo } from "../lib/types";
import { CloudSession } from "../lib/cloud";
import { api, isWebRuntime } from "../lib/api";
import { useI18n } from "../lib/i18n";

function getUserInitials(displayName: string, email: string): string {
  const source = (displayName || email || "U").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  const clean = source.replace(/[^a-zA-Z0-9À-ÿ]/g, "");
  return (clean.slice(0, 2) || "U").toUpperCase();
}

interface TopBarProps {
  versions: VersionInfo[];
  currentVersion: string;
  books: BookInfo[];
  bookNr: number;
  bookName: string;
  chapter: number;
  chapterCount: number;
  audioVisible: boolean;
  downloadProgress?: DownloadState | null;
  onOpenOffline?: () => void;
  autoScrollEnabled: boolean;
  companionOpen: boolean;
  parallelEnabled: boolean;
  settings: ReaderSettings;
  comboOpenSignal: number;
  onOpenMobileMenu: () => void;
  onSelectChapter: (bookNr: number, chapter: number, verse?: number) => void;
  onOpenBooksModal: () => void;
  onOpenVersionsModal: () => void;
  onOpenLanguageModal: () => void;
  onOpenSearchModal: (initialQuery?: string) => void;
  onOpenBookInfo: () => void;
  onToggleAudio: () => void;
  onToggleAutoScroll: () => void;
  onOpenAutoScrollSettings: () => void;
  onToggleCompanion: () => void;
  onToggleParallel: () => void;
  onOpenAiStudyChapter: () => void;
  onOpenAiSettings: () => void;
  cloudSession?: CloudSession | null;
  onOpenAuth?: () => void;
  onOpenAccount?: () => void;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  versions,
  currentVersion,
  books,
  bookNr,
  bookName,
  chapter,
  chapterCount,
  audioVisible,
  downloadProgress = null,
  onOpenOffline,
  autoScrollEnabled,
  companionOpen,
  parallelEnabled,
  settings,
  comboOpenSignal,
  onOpenMobileMenu,
  onSelectChapter,
  onOpenBooksModal,
  onOpenVersionsModal,
  onOpenLanguageModal,
  onOpenSearchModal,
  onOpenBookInfo,
  onToggleAudio,
  onToggleAutoScroll,
  onOpenAutoScrollSettings,
  onToggleCompanion,
  onToggleParallel,
  onOpenAiStudyChapter,
  onOpenAiSettings,
  cloudSession = null,
  onOpenAuth,
  onOpenAccount,
  onUpdateSettings,
}) => {
  const { meta: uiLangMeta, t } = useI18n();
  const [comboOpen, setComboOpen] = useState(false);
  const [comboQuery, setComboQuery] = useState("");
  const [liveHits, setLiveHits] = useState<SearchResult[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreView, setMoreView] = useState<"menu" | "settings" | "shortcuts">("menu");
  const [aaOpen, setAaOpen] = useState(false);

  const comboRef = useRef<HTMLDivElement>(null);
  const comboInputRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const aaPanelRef = useRef<HTMLDivElement>(null);

  const activeVersion = versions.find((v) => v.id === currentVersion);
  const currentRefLabel = bookName ? `${bookName} ${chapter}` : "Bible";

  useEffect(() => {
    if (comboOpenSignal > 0) {
      openCombo();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comboOpenSignal]);

  const openCombo = () => {
    setComboQuery(currentRefLabel);
    setComboOpen(true);
    setTimeout(() => {
      comboInputRef.current?.focus();
      comboInputRef.current?.select();
    }, 20);
  };

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(e.target as Node)) {
        setComboOpen(false);
      }
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
        setMoreView("menu");
      }
      if (aaPanelRef.current && !aaPanelRef.current.contains(e.target as Node)) {
        const target = e.target as HTMLElement;
        if (!target.closest("[data-aa-trigger]")) {
          setAaOpen(false);
        }
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setComboOpen(false);
        setMoreOpen(false);
        setAaOpen(false);
        setMoreView("menu");
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // Recherche FTS5 rapide dans le popover combobox
  useEffect(() => {
    if (!comboOpen) return;
    const q = comboQuery.trim();
    if (q.length < 3 || q.toLowerCase() === currentRefLabel.toLowerCase()) {
      setLiveHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .searchVerses(currentVersion, q, "all", 4)
        .then(setLiveHits)
        .catch(() => setLiveHits([]));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [comboOpen, comboQuery, currentVersion, currentRefLabel]);

  // Suggestions intelligentes de livres/chapitres
  const bookMatch = useMemo(() => {
    const q = comboQuery
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    if (!q || q === bookName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")) {
      return books.find((b) => b.book_nr === bookNr) ?? null;
    }
    const m = q.match(/^([1-3]?\s*[a-z]+)(?:\s+(\d+)(?:[:.](\d+))?)?$/);
    if (m) {
      const prefix = m[1].replace(/\s+/g, "");
      const found = books.find((b) =>
        b.name
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/\s+/g, "")
          .startsWith(prefix),
      );
      if (found) return found;
    }
    return books.find((b) => b.book_nr === bookNr) ?? null;
  }, [comboQuery, books, bookNr, bookName]);

  const displayedBookName = bookMatch?.name ?? bookName;
  const displayedBookNr = bookMatch?.book_nr ?? bookNr;
  const displayedChapterCount = bookMatch?.chapter_count ?? chapterCount;

  const handleComboSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = comboQuery.trim();
    if (!q) {
      setComboOpen(false);
      return;
    }
    // Tente de parser "Jean 3:16" ou "1 Corinthiens 6"
    const norm = q
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const m = norm.match(/^([1-3]?\s*[a-z]+)(?:\s+(\d+)(?:[:.](\d+))?)?$/);
    if (m) {
      const prefix = m[1].replace(/\s+/g, "");
      const found = books.find((b) =>
        b.name
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/\s+/g, "")
          .startsWith(prefix),
      );
      if (found) {
        const ch = m[2] ? Math.max(1, Math.min(found.chapter_count, Number(m[2]))) : 1;
        const v = m[3] ? Math.max(1, Number(m[3])) : undefined;
        onSelectChapter(found.book_nr, ch, v);
        setComboOpen(false);
        return;
      }
    }
    setComboOpen(false);
    onOpenSearchModal(q);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const cycleTheme = () => {
    const order: ThemeMode[] = ["dark", "light", "sepia"];
    onUpdateSettings({ theme: order[(order.indexOf(settings.theme) + 1) % order.length] });
  };

  const fontStep = settings.fontSize <= 17 ? "sm" : settings.fontSize >= 22 ? "lg" : "md";

  const renderSettingsContent = (closeFn: () => void) => (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between px-1">
        <span className="text-[15px] font-bold">{t("topbar.readingSettings")}</span>
        <button
          type="button"
          onClick={closeFn}
          className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10"
          style={{ color: "var(--text-secondary)" }}
          aria-label={t("ai.close")}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Taille des écritures : A- / px / A+ + curseur + 3 raccourcis */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1 text-xs">
          <span className="font-semibold" style={{ color: "var(--text-secondary)" }}>
            {t("topbar.fontSize")}
          </span>
          <span className="font-bold tabular-nums">{settings.fontSize}px</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onUpdateSettings({ fontSize: Math.max(14, settings.fontSize - 1) })}
            className="flex h-9 w-11 shrink-0 items-center justify-center rounded-full font-bold transition-colors hover:opacity-85"
            style={{ backgroundColor: "var(--bg-secondary)", color: "var(--text-primary)" }}
            title={t("topbar.reduceSize")}
            aria-label={t("topbar.reduceSize")}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <input
            type="range"
            min={14}
            max={32}
            step={1}
            value={settings.fontSize}
            onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })}
            className="audio-range flex-1"
            style={{
              background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${
                ((settings.fontSize - 14) / (32 - 14)) * 100
              }%, var(--border-subtle) ${
                ((settings.fontSize - 14) / (32 - 14)) * 100
              }%, var(--border-subtle) 100%)`,
            }}
            aria-label={t("topbar.fontSize")}
          />
          <button
            type="button"
            onClick={() => onUpdateSettings({ fontSize: Math.min(32, settings.fontSize + 1) })}
            className="flex h-9 w-11 shrink-0 items-center justify-center rounded-full font-bold transition-colors hover:opacity-85"
            style={{ backgroundColor: "var(--bg-secondary)", color: "var(--text-primary)" }}
            title={t("topbar.increaseSize")}
            aria-label={t("topbar.increaseSize")}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div
          className="grid grid-cols-3 rounded-full p-1"
          style={{ backgroundColor: "var(--bg-secondary)" }}
        >
          {(
            [
              { id: "sm", label: t("topbar.small"), size: 16, cls: "text-xs" },
              { id: "md", label: t("topbar.normal"), size: 20, cls: "text-sm" },
              { id: "lg", label: t("topbar.large"), size: 24, cls: "text-base" },
            ] as const
          ).map((opt) => {
            const active = fontStep === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateSettings({ fontSize: opt.size })}
                className={`flex h-9 items-center justify-center rounded-full font-bold transition-all ${opt.cls}`}
                style={{
                  backgroundColor: active ? "var(--inverse-bg-pure)" : "transparent",
                  color: active ? "var(--inverse-fg)" : "var(--text-primary)",
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interlignage */}
      <div className="space-y-1.5">
        <div className="px-1 text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
          {t("topbar.lineHeight")}
        </div>
        <div
          className="grid grid-cols-3 rounded-full p-1"
          style={{ backgroundColor: "var(--bg-secondary)" }}
        >
          {(
            [
              { label: t("topbar.compact"), value: 1.55 },
              { label: t("topbar.comfort"), value: 1.8 },
              { label: t("topbar.airy"), value: 2.15 },
            ] as const
          ).map((opt) => {
            const active = Math.abs(settings.lineHeight - opt.value) < 0.1;
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => onUpdateSettings({ lineHeight: opt.value })}
                className="h-8 rounded-full text-xs font-semibold"
                style={{
                  backgroundColor: active ? "var(--inverse-bg-pure)" : "transparent",
                  color: active ? "var(--inverse-fg)" : "var(--text-primary)",
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Police */}
      <div
        className="grid grid-cols-2 rounded-full p-1"
        style={{ backgroundColor: "var(--bg-secondary)" }}
      >
        <button
          type="button"
          onClick={() => onUpdateSettings({ font: "serif" })}
          className="h-9 rounded-full font-serif-reader text-sm font-semibold"
          style={{
            backgroundColor: settings.font === "serif" ? "var(--inverse-bg-pure)" : "transparent",
            color: settings.font === "serif" ? "var(--inverse-fg)" : "var(--text-primary)",
          }}
        >
          Source Serif
        </button>
        <button
          type="button"
          onClick={() => onUpdateSettings({ font: "sans" })}
          className="h-9 rounded-full text-sm font-semibold"
          style={{
            backgroundColor: settings.font === "sans" ? "var(--inverse-bg-pure)" : "transparent",
            color: settings.font === "sans" ? "var(--inverse-fg)" : "var(--text-primary)",
          }}
        >
          Inter Sans
        </button>
      </div>

      {/* Thème */}
      <div
        className="grid grid-cols-3 rounded-full p-1"
        style={{ backgroundColor: "var(--bg-secondary)" }}
      >
        {(
          [
            { id: "dark", label: t("theme.dark") },
            { id: "light", label: t("theme.light") },
            { id: "sepia", label: t("theme.sepia") },
          ] as const
        ).map((th) => (
          <button
            key={th.id}
            type="button"
            onClick={() => onUpdateSettings({ theme: th.id })}
            className="h-8 rounded-full text-xs font-semibold"
            style={{
              backgroundColor: settings.theme === th.id ? "var(--inverse-bg-pure)" : "transparent",
              color: settings.theme === th.id ? "var(--inverse-fg)" : "var(--text-primary)",
            }}
          >
            {th.label}
          </button>
        ))}
      </div>

      {/* Langue de l'interface */}
      <button
        type="button"
        onClick={() => {
          setAaOpen(false);
          setMoreOpen(false);
          onOpenLanguageModal();
        }}
        className="flex h-11 w-full items-center justify-between rounded-2xl px-4 text-xs font-medium transition-opacity hover:opacity-90 sm:text-sm"
        style={{ backgroundColor: "var(--bg-secondary)", color: "var(--text-primary)" }}
      >
        <span className="flex items-center gap-2.5">
          <Globe className="h-4 w-4" style={{ color: "var(--blue)" }} />
          <span>{t("nav.uiLanguage")}</span>
        </span>
        <span className="inline-flex items-center gap-1 text-xs font-bold" style={{ color: "var(--text-secondary)" }}>
          {uiLangMeta.label}
          <ChevronRight className="h-3.5 w-3.5" />
        </span>
      </button>

      {/* Interrupteurs groupés */}
      <div
        className="overflow-hidden rounded-2xl"
        style={{ backgroundColor: "var(--bg-secondary)" }}
      >
        <button
          type="button"
          onClick={() => onUpdateSettings({ showVerseNumbers: !settings.showVerseNumbers })}
          className="flex h-11 w-full items-center justify-between border-b px-4 text-xs font-medium sm:text-sm"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <span>{t("topbar.verseNumbers")}</span>
          <span
            className="relative inline-flex h-6 w-11 items-center rounded-full transition-colors"
            style={{
              backgroundColor: settings.showVerseNumbers
                ? "var(--inverse-bg-pure)"
                : "var(--bg-tile)",
            }}
          >
            <span
              className={`h-4 w-4 rounded-full transition-transform ${
                settings.showVerseNumbers ? "translate-x-6" : "translate-x-1"
              }`}
              style={{
                backgroundColor: settings.showVerseNumbers ? "var(--inverse-fg)" : "#ffffff",
              }}
            />
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            onUpdateSettings({
              layout: settings.layout === "paragraph" ? "verses" : "paragraph",
            })
          }
          className="flex h-11 w-full items-center justify-between px-4 text-xs font-medium sm:text-sm"
        >
          <span>{t("topbar.oneVersePerLine")}</span>
          <span
            className="relative inline-flex h-6 w-11 items-center rounded-full transition-colors"
            style={{
              backgroundColor:
                settings.layout === "verses" ? "var(--inverse-bg-pure)" : "var(--bg-tile)",
            }}
          >
            <span
              className={`h-4 w-4 rounded-full transition-transform ${
                settings.layout === "verses" ? "translate-x-6" : "translate-x-1"
              }`}
              style={{
                backgroundColor: settings.layout === "verses" ? "var(--inverse-fg)" : "#ffffff",
              }}
            />
          </span>
        </button>
      </div>

      {/* Raccourci défilement auto */}
      <button
        type="button"
        onClick={() => {
          closeFn();
          onOpenAutoScrollSettings();
        }}
        className="flex h-10 w-full items-center justify-between rounded-xl px-3 text-xs font-semibold transition-colors hover:bg-white/10"
        style={{
          backgroundColor: "var(--bg-secondary)",
          color: autoScrollEnabled ? "var(--accent)" : "var(--text-primary)",
        }}
      >
        <span className="flex items-center gap-2">
          <ChevronsDown className="h-4 w-4" />
          {t("nav.autoScroll")}
        </span>
        <ChevronRight className="h-4 w-4 opacity-70" />
      </button>
    </div>
  );

  const bgActive = !isWebRuntime() && Boolean(downloadProgress?.active);
  const bgPct =
    downloadProgress && downloadProgress.total > 0
      ? Math.round(((downloadProgress.completed + downloadProgress.failed) / downloadProgress.total) * 100)
      : 0;
  const bgTooltip = downloadProgress
    ? t("storage.bgTooltip", {
        label: downloadProgress.label || downloadProgress.current_label || "Audio",
        pct: bgPct,
      })
    : "";

  return (
    <header
      className="sticky top-0 z-30 w-full"
      style={{ backgroundColor: "var(--bg-canvas)" }}
    >
      {/* Desktop Header (72px) */}
      <div className="hidden h-[72px] items-center justify-between gap-4 px-6 lg:flex xl:px-10">
        {/* Gauche : Pilule Recherche/Chapitre + Bouton Livres */}
        <div className="flex items-center gap-2">
          <div className="relative" ref={comboRef}>
            <button
              type="button"
              onClick={openCombo}
              className="flex h-10 w-[260px] items-center gap-2.5 rounded-full px-3.5 text-left text-sm transition-colors hover:opacity-95 xl:w-[320px]"
              style={{
                backgroundColor: "var(--bg-elevated)",
                color: "var(--text-primary)",
              }}
              title={t("topbar.searchOrChapterTip")}
            >
              <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-secondary)" }} />
              <span className="truncate font-medium">{currentRefLabel}</span>
            </button>

            {/* Popover flottant 600px exact bible.com (capture 2) */}
            {comboOpen && (
              <div
                className="absolute -left-2 -top-2 z-50 w-[590px] max-w-[calc(100vw-240px)] rounded-[24px] p-3"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  border: "1px solid var(--border-subtle)",
                  boxShadow: "var(--shadow-soft)",
                }}
              >
                <form onSubmit={handleComboSubmit} className="flex items-center gap-2">
                  <div
                    className="flex h-11 flex-1 items-center gap-2.5 rounded-full px-4"
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      border: "2px solid var(--inverse-bg-pure)",
                    }}
                  >
                    <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-primary)" }} />
                    <input
                      ref={comboInputRef}
                      type="text"
                      value={comboQuery}
                      onChange={(e) => setComboQuery(e.target.value)}
                      placeholder={t("topbar.comboPlaceholder")}
                      className="w-full bg-transparent text-sm font-medium outline-none"
                      style={{ color: "var(--text-primary)" }}
                    />
                    <button
                      type="submit"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-white/10"
                      style={{ color: "var(--text-primary)" }}
                      aria-label={t("topbar.go")}
                    >
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setComboOpen(false)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/10"
                    style={{ color: "var(--text-secondary)" }}
                    aria-label={t("ai.close")}
                  >
                    <X className="h-5 w-5" />
                  </button>
                </form>

                {/* Grille des chapitres (9 colonnes exact bible.com) */}
                {displayedBookName && (
                  <div className="mt-4 px-2">
                    <div className="mb-3 flex items-center justify-between">
                      <h3
                        className="text-base font-bold"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {displayedBookName}
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setComboOpen(false);
                          onOpenBooksModal();
                        }}
                        className="text-xs font-medium hover:underline"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {t("topbar.allBooks")}
                      </button>
                    </div>

                    <div className="grid max-h-[210px] grid-cols-9 gap-2 overflow-y-auto pr-1">
                      <button
                        type="button"
                        onClick={() => {
                          setComboOpen(false);
                          onOpenBookInfo();
                        }}
                        className="flex h-11 items-center justify-center rounded-lg transition-colors hover:opacity-85"
                        style={{
                          backgroundColor: "var(--bg-tile)",
                          color: "var(--text-primary)",
                        }}
                        title={t("topbar.aboutThisBook")}
                      >
                        <Info className="h-4 w-4" />
                      </button>
                      {Array.from({ length: displayedChapterCount }, (_, i) => i + 1).map((ch) => {
                        const isActive = displayedBookNr === bookNr && ch === chapter;
                        return (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => {
                              onSelectChapter(displayedBookNr, ch);
                              setComboOpen(false);
                            }}
                            className="flex h-11 items-center justify-center rounded-lg text-[15px] font-bold transition-transform active:scale-95 hover:opacity-90"
                            style={{
                              backgroundColor: isActive
                                ? "var(--inverse-bg-pure)"
                                : "var(--bg-tile)",
                              color: isActive ? "var(--inverse-fg)" : "var(--text-primary)",
                            }}
                          >
                            {ch}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Suggestions rapides */}
                <div className="mt-4 space-y-0.5 px-1">
                  {liveHits.length > 0
                    ? liveHits.map((hit, idx) => (
                        <button
                          key={`${hit.book_nr}-${hit.chapter}-${hit.verse}-${idx}`}
                          type="button"
                          onClick={() => {
                            onSelectChapter(hit.book_nr, hit.chapter, hit.verse);
                            setComboOpen(false);
                          }}
                          className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm hover:bg-white/10"
                        >
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                            style={{ backgroundColor: "var(--bg-secondary)" }}
                          >
                            <Search className="h-3.5 w-3.5" style={{ color: "var(--text-secondary)" }} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                              {hit.book_name} {hit.chapter}:{hit.verse}
                            </span>{" "}
                            <span className="truncate text-xs" style={{ color: "var(--text-secondary)" }}>
                              {hit.text.slice(0, 68)}...
                            </span>
                          </div>
                        </button>
                      ))
                    : [
                        { label: displayedBookName, ch: 1 },
                        { label: `${displayedBookName} ${chapter}:1`, ch: chapter, v: 1 },
                        { label: "Psaumes 23", b: 19, ch: 23 },
                        { label: "Jean 3:16", b: 43, ch: 3, v: 16 },
                      ].map((sug) => (
                        <button
                          key={sug.label}
                          type="button"
                          onClick={() => {
                            onSelectChapter(sug.b ?? displayedBookNr, sug.ch, sug.v);
                            setComboOpen(false);
                          }}
                          className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm hover:bg-white/10"
                          style={{ color: "var(--text-nav)" }}
                        >
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                            style={{ backgroundColor: "var(--bg-secondary)" }}
                          >
                            <Search className="h-3.5 w-3.5" style={{ color: "var(--text-secondary)" }} />
                          </span>
                          <span>{sug.label}</span>
                        </button>
                      ))}
                </div>

                {/* CTA tous les résultats */}
                <div className="mt-3 px-2 pb-1">
                  <button
                    type="button"
                    onClick={() => {
                      const q = comboQuery.trim();
                      setComboOpen(false);
                      onOpenSearchModal(q);
                    }}
                    className="inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors hover:bg-white/10"
                    style={{
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  >
                    <Search className="h-4 w-4" />
                    <span>
                      {t("topbar.seeAllResults", { q: comboQuery.trim() || currentRefLabel })}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenBooksModal}
            className="flex h-8 w-8 items-center justify-center rounded-full border transition-colors hover:bg-white/10"
            style={{
              borderColor: "var(--border-control)",
              color: "var(--text-primary)",
            }}
            title={t("topbar.chooseBookTip")}
            aria-label={t("topbar.chooseBook")}
          >
            <BookOpen className="h-4 w-4" />
          </button>
        </div>

        {/* Droite : Version pill, Audio (blanc plein si actif), Compagnon, Thème, ... */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenVersionsModal}
            className="flex h-8 items-center rounded-full border px-4 text-xs font-bold tracking-wide transition-colors hover:bg-white/10"
            style={{
              borderColor: "var(--border-control)",
              color: "var(--text-primary)",
            }}
            title={t("topbar.changeVersionTip")}
          >
            {activeVersion?.short_name ?? currentVersion.toUpperCase()}
          </button>

          {versions.length > 1 && (
            <button
              type="button"
              onClick={onToggleParallel}
              className="flex h-8 w-8 items-center justify-center rounded-full border transition-colors"
              style={{
                backgroundColor: parallelEnabled ? "var(--inverse-bg)" : "transparent",
                borderColor: parallelEnabled ? "var(--inverse-bg)" : "var(--border-control)",
                color: parallelEnabled ? "var(--inverse-fg)" : "var(--text-primary)",
              }}
              title={t("topbar.parallelModeTip")}
              aria-label={t("nav.compareParallel")}
            >
              <Columns2 className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAiStudyChapter}
            className="flex h-8 w-8 items-center justify-center rounded-full border transition-colors hover:bg-white/10"
            style={{
              borderColor: "var(--border-control)",
              color: "var(--blue)",
            }}
            title={t("topbar.studyChapterAi")}
            aria-label={t("topbar.studyChapterAi")}
          >
            <Sparkles className="h-4 w-4" />
          </button>

          {bgActive && (
            <button
              type="button"
              onClick={onOpenOffline}
              className="relative flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-bold transition-colors hover:opacity-90"
              style={{
                backgroundColor: "var(--blue-soft)",
                borderColor: "var(--blue)",
                color: "var(--blue)",
              }}
              title={bgTooltip}
              aria-label={bgTooltip}
            >
              <span className="relative flex h-2 w-2 shrink-0">
                <span
                  className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75"
                  style={{ backgroundColor: "var(--blue)" }}
                />
                <span
                  className="relative inline-flex h-2 w-2 rounded-full"
                  style={{ backgroundColor: "var(--blue)" }}
                />
              </span>
              <HardDriveDownload className="h-3.5 w-3.5 shrink-0 animate-pulse" />
              <span className="tabular-nums">{bgPct}%</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleAudio}
            className="flex h-8 w-8 items-center justify-center rounded-full border transition-colors"
            style={{
              backgroundColor: audioVisible ? "var(--inverse-bg)" : "transparent",
              borderColor: audioVisible ? "var(--inverse-bg)" : "var(--border-control)",
              color: audioVisible ? "var(--inverse-fg)" : "var(--text-primary)",
            }}
            title={t("topbar.audioPlayer")}
            aria-label={t("topbar.audioPlayer")}
          >
            <Headphones className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleAutoScroll}
            data-autoscroll-trigger
            className="flex h-8 w-8 items-center justify-center rounded-full border transition-colors"
            style={{
              backgroundColor: autoScrollEnabled ? "var(--inverse-bg)" : "transparent",
              borderColor: autoScrollEnabled ? "var(--inverse-bg)" : "var(--border-control)",
              color: autoScrollEnabled ? "var(--inverse-fg)" : "var(--text-primary)",
            }}
            title={t("topbar.autoScrollStatusTip", { state: autoScrollEnabled ? t("topbar.stateOn") : t("topbar.stateOff") })}
            aria-label={t("nav.autoScroll")}
          >
            <ChevronsDown className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleCompanion}
            className="flex h-8 w-8 items-center justify-center rounded-full border transition-colors"
            style={{
              backgroundColor: companionOpen ? "var(--inverse-bg)" : "transparent",
              borderColor: companionOpen ? "var(--inverse-bg)" : "var(--border-control)",
              color: companionOpen ? "var(--inverse-fg)" : "var(--text-primary)",
            }}
            title={t("topbar.companionTip")}
            aria-label={t("topbar.companionTip")}
          >
            <PanelRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            data-aa-trigger
            onClick={() => {
              setAaOpen((o) => !o);
              setMoreOpen(false);
            }}
            className="flex h-8 items-center justify-center rounded-full border px-2.5 font-serif-reader text-xs font-bold transition-colors"
            style={{
              backgroundColor: aaOpen ? "var(--inverse-bg)" : "transparent",
              borderColor: aaOpen ? "var(--inverse-bg)" : "var(--border-control)",
              color: aaOpen ? "var(--inverse-fg)" : "var(--text-primary)",
            }}
            title={t("topbar.displaySettingsTip")}
            aria-label={t("topbar.readingSettings")}
          >
            Aa
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            className="flex h-8 w-8 items-center justify-center rounded-full border transition-colors hover:bg-white/10"
            style={{
              borderColor: "var(--border-control)",
              color: "var(--text-primary)",
            }}
            title={t("topbar.themeTip", { theme: settings.theme === "dark" ? t("theme.dark") : settings.theme === "light" ? t("theme.light") : t("theme.sepia") })}
            aria-label={t("topbar.changeTheme")}
          >
            {settings.theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>

          {/* Menu ... (Plus / Paramètres) */}
          <div className="relative" ref={moreRef}>
            <button
              type="button"
              onClick={() => {
                setMoreOpen((o) => !o);
                setMoreView("menu");
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full border transition-colors hover:bg-white/10"
              style={{
                backgroundColor: moreOpen ? "var(--bg-secondary)" : "transparent",
                borderColor: "var(--border-control)",
                color: "var(--text-primary)",
              }}
              title={t("topbar.moreOptionsTip")}
              aria-label={t("topbar.moreOptions")}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {moreOpen && (
              <div
                className="absolute right-0 top-full mt-2 z-50 rounded-[22px] border p-3"
                style={{
                  width: moreView === "settings" ? "330px" : "268px",
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  boxShadow: "var(--shadow-soft)",
                }}
              >
                {moreView === "menu" && (
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (cloudSession) {
                          (onOpenAccount ?? onOpenAiSettings)();
                        } else {
                          (onOpenAuth ?? onOpenAiSettings)();
                        }
                        setMoreOpen(false);
                      }}
                      className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold hover:bg-white/10"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {cloudSession ? (
                        <span
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                          style={{ backgroundColor: cloudSession.user.avatar_color || "#3b82f6" }}
                        >
                          {getUserInitials(cloudSession.user.display_name, cloudSession.user.email)}
                        </span>
                      ) : (
                        <LogIn className="h-4 w-4 shrink-0" />
                      )}
                      <span>{cloudSession ? t("auth.accountProfile") : t("auth.signIn")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenAiStudyChapter();
                        setMoreOpen(false);
                      }}
                      className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-white/10"
                      style={{ color: "var(--blue)" }}
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>{t("topbar.studyWholeChapter")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenAiSettings();
                        setMoreOpen(false);
                      }}
                      className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-white/10"
                      style={{ color: "var(--blue)" }}
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>{t("topbar.aiSettingsModels")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onToggleParallel();
                        setMoreOpen(false);
                      }}
                      className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-white/10"
                      style={{ color: parallelEnabled ? "var(--accent)" : "var(--text-primary)" }}
                    >
                      <Columns2 className="h-4 w-4" />
                      <span>{parallelEnabled ? t("topbar.exitParallel") : t("topbar.parallel")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        toggleFullscreen();
                        setMoreOpen(false);
                      }}
                      className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-white/10"
                    >
                      <Maximize2 className="h-4 w-4" />
                      <span>{t("topbar.fullscreen")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenAutoScrollSettings();
                        setMoreOpen(false);
                      }}
                      className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-white/10"
                      style={{ color: autoScrollEnabled ? "var(--accent)" : "var(--text-primary)" }}
                    >
                      <ChevronsDown className="h-4 w-4" />
                      <span>{t("nav.autoScroll")}</span>
                    </button>
                    <button
                      type="button"
                      data-aa-trigger
                      onClick={() => {
                        setMoreOpen(false);
                        setAaOpen(true);
                      }}
                      className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-white/10"
                    >
                      <span className="w-4 text-center font-serif-reader text-sm font-bold">AA</span>
                      <span>{t("topbar.readingSettings")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMoreView("shortcuts")}
                      className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-white/10"
                    >
                      <Keyboard className="h-4 w-4" />
                      <span>{t("topbar.shortcuts")}</span>
                    </button>
                  </div>
                )}

                {moreView === "settings" && renderSettingsContent(() => setMoreOpen(false))}

                {moreView === "shortcuts" && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between px-1 pb-1">
                      <span className="text-sm font-bold">{t("topbar.shortcuts")}</span>
                      <button
                        type="button"
                        onClick={() => setMoreView("menu")}
                        className="text-xs hover:underline"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {t("topbar.back")}
                      </button>
                    </div>
                    {[
                      ["/", t("topbar.shortcutSearch")],
                      ["Ctrl+A", t("topbar.shortcutSelectAll")],
                      ["B", t("topbar.shortcutBooks")],
                      ["C", t("topbar.shortcutCompanion")],
                      ["S", t("topbar.shortcutAutoScroll")],
                      ["← / →", t("topbar.shortcutArrows")],
                      ["Space", t("topbar.shortcutSpace")],
                    ].map(([k, label]) => (
                      <div key={k} className="flex items-center justify-between text-xs px-1 py-1">
                        <span style={{ color: "var(--text-secondary)" }}>{label}</span>
                        <kbd
                          className="rounded-md px-2 py-0.5 font-mono font-semibold"
                          style={{ backgroundColor: "var(--bg-secondary)" }}
                        >
                          {k}
                        </kbd>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              cloudSession
                ? (onOpenAccount ?? onOpenAiSettings)()
                : (onOpenAuth ?? onOpenAiSettings)()
            }
            className={
              cloudSession
                ? "flex h-8 items-center gap-2 rounded-full border pl-1.5 pr-3 text-xs font-bold transition-colors hover:bg-white/10"
                : "flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition-opacity hover:opacity-90"
            }
            style={
              cloudSession
                ? {
                    borderColor: "var(--border-control)",
                    color: "var(--text-primary)",
                  }
                : {
                    backgroundColor: "var(--inverse-bg)",
                    color: "var(--inverse-fg)",
                  }
            }
            title={
              cloudSession
                ? `${t("auth.myAccount")} : ${cloudSession.user.email}`
                : t("auth.signIn")
            }
          >
            {cloudSession ? (
              <>
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                  style={{ backgroundColor: cloudSession.user.avatar_color || "#3b82f6" }}
                >
                  {getUserInitials(cloudSession.user.display_name, cloudSession.user.email)}
                </span>
                <span className="max-w-[120px] truncate">
                  {cloudSession.user.display_name || t("auth.myAccount")}
                </span>
              </>
            ) : (
              <>
                <LogIn className="h-3.5 w-3.5 shrink-0" />
                <span>{t("auth.signIn")}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Tablette / Mobile Header : une seule barre fine (52px) */}
      <div
        className="flex h-[52px] items-center justify-between gap-2 border-b px-2.5 lg:hidden"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:opacity-90"
            style={{ backgroundColor: "var(--bg-elevated)", color: "var(--text-primary)" }}
            aria-label={t("nav.openMenu")}
            title={t("nav.menu")}
          >
            <Menu className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={onOpenBooksModal}
            className="flex h-9 min-w-0 max-w-[118px] items-center gap-1 rounded-full px-2.5 text-sm font-bold transition-colors hover:opacity-90 sm:max-w-[220px] sm:px-3"
            style={{ backgroundColor: "var(--bg-elevated)", color: "var(--text-primary)" }}
            title={t("topbar.chooseBookChapter")}
          >
            <span className="truncate">{currentRefLabel}</span>
            <ChevronDown className="h-4 w-4 shrink-0" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={onOpenVersionsModal}
            className="h-7 rounded-full border px-2 text-[11px] font-bold transition-colors hover:bg-white/10 sm:h-8 sm:px-2.5 sm:text-xs"
            style={{ borderColor: "var(--border-control)", color: "var(--text-primary)" }}
            title={t("topbar.versionsAndLangs")}
          >
            {activeVersion?.short_name ?? currentVersion.toUpperCase()}
          </button>
          {bgActive && (
            <button
              type="button"
              onClick={onOpenOffline}
              className="relative flex h-7 items-center gap-1 rounded-full border px-2 text-[10px] font-bold sm:h-8 sm:px-2.5 sm:text-[11px]"
              style={{
                backgroundColor: "var(--blue-soft)",
                borderColor: "var(--blue)",
                color: "var(--blue)",
              }}
              title={bgTooltip}
              aria-label={bgTooltip}
            >
              <span className="relative flex h-1.5 w-1.5 shrink-0">
                <span
                  className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75"
                  style={{ backgroundColor: "var(--blue)" }}
                />
                <span
                  className="relative inline-flex h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: "var(--blue)" }}
                />
              </span>
              <HardDriveDownload className="h-3.5 w-3.5 shrink-0 animate-pulse" />
              <span className="tabular-nums">{bgPct}%</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleAudio}
            className="flex h-7 w-7 items-center justify-center rounded-full border transition-colors sm:h-8 sm:w-8"
            style={{
              backgroundColor: audioVisible ? "var(--inverse-bg)" : "transparent",
              borderColor: audioVisible ? "var(--inverse-bg)" : "var(--border-control)",
              color: audioVisible ? "var(--inverse-fg)" : "var(--text-primary)",
            }}
            aria-label={t("nav.audioShort")}
            title={t("topbar.audioPlayer")}
          >
            <Headphones className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleAutoScroll}
            data-autoscroll-trigger
            className="flex h-7 w-7 items-center justify-center rounded-full border transition-colors sm:h-8 sm:w-8"
            style={{
              backgroundColor: autoScrollEnabled ? "var(--inverse-bg)" : "transparent",
              borderColor: autoScrollEnabled ? "var(--inverse-bg)" : "var(--border-control)",
              color: autoScrollEnabled ? "var(--inverse-fg)" : "var(--text-primary)",
            }}
            aria-label={t("nav.autoScroll")}
            title={t("topbar.autoScrollStatusTip", { state: autoScrollEnabled ? t("topbar.stateOn") : t("topbar.stateOff") })}
          >
            <ChevronsDown className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </button>
          <button
            type="button"
            onClick={onOpenAiStudyChapter}
            className="flex h-7 w-7 items-center justify-center rounded-full border transition-colors hover:bg-white/10 sm:h-8 sm:w-8"
            style={{
              borderColor: "var(--border-control)",
              color: "var(--blue)",
            }}
            aria-label={t("topbar.studyChapterAi")}
            title={t("topbar.studyChapterAi")}
          >
            <Sparkles className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </button>
          <button
            type="button"
            data-aa-trigger
            onClick={() => setAaOpen((o) => !o)}
            className="flex h-7 items-center justify-center rounded-full border px-2 font-serif-reader text-[11px] font-bold transition-colors sm:h-8 sm:px-2.5 sm:text-xs"
            style={{
              backgroundColor: aaOpen ? "var(--inverse-bg)" : "transparent",
              borderColor: aaOpen ? "var(--inverse-bg)" : "var(--border-control)",
              color: aaOpen ? "var(--inverse-fg)" : "var(--text-primary)",
            }}
            aria-label={t("topbar.fontSize")}
            title={t("topbar.displaySettingsTip")}
          >
            Aa
          </button>
          <button
            type="button"
            onClick={cycleTheme}
            className="flex h-7 w-7 items-center justify-center rounded-full border transition-colors hover:bg-white/10 sm:h-8 sm:w-8"
            style={{
              borderColor: "var(--border-control)",
              color: "var(--text-primary)",
            }}
            title={t("topbar.themeTip", { theme: settings.theme === "dark" ? t("theme.dark") : settings.theme === "light" ? t("theme.light") : t("theme.sepia") })}
            aria-label={t("topbar.changeTheme")}
          >
            {settings.theme === "dark" ? (
              <Sun className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            ) : (
              <Moon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Popover Aa partagé desktop & mobile */}
      {aaOpen && (
        <div
          ref={aaPanelRef}
          className="fixed right-3 top-[58px] z-50 w-[328px] max-w-[calc(100vw-24px)] rounded-[22px] border p-4 lg:right-10 lg:top-[66px]"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            boxShadow: "var(--shadow-soft)",
          }}
        >
          {renderSettingsContent(() => setAaOpen(false))}
        </div>
      )}
    </header>
  );
};
