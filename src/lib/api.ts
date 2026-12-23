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
  VerseLookupItem,
  VersionInfo,
} from "./types";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export const isTauriRuntime = (): boolean =>
  typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);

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

export async function getAudioStreamUrl(bookNr: number, chapter: number): Promise<string> {
  if (isTauriRuntime()) {
    if (!cachedAudioBaseUrl) {
      cachedAudioBaseUrl = await tauriInvoke<string>("get_audio_base_url");
    }
    return `${cachedAudioBaseUrl}/api/audio/stream/${bookNr}/${chapter}`;
  }
  return `/api/audio/stream/${bookNr}/${chapter}`;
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
    return isTauriRuntime()
      ? tauriInvoke("install_version", { id, shortName: shortName ?? null })
      : httpJson("/api/versions/install", {
          method: "POST",
          body: JSON.stringify({ id, short_name: shortName }),
        });
  },

  deleteVersion(id: string): Promise<{ deleted: boolean }> {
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
    return isTauriRuntime()
      ? tauriInvoke("save_bookmark", { input })
      : httpJson("/api/bookmarks", {
          method: "POST",
          body: JSON.stringify(input),
        });
  },

  deleteBookmark(id: number): Promise<{ deleted: boolean }> {
    return isTauriRuntime()
      ? tauriInvoke<boolean>("delete_bookmark", { id }).then((deleted) => ({ deleted }))
      : httpJson(`/api/bookmarks/${id}`, { method: "DELETE" });
  },

  getPreferences(): Promise<Record<string, string>> {
    return isTauriRuntime() ? tauriInvoke("get_preferences") : httpJson("/api/preferences");
  },

  savePreferences(prefs: Record<string, string>): Promise<Record<string, string>> {
    return isTauriRuntime()
      ? tauriInvoke("save_preferences", { prefs })
      : httpJson("/api/preferences", {
          method: "POST",
          body: JSON.stringify(prefs),
        });
  },

  getAudioStats(): Promise<AudioStatsResponse> {
    return isTauriRuntime() ? tauriInvoke("get_audio_stats") : httpJson("/api/audio/stats");
  },

  downloadChapterAudio(
    bookNr: number,
    chapter: number,
  ): Promise<{ book_nr: number; chapter: number; downloaded: boolean; size_bytes: number }> {
    return isTauriRuntime()
      ? tauriInvoke("download_chapter_audio", { bookNr, chapter })
      : httpJson("/api/audio/download/chapter", {
          method: "POST",
          body: JSON.stringify({ book_nr: bookNr, chapter }),
        });
  },

  downloadBooksAudio(bookNrs: number[]): Promise<{ started: boolean; total: number }> {
    return isTauriRuntime()
      ? tauriInvoke("download_books_audio", { bookNrs })
      : httpJson("/api/audio/download/books", {
          method: "POST",
          body: JSON.stringify({ book_nrs: bookNrs }),
        });
  },

  cancelAudioDownload(): Promise<{ cancel_requested: boolean }> {
    return isTauriRuntime()
      ? tauriInvoke("cancel_audio_download")
      : httpJson("/api/audio/download/cancel", { method: "POST" });
  },

  getDownloadProgress(): Promise<DownloadState> {
    return isTauriRuntime()
      ? tauriInvoke("get_download_progress")
      : httpJson("/api/audio/download/progress");
  },

  deleteBookAudio(bookNr: number): Promise<{ removed: number }> {
    return isTauriRuntime()
      ? tauriInvoke("delete_book_audio", { bookNr })
      : httpJson(`/api/audio/book/${bookNr}`, { method: "DELETE" });
  },

  importAudioFolder(folderPath: string): Promise<{ imported: number }> {
    return isTauriRuntime()
      ? tauriInvoke("import_audio_folder", { folderPath })
      : httpJson("/api/audio/import-folder", {
          method: "POST",
          body: JSON.stringify({ folder_path: folderPath }),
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
    return isTauriRuntime()
      ? tauriInvoke("list_ai_conversations")
      : httpJson("/api/ai/conversations");
  },

  saveAiConversation(conversation: AiConversationRecord): Promise<AiConversationRecord> {
    return isTauriRuntime()
      ? tauriInvoke("save_ai_conversation", { conversation })
      : httpJson("/api/ai/conversations", {
          method: "POST",
          body: JSON.stringify(conversation),
        });
  },

  deleteAiConversation(id: string): Promise<{ deleted: boolean }> {
    return isTauriRuntime()
      ? tauriInvoke<boolean>("delete_ai_conversation", { id }).then((deleted) => ({ deleted }))
      : httpJson(`/api/ai/conversations/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
  },

  listAiProjects(): Promise<AiProjectRecord[]> {
    return isTauriRuntime()
      ? tauriInvoke("list_ai_projects")
      : httpJson("/api/ai/projects");
  },

  saveAiProject(project: AiProjectRecord): Promise<AiProjectRecord> {
    return isTauriRuntime()
      ? tauriInvoke("save_ai_project", { project })
      : httpJson("/api/ai/projects", {
          method: "POST",
          body: JSON.stringify(project),
        });
  },

  deleteAiProject(id: string): Promise<{ deleted: boolean }> {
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
