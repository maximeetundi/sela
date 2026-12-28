export interface VersionInfo {
  id: string;
  name: string;
  short_name: string;
  description: string;
  language: string;
  direction: "LTR" | "RTL" | string;
  sort_order: number;
}

export interface CatalogVersion {
  id: string;
  name: string;
  short_name: string;
  language_code: string;
  language_name: string;
  direction: "LTR" | "RTL" | string;
  url: string;
  installed: boolean;
}

export interface BookInfo {
  version_id: string;
  book_nr: number;
  name: string;
  testament: "AT" | "NT" | string;
  chapter_count: number;
  audio_total: number;
  audio_downloaded: number;
}

export interface VerseItem {
  chapter: number;
  verse: number;
  text: string;
}

export interface ChapterRef {
  book_nr: number;
  book_name: string;
  chapter: number;
}

export interface AudioInfo {
  book_nr: number;
  chapter: number;
  filename: string;
  remote_url: string;
  downloaded: boolean;
  size_bytes: number;
  stream_path: string;
}

export type HighlightColor = "" | "yellow" | "blue" | "green" | "pink" | "purple";

export interface VerseTimestamp {
  verse: number;
  start_ms: number;
  end_ms: number;
}

export interface ChapterResponse {
  version_id: string;
  version_name: string;
  version_short_name: string;
  direction: "LTR" | "RTL" | string;
  book_nr: number;
  book_name: string;
  testament: string;
  chapter: number;
  total_chapters: number;
  verses: VerseItem[];
  verses_with_refs: number[];
  verse_timestamps?: VerseTimestamp[];
  prev: ChapterRef | null;
  next: ChapterRef | null;
  audio: AudioInfo | null;
}

export interface CrossReferenceItem {
  from_book: number;
  from_chapter: number;
  from_verse: number;
  to_book: number;
  to_book_name: string;
  to_chapter: number;
  to_verse_start: number;
  to_verse_end: number;
  votes: number;
  text: string;
}

export interface VerseLookupItem {
  book_nr: number;
  book_name: string;
  chapter: number;
  verse_start: number;
  verse_end: number;
  text: string;
}

export interface SearchResult {
  version_id: string;
  book_nr: number;
  book_name: string;
  testament: string;
  chapter: number;
  verse: number;
  text: string;
}

export interface Bookmark {
  id: number;
  version_id: string;
  book_nr: number;
  book_name: string;
  chapter: number;
  verse: number;
  verse_text: string;
  note: string;
  color: HighlightColor | string;
  created_at: string;
}

export interface BookmarkInput {
  version_id: string;
  book_nr: number;
  chapter: number;
  verse: number;
  note?: string;
  color?: HighlightColor | string;
}

export interface BookAudioStats {
  book_nr: number;
  book_name: string;
  testament: string;
  total_chapters: number;
  downloaded_chapters: number;
  bytes_local: number;
}

export interface AudioStatsResponse {
  total_tracks: number;
  downloaded_tracks: number;
  total_bytes_local: number;
  source_label: string;
  audio_dir: string;
  books: BookAudioStats[];
}

export interface StorageCheckResult {
  supported: boolean;
  available_bytes: number;
  total_bytes: number;
  reserve_bytes: number;
  estimated_download_bytes: number;
  remaining_after_bytes: number;
  missing_chapters: number;
  total_chapters: number;
  already_downloaded_chapters: number;
  enough_space: boolean;
  shortfall_bytes: number;
}

export interface PendingAudioDownloadJob {
  versionId: string;
  bookNrs: number[];
  label: string;
  total: number;
  completed: number;
  pausedLowStorage?: boolean;
}

export interface DownloadState {
  active: boolean;
  total: number;
  completed: number;
  failed: number;
  skipped: number;
  current_label: string;
  last_error: string | null;
  cancel_requested: boolean;
  version_id?: string;
  label?: string;
  book_nrs?: number[];
  bytes_downloaded?: number;
  paused_low_storage?: boolean;
}

export interface VersionInstallProgress {
  active: boolean;
  version_id: string;
  label: string;
  stage: "idle" | "downloading" | "parsing" | "indexing" | "done" | "error" | string;
  bytes_downloaded: number;
  total_bytes: number;
  books_done: number;
  books_total: number;
  percent: number;
  error: string | null;
}

export type ThemeMode = "light" | "dark" | "sepia";
export type ReaderFont = "serif" | "sans";
export type ReaderLayout = "paragraph" | "verses";
export type AutoScrollMode = "sync_audio" | "manual";
export type AudioMode = "online" | "offline";

export interface RecentChapter {
  versionId: string;
  versionShort: string;
  bookNr: number;
  bookName: string;
  chapter: number;
}

export interface ReadingGoal {
  id: string;
  title: string;
  versionId?: string;
  bookNrs: number[];
  currentBookNr: number;
  currentChapter: number;
  completedChapters: string[]; // format "bookNr:chapter"
  createdAt: string;
  updatedAt: string;
}

export interface ReaderSettings {
  theme: ThemeMode;
  fontSize: number;
  lineHeight: number;
  font: ReaderFont;
  layout: ReaderLayout;
  showVerseNumbers: boolean;
  autoAdvanceAudio: boolean;
  audioMode: AudioMode;
  playbackRate: number;
  autoScrollMode: AutoScrollMode;
  autoScrollSpeed: number;
  autoScrollStopOnManual: boolean;
  autoScrollNextChapter: boolean;
}

export const DEFAULT_SETTINGS: ReaderSettings = {
  theme: "dark",
  fontSize: 20,
  lineHeight: 1.8,
  font: "serif",
  layout: "paragraph",
  showVerseNumbers: true,
  autoAdvanceAudio: true,
  audioMode: "online",
  playbackRate: 1,
  autoScrollMode: "sync_audio",
  autoScrollSpeed: 32,
  autoScrollStopOnManual: false,
  autoScrollNextChapter: true,
};
