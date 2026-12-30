import {
  AiConversationRecord,
  AiProjectRecord,
  AiStudyPayload,
  AiStudyResult,
  AiTestPayload,
  AiTestResult,
} from "./ai";
import {
  AudioStatsResponse,
  BookInfo,
  Bookmark,
  BookmarkInput,
  CatalogVersion,
  ChapterResponse,
  CrossReferenceItem,
  DownloadState,
  SearchResult,
  StorageCheckResult,
  VerseLookupItem,
  VerseTimestamp,
  VersionInfo,
  VersionInstallProgress,
} from "./types";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export const isTauriRuntime = (): boolean =>
  typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);

export const isWebRuntime = (): boolean =>
  typeof window !== "undefined" &&
  !isTauriRuntime() &&
  window.location.protocol.startsWith("http") &&
  !["localhost", "127.0.0.1", "[::1]", "tauri.localhost"].includes(window.location.hostname);

const WEB_OFFLINE_MSG =
  "Cette fonction hors-ligne est disponible sur les applications Sela Desktop et Mobile. Sur le Web, la lecture et l'audio fonctionnent directement en ligne.";

const WEB_KEYS = {
  bookmarks: "sela.web.bookmarks",
  preferences: "sela.web.preferences",
  aiConversations: "sela.web.aiConversations",
  aiProjects: "sela.web.aiProjects",
};

function readWebJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeWebJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function hasWebCloudSession(): boolean {
  try {
    return Boolean(localStorage.getItem("sela.cloud.accessToken"));
  } catch {
    return false;
  }
}

export function clearWebBookmarks(): void {
  try {
    localStorage.removeItem(WEB_KEYS.bookmarks);
  } catch {
    // ignore storage errors
  }
}

function webListBookmarks(): Bookmark[] {
  return readWebJson<Bookmark[]>(WEB_KEYS.bookmarks, []);
}

function webSaveBookmark(input: BookmarkInput): Bookmark {
  const list = webListBookmarks();
  const idx = list.findIndex(
    (b) =>
      b.version_id === input.version_id &&
      b.book_nr === input.book_nr &&
      b.chapter === input.chapter &&
      b.verse === input.verse,
  );
  const now = new Date().toISOString();
  if (idx >= 0) {
    const updated: Bookmark = {
      ...list[idx],
      note: input.note ?? "",
      color: input.color ?? "",
      created_at: now,
    };
    list[idx] = updated;
    writeWebJson(WEB_KEYS.bookmarks, list);
    return updated;
  }
  const nextId = list.reduce((max, b) => Math.max(max, Number(b.id) || 0), 0) + 1;
  const created: Bookmark = {
    id: nextId,
    version_id: input.version_id,
    book_nr: input.book_nr,
    book_name: "",
    chapter: input.chapter,
    verse: input.verse,
    verse_text: "",
    note: input.note ?? "",
    color: input.color ?? "",
    created_at: now,
  };
  list.unshift(created);
  writeWebJson(WEB_KEYS.bookmarks, list);
  return created;
}

function webDeleteBookmark(id: number): { deleted: boolean } {
  const list = webListBookmarks();
  const next = list.filter((b) => b.id !== id);
  writeWebJson(WEB_KEYS.bookmarks, next);
  return { deleted: next.length !== list.length };
}

function webGetPreferences(): Record<string, string> {
  return readWebJson<Record<string, string>>(WEB_KEYS.preferences, {});
}

function webSavePreferences(prefs: Record<string, string>): Record<string, string> {
  const merged = { ...webGetPreferences(), ...prefs };
  writeWebJson(WEB_KEYS.preferences, merged);
  return merged;
}

function webListAiConversations(): AiConversationRecord[] {
  return readWebJson<AiConversationRecord[]>(WEB_KEYS.aiConversations, []);
}

function webSaveAiConversation(conversation: AiConversationRecord): AiConversationRecord {
  const list = webListAiConversations();
  const now = new Date().toISOString();
  const record: AiConversationRecord = {
    ...conversation,
    created_at: conversation.created_at || now,
    updated_at: now,
  };
  const idx = list.findIndex((c) => c.id === record.id);
  if (idx >= 0) {
    list[idx] = record;
  } else {
    list.unshift(record);
  }
  writeWebJson(WEB_KEYS.aiConversations, list);
  return record;
}

function webDeleteAiConversation(id: string): { deleted: boolean } {
  const list = webListAiConversations();
  const next = list.filter((c) => c.id !== id);
  writeWebJson(WEB_KEYS.aiConversations, next);
  return { deleted: next.length !== list.length };
}

function webListAiProjects(): AiProjectRecord[] {
  return readWebJson<AiProjectRecord[]>(WEB_KEYS.aiProjects, []);
}

function webSaveAiProject(project: AiProjectRecord): AiProjectRecord {
  const list = webListAiProjects();
  const now = new Date().toISOString();
  const record: AiProjectRecord = {
    ...project,
    created_at: project.created_at || now,
    updated_at: now,
  };
  const idx = list.findIndex((p) => p.id === record.id);
  if (idx >= 0) {
    list[idx] = record;
  } else {
    list.unshift(record);
  }
  writeWebJson(WEB_KEYS.aiProjects, list);
  return record;
}

function webDeleteAiProject(id: string): { deleted: boolean } {
  const list = webListAiProjects();
  const next = list.filter((p) => p.id !== id);
  writeWebJson(WEB_KEYS.aiProjects, next);
  return { deleted: next.length !== list.length };
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

async function httpJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let message = `Erreur HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

let cachedAudioBaseUrl: string | null = null;

export const SERVER_AUDIO_VERSIONS = [
  { id: "ls1910", short: "LSG 1910", label: "Louis Segond 1910", language: "fr" },
  { id: "kjv", short: "KJV", label: "King James Version", language: "en" },
  { id: "web", short: "WEB", label: "World English Bible", language: "en" },
  { id: "valera", short: "RV 1909", label: "Reina-Valera 1909", language: "es" },
] as const;

export function hasServerAudio(versionId: string): boolean {
  const norm = (versionId || "").trim().toLowerCase();
  return SERVER_AUDIO_VERSIONS.some((v) => v.id === norm);
}

export function getAudioVersionLabel(versionId: string): string {
  const norm = (versionId || "").trim().toLowerCase();
  return SERVER_AUDIO_VERSIONS.find((v) => v.id === norm)?.label ?? versionId.toUpperCase();
}

const DEFAULT_SELA_SERVER_URL = "https://selabible.online";

export function normalizeServerUrl(raw: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  const clean = raw.trim().replace(/\/+$/, "");
  if (/wdmanager\.store/i.test(clean)) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("sela.cloud.serverUrl", DEFAULT_SELA_SERVER_URL);
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_SELA_SERVER_URL;
  }
  return clean;
}

function getAudioServerBaseUrl(): string {
  try {
    const saved =
      typeof localStorage !== "undefined" ? localStorage.getItem("sela.cloud.serverUrl") : null;
    const normalized = normalizeServerUrl(saved);
    if (normalized) return normalized;
  } catch {
    // ignore
  }
  return DEFAULT_SELA_SERVER_URL;
}

export async function getAudioStreamUrl(
  versionId: string,
  bookNr: number,
  chapter: number,
  options?: { downloaded?: boolean; audioMode?: "online" | "offline" },
): Promise<string> {
  const vid = encodeURIComponent((versionId || "ls1910").trim().toLowerCase());
  if (isWebRuntime()) {
    return `/api/audio/stream/${vid}/${bookNr}/${chapter}`;
  }
  if (options?.downloaded === true) {
    if (isTauriRuntime()) {
      if (!cachedAudioBaseUrl) {
        cachedAudioBaseUrl = await tauriInvoke<string>("get_audio_base_url");
      }
      return `${cachedAudioBaseUrl}/api/audio/stream/${vid}/${bookNr}/${chapter}`;
    }
    return `/api/audio/stream/${vid}/${bookNr}/${chapter}`;
  }
  return `${getAudioServerBaseUrl()}/api/audio/stream/${vid}/${bookNr}/${chapter}`;
}

export function getSelaServerBaseUrl(): string {
  try {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem("sela.cloud.serverUrl") : null;
    const normalized = normalizeServerUrl(saved);
    if (normalized) return normalized;
  } catch {
    // ignore storage errors
  }
  const envUrl = (import.meta as unknown as { env?: Record<string, string> }).env
    ?.VITE_SELA_CLOUD_URL;
  if (envUrl && envUrl.trim()) return envUrl.trim().replace(/\/+$/, "");
  if (isWebRuntime()) {
    return window.location.origin.replace(/\/+$/, "");
  }
  return DEFAULT_SELA_SERVER_URL;
}

export const api = {
  getVersions(): Promise<VersionInfo[]> {
    return isTauriRuntime() ? tauriInvoke("get_versions") : httpJson("/api/versions");
  },

  getCatalog(full = false): Promise<CatalogVersion[]> {
    return isTauriRuntime()
      ? tauriInvoke("get_catalog", { full })
      : httpJson(`/api/catalog?full=${full ? 1 : 0}`);
  },

  installVersion(id: string, shortName?: string): Promise<VersionInfo> {
    if (isWebRuntime()) return Promise.reject(new Error(WEB_OFFLINE_MSG));
    return isTauriRuntime()
      ? tauriInvoke("install_version", { id, shortName: shortName ?? null })
      : httpJson("/api/versions/install", {
          method: "POST",
          body: JSON.stringify({ id, short_name: shortName }),
        });
  },

  getVersionInstallProgress(): Promise<VersionInstallProgress> {
    if (isWebRuntime()) {
      return Promise.resolve({
        active: false,
        version_id: "",
        label: "",
        stage: "idle",
        bytes_downloaded: 0,
        total_bytes: 0,
        books_done: 0,
        books_total: 0,
        percent: 0,
        error: null,
      });
    }
    return isTauriRuntime()
      ? tauriInvoke("get_version_install_progress")
      : httpJson("/api/versions/install/progress");
  },

  updateDesktopMediaState(media: {
    active: boolean;
    title: string;
    subtitle: string;
    playing: boolean;
    position_ms: number;
    duration_ms: number;
    playback_rate: number;
  }): void {
    if (isWebRuntime()) return;
    if (typeof window !== "undefined" && "SelaAndroidMedia" in window) return;
    if (isTauriRuntime()) {
      tauriInvoke("update_desktop_media_state", { media }).catch(() => {});
      return;
    }
    fetch("/api/desktop/media/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(media),
    }).catch(() => {});
  },

  deleteVersion(id: string): Promise<{ deleted: boolean }> {
    if (isWebRuntime()) return Promise.reject(new Error(WEB_OFFLINE_MSG));
    return isTauriRuntime()
      ? tauriInvoke<boolean>("delete_version", { id }).then((deleted) => ({ deleted }))
      : httpJson(`/api/versions/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  getBooks(versionId: string): Promise<BookInfo[]> {
    return isTauriRuntime()
      ? tauriInvoke("get_books", { versionId })
      : httpJson(`/api/books?version=${encodeURIComponent(versionId)}`);
  },

  getChapter(versionId: string, bookNr: number, chapter: number): Promise<ChapterResponse> {
    return isTauriRuntime()
      ? tauriInvoke("get_chapter", { versionId, bookNr, chapter })
      : httpJson(
          `/api/chapter?version=${encodeURIComponent(versionId)}&book=${bookNr}&chapter=${chapter}`,
        );
  },

  searchVerses(
    versionId: string,
    query: string,
    testament: "all" | "AT" | "NT" = "all",
    limit = 60,
  ): Promise<SearchResult[]> {
    if (isTauriRuntime()) {
      return tauriInvoke("search_verses", {
        versionId,
        query,
        testament: testament === "all" ? null : testament,
        limit,
      });
    }
    const params = new URLSearchParams({
      version: versionId,
      q: query,
      limit: String(limit),
    });
    if (testament !== "all") params.set("testament", testament);
    return httpJson(`/api/search?${params.toString()}`);
  },

  listBookmarks(): Promise<Bookmark[]> {
    if (isWebRuntime()) {
      return Promise.resolve(hasWebCloudSession() ? webListBookmarks() : []);
    }
    return isTauriRuntime() ? tauriInvoke("list_bookmarks") : httpJson("/api/bookmarks");
  },

  getCrossReferences(
    versionId: string,
    bookNr: number,
    chapter: number,
    verse: number,
    limit = 25,
  ): Promise<CrossReferenceItem[]> {
    if (isTauriRuntime()) {
      return tauriInvoke("get_cross_references", {
        versionId,
        bookNr,
        chapter,
        verse,
        limit,
      });
    }
    const params = new URLSearchParams({
      version: versionId,
      book: String(bookNr),
      chapter: String(chapter),
      verse: String(verse),
      limit: String(limit),
    });
    return httpJson(`/api/cross-references?${params.toString()}`);
  },

  getChapterCrossReferences(
    versionId: string,
    bookNr: number,
    chapter: number,
    limit = 12,
  ): Promise<CrossReferenceItem[]> {
    if (isTauriRuntime()) {
      return tauriInvoke("get_chapter_cross_references", {
        versionId,
        bookNr,
        chapter,
        limit,
      });
    }
    const params = new URLSearchParams({
      version: versionId,
      book: String(bookNr),
      chapter: String(chapter),
      limit: String(limit),
    });
    return httpJson(`/api/chapter-cross-references?${params.toString()}`);
  },

  getVersesBatch(
    versionId: string,
    refs: [number, number, number, number][],
  ): Promise<VerseLookupItem[]> {
    if (isTauriRuntime()) {
      return tauriInvoke("get_verses_batch", { versionId, refs });
    }
    return httpJson("/api/verses/batch", {
      method: "POST",
      body: JSON.stringify({ version_id: versionId, refs }),
    });
  },

  saveBookmark(input: BookmarkInput): Promise<Bookmark> {
    if (isWebRuntime()) {
      if (!hasWebCloudSession()) {
        return Promise.reject(
          new Error("Connecte-toi pour enregistrer des notes sur la version Web."),
        );
      }
      return Promise.resolve(webSaveBookmark(input));
    }
    return isTauriRuntime()
      ? tauriInvoke("save_bookmark", { input })
      : httpJson("/api/bookmarks", {
          method: "POST",
          body: JSON.stringify(input),
        });
  },

  deleteBookmark(id: number): Promise<{ deleted: boolean }> {
    if (isWebRuntime()) {
      if (!hasWebCloudSession()) {
        return Promise.reject(
          new Error("Connecte-toi pour gérer tes notes sur la version Web."),
        );
      }
      return Promise.resolve(webDeleteBookmark(id));
    }
    return isTauriRuntime()
      ? tauriInvoke<boolean>("delete_bookmark", { id }).then((deleted) => ({ deleted }))
      : httpJson(`/api/bookmarks/${id}`, { method: "DELETE" });
  },

  getPreferences(): Promise<Record<string, string>> {
    if (isWebRuntime()) return Promise.resolve(webGetPreferences());
    return isTauriRuntime() ? tauriInvoke("get_preferences") : httpJson("/api/preferences");
  },

  savePreferences(prefs: Record<string, string>): Promise<Record<string, string>> {
    if (isWebRuntime()) return Promise.resolve(webSavePreferences(prefs));
    return isTauriRuntime()
      ? tauriInvoke("save_preferences", { prefs })
      : httpJson("/api/preferences", {
          method: "POST",
          body: JSON.stringify(prefs),
        });
  },

  getAudioStats(versionId = "ls1910"): Promise<AudioStatsResponse> {
    return isTauriRuntime()
      ? tauriInvoke("get_audio_stats", { versionId })
      : httpJson(`/api/audio/stats?version=${encodeURIComponent(versionId)}`);
  },

  checkDownloadStorage(
    kind: "audio" | "version" | "info",
    versionId?: string,
    bookNrs: number[] = [],
  ): Promise<StorageCheckResult> {
    if (isWebRuntime()) {
      return Promise.resolve({
        supported: false,
        available_bytes: 0,
        total_bytes: 0,
        reserve_bytes: 500 * 1024 * 1024,
        estimated_download_bytes: 0,
        remaining_after_bytes: 0,
        missing_chapters: 0,
        total_chapters: 0,
        already_downloaded_chapters: 0,
        enough_space: true,
        shortfall_bytes: 0,
      });
    }
    return isTauriRuntime()
      ? tauriInvoke("check_download_storage", {
          kind,
          versionId: versionId ?? null,
          bookNrs,
        })
      : httpJson("/api/storage/check", {
          method: "POST",
          body: JSON.stringify({
            kind,
            version_id: versionId ?? null,
            book_nrs: bookNrs,
          }),
        });
  },

  downloadChapterAudio(
    bookNr: number,
    chapter: number,
    versionId = "ls1910",
  ): Promise<{ book_nr: number; chapter: number; downloaded: boolean; size_bytes: number }> {
    if (isWebRuntime()) return Promise.reject(new Error(WEB_OFFLINE_MSG));
    return isTauriRuntime()
      ? tauriInvoke("download_chapter_audio", { versionId, bookNr, chapter })
      : httpJson("/api/audio/download/chapter", {
          method: "POST",
          body: JSON.stringify({ version_id: versionId, book_nr: bookNr, chapter }),
        });
  },

  downloadBooksAudio(
    bookNrs: number[],
    versionId = "ls1910",
    label?: string,
  ): Promise<{ started: boolean; total: number }> {
    if (isWebRuntime()) return Promise.reject(new Error(WEB_OFFLINE_MSG));
    return isTauriRuntime()
      ? tauriInvoke("download_books_audio", { versionId, bookNrs, label: label ?? null })
      : httpJson("/api/audio/download/books", {
          method: "POST",
          body: JSON.stringify({ version_id: versionId, book_nrs: bookNrs, label: label ?? null }),
        });
  },

  cancelAudioDownload(): Promise<{ cancel_requested: boolean }> {
    if (isWebRuntime()) return Promise.resolve({ cancel_requested: false });
    return isTauriRuntime()
      ? tauriInvoke("cancel_audio_download")
      : httpJson("/api/audio/download/cancel", { method: "POST" });
  },

  getDownloadProgress(): Promise<DownloadState> {
    if (isWebRuntime()) {
      return Promise.resolve({
        active: false,
        total: 0,
        completed: 0,
        failed: 0,
        skipped: 0,
        current_label: "",
        last_error: null,
        cancel_requested: false,
      });
    }
    return isTauriRuntime()
      ? tauriInvoke("get_download_progress")
      : httpJson("/api/audio/download/progress");
  },

  deleteBookAudio(bookNr: number, versionId = "ls1910"): Promise<{ removed: number }> {
    if (isWebRuntime()) return Promise.reject(new Error(WEB_OFFLINE_MSG));
    return isTauriRuntime()
      ? tauriInvoke("delete_book_audio", { versionId, bookNr })
      : httpJson(`/api/audio/book/${bookNr}?version=${encodeURIComponent(versionId)}`, {
          method: "DELETE",
        });
  },

  async fetchRemoteChapterTimestamps(
    versionId: string,
    bookNr: number,
    chapter: number,
  ): Promise<VerseTimestamp[] | null> {
    try {
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = controller ? window.setTimeout(() => controller.abort(), 8000) : null;
      const base = getSelaServerBaseUrl();
      const url = `${base}/api/audio/timestamps/${encodeURIComponent(versionId)}/${bookNr}/${chapter}`;
      try {
        const res = await fetch(url, { signal: controller?.signal });
        if (!res.ok) return null;
        const data = await res.json();
        return Array.isArray(data) ? (data as VerseTimestamp[]) : null;
      } finally {
        if (timer !== null) window.clearTimeout(timer);
      }
    } catch {
      return null;
    }
  },

  importVerseTimestamps(
    items: Array<{
      version_id: string;
      book_nr: number;
      chapter: number;
      verse: number;
      start_ms: number;
      end_ms: number;
    }>,
  ): Promise<{ imported: number }> {
    if (isWebRuntime() || items.length === 0) return Promise.resolve({ imported: 0 });
    return isTauriRuntime()
      ? tauriInvoke("import_verse_timestamps", { items })
      : httpJson("/api/audio/timestamps/import", {
          method: "POST",
          body: JSON.stringify({ items }),
        });
  },

  aiStudy(payload: AiStudyPayload): Promise<AiStudyResult> {
    return isTauriRuntime()
      ? tauriInvoke("ai_study", { request: payload })
      : httpJson("/api/ai/study", {
          method: "POST",
          body: JSON.stringify(payload),
        });
  },

  aiTestConnection(payload: AiTestPayload): Promise<AiTestResult> {
    return isTauriRuntime()
      ? tauriInvoke("ai_test_connection", { request: payload })
      : httpJson("/api/ai/test", {
          method: "POST",
          body: JSON.stringify(payload),
        });
  },

  listAiConversations(): Promise<AiConversationRecord[]> {
    if (isWebRuntime()) return Promise.resolve(webListAiConversations());
    return isTauriRuntime()
      ? tauriInvoke("list_ai_conversations")
      : httpJson("/api/ai/conversations");
  },

  saveAiConversation(conversation: AiConversationRecord): Promise<AiConversationRecord> {
    if (isWebRuntime()) return Promise.resolve(webSaveAiConversation(conversation));
    return isTauriRuntime()
      ? tauriInvoke("save_ai_conversation", { conversation })
      : httpJson("/api/ai/conversations", {
          method: "POST",
          body: JSON.stringify(conversation),
        });
  },

  deleteAiConversation(id: string): Promise<{ deleted: boolean }> {
    if (isWebRuntime()) return Promise.resolve(webDeleteAiConversation(id));
    return isTauriRuntime()
      ? tauriInvoke<boolean>("delete_ai_conversation", { id }).then((deleted) => ({ deleted }))
      : httpJson(`/api/ai/conversations/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
  },

  listAiProjects(): Promise<AiProjectRecord[]> {
    if (isWebRuntime()) return Promise.resolve(webListAiProjects());
    return isTauriRuntime()
      ? tauriInvoke("list_ai_projects")
      : httpJson("/api/ai/projects");
  },

  saveAiProject(project: AiProjectRecord): Promise<AiProjectRecord> {
    if (isWebRuntime()) return Promise.resolve(webSaveAiProject(project));
    return isTauriRuntime()
      ? tauriInvoke("save_ai_project", { project })
      : httpJson("/api/ai/projects", {
          method: "POST",
          body: JSON.stringify(project),
        });
  },

  deleteAiProject(id: string): Promise<{ deleted: boolean }> {
    if (isWebRuntime()) return Promise.resolve(webDeleteAiProject(id));
    return isTauriRuntime()
      ? tauriInvoke<boolean>("delete_ai_project", { id }).then((deleted) => ({ deleted }))
      : httpJson(`/api/ai/projects/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
  },
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} Go`;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
