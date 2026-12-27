import React, { useEffect } from "react";
import {
  Bookmark,
  BookOpen,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ChevronsDown,
  Columns2,
  Globe,
  HardDriveDownload,
  Home,
  LogIn,
  PanelRight,
  Search,
  Sparkles,
  Sun,
  Target,
  X,
} from "./Icons";
import { DownloadState, ReaderSettings, RecentChapter } from "../lib/types";
import { isWebRuntime } from "../lib/api";
import { CloudSession } from "../lib/cloud";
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

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  recents: RecentChapter[];
  currentBookNr: number;
  currentChapter: number;
  currentVersionId: string;
  currentVersionShort: string;
  downloadedAudioCount: number;
  downloadProgress?: DownloadState | null;
  goalsCount: number;
  hasActiveGoal: boolean;
  onOpenHome: () => void;
  onFocusBible: () => void;
  onOpenDailyVerse: () => void;
  onOpenGoals: () => void;
  onOpenPlans: () => void;
  onOpenOffline: () => void;
  onOpenAiStudy: () => void;
  onOpenAiSettings: () => void;
  cloudSession?: CloudSession | null;
  onOpenAuth?: () => void;
  activeSection?: "bible" | "ai";
  onOpenVersions: () => void;
  onOpenLanguageModal: () => void;
  onOpenSearch: () => void;
  onOpenBooks: () => void;
  canParallel: boolean;
  parallelEnabled: boolean;
  onToggleParallel: () => void;
  companionOpen: boolean;
  onToggleCompanion: () => void;
  autoScrollEnabled: boolean;
  onOpenAutoScrollSettings: () => void;
  settings: ReaderSettings;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onSelectRecent: (r: RecentChapter) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  recents,
  currentBookNr,
  currentChapter,
  currentVersionId,
  currentVersionShort,
  downloadedAudioCount,
  downloadProgress = null,
  goalsCount,
  hasActiveGoal,
  onOpenHome,
  onFocusBible,
  onOpenDailyVerse,
  onOpenGoals,
  onOpenPlans,
  onOpenOffline,
  onOpenAiStudy,
  onOpenAiSettings,
  cloudSession = null,
  onOpenAuth,
  activeSection = "bible",
  onOpenVersions,
  onOpenLanguageModal,
  onOpenSearch,
  onOpenBooks,
  canParallel,
  parallelEnabled,
  onToggleParallel,
  companionOpen,
  onToggleCompanion,
  autoScrollEnabled,
  onOpenAutoScrollSettings,
  settings,
  onUpdateSettings,
  onSelectRecent,
}) => {
  const { meta, t } = useI18n();
  const isWeb = isWebRuntime();
  const bgActive = !isWeb && Boolean(downloadProgress?.active);
  const bgPct =
    downloadProgress && downloadProgress.total > 0
      ? Math.round(((downloadProgress.completed + downloadProgress.failed) / downloadProgress.total) * 100)
      : 0;
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseMobile();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, onCloseMobile]);

  const run = (fn: () => void) => {
    onCloseMobile();
    fn();
  };

  return (
    <>
      {/* Sidebar Desktop sticky (220px <-> 64px) */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col overflow-hidden border-r transition-[width] duration-200 lg:flex ${
          collapsed ? "w-[64px]" : "w-[220px]"
        }`}
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
        }}
      >
        {/* Header marque */}
        <div
          className={`flex h-[68px] shrink-0 items-center ${
            collapsed ? "flex-col justify-center gap-1.5 px-1" : "justify-between px-3.5"
          }`}
        >
          <button
            type="button"
            onClick={onFocusBible}
            className="flex min-w-0 items-center gap-2.5 text-left"
            title="Sela — Bible & Audio"
          >
            <img
              src="/icon.png"
              alt="Sela"
              className="h-8 w-8 shrink-0 rounded-lg object-cover shadow-sm"
            />
            {!collapsed && (
              <span
                className="truncate text-[16px] font-bold tracking-tight"
                style={{ color: "var(--text-primary)" }}
              >
                Sela
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleCollapse}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition-opacity hover:opacity-100 opacity-80"
            style={{
              borderColor: "var(--border-subtle)",
              color: "var(--text-nav)",
            }}
            title={collapsed ? t("nav.expandMenu") : t("nav.collapseMenu")}
            aria-label={collapsed ? t("nav.expandMenu") : t("nav.collapseMenu")}
          >
            {collapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronLeft className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Navigation principale */}
        <nav className={`flex flex-col gap-1 ${collapsed ? "px-1.5" : "px-2"}`}>
          <button
            type="button"
            onClick={onOpenAiStudy}
            className={`flex items-center rounded-xl transition-colors ${
              activeSection === "ai" ? "font-semibold" : "font-medium hover:bg-white/10"
            } ${
              collapsed
                ? "flex-col justify-center gap-1 py-2 text-[10px]"
                : "h-10 gap-3 px-3 text-[13px]"
            }`}
            style={{
              backgroundColor: activeSection === "ai" ? "var(--nav-active-bg)" : "transparent",
              color: "var(--blue)",
            }}
            title={t("sidebar.aiDedicatedTip")}
          >
            <Sparkles className="h-[18px] w-[18px] shrink-0" />
            <span className="truncate">{collapsed ? t("nav.aiShort") : t("nav.aiAssistant")}</span>
          </button>

          <button
            type="button"
            onClick={onOpenHome}
            className={`flex items-center rounded-xl transition-colors hover:bg-white/10 ${
              collapsed
                ? "flex-col justify-center gap-1 py-2 text-[10px]"
                : "h-10 gap-3 px-3 text-[13px] font-medium"
            }`}
            style={{ color: "var(--text-nav)" }}
          >
            <Home className="h-[18px] w-[18px] shrink-0" />
            <span className="truncate">{t("nav.home")}</span>
          </button>

          <button
            type="button"
            onClick={onFocusBible}
            className={`flex items-center rounded-xl transition-colors ${
              activeSection === "bible" ? "font-semibold" : "font-medium hover:bg-white/10"
            } ${
              collapsed
                ? "flex-col justify-center gap-1 py-2 text-[10px]"
                : "h-10 gap-3 px-3 text-[13px]"
            }`}
            style={{
              backgroundColor: activeSection === "bible" ? "var(--nav-active-bg)" : "transparent",
              color: activeSection === "bible" ? "var(--text-primary)" : "var(--text-nav)",
            }}
          >
            <BookOpen className="h-[18px] w-[18px] shrink-0" />
            <span className="truncate">{t("nav.bible")}</span>
          </button>

          <button
            type="button"
            onClick={onOpenDailyVerse}
            className={`flex items-center rounded-xl transition-colors hover:bg-white/10 ${
              collapsed
                ? "flex-col justify-center gap-1 py-2 text-[10px]"
                : "h-10 gap-3 px-3 text-[13px] font-medium"
            }`}
            style={{ color: "var(--text-nav)" }}
          >
            <Sun className="h-[18px] w-[18px] shrink-0" />
            <span className="truncate">{collapsed ? t("nav.dailyShort") : t("nav.dailyVerse")}</span>
          </button>
        </nav>

        {/* RÉCENTES (historique local SQLite) */}
        {!collapsed && recents.length > 0 && (
          <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-2">
            <div
              className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-muted)" }}
            >
              {t("nav.recents")}
            </div>
            <div className="space-y-0.5">
              {recents.slice(0, 6).map((r) => {
                const isCurrent =
                  r.bookNr === currentBookNr &&
                  r.chapter === currentChapter &&
                  r.versionId === currentVersionId;
                return (
                  <button
                    key={`${r.versionId}-${r.bookNr}-${r.chapter}`}
                    type="button"
                    onClick={() => onSelectRecent(r)}
                    className="flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-white/10"
                    style={{
                      backgroundColor: isCurrent ? "rgba(255,255,255,0.06)" : "transparent",
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                        style={{
                          backgroundColor: "var(--bg-secondary)",
                          color: "var(--text-secondary)",
                        }}
                      >
                        <Bookmark className="h-3 w-3" />
                      </span>
                      <span
                        className="line-clamp-2 text-[12px] font-medium leading-tight"
                        style={{
                          color: isCurrent ? "var(--text-primary)" : "var(--text-nav)",
                        }}
                      >
                        {r.bookName} {r.chapter}
                      </span>
                    </div>
                    <span
                      className="shrink-0 text-[10px] font-semibold uppercase"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {r.versionShort.replace(/\s+\d{4}$/, "")}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(collapsed || recents.length === 0) && <div className="flex-1" />}

        {/* Séparateur & Navigation secondaire */}
        <div
          className={`mx-2 my-2 border-t pt-2 flex flex-col gap-1 ${collapsed ? "items-center" : ""}`}
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <button
            type="button"
            onClick={onOpenGoals}
            className={`flex items-center justify-between rounded-xl transition-colors hover:bg-white/10 ${
              collapsed
                ? "w-full flex-col justify-center gap-1 py-2 text-[10px]"
                : "h-10 px-3 text-[13px] font-medium"
            }`}
            style={{ color: hasActiveGoal ? "var(--green)" : "var(--text-nav)" }}
            title={t("sidebar.goalsTip")}
          >
            <span className={`flex items-center ${collapsed ? "flex-col gap-1" : "gap-3"}`}>
              <Target className="h-[18px] w-[18px] shrink-0" />
              <span className="truncate">{t("nav.goals")}</span>
            </span>
            {!collapsed && goalsCount > 0 && (
              <span
                className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: hasActiveGoal ? "var(--green-soft)" : "var(--bg-secondary)",
                  color: hasActiveGoal ? "var(--green)" : "var(--text-muted)",
                }}
              >
                {goalsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenPlans}
            className={`flex items-center rounded-xl transition-colors hover:bg-white/10 ${
              collapsed
                ? "w-full flex-col justify-center gap-1 py-2 text-[10px]"
                : "h-10 gap-3 px-3 text-[13px] font-medium"
            }`}
            style={{ color: "var(--text-nav)" }}
          >
            <CheckSquare className="h-[18px] w-[18px] shrink-0" />
            <span className="truncate">{t("nav.plans")}</span>
          </button>

          {!isWeb && (
            <button
              type="button"
              onClick={onOpenOffline}
              className={`flex items-center justify-between rounded-xl transition-colors hover:bg-white/10 ${
                collapsed
                  ? "w-full flex-col justify-center gap-1 py-2 text-[10px]"
                  : "h-10 px-3 text-[13px] font-medium"
              }`}
              style={{ color: "var(--text-nav)" }}
              title={`Audio (${settings.audioMode === "online" ? t("audio.online") : t("audio.offline")} • ${downloadedAudioCount})`}
            >
              <span className={`relative flex items-center ${collapsed ? "flex-col gap-1" : "gap-3"}`}>
                <HardDriveDownload
                  className={`h-[18px] w-[18px] shrink-0 ${bgActive ? "animate-pulse" : ""}`}
                  style={bgActive ? { color: "var(--blue)" } : undefined}
                />
                {bgActive && (
                  <span className="absolute -top-0.5 left-3 flex h-2 w-2">
                    <span
                      className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75"
                      style={{ backgroundColor: "var(--blue)" }}
                    />
                    <span
                      className="relative inline-flex h-2 w-2 rounded-full"
                      style={{ backgroundColor: "var(--blue)" }}
                    />
                  </span>
                )}
                <span className="truncate">{t("nav.audioShort")}</span>
              </span>
              {!collapsed && (
                <span
                  className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums"
                  style={{
                    backgroundColor: bgActive
                      ? "var(--blue-soft)"
                      : settings.audioMode === "online"
                        ? "var(--blue-soft)"
                        : "var(--green-soft)",
                    color: bgActive
                      ? "var(--blue)"
                      : settings.audioMode === "online"
                        ? "var(--blue)"
                        : "var(--green)",
                  }}
                >
                  {bgActive
                    ? `${bgPct}%`
                    : settings.audioMode === "online"
                      ? t("audio.online")
                      : downloadedAudioCount > 0
                        ? downloadedAudioCount
                        : t("audio.local")}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Compte & synchro + langue de l'interface + version en bas */}
        <div className="space-y-1 p-2 pt-1">
          <button
            type="button"
            onClick={() => (cloudSession ? onOpenAiSettings() : (onOpenAuth ?? onOpenAiSettings)())}
            className={`flex h-9 w-full items-center rounded-xl transition-colors hover:opacity-90 ${
              collapsed ? "justify-center px-1" : "justify-center gap-2 px-3 text-[12px] font-bold"
            }`}
            style={
              cloudSession
                ? { color: "var(--text-primary)", backgroundColor: "var(--bg-secondary)" }
                : { color: "var(--inverse-fg)", backgroundColor: "var(--inverse-bg)" }
            }
            title={
              cloudSession
                ? `${cloudSession.user.email}`
                : t("auth.signIn")
            }
          >
            {collapsed ? (
              cloudSession ? (
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white"
                  style={{ backgroundColor: cloudSession.user.avatar_color || "#3b82f6" }}
                >
                  {getUserInitials(cloudSession.user.display_name, cloudSession.user.email)}
                </span>
              ) : (
                <LogIn className="h-[15px] w-[15px]" />
              )
            ) : (
              <span className="flex min-w-0 items-center gap-2">
                {cloudSession ? (
                  <span
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                    style={{ backgroundColor: cloudSession.user.avatar_color || "#3b82f6" }}
                  >
                    {getUserInitials(cloudSession.user.display_name, cloudSession.user.email)}
                  </span>
                ) : (
                  <LogIn className="h-[15px] w-[15px] shrink-0" />
                )}
                <span className="truncate">
                  {cloudSession ? (cloudSession.user.display_name || cloudSession.user.email) : t("auth.signIn")}
                </span>
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onOpenLanguageModal}
            className={`flex h-9 w-full items-center rounded-xl transition-colors hover:bg-white/10 ${
              collapsed ? "justify-center px-1" : "justify-between px-3 text-[12px] font-medium"
            }`}
            style={{ color: "var(--text-nav)" }}
            title={`${t("nav.uiLanguage")} : ${meta.label}`}
          >
            {collapsed ? (
              <span className="text-[11px] font-bold">{meta.short}</span>
            ) : (
              <>
                <span className="flex min-w-0 items-center gap-2.5">
                  <Globe className="h-[15px] w-[15px] shrink-0" style={{ color: "var(--blue)" }} />
                  <span className="truncate font-semibold">{meta.label}</span>
                </span>
                <span
                  className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {meta.short}
                </span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onOpenVersions}
            className={`flex h-9 w-full items-center rounded-xl transition-colors hover:bg-white/10 ${
              collapsed ? "justify-center px-1" : "justify-between px-3 text-[12px] font-medium"
            }`}
            style={{ color: "var(--text-secondary)" }}
            title={t("topbar.versionsAndLangs")}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <BookOpen className="h-[15px] w-[15px] shrink-0" />
              {!collapsed && <span className="truncate">{currentVersionShort}</span>}
            </span>
          </button>
        </div>
      </aside>

      {/* Tiroir Hamburger Tablette / Mobile (< lg) */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={t("sidebar.navMenu")}
        >
          {/* Fond assombri cliquable */}
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
            onClick={onCloseMobile}
          />

          {/* Panneau latéral */}
          <aside
            className="relative flex h-full w-[290px] max-w-[85vw] flex-col border-r shadow-2xl"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-subtle)",
            }}
          >
            {/* En-tête */}
            <div
              className="flex h-14 shrink-0 items-center justify-between border-b px-4"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <button
                type="button"
                onClick={() => run(onFocusBible)}
                className="flex min-w-0 items-center gap-2.5 text-left"
              >
                <img
                  src="/icon.png"
                  alt="Sela"
                  className="h-8 w-8 shrink-0 rounded-lg object-cover shadow-sm"
                />
                <span
                  className="truncate text-[16px] font-bold tracking-tight"
                  style={{ color: "var(--text-primary)" }}
                >
                  Sela
                </span>
              </button>

              <button
                type="button"
                onClick={onCloseMobile}
                className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/10"
                style={{ color: "var(--text-secondary)" }}
                aria-label={t("nav.closeMenu")}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Zone scrollable */}
            <div className="flex-1 space-y-4 overflow-y-auto px-3 py-3">
              {/* Navigation */}
              <nav className="flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => run(onOpenAiStudy)}
                  className={`flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] transition-colors ${
                    activeSection === "ai" ? "font-semibold" : "font-medium hover:bg-white/10"
                  }`}
                  style={{
                    backgroundColor:
                      activeSection === "ai" ? "var(--nav-active-bg)" : "transparent",
                    color: "var(--blue)",
                  }}
                >
                  <Sparkles className="h-[18px] w-[18px] shrink-0" />
                  <span>{t("nav.aiAssistant")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => run(onOpenHome)}
                  className="flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/10"
                  style={{ color: "var(--text-nav)" }}
                >
                  <Home className="h-[18px] w-[18px] shrink-0" />
                  <span>{t("nav.home")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => run(onFocusBible)}
                  className={`flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] transition-colors ${
                    activeSection === "bible" ? "font-semibold" : "font-medium hover:bg-white/10"
                  }`}
                  style={{
                    backgroundColor:
                      activeSection === "bible" ? "var(--nav-active-bg)" : "transparent",
                    color:
                      activeSection === "bible" ? "var(--text-primary)" : "var(--text-nav)",
                  }}
                >
                  <BookOpen className="h-[18px] w-[18px] shrink-0" />
                  <span>{t("nav.bible")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => run(onOpenDailyVerse)}
                  className="flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/10"
                  style={{ color: "var(--text-nav)" }}
                >
                  <Sun className="h-[18px] w-[18px] shrink-0" />
                  <span>{t("nav.dailyVerse")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => run(onOpenGoals)}
                  className="flex h-10 items-center justify-between rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/10"
                  style={{ color: hasActiveGoal ? "var(--green)" : "var(--text-nav)" }}
                >
                  <span className="flex items-center gap-3">
                    <Target className="h-[18px] w-[18px] shrink-0" />
                    <span>{t("nav.goals")}</span>
                  </span>
                  {goalsCount > 0 && (
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: hasActiveGoal ? "var(--green-soft)" : "var(--bg-secondary)",
                        color: hasActiveGoal ? "var(--green)" : "var(--text-muted)",
                      }}
                    >
                      {goalsCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => run(onOpenPlans)}
                  className="flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/10"
                  style={{ color: "var(--text-nav)" }}
                >
                  <CheckSquare className="h-[18px] w-[18px] shrink-0" />
                  <span>{t("nav.plans")}</span>
                </button>
                {!isWeb && (
                  <button
                    type="button"
                    onClick={() => run(onOpenOffline)}
                    className="flex h-10 items-center justify-between rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/10"
                    style={{ color: "var(--text-nav)" }}
                  >
                    <span className="relative flex items-center gap-3">
                      <HardDriveDownload
                        className={`h-[18px] w-[18px] shrink-0 ${bgActive ? "animate-pulse" : ""}`}
                        style={bgActive ? { color: "var(--blue)" } : undefined}
                      />
                      <span>{t("nav.offlineAudio")}</span>
                    </span>
                    {bgActive ? (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums"
                        style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
                      >
                        <span className="relative flex h-1.5 w-1.5">
                          <span
                            className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75"
                            style={{ backgroundColor: "var(--blue)" }}
                          />
                          <span
                            className="relative inline-flex h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: "var(--blue)" }}
                          />
                        </span>
                        {bgPct}%
                      </span>
                    ) : downloadedAudioCount > 0 ? (
                      <span
                        className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{ backgroundColor: "var(--green-soft)", color: "var(--green)" }}
                      >
                        {downloadedAudioCount}
                      </span>
                    ) : null}
                  </button>
                )}
              </nav>

              {/* Outils de lecture */}
              <div
                className="border-t pt-3"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <div
                  className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  {t("nav.tools")}
                </div>
                <div className="flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => run(onOpenSearch)}
                    className="flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/10"
                    style={{ color: "var(--text-nav)" }}
                  >
                    <Search className="h-[18px] w-[18px] shrink-0" />
                    <span>{t("nav.search")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => run(onOpenBooks)}
                    className="flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/10"
                    style={{ color: "var(--text-nav)" }}
                  >
                    <BookOpen className="h-[18px] w-[18px] shrink-0" />
                    <span>{t("nav.booksChapters")}</span>
                  </button>
                  {canParallel && (
                    <button
                      type="button"
                      onClick={() => run(onToggleParallel)}
                      className="flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/10"
                      style={{
                        color: parallelEnabled ? "var(--accent)" : "var(--text-nav)",
                      }}
                    >
                      <Columns2 className="h-[18px] w-[18px] shrink-0" />
                      <span>{t("nav.compareParallel")}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => run(onToggleCompanion)}
                    className="flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/10"
                    style={{
                      color: companionOpen ? "var(--accent)" : "var(--text-nav)",
                    }}
                  >
                    <PanelRight className="h-[18px] w-[18px] shrink-0" />
                    <span>{t("nav.exploreNotes")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => run(onOpenAutoScrollSettings)}
                    className="flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/10"
                    style={{
                      color: autoScrollEnabled ? "var(--accent)" : "var(--text-nav)",
                    }}
                  >
                    <ChevronsDown className="h-[18px] w-[18px] shrink-0" />
                    <span>{t("nav.autoScroll")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => run(onOpenAiSettings)}
                    className="flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/10"
                    style={{ color: "var(--text-nav)" }}
                  >
                    <Sparkles className="h-[18px] w-[18px] shrink-0 opacity-70" />
                    <span>{t("nav.aiSettings")}</span>
                  </button>
                </div>
              </div>

              {/* Langue de l'interface */}
              <div
                className="border-t pt-3"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <button
                  type="button"
                  onClick={() => run(onOpenLanguageModal)}
                  className="flex h-11 w-full items-center justify-between rounded-xl px-3 text-[13px] font-medium transition-colors hover:bg-white/10"
                  style={{ color: "var(--text-nav)" }}
                  title={`${t("nav.uiLanguage")} : ${meta.label}`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Globe className="h-[18px] w-[18px] shrink-0" style={{ color: "var(--blue)" }} />
                    <span className="truncate font-semibold">{meta.label}</span>
                  </span>
                  <span
                    className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {meta.short}
                    <ChevronRight className="h-3 w-3 opacity-70" />
                  </span>
                </button>
              </div>

              {/* Apparence */}
              <div
                className="border-t pt-3"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <div
                  className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  {t("nav.appearance")}
                </div>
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
                      className="h-8 rounded-full text-xs font-semibold transition-all"
                      style={{
                        backgroundColor:
                          settings.theme === th.id ? "var(--inverse-bg-pure)" : "transparent",
                        color:
                          settings.theme === th.id ? "var(--inverse-fg)" : "var(--text-primary)",
                      }}
                    >
                      {th.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Mode audio (Desktop & Mobile uniquement) */}
              {!isWeb && (
                <div
                  className="border-t pt-3"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <div
                    className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {t("audio.mode")}
                  </div>
                  <div
                    className="grid grid-cols-2 rounded-full p-1"
                    style={{ backgroundColor: "var(--bg-secondary)" }}
                  >
                    {(
                      [
                        { id: "online", label: t("audio.online") },
                        { id: "offline", label: t("audio.offline") },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onUpdateSettings({ audioMode: m.id })}
                        className="h-8 rounded-full text-xs font-semibold transition-all"
                        style={{
                          backgroundColor:
                            settings.audioMode === m.id ? "var(--inverse-bg-pure)" : "transparent",
                          color:
                            settings.audioMode === m.id ? "var(--inverse-fg)" : "var(--text-primary)",
                        }}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Récentes */}
              {recents.length > 0 && (
                <div
                  className="border-t pt-3"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <div
                    className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {t("nav.recents")}
                  </div>
                  <div className="space-y-0.5">
                    {recents.slice(0, 6).map((r) => {
                      const isCurrent =
                        r.bookNr === currentBookNr &&
                        r.chapter === currentChapter &&
                        r.versionId === currentVersionId;
                      return (
                        <button
                          key={`${r.versionId}-${r.bookNr}-${r.chapter}`}
                          type="button"
                          onClick={() => run(() => onSelectRecent(r))}
                          className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-white/10"
                          style={{
                            backgroundColor: isCurrent ? "rgba(255,255,255,0.06)" : "transparent",
                          }}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                              style={{
                                backgroundColor: "var(--bg-secondary)",
                                color: "var(--text-secondary)",
                              }}
                            >
                              <Bookmark className="h-3 w-3" />
                            </span>
                            <span
                              className="truncate text-[12px] font-medium"
                              style={{
                                color: isCurrent ? "var(--text-primary)" : "var(--text-nav)",
                              }}
                            >
                              {r.bookName} {r.chapter}
                            </span>
                          </div>
                          <span
                            className="shrink-0 text-[10px] font-semibold uppercase"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {r.versionShort.replace(/\s+\d{4}$/, "")}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Pied de tiroir */}
            <div
              className="shrink-0 space-y-2 border-t p-3"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <button
                type="button"
                onClick={() =>
                  run(() => (cloudSession ? onOpenAiSettings() : (onOpenAuth ?? onOpenAiSettings)()))
                }
                className="flex h-10 w-full items-center justify-center gap-2 rounded-xl px-3 text-[13px] font-bold transition-colors hover:opacity-90"
                style={
                  cloudSession
                    ? {
                        backgroundColor: "var(--bg-secondary)",
                        color: "var(--text-primary)",
                      }
                    : {
                        backgroundColor: "var(--inverse-bg)",
                        color: "var(--inverse-fg)",
                      }
                }
              >
                {cloudSession ? (
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                    style={{ backgroundColor: cloudSession.user.avatar_color || "#3b82f6" }}
                  >
                    {getUserInitials(cloudSession.user.display_name, cloudSession.user.email)}
                  </span>
                ) : (
                  <LogIn className="h-4 w-4 shrink-0" />
                )}
                <span className="truncate">
                  {cloudSession
                    ? (cloudSession.user.display_name || cloudSession.user.email)
                    : t("auth.signIn")}
                </span>
              </button>
              <button
                type="button"
                onClick={() => run(onOpenVersions)}
                className="flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-[12px] font-semibold transition-colors hover:opacity-90"
                style={{
                  backgroundColor: "var(--bg-secondary)",
                  color: "var(--text-primary)",
                }}
                title={t("topbar.versionsAndLangs")}
              >
                <BookOpen className="h-4 w-4 shrink-0" />
                <span className="truncate">{currentVersionShort}</span>
              </button>
            </div>
          </aside>
        </div>
      )}
    </>
  );
};
