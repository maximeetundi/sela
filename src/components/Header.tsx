import React, { useEffect, useRef, useState } from "react";
import {
  Bookmark,
  BookOpen,
  ChevronDown,
  Columns2,
  Compass,
  Globe,
  HardDriveDownload,
  Headphones,
  Moon,
  Search,
  Sun,
} from "lucide-react";
import { ReaderSettings, ThemeMode, VersionInfo } from "../lib/types";

interface HeaderProps {
  versions: VersionInfo[];
  currentVersion: string;
  onChangeVersion: (id: string) => void;
  parallelEnabled: boolean;
  onToggleParallel: () => void;
  parallelVersion: string;
  onChangeParallelVersion: (id: string) => void;
  bookName: string;
  chapter: number;
  onOpenBookModal: () => void;
  onOpenVersionsModal: () => void;
  onOpenExplore: () => void;
  onOpenSearch: () => void;
  audioVisible: boolean;
  audioPlaying: boolean;
  onToggleAudio: () => void;
  onOpenBookmarks: () => void;
  bookmarkCount: number;
  onOpenOffline: () => void;
  downloadedAudioCount: number;
  settings: ReaderSettings;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  appearanceOpen: boolean;
  onToggleAppearance: () => void;
  appearanceNode?: React.ReactNode;
}

export const Header: React.FC<HeaderProps> = ({
  versions,
  currentVersion,
  onChangeVersion,
  parallelEnabled,
  onToggleParallel,
  parallelVersion,
  onChangeParallelVersion,
  bookName,
  chapter,
  onOpenBookModal,
  onOpenVersionsModal,
  onOpenExplore,
  onOpenSearch,
  audioVisible,
  audioPlaying,
  onToggleAudio,
  onOpenBookmarks,
  bookmarkCount,
  onOpenOffline,
  downloadedAudioCount,
  settings,
  onUpdateSettings,
  appearanceOpen,
  onToggleAppearance,
  appearanceNode,
}) => {
  const [versionMenuOpen, setVersionMenuOpen] = useState(false);
  const versionMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (versionMenuRef.current && !versionMenuRef.current.contains(e.target as Node)) {
        setVersionMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const activeVersion = versions.find((v) => v.id === currentVersion);

  const cycleTheme = () => {
    const order: ThemeMode[] = ["light", "sepia", "dark"];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    onUpdateSettings({ theme: next });
  };

  return (
    <header
      className="sticky top-0 z-30 h-14 border-b backdrop-blur-md"
      style={{
        backgroundColor: "var(--header-bg)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <div className="mx-auto flex h-full max-w-[1360px] items-center justify-between gap-2 px-3 sm:px-5">
        {/* Gauche : Logo + Sélecteur Livre/Chapitre + Version */}
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <div
            className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg sm:flex"
            style={{ backgroundColor: "var(--accent)", color: "#fff" }}
            title="Bible Locale"
          >
            <BookOpen className="h-4 w-4" strokeWidth={2.2} />
          </div>

          <button
            type="button"
            onClick={onOpenBookModal}
            className="flex h-10 max-w-[165px] items-center gap-1 rounded-full px-3 text-sm font-semibold transition-colors sm:h-9 sm:max-w-none sm:px-3.5"
            style={{
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-primary)",
            }}
            title="Choisir un livre et un chapitre"
          >
            <span className="truncate">
              {bookName ? `${bookName} ${chapter}` : "Charger..."}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 opacity-70" />
          </button>

          <div className="relative" ref={versionMenuRef}>
            <button
              type="button"
              onClick={() => setVersionMenuOpen((v) => !v)}
              className="flex h-10 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-colors sm:h-9 sm:px-3 sm:text-sm"
              style={{
                backgroundColor: "var(--bg-surface)",
                color: "var(--text-primary)",
              }}
              title="Changer de traduction"
            >
              <span className="whitespace-nowrap">
                {activeVersion?.short_name ?? currentVersion.toUpperCase()}
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
            </button>

            {versionMenuOpen && (
              <div
                className="absolute left-0 top-full mt-2 w-72 rounded-2xl border p-2 shadow-xl"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  boxShadow: "var(--shadow-soft)",
                }}
              >
                <div
                  className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  Traductions installées ({versions.length})
                </div>
                <div className="max-h-64 overflow-y-auto space-y-0.5">
                  {versions.map((v) => {
                    const active = v.id === currentVersion;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          onChangeVersion(v.id);
                          setVersionMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition-colors"
                        style={{
                          backgroundColor: active ? "var(--accent-soft)" : "transparent",
                          color: active ? "var(--accent)" : "var(--text-primary)",
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold">{v.short_name}</span>
                            <span
                              className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase"
                              style={{
                                backgroundColor: "var(--bg-surface)",
                                color: "var(--text-muted)",
                              }}
                            >
                              {v.language}
                            </span>
                          </div>
                          <div
                            className="truncate text-xs"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            {v.name}
                          </div>
                        </div>
                        {active && (
                          <span
                            className="ml-2 h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: "var(--accent)" }}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="mt-2 border-t pt-2 space-y-1"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setVersionMenuOpen(false);
                      onOpenVersionsModal();
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors sm:text-sm"
                    style={{
                      backgroundColor: "var(--blue-soft)",
                      color: "var(--blue)",
                    }}
                  >
                    <Globe className="h-4 w-4 shrink-0" />
                    <span>+ Ajouter d&apos;autres langues (gratuit)</span>
                  </button>

                  {versions.length > 1 && (
                    <div className="hidden lg:block pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onToggleParallel();
                          setVersionMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors"
                        style={{
                          backgroundColor: parallelEnabled ? "var(--blue-soft)" : "transparent",
                          color: parallelEnabled ? "var(--blue)" : "var(--text-primary)",
                        }}
                      >
                        <Columns2 className="h-4 w-4" />
                        <span>
                          {parallelEnabled ? "Quitter le mode parallèle" : "Comparer 2 versions"}
                        </span>
                      </button>
                      {parallelEnabled && (
                        <div className="mt-1 px-3 pb-1">
                          <label
                            className="mb-1 block text-[11px]"
                            style={{ color: "var(--text-muted)" }}
                          >
                            Colonne droite :
                          </label>
                          <select
                            value={parallelVersion}
                            onChange={(e) => onChangeParallelVersion(e.target.value)}
                            className="w-full rounded-lg border px-2 py-1 text-xs"
                            style={{
                              backgroundColor: "var(--bg-surface)",
                              borderColor: "var(--border-subtle)",
                              color: "var(--text-primary)",
                            }}
                          >
                            {versions
                              .filter((v) => v.id !== currentVersion)
                              .map((v) => (
                                <option key={v.id} value={v.id}>
                                  [{v.language.toUpperCase()}] {v.short_name} — {v.name}
                                </option>
                              ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {versions.length > 1 && (
            <button
              type="button"
              onClick={onToggleParallel}
              className="hidden h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors lg:flex"
              style={{
                backgroundColor: parallelEnabled ? "var(--blue-soft)" : "transparent",
                color: parallelEnabled ? "var(--blue)" : "var(--text-secondary)",
              }}
              title="Mode lecture parallèle"
            >
              <Columns2 className="h-4 w-4" />
              <span className="hidden xl:inline">Parallèle</span>
            </button>
          )}
        </div>

        {/* Droite : Actions */}
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          <button
            type="button"
            onClick={onOpenExplore}
            className="flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-9 sm:w-auto sm:gap-1.5 sm:px-2.5"
            style={{ color: "var(--text-secondary)" }}
            title="Explorer (Verset du jour, Thèmes, Parcours)"
            aria-label="Explorer"
          >
            <Compass className="h-[18px] w-[18px]" />
            <span className="hidden text-xs font-semibold md:inline">Explorer</span>
          </button>

          <button
            type="button"
            onClick={onOpenSearch}
            className="flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-9 sm:w-9"
            style={{ color: "var(--text-secondary)" }}
            title="Rechercher (Ctrl+K)"
            aria-label="Rechercher"
          >
            <Search className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={onToggleAudio}
            className="relative flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-9 sm:w-9"
            style={{
              backgroundColor: audioVisible ? "var(--accent-soft)" : "transparent",
              color: audioVisible ? "var(--accent)" : "var(--text-secondary)",
            }}
            title="Lecteur audio"
            aria-label="Lecteur audio"
          >
            <Headphones className="h-[18px] w-[18px]" />
            {audioPlaying && (
              <span
                className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full animate-pulse"
                style={{ backgroundColor: "var(--accent)" }}
              />
            )}
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            className="hidden h-9 w-9 items-center justify-center rounded-full transition-colors sm:flex"
            style={{ color: "var(--text-secondary)" }}
            title={`Thème : ${
              settings.theme === "light"
                ? "Clair"
                : settings.theme === "sepia"
                  ? "Sépia"
                  : "Sombre"
            } (cliquer pour changer)`}
            aria-label="Changer le thème"
          >
            {settings.theme === "dark" ? (
              <Moon className="h-[18px] w-[18px]" />
            ) : (
              <Sun className="h-[18px] w-[18px]" />
            )}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={onToggleAppearance}
              className="flex h-10 w-10 items-center justify-center rounded-full font-serif-reader text-sm font-bold transition-colors sm:h-9 sm:w-9"
              style={{
                backgroundColor: appearanceOpen ? "var(--bg-surface)" : "transparent",
                color: appearanceOpen ? "var(--text-primary)" : "var(--text-secondary)",
              }}
              title="Apparence et police"
              aria-label="Apparence"
            >
              Aa
            </button>
            {appearanceOpen && appearanceNode}
          </div>

          <button
            type="button"
            onClick={onOpenBookmarks}
            className="relative flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-9 sm:w-9"
            style={{ color: "var(--text-secondary)" }}
            title="Favoris et notes"
            aria-label="Favoris"
          >
            <Bookmark className="h-[18px] w-[18px]" />
            {bookmarkCount > 0 && (
              <span
                className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
                style={{ backgroundColor: "var(--blue)" }}
              >
                {bookmarkCount > 99 ? "99+" : bookmarkCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenOffline}
            className="relative flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-9 sm:w-9"
            style={{ color: "var(--text-secondary)" }}
            title={`Audio hors-ligne (${downloadedAudioCount} chapitres en local)`}
            aria-label="Gestionnaire hors-ligne"
          >
            <HardDriveDownload className="h-[18px] w-[18px]" />
            {downloadedAudioCount > 0 && (
              <span
                className="absolute bottom-1 right-1 h-2 w-2 rounded-full"
                style={{ backgroundColor: "var(--green)" }}
              />
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
