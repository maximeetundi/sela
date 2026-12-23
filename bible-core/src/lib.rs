pub mod audio;
pub mod db;
pub mod importer;
pub mod server;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionInfo {
    pub id: String,
    pub name: String,
    pub short_name: String,
    pub description: String,
    pub language: String,
    pub direction: String,
    pub sort_order: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogVersion {
    pub id: String,
    pub name: String,
    pub short_name: String,
    pub language_code: String,
    pub language_name: String,
    pub direction: String,
    pub url: String,
    pub installed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BookInfo {
    pub version_id: String,
    pub book_nr: u32,
    pub name: String,
    pub testament: String,
    pub chapter_count: u32,
    pub audio_total: u32,
    pub audio_downloaded: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerseItem {
    pub chapter: u32,
    pub verse: u32,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChapterRef {
    pub book_nr: u32,
    pub book_name: String,
    pub chapter: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioInfo {
    pub book_nr: u32,
    pub chapter: u32,
    pub filename: String,
    pub remote_url: String,
    pub downloaded: bool,
    pub size_bytes: u64,
    pub stream_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerseTimestamp {
    pub verse: u32,
    pub start_ms: u32,
    pub end_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerseTimestampInput {
    pub book_nr: u32,
    pub chapter: u32,
    pub verse: u32,
    pub start_ms: u32,
    #[serde(default)]
    pub end_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChapterResponse {
    pub version_id: String,
    pub version_name: String,
    pub version_short_name: String,
    pub direction: String,
    pub book_nr: u32,
    pub book_name: String,
    pub testament: String,
    pub chapter: u32,
    pub total_chapters: u32,
    pub verses: Vec<VerseItem>,
    pub verses_with_refs: Vec<u32>,
    #[serde(default)]
    pub verse_timestamps: Vec<VerseTimestamp>,
    pub prev: Option<ChapterRef>,
    pub next: Option<ChapterRef>,
    pub audio: Option<AudioInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrossReferenceItem {
    pub from_book: u32,
    pub from_chapter: u32,
    pub from_verse: u32,
    pub to_book: u32,
    pub to_book_name: String,
    pub to_chapter: u32,
    pub to_verse_start: u32,
    pub to_verse_end: u32,
    pub votes: i32,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerseLookupItem {
    pub book_nr: u32,
    pub book_name: String,
    pub chapter: u32,
    pub verse_start: u32,
    pub verse_end: u32,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResult {
    pub version_id: String,
    pub book_nr: u32,
    pub book_name: String,
    pub testament: String,
    pub chapter: u32,
    pub verse: u32,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Bookmark {
    pub id: i64,
    pub version_id: String,
    pub book_nr: u32,
    pub book_name: String,
    pub chapter: u32,
    pub verse: u32,
    pub verse_text: String,
    pub note: String,
    pub color: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BookmarkInput {
    pub version_id: String,
    pub book_nr: u32,
    pub chapter: u32,
    pub verse: u32,
    pub note: Option<String>,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BookAudioStats {
    pub book_nr: u32,
    pub book_name: String,
    pub testament: String,
    pub total_chapters: u32,
    pub downloaded_chapters: u32,
    pub bytes_local: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioStatsResponse {
    pub total_tracks: u32,
    pub downloaded_tracks: u32,
    pub total_bytes_local: u64,
    pub source_label: String,
    pub audio_dir: String,
    pub books: Vec<BookAudioStats>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct DownloadState {
    pub active: bool,
    pub total: u32,
    pub completed: u32,
    pub failed: u32,
    pub skipped: u32,
    pub current_label: String,
    pub last_error: Option<String>,
    pub cancel_requested: bool,
}

pub type SharedDownloadState = Arc<Mutex<DownloadState>>;
pub type PreferencesMap = HashMap<String, String>;

/// Résout le dossier de données local :
/// 1. Variable d'environnement `BIBLE_DATA_DIR` si définie
/// 2. `./data` ou `../data` si `bible.sqlite` y existe déjà (pratique en dev et mode portable)
/// 3. Dossier standard OS (`ProjectDirs`)
pub fn resolve_data_dir() -> PathBuf {
    if let Ok(env_dir) = std::env::var("BIBLE_DATA_DIR") {
        let p = PathBuf::from(env_dir);
        if !p.as_os_str().is_empty() {
            return p;
        }
    }

    let candidates = [
        PathBuf::from("data"),
        PathBuf::from("../data"),
    ];
    for c in candidates {
        if c.join("bible.sqlite").exists() {
            return c;
        }
    }

    if let Some(proj) = directories::ProjectDirs::from("com", "biblelocale", "BibleLocale") {
        return proj.data_local_dir().to_path_buf();
    }

    PathBuf::from("data")
}

pub fn resolve_db_path(data_dir: &std::path::Path) -> PathBuf {
    data_dir.join("bible.sqlite")
}

pub fn resolve_audio_dir(data_dir: &std::path::Path) -> PathBuf {
    data_dir.join("audio")
}
