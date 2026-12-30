import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "./components/Icons";
import { AdminDashboard } from "./components/AdminDashboard";
import { AiSettingsModal } from "./components/AiSettingsModal";
import { AiDisplayMode, AiStudyModal, AiStudyTarget } from "./components/AiStudyModal";
import { AudioPlayer } from "./components/AudioPlayer";
import { AudioPromptModal, AudioPromptState } from "./components/AudioPromptModal";
import { AuthModal } from "./components/AuthModal";
import { AutoScrollMiniPill, AutoScrollPopover } from "./components/AutoScrollPopover";
import { BookChapterModal } from "./components/BookChapterModal";
import { CompanionPanel } from "./components/CompanionPanel";
import { CrossRefsPanel } from "./components/CrossRefsPanel";
import { ExploreModal } from "./components/ExploreModal";
import { GoalBanner } from "./components/GoalBanner";
import { GoalsModal } from "./components/GoalsModal";
import { LandingPage, LandingPassageTarget } from "./components/LandingPage";
import { LanguageModal } from "./components/LanguageModal";
import { NoteEditorModal, NoteEditorTarget } from "./components/NoteEditorModal";
import { OfflineManagerModal } from "./components/OfflineManagerModal";
import { Reader } from "./components/Reader";
import { SearchModal } from "./components/SearchModal";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { VersionsModal } from "./components/VersionsModal";
import { useAutoScroll } from "./hooks/useAutoScroll";
import { AiConfig, DEFAULT_AI_CONFIG, parseAiConfig } from "./lib/ai";
import { api, clearWebBookmarks, hasServerAudio, isWebRuntime, SERVER_AUDIO_VERSIONS } from "./lib/api";
import {
  cloudApi,
  CloudQuota,
  CloudSession,
  loadStoredQuota,
  loadStoredSession,
} from "./lib/cloud";
import {
  I18nProvider,
  parseUiLanguage,
  pickDefaultVersionForLanguage,
  UI_LANGUAGES,
  UiLanguage,
  useI18n,
} from "./lib/i18n";
import {
  createReadingGoal,
  getBookNameFromList,
  getGoalNextStep,
  goalChapterKey,
} from "./lib/goals";
import {
  BookInfo,
  Bookmark,
  ChapterRef,
  ChapterResponse,
  DEFAULT_SETTINGS,
  DownloadState,
  HighlightColor,
  PendingAudioDownloadJob,
  ReaderSettings,
  ReadingGoal,
  RecentChapter,
  ThemeMode,
  VersionInfo,
} from "./lib/types";

function parseSettings(prefs: Record<string, string>): Partial<ReaderSettings> {
  const out: Partial<ReaderSettings> = {};
  if (prefs.theme === "light" || prefs.theme === "dark" || prefs.theme === "sepia") {
    out.theme = prefs.theme as ThemeMode;
  }
  if (prefs.fontSize) {
    const n = Number(prefs.fontSize);
    if (Number.isFinite(n) && n >= 14 && n <= 30) out.fontSize = n;
  }
  if (prefs.lineHeight) {
    const n = Number(prefs.lineHeight);
    if (Number.isFinite(n) && n >= 1.4 && n <= 2.4) out.lineHeight = n;
  }
  if (prefs.font === "serif" || prefs.font === "sans") out.font = prefs.font;
  if (prefs.layout === "paragraph" || prefs.layout === "verses") out.layout = prefs.layout;
  if (prefs.showVerseNumbers) out.showVerseNumbers = prefs.showVerseNumbers !== "false";
  if (prefs.autoAdvanceAudio) out.autoAdvanceAudio = prefs.autoAdvanceAudio === "true";
  if (prefs.audioMode === "online" || prefs.audioMode === "offline") {
    out.audioMode = prefs.audioMode;
  }
  if (prefs.playbackRate) {
    const n = Number(prefs.playbackRate);
    if (Number.isFinite(n) && n >= 0.5 && n <= 3.5) out.playbackRate = n;
  }
  if (prefs.autoScrollMode === "sync_audio" || prefs.autoScrollMode === "manual") {
    out.autoScrollMode = prefs.autoScrollMode;
  }
  if (prefs.autoScrollSpeed) {
    const n = Number(prefs.autoScrollSpeed);
    if (Number.isFinite(n) && n >= 8 && n <= 240) out.autoScrollSpeed = n;
  }
  if (prefs.autoScrollStopOnManual) {
    out.autoScrollStopOnManual = prefs.autoScrollStopOnManual === "true";
  }
  if (prefs.autoScrollNextChapter) {
    out.autoScrollNextChapter = prefs.autoScrollNextChapter !== "false";
  }
  return out;
}

function parseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Sélectionne les versions parallèles par défaut (maximum `maxExtra` + la version active = 3 max),
 * en priorisant d'abord les traductions de la même langue que la version active.
 */
function pickDefaultParallelVersions(
  primaryId: string,
  allVersions: VersionInfo[],
  maxExtra = 2,
): string[] {
  const primaryLang =
    allVersions.find((v) => v.id === primaryId)?.language.toLowerCase() ?? "";
  return allVersions
    .filter((v) => v.id !== primaryId)
    .sort((a, b) => {
      const aSame = a.language.toLowerCase() === primaryLang ? 0 : 1;
      const bSame = b.language.toLowerCase() === primaryLang ? 0 : 1;
      if (aSame !== bSame) return aSame - bSame;
      return a.sort_order - b.sort_order;
    })
    .slice(0, maxExtra)
    .map((v) => v.id);
}

const CompareModalHeader: React.FC<{ refLabel: string; onClose: () => void }> = ({
  refLabel,
  onClose,
}) => {
  const { t } = useI18n();
  return (
    <div
      className="flex items-center justify-between border-b px-5 py-4"
      style={{ borderColor: "var(--border-subtle)" }}
    >
      <h2 className="text-base font-bold">{t("app.compareHeading", { ref: refLabel })}</h2>
      <button
        type="button"
        onClick={onClose}
        className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"
        style={{ color: "var(--text-secondary)" }}
        aria-label={t("ai.close")}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};

function shouldStartOnLanding(): boolean {
  if (!isWebRuntime() || typeof window === "undefined") return false;
  const pathname = window.location.pathname || "/";
  if (pathname.startsWith("/read") || pathname.startsWith("/bible")) return false;
  const params = new URLSearchParams(window.location.search);
  const deepKeys = ["v", "version", "b", "book", "c", "chapter", "verse", "app"];
  if (deepKeys.some((k) => params.has(k))) return false;
  return true;
}

function getInitialLandingSection(): "top" | "download" {
  if (typeof window === "undefined") return "top";
  if (
    window.location.pathname.startsWith("/download") ||
    window.location.hash === "#download"
  ) {
    return "download";
  }
  return "top";
}

export default function App() {
  const [showLanding, setShowLanding] = useState<boolean>(() => shouldStartOnLanding());
  const [landingSection, setLandingSection] = useState<"top" | "download">(() =>
    getInitialLandingSection(),
  );
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [currentVersion, setCurrentVersion] = useState<string>("ls1910");
  const [parallelEnabled, setParallelEnabled] = useState(false);
  const [parallelVersions, setParallelVersions] = useState<string[]>([]);

  const [books, setBooks] = useState<BookInfo[]>([]);
  const [bookNr, setBookNr] = useState<number>(43);
  const [chapterNr, setChapterNr] = useState<number>(1);
  const [chapter, setChapter] = useState<ChapterResponse | null>(null);
  const [parallelChapters, setParallelChapters] = useState<ChapterResponse[]>([]);
  const [parallelLoading, setParallelLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);

  const [settings, setSettings] = useState<ReaderSettings>(DEFAULT_SETTINGS);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [downloadedAudioCount, setDownloadedAudioCount] = useState<number>(0);
  const [downloadProgress, setDownloadProgress] = useState<DownloadState | null>(null);
  const [pendingDownloadJob, setPendingDownloadJob] = useState<PendingAudioDownloadJob | null>(() => {
    try {
      const raw = localStorage.getItem("sela.pendingAudioDownload");
      return raw ? (JSON.parse(raw) as PendingAudioDownloadJob) : null;
    } catch {
      return null;
    }
  });
  const [planProgress, setPlanProgress] = useState<Record<string, string[]>>({});
  const [recents, setRecents] = useState<RecentChapter[]>([]);
  const [readingGoals, setReadingGoals] = useState<ReadingGoal[]>([]);
  const [activeGoalId, setActiveGoalId] = useState<string | null>(null);
  const [goalsModalOpen, setGoalsModalOpen] = useState(false);

  // État layout fidèle à bible.com
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [companionOpen, setCompanionOpen] = useState(
    () => (typeof window !== "undefined" ? window.innerWidth >= 1280 : true),
  );
  const [companionTab, setCompanionTab] = useState<"explorer" | "notes">("explorer");
  const [showBookInfoSignal, setShowBookInfoSignal] = useState(0);
  const [comboOpenSignal, setComboOpenSignal] = useState(0);

  // Modales
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [versionsModalOpen, setVersionsModalOpen] = useState(false);
  const [languageModalOpen, setLanguageModalOpen] = useState(false);
  const [audioPromptState, setAudioPromptState] = useState<AudioPromptState | null>(null);
  const [versionsModalMode, setVersionsModalMode] = useState<"select" | "add_parallel">("select");
  const [exploreOpen, setExploreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [offlineOpen, setOfflineOpen] = useState(false);
  const [crossRefsVerse, setCrossRefsVerse] = useState<number | null>(null);
  const [noteEditorTarget, setNoteEditorTarget] = useState<NoteEditorTarget | null>(null);
  const [aiConfig, setAiConfig] = useState<AiConfig>(DEFAULT_AI_CONFIG);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [cloudSession, setCloudSession] = useState<CloudSession | null>(() => loadStoredSession());
  const [cloudQuota, setCloudQuota] = useState<CloudQuota | null>(() => loadStoredQuota());
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [aiStudyTarget, setAiStudyTarget] = useState<AiStudyTarget | null>(null);
  const [aiDisplayMode, setAiDisplayMode] = useState<AiDisplayMode>("modal");
  const [activeAiProjectId, setActiveAiProjectId] = useState<string | null>(null);
  const [uiLanguage, setUiLanguage] = useState<UiLanguage>("fr");
  const [compareState, setCompareState] = useState<{
    verses: number[];
    items: { versionShort: string; lang: string; text: string }[];
  } | null>(null);

  // Audio & Défilement automatique
  const [audioVisible, setAudioVisible] = useState(false);
  const [audioMinimized, setAudioMinimized] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioBuffering, setAudioBuffering] = useState(false);
  const [audioDuration, setAudioDuration] = useState(0);
  const [autoPlaySignal, setAutoPlaySignal] = useState(0);
  const [seekVerseRequest, setSeekVerseRequest] = useState<{
    key: string;
    verse: number;
    seq: number;
  } | null>(null);
  const [activeAudioVerse, setActiveAudioVerse] = useState<number | null>(null);
  const [autoScrollEnabled, setAutoScrollEnabled] = useState(false);
  const [autoScrollPopoverOpen, setAutoScrollPopoverOpen] = useState(false);
  const [flashVerse, setFlashVerse] = useState<number | null>(null);
  const [selectAllSignal, setSelectAllSignal] = useState(0);

  const [hydrated, setHydrated] = useState(false);
  const [networkOnlineTick, setNetworkOnlineTick] = useState(0);
  const autoStartedByAudioRef = useRef(false);
  const userDisabledAutoScrollInAudioRef = useRef(false);
  const fetchedTimestampKeysRef = useRef<Set<string>>(new Set());
  const inFlightTimestampKeysRef = useRef<Set<string>>(new Set());
  const loadChapterSeqRef = useRef(0);
  const skipNextTopScrollRef = useRef(false);

  const scrollWindowToTopInstant = useCallback(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    const scroller = (document.scrollingElement || document.documentElement) as HTMLElement | null;
    if (scroller) scroller.scrollTop = 0;
    document.body.scrollTop = 0;
  }, []);

  useEffect(() => {
    const onOnline = () => setNetworkOnlineTick((n) => n + 1);
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  useEffect(() => {
    if (showLanding && isWebRuntime()) {
      document.title = "Sela — Bible & Audio | Lisez, écoutez et étudiez la Bible gratuitement";
      return;
    }
    if (!chapter) return;
    document.title = `${chapter.book_name} ${chapter.chapter} (${chapter.version_short_name}) — Sela`;
  }, [showLanding, chapter?.book_name, chapter?.chapter, chapter?.version_short_name]);

  useEffect(() => {
    if (!isWebRuntime()) return;
    const onPopState = () => {
      const nextLanding = shouldStartOnLanding();
      setShowLanding(nextLanding);
      if (nextLanding) {
        setLandingSection(getInitialLandingSection());
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", settings.theme);
  }, [settings.theme]);

  const refreshAudioCount = useCallback(async () => {
    try {
      const stats = await api.getAudioStats();
      setDownloadedAudioCount(stats.downloaded_tracks);
    } catch {
      // ignore
    }
  }, []);

  const refreshBooks = useCallback(async (versionId: string) => {
    try {
      const list = await api.getBooks(versionId);
      setBooks(list);
    } catch {
      // ignore
    }
  }, []);

  const refreshBookmarks = useCallback(async () => {
    try {
      const list = await api.listBookmarks();
      setBookmarks(list);
    } catch {
      // ignore
    }
  }, []);

  const persistParallelVersions = useCallback((next: string[], primaryId: string) => {
    const clean = Array.from(new Set(next.filter((id) => id && id !== primaryId)));
    api.savePreferences({ parallelVersions: JSON.stringify(clean) }).catch(() => {});
    return clean;
  }, []);

  const refreshVersions = useCallback(async () => {
    try {
      const list = await api.getVersions();
      setVersions(list);
      const validIds = new Set(list.map((v) => v.id));
      const activePrimary =
        list.length > 0 && !validIds.has(currentVersion) ? list[0].id : currentVersion;
      if (activePrimary !== currentVersion) {
        setCurrentVersion(activePrimary);
      }
      setParallelVersions((prev) => {
        let next = prev.filter((id) => validIds.has(id) && id !== activePrimary);
        if (next.length === 0 && list.length > 1) {
          const other = list.find((v) => v.id !== activePrimary);
          if (other) next = [other.id];
        }
        return persistParallelVersions(next, activePrimary);
      });
    } catch {
      // ignore
    }
  }, [currentVersion, persistParallelVersions]);

  // Chargement initial
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [vList, prefs, bmList] = await Promise.all([
          api.getVersions(),
          api.getPreferences().catch(() => ({} as Record<string, string>)),
          api.listBookmarks().catch(() => [] as Bookmark[]),
        ]);
        if (!active) return;

        setVersions(vList);
        setBookmarks(bmList);
        setSettings((prev) => ({ ...prev, ...parseSettings(prefs) }));
        setPlanProgress(parseJson<Record<string, string[]>>(prefs.planProgress, {}));
        setRecents(parseJson<RecentChapter[]>(prefs.recentChapters, []));
        setReadingGoals(parseJson<ReadingGoal[]>(prefs.readingGoals, []));
        setActiveGoalId(prefs.activeReadingGoalId || null);
        setAiConfig(parseAiConfig(prefs.aiConfig));
        setActiveAiProjectId(prefs.activeAiProjectId || null);
        setUiLanguage(parseUiLanguage(prefs.uiLanguage));
        if (prefs.sidebarCollapsed === "true") setSidebarCollapsed(true);

        const params =
          typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
        const paramVersion = params?.get("v") || params?.get("version");
        const paramBook = Number(params?.get("b") || params?.get("book"));
        const paramChapter = Number(params?.get("c") || params?.get("chapter"));
        const paramVerse = Number(params?.get("verse"));

        const initialVersion =
          paramVersion && vList.some((v) => v.id === paramVersion)
            ? paramVersion
            : prefs.lastVersion && vList.some((v) => v.id === prefs.lastVersion)
              ? prefs.lastVersion
              : (vList[0]?.id ?? "ls1910");
        const validIds = new Set(vList.map((v) => v.id));
        const savedParallel = parseJson<string[]>(prefs.parallelVersions, []);
        let initialParallelList = Array.from(
          new Set(savedParallel.filter((id) => validIds.has(id) && id !== initialVersion)),
        );
        if (initialParallelList.length === 0 && vList.length > 1) {
          initialParallelList = pickDefaultParallelVersions(initialVersion, vList, 2);
        }
        const initialBook =
          Number.isInteger(paramBook) && paramBook >= 1 && paramBook <= 66
            ? paramBook
            : Number(prefs.lastBook) > 0
              ? Number(prefs.lastBook)
              : 43;
        const initialChapter =
          Number.isInteger(paramChapter) && paramChapter >= 1
            ? paramChapter
            : Number(prefs.lastChapter) > 0
              ? Number(prefs.lastChapter)
              : 1;

        setCurrentVersion(initialVersion);
        setParallelVersions(initialParallelList);
        setBookNr(initialBook);
        setChapterNr(initialChapter);
        if (Number.isInteger(paramVerse) && paramVerse >= 1) {
          skipNextTopScrollRef.current = true;
          setFlashVerse(paramVerse);
          window.setTimeout(() => setFlashVerse(null), 2600);
        }

        setHydrated(true);
        refreshAudioCount();
      } catch (e) {
        if (!active) return;
        setInitError(e instanceof Error ? e.message : "Impossible de joindre la base locale.");
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshAudioCount]);

  useEffect(() => {
    if (!hydrated) return;
    refreshBooks(currentVersion);
  }, [hydrated, currentVersion, refreshBooks]);

  const loadChapter = useCallback(async (vId: string, bNr: number, chNr: number) => {
    const seq = ++loadChapterSeqRef.current;
    setLoading(true);
    try {
      const data = await api.getChapter(vId, bNr, chNr);
      if (seq !== loadChapterSeqRef.current) return;
      setChapter(data);
      setInitError(null);
      setRecents((prev) => {
        const entry: RecentChapter = {
          versionId: data.version_id,
          versionShort: data.version_short_name,
          bookNr: data.book_nr,
          bookName: data.book_name,
          chapter: data.chapter,
        };
        const next = [
          entry,
          ...prev.filter(
            (x) =>
              !(
                x.versionId === entry.versionId &&
                x.bookNr === entry.bookNr &&
                x.chapter === entry.chapter
              ),
          ),
        ].slice(0, 6);
        api.savePreferences({ recentChapters: JSON.stringify(next) }).catch(() => {});
        return next;
      });
    } catch (e) {
      if (seq !== loadChapterSeqRef.current) return;
      setInitError(e instanceof Error ? e.message : "Erreur de chargement du chapitre");
    } finally {
      if (seq === loadChapterSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  // Remet toujours la vue tout en haut lors du chargement effectif d'un nouveau chapitre (sauf saut vers un verset précis)
  useEffect(() => {
    if (!chapter) return;
    if (skipNextTopScrollRef.current) {
      skipNextTopScrollRef.current = false;
      return;
    }
    scrollWindowToTopInstant();
    const raf = window.requestAnimationFrame(() => scrollWindowToTopInstant());
    return () => window.cancelAnimationFrame(raf);
  }, [chapter?.version_id, chapter?.book_nr, chapter?.chapter, scrollWindowToTopInstant]);

  useEffect(() => {
    if (!hydrated) return;
    loadChapter(currentVersion, bookNr, chapterNr);
    api
      .savePreferences({
        lastVersion: currentVersion,
        lastBook: String(bookNr),
        lastChapter: String(chapterNr),
      })
      .catch(() => {});
  }, [hydrated, currentVersion, bookNr, chapterNr, loadChapter]);

  useEffect(() => {
    if (!hydrated || !parallelEnabled || parallelVersions.length === 0) {
      setParallelChapters([]);
      setParallelLoading(false);
      return;
    }
    let cancelled = false;
    setParallelLoading(true);
    const activeIds = parallelVersions.filter((id) => id !== currentVersion);
    Promise.all(
      activeIds.map((vId) => api.getChapter(vId, bookNr, chapterNr).catch(() => null)),
    )
      .then((results) => {
        if (cancelled) return;
        setParallelChapters(results.filter((c): c is ChapterResponse => c !== null));
      })
      .finally(() => {
        if (!cancelled) setParallelLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [hydrated, parallelEnabled, parallelVersions, currentVersion, bookNr, chapterNr]);

  // Raccourcis clavier exacts bible.com : /, B, C, Ctrl+K, Flèches
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || targetEl?.isContentEditable)
        return;
      if (
        bookModalOpen ||
        versionsModalOpen ||
        languageModalOpen ||
        audioPromptState !== null ||
        exploreOpen ||
        searchOpen ||
        offlineOpen ||
        goalsModalOpen ||
        aiSettingsOpen ||
        (aiStudyTarget !== null && (aiDisplayMode === "modal" || aiDisplayMode === "page")) ||
        noteEditorTarget !== null ||
        compareState !== null ||
        crossRefsVerse !== null
      )
        return;

      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelectAllSignal((s) => s + 1);
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "/") {
        e.preventDefault();
        setComboOpenSignal((s) => s + 1);
      } else if (e.key.toLowerCase() === "b") {
        e.preventDefault();
        setBookModalOpen(true);
      } else if (e.key.toLowerCase() === "c") {
        e.preventDefault();
        setCompanionOpen((o) => !o);
      } else if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleToggleAutoScroll();
      } else if (e.key === "ArrowLeft" && chapter?.prev) {
        navigateToRef(chapter.prev);
      } else if (e.key === "ArrowRight" && chapter?.next) {
        navigateToRef(chapter.next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      const serialized: Record<string, string> = {};
      for (const [k, v] of Object.entries(patch)) {
        serialized[k] = String(v);
      }
      api.savePreferences(serialized).catch(() => {});
      return next;
    });
  }, []);

  const handleToggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      api.savePreferences({ sidebarCollapsed: String(next) }).catch(() => {});
      return next;
    });
  }, []);

  const handleTogglePlanStep = useCallback((planId: string, stepKey: string) => {
    setPlanProgress((prev) => {
      const current = new Set(prev[planId] ?? []);
      if (current.has(stepKey)) current.delete(stepKey);
      else current.add(stepKey);
      const next = { ...prev, [planId]: Array.from(current) };
      api.savePreferences({ planProgress: JSON.stringify(next) }).catch(() => {});
      return next;
    });
  }, []);

  const activeGoal = useMemo(
    () => (activeGoalId ? (readingGoals.find((g) => g.id === activeGoalId) ?? null) : null),
    [readingGoals, activeGoalId],
  );

  const persistGoals = useCallback((nextGoals: ReadingGoal[]) => {
    api.savePreferences({ readingGoals: JSON.stringify(nextGoals) }).catch(() => {});
  }, []);

  const persistActiveGoalId = useCallback((nextId: string | null) => {
    api.savePreferences({ activeReadingGoalId: nextId ?? "" }).catch(() => {});
  }, []);

  const applyVersionForGoal = useCallback(
    (goalVersionId?: string) => {
      if (!goalVersionId || goalVersionId === currentVersion) return;
      if (!versions.some((v) => v.id === goalVersionId)) return;
      setParallelVersions((prev) =>
        prev.includes(goalVersionId)
          ? persistParallelVersions(
              prev.map((id) => (id === goalVersionId ? currentVersion : id)),
              goalVersionId,
            )
          : prev,
      );
      setCurrentVersion(goalVersionId);
    },
    [currentVersion, versions, persistParallelVersions],
  );

  const handleCreateGoal = useCallback(
    (title: string, bookNrs: number[], versionId: string) => {
      const created = createReadingGoal(title, bookNrs, versionId);
      if (created.bookNrs.length === 0) return;
      setReadingGoals((prev) => {
        const next = [created, ...prev];
        persistGoals(next);
        return next;
      });
      setActiveGoalId(created.id);
      persistActiveGoalId(created.id);
      applyVersionForGoal(versionId);
      setBookNr(created.currentBookNr);
      setChapterNr(created.currentChapter);
      setFlashVerse(null);
      setGoalsModalOpen(false);
      scrollWindowToTopInstant();
    },
    [persistGoals, persistActiveGoalId, applyVersionForGoal, scrollWindowToTopInstant],
  );

  const handleSelectGoal = useCallback(
    (goalId: string) => {
      const target = readingGoals.find((g) => g.id === goalId);
      if (!target) return;
      setActiveGoalId(target.id);
      persistActiveGoalId(target.id);
      applyVersionForGoal(target.versionId);
      setBookNr(target.currentBookNr);
      setChapterNr(target.currentChapter);
      setFlashVerse(null);
      scrollWindowToTopInstant();
    },
    [readingGoals, persistActiveGoalId, applyVersionForGoal, scrollWindowToTopInstant],
  );

  const handleResetGoal = useCallback(
    (goalId: string) => {
      setReadingGoals((prev) => {
        const next = prev.map((g) => {
          if (g.id !== goalId) return g;
          return {
            ...g,
            currentBookNr: g.bookNrs[0] ?? 1,
            currentChapter: 1,
            completedChapters: [],
            updatedAt: new Date().toISOString(),
          };
        });
        persistGoals(next);
        return next;
      });
    },
    [persistGoals],
  );

  const handleUpdateGoal = useCallback(
    (goalId: string, title: string, bookNrs: number[], versionId: string) => {
      const sorted = Array.from(new Set(bookNrs.filter((n) => n >= 1 && n <= 66))).sort(
        (a, b) => a - b,
      );
      if (sorted.length === 0) return;
      const cleanTitle = title.trim() || "Mon objectif de lecture";
      setReadingGoals((prev) => {
        const next = prev.map((g) => {
          if (g.id !== goalId) return g;
          const keepCurrent = sorted.includes(g.currentBookNr);
          return {
            ...g,
            title: cleanTitle,
            versionId,
            bookNrs: sorted,
            currentBookNr: keepCurrent ? g.currentBookNr : sorted[0],
            currentChapter: keepCurrent ? g.currentChapter : 1,
            updatedAt: new Date().toISOString(),
          };
        });
        persistGoals(next);
        return next;
      });
      if (activeGoalId === goalId) {
        applyVersionForGoal(versionId);
      }
    },
    [persistGoals, activeGoalId, applyVersionForGoal],
  );

  const handleDeleteGoal = useCallback(
    (goalId: string) => {
      setReadingGoals((prev) => {
        const next = prev.filter((g) => g.id !== goalId);
        persistGoals(next);
        return next;
      });
      if (activeGoalId === goalId) {
        setActiveGoalId(null);
        persistActiveGoalId(null);
      }
    },
    [activeGoalId, persistGoals, persistActiveGoalId],
  );

  const handleToggleGoalChapterDone = useCallback(() => {
    if (!activeGoal) return;
    const key = goalChapterKey(activeGoal.currentBookNr, activeGoal.currentChapter);
    setReadingGoals((prev) => {
      const next = prev.map((g) => {
        if (g.id !== activeGoal.id) return g;
        const set = new Set(g.completedChapters);
        if (set.has(key)) set.delete(key);
        else set.add(key);
        return {
          ...g,
          completedChapters: Array.from(set),
          updatedAt: new Date().toISOString(),
        };
      });
      persistGoals(next);
      return next;
    });
  }, [activeGoal, persistGoals]);

  const handleCompleteGoalChapterAndNext = useCallback(
    (options?: { scrollBehavior?: ScrollBehavior; keepAudioPlaying?: boolean }) => {
      if (!activeGoal) return;
      const doneKey = goalChapterKey(activeGoal.currentBookNr, activeGoal.currentChapter);
      const nextStep = getGoalNextStep(activeGoal, books);
      setReadingGoals((prev) => {
        const next = prev.map((g) => {
          if (g.id !== activeGoal.id) return g;
          const set = new Set(g.completedChapters);
          set.add(doneKey);
          return {
            ...g,
            currentBookNr: nextStep?.bookNr ?? g.currentBookNr,
            currentChapter: nextStep?.chapter ?? g.currentChapter,
            completedChapters: Array.from(set),
            updatedAt: new Date().toISOString(),
          };
        });
        persistGoals(next);
        return next;
      });
      if (nextStep) {
        setBookNr(nextStep.bookNr);
        setChapterNr(nextStep.chapter);
        setFlashVerse(null);
        if (options?.keepAudioPlaying) {
          setAutoPlaySignal((s) => s + 1);
        }
        scrollWindowToTopInstant();
      }
    },
    [activeGoal, books, persistGoals, scrollWindowToTopInstant],
  );

  const handleSetGoalPositionHere = useCallback(() => {
    if (!activeGoal || !activeGoal.bookNrs.includes(bookNr)) return;
    setReadingGoals((prev) => {
      const next = prev.map((g) =>
        g.id === activeGoal.id
          ? {
              ...g,
              currentBookNr: bookNr,
              currentChapter: chapterNr,
              updatedAt: new Date().toISOString(),
            }
          : g,
      );
      persistGoals(next);
      return next;
    });
  }, [activeGoal, bookNr, chapterNr, persistGoals]);

  const handleResumeActiveGoal = useCallback(() => {
    if (!activeGoal) return;
    applyVersionForGoal(activeGoal.versionId);
    setBookNr(activeGoal.currentBookNr);
    setChapterNr(activeGoal.currentChapter);
    setFlashVerse(null);
    scrollWindowToTopInstant();
  }, [activeGoal, applyVersionForGoal, scrollWindowToTopInstant]);

  const navigateToRef = useCallback(
    (target: ChapterRef, verse?: number) => {
      const isAdvancingOnActiveGoal =
        !verse &&
        activeGoal !== null &&
        bookNr === activeGoal.currentBookNr &&
        chapterNr === activeGoal.currentChapter &&
        chapter?.next?.book_nr === target.book_nr &&
        chapter?.next?.chapter === target.chapter;

      if (isAdvancingOnActiveGoal) {
        handleCompleteGoalChapterAndNext();
        return;
      }

      setBookNr(target.book_nr);
      setChapterNr(target.chapter);
      setFlashVerse(verse ?? null);
      if (verse) {
        skipNextTopScrollRef.current = true;
        window.setTimeout(() => setFlashVerse(null), 2600);
      } else {
        scrollWindowToTopInstant();
      }
    },
    [activeGoal, bookNr, chapterNr, chapter?.next, handleCompleteGoalChapterAndNext, scrollWindowToTopInstant],
  );

  const handleJumpVerse = useCallback(
    (bNr: number, chNr: number, vNr?: number, autoPlay?: boolean) => {
      setBookNr(bNr);
      setChapterNr(chNr);
      setFlashVerse(vNr ?? null);
      if (vNr) {
        skipNextTopScrollRef.current = true;
        window.setTimeout(() => setFlashVerse(null), 2600);
      } else {
        scrollWindowToTopInstant();
      }
      if (autoPlay && hasServerAudio(currentVersion)) {
        userDisabledAutoScrollInAudioRef.current = false;
        setAudioVisible(true);
        setAudioMinimized(false);
        setAutoPlaySignal((s) => s + 1);
        if (vNr && vNr > 1) {
          setSeekVerseRequest({ key: `${bNr}:${chNr}`, verse: vNr, seq: Date.now() });
        }
      }
    },
    [currentVersion, scrollWindowToTopInstant],
  );

  const handleJumpFromBookmark = useCallback(
    (vId: string, bNr: number, chNr: number, vNr: number) => {
      skipNextTopScrollRef.current = true;
      setCurrentVersion(vId);
      setBookNr(bNr);
      setChapterNr(chNr);
      setFlashVerse(vNr);
      window.setTimeout(() => setFlashVerse(null), 2600);
    },
    [],
  );

  const handleSaveBookmark = useCallback(
    async (verseNum: number, note?: string, color?: HighlightColor) => {
      if (!chapter) return;
      if (isWebRuntime() && !cloudSession) {
        setAuthModalOpen(true);
        return;
      }
      await api.saveBookmark({
        version_id: chapter.version_id,
        book_nr: chapter.book_nr,
        chapter: chapter.chapter,
        verse: verseNum,
        note,
        color,
      });
      await refreshBookmarks();
      if (isWebRuntime() && cloudSession) {
        cloudApi.syncNow(readingGoals).catch(() => {});
      }
    },
    [chapter, cloudSession, readingGoals, refreshBookmarks],
  );

  const handleDeleteBookmark = useCallback(
    async (id: number) => {
      if (isWebRuntime() && !cloudSession) {
        setAuthModalOpen(true);
        return;
      }
      await api.deleteBookmark(id);
      await refreshBookmarks();
      if (isWebRuntime() && cloudSession) {
        cloudApi.syncNow(readingGoals).catch(() => {});
      }
    },
    [cloudSession, readingGoals, refreshBookmarks],
  );

  const openNoteEditorForVerses = useCallback(
    (verseNums: number[]) => {
      if (!chapter || verseNums.length === 0) return;
      if (isWebRuntime() && !cloudSession) {
        setAuthModalOpen(true);
        return;
      }
      const sorted = [...verseNums].sort((a, b) => a - b);
      const verseText = sorted
        .map((vn) => chapter.verses.find((v) => v.verse === vn)?.text)
        .filter(Boolean)
        .join(" ");
      const existingBookmark = bookmarks.find(
        (b) =>
          b.version_id === chapter.version_id &&
          b.book_nr === chapter.book_nr &&
          b.chapter === chapter.chapter &&
          b.verse === sorted[0],
      );
      setNoteEditorTarget({
        versionId: chapter.version_id,
        versionShort: chapter.version_short_name,
        bookNr: chapter.book_nr,
        bookName: chapter.book_name,
        chapter: chapter.chapter,
        verses: sorted,
        verseText,
        existingBookmark,
      });
    },
    [chapter, bookmarks, cloudSession],
  );

  const openNoteEditorForBookmark = useCallback(
    (bm: Bookmark) => {
      if (isWebRuntime() && !cloudSession) {
        setAuthModalOpen(true);
        return;
      }
      const vShort =
        versions.find((v) => v.id === bm.version_id)?.short_name ?? bm.version_id.toUpperCase();
      setNoteEditorTarget({
        versionId: bm.version_id,
        versionShort: vShort,
        bookNr: bm.book_nr,
        bookName: bm.book_name,
        chapter: bm.chapter,
        verses: [bm.verse],
        verseText: bm.verse_text,
        existingBookmark: bm,
      });
    },
    [versions, cloudSession],
  );

  const handleSaveNoteFromModal = useCallback(
    async (target: NoteEditorTarget, note: string, color: HighlightColor) => {
      if (isWebRuntime() && !cloudSession) {
        setNoteEditorTarget(null);
        setAuthModalOpen(true);
        return;
      }
      const [firstVerse, ...restVerses] = target.verses;
      if (firstVerse === undefined) return;
      await api.saveBookmark({
        version_id: target.versionId,
        book_nr: target.bookNr,
        chapter: target.chapter,
        verse: firstVerse,
        note,
        color,
      });
      if (restVerses.length > 0 && color) {
        for (const vn of restVerses) {
          await api.saveBookmark({
            version_id: target.versionId,
            book_nr: target.bookNr,
            chapter: target.chapter,
            verse: vn,
            color,
          });
        }
      }
      await refreshBookmarks();
      setNoteEditorTarget(null);
      if (isWebRuntime() && cloudSession) {
        cloudApi.syncNow(readingGoals).catch(() => {});
      }
    },
    [cloudSession, readingGoals, refreshBookmarks],
  );

  const handleSaveAiConfig = useCallback((next: AiConfig) => {
    setAiConfig(next);
    api.savePreferences({ aiConfig: JSON.stringify(next) }).catch(() => {});
  }, []);

  const handleSyncNow = useCallback(async () => {
    if (!cloudSession || cloudSyncing) return;
    setCloudSyncing(true);
    try {
      const res = await cloudApi.syncNow(readingGoals);
      if (res.mergedGoals) {
        setReadingGoals(res.mergedGoals);
        api.savePreferences({ readingGoals: JSON.stringify(res.mergedGoals) }).catch(() => {});
      }
      const bmList = await api.listBookmarks().catch(() => null);
      if (bmList) setBookmarks(bmList);
      const me = await cloudApi.me().catch(() => null);
      if (me) {
        setCloudQuota(me.quota);
        setCloudSession((prev) => (prev ? { ...prev, user: me.user } : prev));
      }
    } catch {
      // Silencieux si hors-ligne : SQLite local reste intact
    } finally {
      setCloudSyncing(false);
    }
  }, [cloudSession, cloudSyncing, readingGoals]);

  const handleAuthenticated = useCallback(
    (session: CloudSession, quota: CloudQuota) => {
      setCloudSession(session);
      setCloudQuota(quota);
      setTimeout(() => {
        cloudApi
          .syncNow(readingGoals)
          .then(async (res) => {
            if (res.mergedGoals) {
              setReadingGoals(res.mergedGoals);
              api
                .savePreferences({ readingGoals: JSON.stringify(res.mergedGoals) })
                .catch(() => {});
            }
            const bmList = await api.listBookmarks().catch(() => null);
            if (bmList) setBookmarks(bmList);
          })
          .catch(() => {});
      }, 150);
    },
    [readingGoals],
  );

  const handleLogout = useCallback(async () => {
    await cloudApi.logout();
    setCloudSession(null);
    setCloudQuota(null);
    if (isWebRuntime()) {
      clearWebBookmarks();
      setNoteEditorTarget(null);
      setBookmarks([]);
    }
  }, []);

  useEffect(() => {
    if (!cloudSession) return;
    let alive = true;
    cloudApi
      .me()
      .then((res) => {
        if (!alive) return;
        setCloudQuota(res.quota);
        setCloudSession((prev) => (prev ? { ...prev, user: res.user } : prev));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openAiStudyForVerses = useCallback(
    (verseNums: number[]) => {
      if (!chapter || verseNums.length === 0) return;
      const sorted = [...verseNums].sort((a, b) => a - b);
      const passageText = sorted
        .map((vn) => chapter.verses.find((v) => v.verse === vn)?.text)
        .filter(Boolean)
        .join(" ");
      const chapterFullText = chapter.verses
        .map((v) => `${v.verse}. ${v.text}`)
        .join(" ")
        .slice(0, 24000);
      const minV = sorted[0];
      const maxV = sorted[sorted.length - 1];
      const surroundingContext = chapter.verses
        .filter((v) => (v.verse >= minV - 2 && v.verse < minV) || (v.verse > maxV && v.verse <= maxV + 2))
        .map((v) => `${v.verse}. ${v.text}`)
        .join(" ");
      setAiDisplayMode("modal");
      setAiStudyTarget({
        versionId: chapter.version_id,
        versionShort: chapter.version_short_name,
        versionName: chapter.version_name,
        bookNr: chapter.book_nr,
        bookName: chapter.book_name,
        chapter: chapter.chapter,
        verses: sorted,
        passageText,
        surroundingContext,
        chapterFullText,
        chapterVerseCount: chapter.verses.length,
      });
    },
    [chapter],
  );

  const openAiStudyForChapter = useCallback(() => {
    if (!chapter) return;
    const passageText = chapter.verses
      .map((v) => `${v.verse}. ${v.text}`)
      .join(" ")
      .slice(0, 24000);
    setAiDisplayMode("modal");
    setAiStudyTarget({
      versionId: chapter.version_id,
      versionShort: chapter.version_short_name,
      versionName: chapter.version_name,
      bookNr: chapter.book_nr,
      bookName: chapter.book_name,
      chapter: chapter.chapter,
      verses: [],
      passageText,
      surroundingContext: "",
      chapterFullText: passageText,
      chapterVerseCount: chapter.verses.length,
    });
  }, [chapter]);

  const openAiStudyPage = useCallback(() => {
    setAiDisplayMode("page");
    setAiStudyTarget((prev) => {
      if (prev) return prev;
      if (chapter) {
        const passageText = chapter.verses
          .map((v) => `${v.verse}. ${v.text}`)
          .join(" ")
          .slice(0, 24000);
        return {
          versionId: chapter.version_id,
          versionShort: chapter.version_short_name,
          versionName: chapter.version_name,
          bookNr: chapter.book_nr,
          bookName: chapter.book_name,
          chapter: chapter.chapter,
          verses: [],
          passageText,
          surroundingContext: "",
          chapterFullText: passageText,
          chapterVerseCount: chapter.verses.length,
        };
      }
      const fallbackBook = books.find((b) => b.book_nr === bookNr);
      const vMeta = versions.find((v) => v.id === currentVersion);
      return {
        versionId: currentVersion,
        versionShort: vMeta?.short_name ?? currentVersion.toUpperCase(),
        versionName: vMeta?.name ?? currentVersion.toUpperCase(),
        bookNr,
        bookName: fallbackBook?.name ?? "Bible",
        chapter: chapterNr,
        verses: [],
        passageText: "",
        surroundingContext: "",
      };
    });
  }, [chapter, books, bookNr, chapterNr, versions, currentVersion]);

  const handleSaveAiAsNote = useCallback(
    (target: AiStudyTarget, aiText: string) => {
      if (isWebRuntime() && !cloudSession) {
        setAuthModalOpen(true);
        return;
      }
      const targetVerse = target.verses.length > 0 ? target.verses[0] : 1;
      const existing = bookmarks.find(
        (b) =>
          b.version_id === target.versionId &&
          b.book_nr === target.bookNr &&
          b.chapter === target.chapter &&
          b.verse === targetVerse,
      );
      const header = `### Étude IA — ${target.bookName} ${target.chapter}${
        target.verses.length > 0 ? `:${target.verses.join(",")}` : " (chapitre entier)"
      }\n`;
      const mergedNote = existing?.note?.trim()
        ? `${existing.note.trim()}\n\n${header}${aiText}`
        : `${header}${aiText}`;
      setAiStudyTarget(null);
      setNoteEditorTarget({
        versionId: target.versionId,
        versionShort: target.versionShort,
        bookNr: target.bookNr,
        bookName: target.bookName,
        chapter: target.chapter,
        verses: target.verses.length > 0 ? target.verses : [1],
        verseText: target.passageText.slice(0, 500),
        existingBookmark: existing
          ? { ...existing, note: mergedNote }
          : {
              id: 0,
              version_id: target.versionId,
              book_nr: target.bookNr,
              book_name: target.bookName,
              chapter: target.chapter,
              verse: targetVerse,
              verse_text: target.passageText.slice(0, 500),
              note: mergedNote,
              color: "",
              created_at: new Date().toISOString(),
            },
      });
    },
    [bookmarks, cloudSession],
  );

  const handleDeleteFromNoteModal = useCallback(
    async (bookmarkId: number) => {
      await handleDeleteBookmark(bookmarkId);
      setNoteEditorTarget(null);
    },
    [handleDeleteBookmark],
  );

  const handleCompareVerses = useCallback(
    async (verseNums: number[]) => {
      if (verseNums.length === 0) return;
      const vStart = Math.min(...verseNums);
      const vEnd = Math.max(...verseNums);
      const items = await Promise.all(
        versions.map(async (v) => {
          try {
            const res = await api.getVersesBatch(v.id, [[bookNr, chapterNr, vStart, vEnd]]);
            return {
              versionShort: v.short_name,
              lang: v.language,
              text: res[0]?.text ?? "—",
            };
          } catch {
            return { versionShort: v.short_name, lang: v.language, text: "—" };
          }
        }),
      );
      setCompareState({ verses: verseNums, items });
    },
    [versions, bookNr, chapterNr],
  );

  const handleAudioPrev = useCallback(() => {
    if (chapter?.prev) {
      setBookNr(chapter.prev.book_nr);
      setChapterNr(chapter.prev.chapter);
      setAutoPlaySignal((s) => s + 1);
      scrollWindowToTopInstant();
    }
  }, [chapter?.prev, scrollWindowToTopInstant]);

  const handleAudioEndedNext = useCallback(() => {
    if (
      activeGoal &&
      bookNr === activeGoal.currentBookNr &&
      chapterNr === activeGoal.currentChapter
    ) {
      handleCompleteGoalChapterAndNext({ keepAudioPlaying: true });
      return;
    }
    if (chapter?.next) {
      setBookNr(chapter.next.book_nr);
      setChapterNr(chapter.next.chapter);
      setAutoPlaySignal((s) => s + 1);
      scrollWindowToTopInstant();
    }
  }, [activeGoal, bookNr, chapterNr, chapter, handleCompleteGoalChapterAndNext, scrollWindowToTopInstant]);

  const handleScrollBottomNext = useCallback(() => {
    if (
      activeGoal &&
      bookNr === activeGoal.currentBookNr &&
      chapterNr === activeGoal.currentChapter
    ) {
      const nextStep = getGoalNextStep(activeGoal, books);
      if (nextStep) {
        handleCompleteGoalChapterAndNext({ scrollBehavior: "instant" });
      } else {
        setAutoScrollEnabled(false);
      }
      return;
    }
    if (chapter?.next) {
      setBookNr(chapter.next.book_nr);
      setChapterNr(chapter.next.chapter);
      scrollWindowToTopInstant();
    } else {
      setAutoScrollEnabled(false);
    }
  }, [activeGoal, books, bookNr, chapterNr, chapter, handleCompleteGoalChapterAndNext, scrollWindowToTopInstant]);

  const handleToggleAutoScroll = useCallback(() => {
    setAutoScrollEnabled((prev) => {
      const next = !prev;
      if (!next && audioPlaying) {
        userDisabledAutoScrollInAudioRef.current = true;
        autoStartedByAudioRef.current = false;
      } else if (next) {
        userDisabledAutoScrollInAudioRef.current = false;
        autoStartedByAudioRef.current = false;
      }
      return next;
    });
  }, [audioPlaying]);

  const handleStopAutoScroll = useCallback(() => {
    setAutoScrollEnabled(false);
    if (audioPlaying) {
      userDisabledAutoScrollInAudioRef.current = true;
    }
    autoStartedByAudioRef.current = false;
  }, [audioPlaying]);

  // Ferme automatiquement le lecteur audio si l'utilisateur passe sur une version sans audio serveur
  useEffect(() => {
    if (audioVisible && !hasServerAudio(currentVersion)) {
      setAudioVisible(false);
      setAudioMinimized(false);
      setAudioPlaying(false);
    }
  }, [currentVersion, audioVisible]);

  // Couple automatiquement le défilement à la lecture audio en mode "sync_audio"
  useEffect(() => {
    if (!audioVisible) {
      userDisabledAutoScrollInAudioRef.current = false;
      if (autoStartedByAudioRef.current) {
        setAutoScrollEnabled(false);
        autoStartedByAudioRef.current = false;
      }
      return;
    }
    if (audioPlaying && settings.autoScrollMode === "sync_audio") {
      if (!userDisabledAutoScrollInAudioRef.current) {
        setAutoScrollEnabled(true);
        autoStartedByAudioRef.current = true;
      }
    } else if (!audioPlaying && autoStartedByAudioRef.current) {
      setAutoScrollEnabled(false);
    }
  }, [audioPlaying, audioVisible, settings.autoScrollMode]);

  // Horodatages exacts multi-versions stockés dans SQLite (ls1910, kjv, web, valera...)
  const activeVerseTimestamps = useMemo(
    () => chapter?.verse_timestamps ?? [],
    [chapter?.verse_timestamps],
  );

  // Sur Desktop/Mobile, vérifie une fois par session/chapitre les horodatages exacts v2 sur le serveur Sela
  // et met à jour le cache local SQLite si des valeurs plus récentes sont disponibles.
  useEffect(() => {
    if (isWebRuntime() || !chapter) return;
    if (!hasServerAudio(chapter.version_id)) return;

    const vid = chapter.version_id;
    const bNr = chapter.book_nr;
    const chNr = chapter.chapter;
    const key = `${vid}:${bNr}:${chNr}`;
    if (
      fetchedTimestampKeysRef.current.has(key) ||
      inFlightTimestampKeysRef.current.has(key)
    ) {
      return;
    }
    inFlightTimestampKeysRef.current.add(key);

    const localTs = chapter.verse_timestamps ?? [];
    let cancelled = false;
    api
      .fetchRemoteChapterTimestamps(vid, bNr, chNr)
      .then((remoteTs) => {
        if (remoteTs === null || remoteTs.length === 0) return;
        fetchedTimestampKeysRef.current.add(key);
        if (cancelled) return;
        const same =
          localTs.length === remoteTs.length &&
          localTs.every(
            (t, i) =>
              t.verse === remoteTs[i].verse &&
              t.start_ms === remoteTs[i].start_ms &&
              t.end_ms === remoteTs[i].end_ms,
          );
        if (same) return;
        setChapter((prev) =>
          prev &&
          prev.version_id === vid &&
          prev.book_nr === bNr &&
          prev.chapter === chNr
            ? { ...prev, verse_timestamps: remoteTs }
            : prev,
        );
        void api
          .importVerseTimestamps(
            remoteTs.map((ts) => ({
              version_id: vid,
              book_nr: bNr,
              chapter: chNr,
              verse: ts.verse,
              start_ms: ts.start_ms,
              end_ms: ts.end_ms,
            })),
          )
          .catch(() => {
            // ignore background cache error
          });
      })
      .catch(() => {
        // ignore offline errors — will retry on next open or when online
      })
      .finally(() => {
        inFlightTimestampKeysRef.current.delete(key);
      });

    return () => {
      cancelled = true;
    };
  }, [chapter?.version_id, chapter?.book_nr, chapter?.chapter, networkOnlineTick]);

  const isChapterTransitioning =
    loading ||
    !chapter ||
    chapter.version_id !== currentVersion ||
    chapter.book_nr !== bookNr ||
    chapter.chapter !== chapterNr;

  const { manualPaused: autoScrollManualPaused, effectiveSpeed: autoScrollEffectiveSpeed } =
    useAutoScroll({
      enabled: autoScrollEnabled,
      onStop: handleStopAutoScroll,
      mode: settings.autoScrollMode,
      speedPxPerSec: settings.autoScrollSpeed,
      stopOnManual: settings.autoScrollStopOnManual,
      nextChapterAtBottom: settings.autoScrollNextChapter,
      audioPlaying,
      audioBuffering,
      audioDuration,
      playbackRate: settings.playbackRate,
      activeAudioVerse: audioVisible ? activeAudioVerse : null,
      hasExactTimestamps: activeVerseTimestamps.length > 0,
      chapterKey: `${currentVersion}:${bookNr}:${chapterNr}`,
      chapterLoading: isChapterTransitioning,
      onReachBottomNext: handleScrollBottomNext,
    });

  const handleAudioChanged = useCallback(() => {
    refreshAudioCount();
    refreshBooks(currentVersion);
    loadChapter(currentVersion, bookNr, chapterNr);
  }, [refreshAudioCount, refreshBooks, loadChapter, currentVersion, bookNr, chapterNr]);

  const handleOpenBookInfo = useCallback(() => {
    setCompanionOpen(true);
    setCompanionTab("explorer");
    setShowBookInfoSignal((s) => s + 1);
  }, []);

  const bookmarksByVerse = useMemo(() => {
    const map = new Map<number, Bookmark>();
    for (const bm of bookmarks) {
      if (
        bm.version_id === currentVersion &&
        bm.book_nr === bookNr &&
        bm.chapter === chapterNr
      ) {
        map.set(bm.verse, bm);
      }
    }
    return map;
  }, [bookmarks, currentVersion, bookNr, chapterNr]);

  const currentBookInfo = useMemo(
    () => books.find((b) => b.book_nr === bookNr) ?? null,
    [books, bookNr],
  );

  const handleToggleParallel = useCallback(() => {
    setParallelEnabled((prev) => {
      const next = !prev;
      if (next) {
        setCompanionOpen(false);
        const defaults = pickDefaultParallelVersions(currentVersion, versions, 2);
        setParallelVersions(persistParallelVersions(defaults, currentVersion));
      }
      return next;
    });
  }, [currentVersion, versions, persistParallelVersions]);

  const handleChangePrimaryVersion = useCallback(
    (nextId: string) => {
      if (nextId === currentVersion) return;
      if (parallelVersions.includes(nextId)) {
        const nextParallel = parallelVersions.map((id) => (id === nextId ? currentVersion : id));
        setParallelVersions(persistParallelVersions(nextParallel, nextId));
      }
      if (!hasServerAudio(nextId) && audioVisible) {
        setAudioVisible(false);
        setAudioMinimized(false);
      }
      setCurrentVersion(nextId);
    },
    [currentVersion, parallelVersions, persistParallelVersions, audioVisible],
  );

  const handleChangeParallelVersion = useCallback(
    (extraIndex: number, nextId: string) => {
      const targetCurrent = parallelVersions[extraIndex];
      if (!targetCurrent || targetCurrent === nextId) return;
      if (nextId === currentVersion) {
        const nextParallel = [...parallelVersions];
        nextParallel[extraIndex] = currentVersion;
        setCurrentVersion(targetCurrent);
        setParallelVersions(persistParallelVersions(nextParallel, targetCurrent));
        return;
      }
      const otherIdx = parallelVersions.indexOf(nextId);
      const nextParallel = [...parallelVersions];
      if (otherIdx !== -1 && otherIdx !== extraIndex) {
        nextParallel[otherIdx] = targetCurrent;
      }
      nextParallel[extraIndex] = nextId;
      setParallelVersions(persistParallelVersions(nextParallel, currentVersion));
    },
    [currentVersion, parallelVersions, persistParallelVersions],
  );

  const openVersionsModalSelect = useCallback(() => {
    setVersionsModalMode("select");
    setVersionsModalOpen(true);
  }, []);

  const openVersionsModalAddParallel = useCallback(() => {
    setVersionsModalMode("add_parallel");
    setVersionsModalOpen(true);
  }, []);

  const handleAddParallelVersion = openVersionsModalAddParallel;

  const handleRemoveParallelVersion = useCallback(
    (extraIndex: number) => {
      const next = parallelVersions.filter((_, idx) => idx !== extraIndex);
      setParallelVersions(persistParallelVersions(next, currentVersion));
      if (next.length === 0) {
        setParallelEnabled(false);
      }
    },
    [currentVersion, parallelVersions, persistParallelVersions],
  );

  const handleMoveColumnLeft = useCallback(
    (colIndex: number) => {
      if (colIndex <= 0) return;
      if (colIndex === 1 && parallelVersions.length > 0) {
        const swapped = parallelVersions[0];
        const nextParallel = [currentVersion, ...parallelVersions.slice(1)];
        setCurrentVersion(swapped);
        setParallelVersions(persistParallelVersions(nextParallel, swapped));
        return;
      }
      const extraIdx = colIndex - 1;
      if (extraIdx <= 0 || extraIdx >= parallelVersions.length) return;
      const nextParallel = [...parallelVersions];
      [nextParallel[extraIdx - 1], nextParallel[extraIdx]] = [
        nextParallel[extraIdx],
        nextParallel[extraIdx - 1],
      ];
      setParallelVersions(persistParallelVersions(nextParallel, currentVersion));
    },
    [currentVersion, parallelVersions, persistParallelVersions],
  );

  const startAudioPlaybackNow = useCallback(
    (startVerse?: number) => {
      userDisabledAutoScrollInAudioRef.current = false;
      setAudioVisible(true);
      setAudioMinimized(false);
      if (startVerse && startVerse > 1) {
        setSeekVerseRequest({
          key: `${bookNr}:${chapterNr}`,
          verse: startVerse,
          seq: Date.now(),
        });
      }
      setAutoPlaySignal((s) => s + 1);
    },
    [bookNr, chapterNr],
  );

  const openAudioPromptForCurrent = useCallback(
    (kind: "download_needed" | "unavailable", startVerse?: number) => {
      const vMeta = versions.find((v) => v.id === currentVersion);
      setAudioPromptState({
        kind,
        versionId: currentVersion,
        versionShort: vMeta?.short_name ?? currentVersion.toUpperCase(),
        versionName: vMeta?.name ?? currentVersion.toUpperCase(),
        bookNr,
        bookName: chapter?.book_name ?? getBookNameFromList(books, bookNr),
        chapter: chapterNr,
        startVerse,
      });
    },
    [versions, currentVersion, bookNr, chapter?.book_name, books, chapterNr],
  );

  const handlePlayFromVerse = useCallback(
    (verseNum: number) => {
      if (!hasServerAudio(currentVersion)) {
        openAudioPromptForCurrent("unavailable", verseNum);
        return;
      }
      if (!isWebRuntime() && settings.audioMode === "offline" && !chapter?.audio?.downloaded) {
        openAudioPromptForCurrent("download_needed", verseNum);
        return;
      }
      startAudioPlaybackNow(verseNum);
    },
    [
      currentVersion,
      settings.audioMode,
      chapter?.audio?.downloaded,
      openAudioPromptForCurrent,
      startAudioPlaybackNow,
    ],
  );

  const persistPendingJob = useCallback((job: PendingAudioDownloadJob | null) => {
    setPendingDownloadJob(job);
    try {
      if (job) {
        localStorage.setItem("sela.pendingAudioDownload", JSON.stringify(job));
      } else {
        localStorage.removeItem("sela.pendingAudioDownload");
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleStartAudioDownload = useCallback(
    async (bookNrs: number[], versionId: string, label: string) => {
      const res = await api.downloadBooksAudio(bookNrs, versionId, label);
      persistPendingJob({
        versionId,
        bookNrs,
        label,
        total: res.total,
        completed: 0,
        pausedLowStorage: false,
      });
      const p = await api.getDownloadProgress().catch(() => null);
      if (p) setDownloadProgress(p);
    },
    [persistPendingJob],
  );

  const handleCancelAudioDownload = useCallback(async () => {
    await api.cancelAudioDownload();
    const p = await api.getDownloadProgress().catch(() => null);
    if (p) setDownloadProgress(p);
  }, []);

  // Vérification initiale de tout téléchargement déjà actif en arrière-plan
  useEffect(() => {
    if (isWebRuntime()) return;
    api
      .getDownloadProgress()
      .then((p) => {
        if (p) {
          setDownloadProgress(p);
          if (p.active && p.total > 0) {
            persistPendingJob({
              versionId: p.version_id || currentVersion,
              bookNrs: p.book_nrs || [],
              label: p.label || p.current_label || currentVersion.toUpperCase(),
              total: p.total,
              completed: p.completed,
              pausedLowStorage: Boolean(p.paused_low_storage),
            });
          }
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Polling global continu même lorsque la modale Audio hors-ligne est fermée
  useEffect(() => {
    if (isWebRuntime() || !downloadProgress?.active) return;
    let alive = true;
    const timer = window.setInterval(async () => {
      try {
        const p = await api.getDownloadProgress();
        if (!alive) return;
        setDownloadProgress(p);
        if (p.active) {
          persistPendingJob({
            versionId: p.version_id || pendingDownloadJob?.versionId || currentVersion,
            bookNrs: p.book_nrs ?? pendingDownloadJob?.bookNrs ?? [],
            label:
              p.label ||
              pendingDownloadJob?.label ||
              p.current_label ||
              currentVersion.toUpperCase(),
            total: p.total,
            completed: p.completed,
            pausedLowStorage: Boolean(p.paused_low_storage),
          });
        } else {
          handleAudioChanged();
          const completedCleanly =
            p.total > 0 &&
            p.completed >= p.total &&
            p.failed === 0 &&
            !p.cancel_requested &&
            !p.paused_low_storage;
          if (completedCleanly) {
            persistPendingJob(null);
          } else if (p.total > 0) {
            persistPendingJob({
              versionId: p.version_id || pendingDownloadJob?.versionId || currentVersion,
              bookNrs: p.book_nrs ?? pendingDownloadJob?.bookNrs ?? [],
              label:
                p.label ||
                pendingDownloadJob?.label ||
                p.current_label ||
                currentVersion.toUpperCase(),
              total: p.total,
              completed: p.completed,
              pausedLowStorage: Boolean(p.paused_low_storage),
            });
          }
        }
      } catch {
        // ignore transient errors
      }
    }, 1200);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [
    downloadProgress?.active,
    currentVersion,
    handleAudioChanged,
    pendingDownloadJob?.bookNrs,
    pendingDownloadJob?.label,
    pendingDownloadJob?.versionId,
    persistPendingJob,
  ]);

  const handleToggleAudioHeader = useCallback(() => {
    if (!audioVisible) {
      if (!hasServerAudio(currentVersion)) {
        openAudioPromptForCurrent("unavailable");
        return;
      }
      if (!isWebRuntime() && settings.audioMode === "offline" && !chapter?.audio?.downloaded) {
        openAudioPromptForCurrent("download_needed");
        return;
      }
      startAudioPlaybackNow();
    } else if (audioMinimized) {
      setAudioMinimized(false);
      if (!audioPlaying) {
        userDisabledAutoScrollInAudioRef.current = false;
        setAutoPlaySignal((s) => s + 1);
      }
    } else if (audioPlaying) {
      // Réduit sans couper la lecture
      setAudioMinimized(true);
    } else {
      setAudioVisible(false);
      setAudioMinimized(false);
    }
  }, [
    audioVisible,
    audioMinimized,
    audioPlaying,
    currentVersion,
    settings.audioMode,
    chapter?.audio?.downloaded,
    openAudioPromptForCurrent,
    startAudioPlaybackNow,
  ]);

  const handleDownloadChapterAndPlay = useCallback(
    async (bNr: number, chNr: number, startVerse?: number) => {
      await api.downloadChapterAudio(bNr, chNr, currentVersion);
      handleAudioChanged();
      setAudioPromptState(null);
      startAudioPlaybackNow(startVerse);
    },
    [currentVersion, handleAudioChanged, startAudioPlaybackNow],
  );

  const handleStreamAnyway = useCallback(
    (startVerse?: number) => {
      setAudioPromptState(null);
      startAudioPlaybackNow(startVerse);
    },
    [startAudioPlaybackNow],
  );

  const handleSwitchToOnlineAndPlay = useCallback(
    (startVerse?: number) => {
      updateSettings({ audioMode: "online" });
      setAudioPromptState(null);
      startAudioPlaybackNow(startVerse);
    },
    [updateSettings, startAudioPlaybackNow],
  );

  const handleSwitchToAudioVersion = useCallback(
    (versionId: string, startVerse?: number) => {
      setAudioPromptState(null);
      handleChangePrimaryVersion(versionId);
      startAudioPlaybackNow(startVerse);
    },
    [handleChangePrimaryVersion, startAudioPlaybackNow],
  );

  const availableAudioVersions = useMemo(() => {
    return SERVER_AUDIO_VERSIONS.filter((sv) => versions.some((v) => v.id === sv.id))
      .map((sv) => ({
        id: sv.id,
        label: `${sv.short} (${sv.language.toUpperCase()})`,
        lang: sv.language,
      }))
      .sort((a, b) => (a.lang === uiLanguage ? -1 : b.lang === uiLanguage ? 1 : 0))
      .map(({ id, label }) => ({ id, label }));
  }, [versions, uiLanguage]);

  const audioBarExpanded = audioVisible && !audioMinimized;

  const activeGoalFooter = useMemo(() => {
    if (
      !activeGoal ||
      bookNr !== activeGoal.currentBookNr ||
      chapterNr !== activeGoal.currentChapter
    ) {
      return null;
    }
    const nextStep = getGoalNextStep(activeGoal, books);
    const isDone = activeGoal.completedChapters.includes(
      goalChapterKey(activeGoal.currentBookNr, activeGoal.currentChapter),
    );
    return {
      title: activeGoal.title,
      isDone,
      nextLabel: nextStep
        ? `${getBookNameFromList(books, nextStep.bookNr)} ${nextStep.chapter}`
        : null,
      onCompleteAndNext: () => handleCompleteGoalChapterAndNext(),
    };
  }, [activeGoal, books, bookNr, chapterNr, handleCompleteGoalChapterAndNext]);

  const handleJumpFromAiChat = useCallback(
    (bNr: number, chNr: number, vNr?: number) => {
      handleJumpVerse(bNr, chNr, vNr, false);
      const isDesktop = typeof window !== "undefined" ? window.innerWidth >= 1024 : true;
      if (isDesktop) {
        setCompanionOpen(false);
        setAiDisplayMode("docked");
      } else {
        setAiDisplayMode("minimized");
      }
    },
    [handleJumpVerse],
  );

  const handleAiDisplayModeChange = useCallback((nextMode: AiDisplayMode) => {
    if (nextMode === "docked") {
      setCompanionOpen(false);
    }
    setAiDisplayMode(nextMode);
  }, []);

  const handleChangeActiveAiProject = useCallback((projectId: string | null) => {
    setActiveAiProjectId(projectId);
    api.savePreferences({ activeAiProjectId: projectId ?? "" }).catch(() => {});
  }, []);

  const handleChangeUiLanguage = useCallback(
    (nextLang: UiLanguage) => {
      setUiLanguage(nextLang);
      const meta = UI_LANGUAGES.find((l) => l.code === nextLang) ?? UI_LANGUAGES[0];
      setAiConfig((prev) => {
        const nextAi = { ...prev, responseLanguage: meta.aiLanguage };
        api
          .savePreferences({
            uiLanguage: nextLang,
            aiConfig: JSON.stringify(nextAi),
          })
          .catch(() => {});
        return nextAi;
      });
      const defaultVer = pickDefaultVersionForLanguage(nextLang, versions);
      if (defaultVer && defaultVer.id !== currentVersion) {
        handleChangePrimaryVersion(defaultVer.id);
      }
    },
    [versions, currentVersion, handleChangePrimaryVersion],
  );

  const enterReaderFromLanding = useCallback(
    (passage?: LandingPassageTarget) => {
      if (passage) {
        const nextVersion =
          passage.version && versions.some((v) => v.id === passage.version)
            ? passage.version
            : currentVersion;
        if (nextVersion !== currentVersion) {
          setCurrentVersion(nextVersion);
        }
        setBookNr(passage.bookNr);
        setChapterNr(passage.chapter);
        setFlashVerse(null);
        if (isWebRuntime() && typeof window !== "undefined") {
          const url = `/?v=${encodeURIComponent(nextVersion)}&b=${passage.bookNr}&c=${passage.chapter}`;
          window.history.pushState({}, "", url);
        }
      } else if (isWebRuntime() && typeof window !== "undefined") {
        window.history.pushState({}, "", "/read");
      }
      setShowLanding(false);
      scrollWindowToTopInstant();
    },
    [versions, currentVersion, scrollWindowToTopInstant],
  );

  const openLandingFromReader = useCallback((section: "top" | "download" = "top") => {
    setLandingSection(section);
    setShowLanding(true);
    if (isWebRuntime() && typeof window !== "undefined") {
      window.history.pushState({}, "", section === "download" ? "/download" : "/");
    }
  }, []);

  const handleCloseAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const handleCycleTheme = useCallback(() => {
    const order: ThemeMode[] = ["dark", "light", "sepia"];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    updateSettings({ theme: next });
  }, [settings.theme, updateSettings]);

  const activeVersionShort =
    versions.find((v) => v.id === currentVersion)?.short_name ?? currentVersion.toUpperCase();
  const isAiPageOpen = aiStudyTarget !== null && aiDisplayMode === "page";
  const isAiDockedOpen = aiStudyTarget !== null && aiDisplayMode === "docked";
  const closeAiPageIfOpen = useCallback(() => {
    if (isAiPageOpen) setAiStudyTarget(null);
  }, [isAiPageOpen]);

  if (isWebRuntime() && typeof window !== "undefined" && window.location.pathname.startsWith("/admin")) {
    return <AdminDashboard />;
  }

  if (showLanding && isWebRuntime()) {
    return (
      <I18nProvider lang={uiLanguage} onChangeLang={handleChangeUiLanguage}>
        <LandingPage
          theme={settings.theme}
          onCycleTheme={handleCycleTheme}
          onOpenLanguageModal={() => setLanguageModalOpen(true)}
          onEnterReader={enterReaderFromLanding}
          onOpenAuth={() => setAuthModalOpen(true)}
          isSignedIn={Boolean(cloudSession)}
          initialSection={landingSection}
        />

        <AuthModal
          open={authModalOpen}
          onAuthenticated={handleAuthenticated}
          onClose={handleCloseAuthModal}
        />

        <LanguageModal
          open={languageModalOpen}
          versions={versions}
          currentVersionId={currentVersion}
          onSelectLanguage={handleChangeUiLanguage}
          onOpenVersions={openVersionsModalSelect}
          onClose={() => setLanguageModalOpen(false)}
        />
      </I18nProvider>
    );
  }

  return (
    <I18nProvider lang={uiLanguage} onChangeLang={handleChangeUiLanguage}>
    <div
      className="flex min-h-screen w-full overflow-x-clip"
      style={{ backgroundColor: "var(--bg-canvas)" }}
    >
      {/* Barre latérale gauche exacte bible.com */}
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleSidebar}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        recents={recents}
        currentBookNr={bookNr}
        currentChapter={chapterNr}
        currentVersionId={currentVersion}
        currentVersionShort={activeVersionShort}
        downloadedAudioCount={downloadedAudioCount}
        downloadProgress={downloadProgress}
        goalsCount={readingGoals.length}
        hasActiveGoal={Boolean(activeGoal)}
        activeSection={isAiPageOpen ? "ai" : "bible"}
        onOpenHome={() => {
          closeAiPageIfOpen();
          if (isWebRuntime()) {
            openLandingFromReader("top");
          } else {
            setExploreOpen(true);
          }
        }}
        onFocusBible={() => {
          closeAiPageIfOpen();
          scrollWindowToTopInstant();
        }}
        onOpenDailyVerse={() => {
          closeAiPageIfOpen();
          setExploreOpen(true);
        }}
        onOpenGoals={() => {
          closeAiPageIfOpen();
          setGoalsModalOpen(true);
        }}
        onOpenPlans={() => {
          closeAiPageIfOpen();
          setExploreOpen(true);
        }}
        onOpenOffline={() => setOfflineOpen(true)}
        onOpenAiStudy={openAiStudyPage}
        onOpenAiSettings={() => setAiSettingsOpen(true)}
        cloudSession={cloudSession}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenVersions={openVersionsModalSelect}
        onOpenLanguageModal={() => setLanguageModalOpen(true)}
        onOpenSearch={() => {
          closeAiPageIfOpen();
          setSearchOpen(true);
        }}
        onOpenBooks={() => {
          closeAiPageIfOpen();
          setBookModalOpen(true);
        }}
        canParallel={versions.length > 1}
        parallelEnabled={parallelEnabled}
        onToggleParallel={() => {
          closeAiPageIfOpen();
          handleToggleParallel();
        }}
        companionOpen={companionOpen}
        onToggleCompanion={() => {
          closeAiPageIfOpen();
          setCompanionOpen((o) => !o);
        }}
        autoScrollEnabled={autoScrollEnabled}
        onOpenAutoScrollSettings={() => setAutoScrollPopoverOpen(true)}
        settings={settings}
        onUpdateSettings={updateSettings}
        onSelectRecent={(r) => {
          closeAiPageIfOpen();
          handleJumpFromBookmark(r.versionId, r.bookNr, r.chapter, 1);
        }}
      />

      {/* Zone principale droite */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className={isAiPageOpen ? "hidden" : "flex min-w-0 flex-1 flex-col"}>
        <TopBar
          versions={versions}
          currentVersion={currentVersion}
          books={books}
          bookNr={bookNr}
          bookName={chapter?.book_name ?? ""}
          chapter={chapterNr}
          chapterCount={chapter?.total_chapters ?? currentBookInfo?.chapter_count ?? 1}
          audioVisible={audioVisible}
          downloadProgress={downloadProgress}
          onOpenOffline={() => setOfflineOpen(true)}
          autoScrollEnabled={autoScrollEnabled}
          companionOpen={companionOpen}
          parallelEnabled={parallelEnabled}
          settings={settings}
          comboOpenSignal={comboOpenSignal}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onSelectChapter={(b, c, v) => handleJumpVerse(b, c, v, false)}
          onOpenBooksModal={() => setBookModalOpen(true)}
          onOpenVersionsModal={openVersionsModalSelect}
          onOpenLanguageModal={() => setLanguageModalOpen(true)}
          onOpenSearchModal={() => setSearchOpen(true)}
          onOpenBookInfo={handleOpenBookInfo}
          onToggleAudio={handleToggleAudioHeader}
          onToggleAutoScroll={handleToggleAutoScroll}
          onOpenAutoScrollSettings={() => setAutoScrollPopoverOpen((o) => !o)}
          onToggleCompanion={() => setCompanionOpen((o) => !o)}
          onToggleParallel={handleToggleParallel}
          onOpenAiStudyChapter={openAiStudyForChapter}
          onOpenAiSettings={() => setAiSettingsOpen(true)}
          cloudSession={cloudSession}
          onOpenAuth={() => setAuthModalOpen(true)}
          onOpenAccount={() => setAiSettingsOpen(true)}
          onUpdateSettings={updateSettings}
        />

        {activeGoal && (
          <GoalBanner
            goal={activeGoal}
            versionShort={
              activeGoal.versionId
                ? (versions.find((v) => v.id === activeGoal.versionId)?.short_name ??
                  activeGoal.versionId.toUpperCase())
                : undefined
            }
            books={books}
            currentBookNr={bookNr}
            currentChapter={chapterNr}
            onResumeGoal={handleResumeActiveGoal}
            onCompleteAndNext={() => handleCompleteGoalChapterAndNext()}
            onToggleChapterDone={handleToggleGoalChapterDone}
            onSetGoalPositionHere={handleSetGoalPositionHere}
            onOpenGoalsModal={() => setGoalsModalOpen(true)}
            onDismissActive={() => {
              setActiveGoalId(null);
              persistActiveGoalId(null);
            }}
          />
        )}

        {initError && (
          <div
            className="mx-auto mt-3 w-[calc(100%-32px)] max-w-xl rounded-xl border px-4 py-3 text-sm"
            style={{
              backgroundColor: "var(--accent-soft)",
              borderColor: "var(--accent)",
              color: "var(--accent)",
            }}
          >
            {initError}
          </div>
        )}

        {/* Contenu : Colonne de lecture centrée + Carte flottante Compagnon à droite */}
        <div
          className={`flex min-w-0 flex-1 items-start gap-6 px-0 xl:pr-6 ${
            isAiDockedOpen ? "lg:pr-[430px] xl:pr-[464px]" : ""
          }`}
        >
          <Reader
            chapter={chapter}
            parallelChapters={parallelChapters}
            parallelLoading={parallelLoading}
            parallelEnabled={parallelEnabled}
            versions={versions}
            loading={loading}
            settings={settings}
            bookmarksByVerse={bookmarksByVerse}
            flashVerse={flashVerse}
            selectAllSignal={selectAllSignal}
            activeAudioVerse={audioVisible ? activeAudioVerse : null}
            audioVisible={audioBarExpanded}
            onNavigate={navigateToRef}
            onOpenCrossRefs={(v) => setCrossRefsVerse(v)}
            onOpenNoteEditor={openNoteEditorForVerses}
            onOpenAiStudy={openAiStudyForVerses}
            onOpenAiStudyChapter={openAiStudyForChapter}
            onPlayFromVerse={handlePlayFromVerse}
            onCompareVerses={handleCompareVerses}
            onSaveBookmark={handleSaveBookmark}
            onChangeVersion={handleChangePrimaryVersion}
            onChangeParallelVersion={handleChangeParallelVersion}
            onAddParallelVersion={handleAddParallelVersion}
            onRemoveParallelVersion={handleRemoveParallelVersion}
            onMoveColumnLeft={handleMoveColumnLeft}
            onCloseParallel={() => setParallelEnabled(false)}
            onOpenVersionsModal={openVersionsModalSelect}
            activeGoalFooter={activeGoalFooter}
          />

          <CompanionPanel
            open={companionOpen}
            tab={companionTab}
            onChangeTab={setCompanionTab}
            showBookInfoSignal={showBookInfoSignal}
            versionId={currentVersion}
            bookNr={bookNr}
            bookName={chapter?.book_name ?? ""}
            bookInfo={currentBookInfo}
            chapter={chapterNr}
            chapterCount={chapter?.total_chapters ?? currentBookInfo?.chapter_count ?? 1}
            bookmarks={bookmarks}
            onJump={(b, c, v) => handleJumpVerse(b, c, v, false)}
            onJumpVersion={handleJumpFromBookmark}
            onDeleteBookmark={handleDeleteBookmark}
            onEditBookmark={openNoteEditorForBookmark}
            onCreateNote={() => openNoteEditorForVerses([1])}
            isSignedIn={Boolean(cloudSession)}
            onOpenAuth={() => setAuthModalOpen(true)}
            onOpenSearch={() => setSearchOpen(true)}
            onOpenExploreModal={() => setExploreOpen(true)}
            onOpenAiStudyChapter={openAiStudyForChapter}
            onOpenOffline={() => setOfflineOpen(true)}
            onAudioChanged={handleAudioChanged}
            onClose={() => setCompanionOpen(false)}
          />
        </div>
        </div>

        {/* Instance unique du chat IA : page dédiée, centré, ancré côté droit OU bulle réduite */}
        <AiStudyModal
          target={aiStudyTarget}
          aiConfig={aiConfig}
          cloudSession={cloudSession}
          cloudQuota={cloudQuota}
          onOpenAuth={() => setAuthModalOpen(true)}
          onQuotaUpdated={setCloudQuota}
          displayMode={aiDisplayMode}
          activeProjectId={activeAiProjectId}
          onChangeActiveProject={handleChangeActiveAiProject}
          onChangeDisplayMode={handleAiDisplayModeChange}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          audioBarExpanded={audioBarExpanded}
          onOpenSettings={() => setAiSettingsOpen(true)}
          onSaveAsNote={handleSaveAiAsNote}
          onJumpToPassage={handleJumpFromAiChat}
          onClose={() => setAiStudyTarget(null)}
        />
      </div>

      {/* Lecteur Audio bas exact bible.com */}
      <AudioPlayer
        visible={audioVisible}
        minimized={audioMinimized}
        onToggleMinimized={() => setAudioMinimized((m) => !m)}
        sidebarCollapsed={sidebarCollapsed}
        bookNr={bookNr}
        bookName={chapter?.book_name ?? ""}
        chapter={chapterNr}
        currentVersionId={currentVersion}
        currentVersionShort={activeVersionShort}
        onSwitchToAudioVersion={() => {
          const fallback = availableAudioVersions[0]?.id ?? "ls1910";
          handleChangePrimaryVersion(fallback);
        }}
        verses={chapter?.verses ?? []}
        verseTimestamps={activeVerseTimestamps}
        audio={chapter?.audio ?? null}
        autoPlaySignal={autoPlaySignal}
        seekVerseRequest={seekVerseRequest}
        autoAdvance={settings.autoAdvanceAudio}
        audioMode={settings.audioMode}
        onChangeAudioMode={(audioMode) => updateSettings({ audioMode })}
        playbackRate={settings.playbackRate}
        onChangePlaybackRate={(rate) => updateSettings({ playbackRate: rate })}
        onToggleAutoAdvance={() =>
          updateSettings({ autoAdvanceAudio: !settings.autoAdvanceAudio })
        }
        autoScrollEnabled={autoScrollEnabled}
        onToggleAutoScroll={handleToggleAutoScroll}
        onDurationChange={setAudioDuration}
        onActiveVerseChange={setActiveAudioVerse}
        onPlayingChange={setAudioPlaying}
        onBufferingChange={setAudioBuffering}
        onPrevChapter={handleAudioPrev}
        onEndedNext={handleAudioEndedNext}
        onChapterDownloaded={handleAudioChanged}
        onClose={() => {
          setAudioVisible(false);
          setAudioMinimized(false);
        }}
      />

      {/* Pilule rapide & popover de réglage Défilement automatique */}
      <AutoScrollMiniPill
        visible={autoScrollEnabled && !autoScrollPopoverOpen}
        manualPaused={autoScrollManualPaused}
        effectiveSpeed={autoScrollEffectiveSpeed}
        speedSetting={settings.autoScrollSpeed}
        audioVisible={audioBarExpanded}
        onChangeSpeed={(nextSpeed) => updateSettings({ autoScrollSpeed: nextSpeed })}
        onOpenSettings={() => setAutoScrollPopoverOpen(true)}
        onStop={handleStopAutoScroll}
      />

      <AutoScrollPopover
        open={autoScrollPopoverOpen}
        enabled={autoScrollEnabled}
        manualPaused={autoScrollManualPaused}
        effectiveSpeed={autoScrollEffectiveSpeed}
        audioPlaying={audioPlaying}
        audioVisible={audioBarExpanded}
        settings={settings}
        onToggleEnabled={handleToggleAutoScroll}
        onUpdateSettings={updateSettings}
        onClose={() => setAutoScrollPopoverOpen(false)}
      />

      {/* Modales */}
      <BookChapterModal
        open={bookModalOpen}
        books={books}
        currentBookNr={bookNr}
        currentChapter={chapterNr}
        onSelect={(b, c) => handleJumpVerse(b, c, undefined, false)}
        onOpenBookInfo={handleOpenBookInfo}
        onClose={() => setBookModalOpen(false)}
      />

      <VersionsModal
        open={versionsModalOpen}
        mode={versionsModalMode}
        currentVersion={currentVersion}
        parallelVersionIds={parallelEnabled ? [currentVersion, ...parallelVersions] : [currentVersion]}
        installedCount={versions.length}
        onSelectVersion={handleChangePrimaryVersion}
        onCompareVersion={(id) => {
          setCompanionOpen(false);
          setParallelVersions((prev) => {
            if (id === currentVersion || prev.includes(id)) return prev;
            if (parallelEnabled) {
              return persistParallelVersions([...prev, id], currentVersion);
            }
            if (prev.length === 0) {
              return persistParallelVersions([id], currentVersion);
            }
            const next = [...prev];
            next[0] = id;
            return persistParallelVersions(next, currentVersion);
          });
          setParallelEnabled(true);
        }}
        onVersionsChanged={refreshVersions}
        onClose={() => setVersionsModalOpen(false)}
      />

      <ExploreModal
        open={exploreOpen}
        versionId={currentVersion}
        versionShortName={activeVersionShort}
        planProgress={planProgress}
        onTogglePlanStep={handleTogglePlanStep}
        onJump={handleJumpVerse}
        onClose={() => setExploreOpen(false)}
      />

      <GoalsModal
        open={goalsModalOpen}
        versions={versions}
        currentVersionId={currentVersion}
        books={books}
        goals={readingGoals}
        activeGoalId={activeGoalId}
        onSelectGoal={handleSelectGoal}
        onCreateGoal={handleCreateGoal}
        onUpdateGoal={handleUpdateGoal}
        onResetGoal={handleResetGoal}
        onDeleteGoal={handleDeleteGoal}
        onClose={() => setGoalsModalOpen(false)}
      />

      <SearchModal
        open={searchOpen}
        versionId={currentVersion}
        versionShortName={activeVersionShort}
        isSignedIn={Boolean(cloudSession)}
        onOpenAuth={() => setAuthModalOpen(true)}
        onQuotaUpdated={setCloudQuota}
        onJump={(b, c, v) => handleJumpVerse(b, c, v, false)}
        onClose={() => setSearchOpen(false)}
      />

      <CrossRefsPanel
        open={crossRefsVerse !== null}
        versionId={currentVersion}
        bookNr={bookNr}
        bookName={chapter?.book_name ?? ""}
        chapter={chapterNr}
        verse={crossRefsVerse}
        onJump={(b, c, v) => handleJumpVerse(b, c, v, false)}
        onClose={() => setCrossRefsVerse(null)}
      />

      <OfflineManagerModal
        open={offlineOpen}
        defaultVersionId={currentVersion}
        audioMode={settings.audioMode}
        progress={downloadProgress}
        pendingJob={pendingDownloadJob}
        onStartDownload={handleStartAudioDownload}
        onCancelDownload={handleCancelAudioDownload}
        onClearPendingJob={() => persistPendingJob(null)}
        onChangeAudioMode={(audioMode) => updateSettings({ audioMode })}
        onAudioChanged={handleAudioChanged}
        onClose={() => setOfflineOpen(false)}
      />

      <NoteEditorModal
        target={noteEditorTarget}
        onSave={handleSaveNoteFromModal}
        onDelete={handleDeleteFromNoteModal}
        onClose={() => setNoteEditorTarget(null)}
      />

      <AiSettingsModal
        open={aiSettingsOpen}
        config={aiConfig}
        cloudSession={cloudSession}
        cloudQuota={cloudQuota}
        syncing={cloudSyncing}
        onSyncNow={handleSyncNow}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
        onUserUpdated={(user) =>
          setCloudSession((prev) => (prev ? { ...prev, user } : prev))
        }
        onQuotaUpdated={setCloudQuota}
        onSaveConfig={handleSaveAiConfig}
        onClose={() => setAiSettingsOpen(false)}
      />

      <AuthModal
        open={authModalOpen}
        onAuthenticated={handleAuthenticated}
        onClose={handleCloseAuthModal}
      />

      <LanguageModal
        open={languageModalOpen}
        versions={versions}
        currentVersionId={currentVersion}
        onSelectLanguage={handleChangeUiLanguage}
        onOpenVersions={openVersionsModalSelect}
        onClose={() => setLanguageModalOpen(false)}
      />

      <AudioPromptModal
        state={audioPromptState}
        availableAudioVersions={availableAudioVersions}
        onDownloadAndPlay={handleDownloadChapterAndPlay}
        onStreamNow={handleStreamAnyway}
        onSwitchToOnlineAndPlay={handleSwitchToOnlineAndPlay}
        onSwitchToAudioVersion={handleSwitchToAudioVersion}
        onOpenOfflineManager={() => setOfflineOpen(true)}
        onClose={() => setAudioPromptState(null)}
      />

      {/* Modale Comparer multi-versions d'un verset */}
      {compareState && chapter && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 sm:items-center sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCompareState(null);
          }}
        >
          <div
            className="flex max-h-[82vh] w-full flex-col overflow-hidden rounded-t-3xl border sm:max-w-xl sm:rounded-3xl"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-subtle)",
              boxShadow: "var(--shadow-soft)",
            }}
          >
            <CompareModalHeader
              refLabel={`${chapter.book_name} ${chapter.chapter}:${compareState.verses.join(",")}`}
              onClose={() => setCompareState(null)}
            />
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {compareState.items.map((item) => (
                <div
                  key={item.versionShort}
                  className="rounded-2xl p-3.5"
                  style={{ backgroundColor: "var(--bg-secondary)" }}
                >
                  <div className="mb-1 flex items-center gap-2 text-xs font-bold">
                    <span>{item.versionShort}</span>
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] uppercase"
                      style={{
                        backgroundColor: "var(--bg-tile)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {item.lang}
                    </span>
                  </div>
                  <p
                    className="font-serif-reader text-base leading-relaxed"
                    style={{ color: "var(--text-body)" }}
                  >
                    {item.text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
    </I18nProvider>
  );
}
