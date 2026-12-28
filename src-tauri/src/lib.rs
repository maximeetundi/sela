use bible_core::ai::{run_ai_study, test_ai_connection};
use bible_core::audio::{download_chapter, new_download_state, start_batch_download};
use bible_core::db::Database;
use bible_core::importer::{
    builtin_catalog, fetch_full_getbible_catalog, import_local_mp3_folder,
    install_catalog_version_with_progress, new_version_install_state,
};
use bible_core::server::spawn_audio_server;
#[cfg(not(mobile))]
use bible_core::resolve_data_dir;
use bible_core::{
    AiConversationRecord, AiProjectRecord, AiStudyRequest, AiStudyResponse,
    AiTestRequest, AiTestResponse, AudioStatsResponse, BookInfo, Bookmark, BookmarkInput,
    CatalogVersion, ChapterResponse, CrossReferenceItem, DownloadState, PreferencesMap,
    SearchResult, SharedDownloadState, SharedVersionInstallState, StorageCheckResult,
    VerseLookupItem, VerseTimestampInput, VersionInfo, VersionInstallProgress,
};
use serde::Serialize;
use std::path::PathBuf;
use tauri::{Manager, State};

#[cfg(has_starter_db)]
static STARTER_DB_GZ: &[u8] = include_bytes!("../assets/starter_bible.sqlite.gz");

struct DesktopState {
    db: Database,
    downloads: SharedDownloadState,
    version_install: SharedVersionInstallState,
    audio_port: u16,
}

#[derive(Serialize)]
struct DownloadChapterResult {
    book_nr: u32,
    chapter: u32,
    downloaded: bool,
    size_bytes: u64,
}

#[derive(Serialize)]
struct DownloadBatchResult {
    started: bool,
    total: u32,
}

#[derive(Serialize)]
struct CancelResult {
    cancel_requested: bool,
}

#[derive(Serialize)]
struct RemovedResult {
    removed: usize,
}

#[derive(Serialize)]
struct ImportedResult {
    imported: usize,
}

#[tauri::command]
fn get_audio_base_url(state: State<'_, DesktopState>) -> String {
    format!("http://127.0.0.1:{}", state.audio_port)
}

#[tauri::command]
fn get_versions(state: State<'_, DesktopState>) -> Result<Vec<VersionInfo>, String> {
    state.db.get_versions().map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_catalog(
    state: State<'_, DesktopState>,
    full: Option<bool>,
) -> Result<Vec<CatalogVersion>, String> {
    if full.unwrap_or(false) {
        fetch_full_getbible_catalog(&state.db)
            .await
            .map_err(|e| e.to_string())
    } else {
        builtin_catalog(&state.db).map_err(|e| e.to_string())
    }
}

#[tauri::command]
async fn install_version(
    state: State<'_, DesktopState>,
    id: String,
    short_name: Option<String>,
) -> Result<VersionInfo, String> {
    if let Ok(check) =
        bible_core::audio::check_storage_for_download(&state.db, "version", Some(&id), &[])
    {
        if !check.enough_space {
            return Err(format!(
                "Espace insuffisant sur ton appareil ({} libres, {} de réserve de sécurité requis).",
                bible_core::audio::format_bytes_human(check.available_bytes),
                bible_core::audio::format_bytes_human(check.reserve_bytes),
            ));
        }
    }
    install_catalog_version_with_progress(
        &state.db,
        &id,
        short_name.as_deref(),
        Some(state.version_install.clone()),
    )
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_version_install_progress(
    state: State<'_, DesktopState>,
) -> Result<VersionInstallProgress, String> {
    let guard = state.version_install.lock().map_err(|e| e.to_string())?;
    Ok(guard.clone())
}

#[tauri::command]
fn check_download_storage(
    state: State<'_, DesktopState>,
    kind: String,
    version_id: Option<String>,
    book_nrs: Option<Vec<u32>>,
) -> Result<StorageCheckResult, String> {
    bible_core::audio::check_storage_for_download(
        &state.db,
        kind.trim(),
        version_id.as_deref(),
        &book_nrs.unwrap_or_default(),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_version(state: State<'_, DesktopState>, id: String) -> Result<bool, String> {
    state.db.delete_version(&id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_books(state: State<'_, DesktopState>, version_id: String) -> Result<Vec<BookInfo>, String> {
    state.db.get_books(&version_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_chapter(
    state: State<'_, DesktopState>,
    version_id: String,
    book_nr: u32,
    chapter: u32,
) -> Result<ChapterResponse, String> {
    state
        .db
        .get_chapter(&version_id, book_nr, chapter)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn search_verses(
    state: State<'_, DesktopState>,
    version_id: String,
    query: String,
    testament: Option<String>,
    limit: Option<u32>,
) -> Result<Vec<SearchResult>, String> {
    state
        .db
        .search_verses(&version_id, &query, testament.as_deref(), limit.unwrap_or(60))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_cross_references(
    state: State<'_, DesktopState>,
    version_id: String,
    book_nr: u32,
    chapter: u32,
    verse: u32,
    limit: Option<u32>,
) -> Result<Vec<CrossReferenceItem>, String> {
    state
        .db
        .get_cross_references(&version_id, book_nr, chapter, verse, limit.unwrap_or(25))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_chapter_cross_references(
    state: State<'_, DesktopState>,
    version_id: String,
    book_nr: u32,
    chapter: u32,
    limit: Option<u32>,
) -> Result<Vec<CrossReferenceItem>, String> {
    state
        .db
        .get_chapter_cross_references(&version_id, book_nr, chapter, limit.unwrap_or(12))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_verses_batch(
    state: State<'_, DesktopState>,
    version_id: String,
    refs: Vec<[u32; 4]>,
) -> Result<Vec<VerseLookupItem>, String> {
    let tuples: Vec<(u32, u32, u32, u32)> = refs.into_iter().map(|r| (r[0], r[1], r[2], r[3])).collect();
    state
        .db
        .get_verses_batch(&version_id, &tuples)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_bookmarks(state: State<'_, DesktopState>) -> Result<Vec<Bookmark>, String> {
    state.db.list_bookmarks().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_bookmark(
    state: State<'_, DesktopState>,
    input: BookmarkInput,
) -> Result<Bookmark, String> {
    state.db.save_bookmark(&input).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_bookmark(state: State<'_, DesktopState>, id: i64) -> Result<bool, String> {
    state.db.delete_bookmark(id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_preferences(state: State<'_, DesktopState>) -> Result<PreferencesMap, String> {
    state.db.get_preferences().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_preferences(
    state: State<'_, DesktopState>,
    prefs: PreferencesMap,
) -> Result<PreferencesMap, String> {
    state.db.set_preferences(&prefs).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_audio_stats(
    state: State<'_, DesktopState>,
    version_id: Option<String>,
) -> Result<AudioStatsResponse, String> {
    let vid = version_id.unwrap_or_else(|| "ls1910".to_string());
    bible_core::audio::get_audio_stats_for_version(&state.db, &vid).map_err(|e| e.to_string())
}

#[tauri::command]
async fn download_chapter_audio(
    state: State<'_, DesktopState>,
    version_id: Option<String>,
    book_nr: u32,
    chapter: u32,
) -> Result<DownloadChapterResult, String> {
    let vid = version_id.unwrap_or_else(|| "ls1910".to_string());
    let (_, size_bytes) = bible_core::audio::download_chapter_for_version(&state.db, &vid, book_nr, chapter)
        .await
        .map_err(|e| e.to_string())?;
    Ok(DownloadChapterResult {
        book_nr,
        chapter,
        downloaded: true,
        size_bytes,
    })
}

#[tauri::command]
fn download_books_audio(
    state: State<'_, DesktopState>,
    version_id: Option<String>,
    book_nrs: Vec<u32>,
    label: Option<String>,
) -> Result<DownloadBatchResult, String> {
    let vid = version_id.unwrap_or_else(|| "ls1910".to_string());
    let total = bible_core::audio::start_batch_download_for_version_with_label(
        state.db.clone(),
        state.downloads.clone(),
        vid,
        book_nrs,
        label,
    )
    .map_err(|e| e.to_string())?;
    Ok(DownloadBatchResult {
        started: true,
        total,
    })
}

#[tauri::command]
fn cancel_audio_download(state: State<'_, DesktopState>) -> Result<CancelResult, String> {
    let mut guard = state.downloads.lock().map_err(|e| e.to_string())?;
    guard.cancel_requested = true;
    Ok(CancelResult {
        cancel_requested: true,
    })
}

#[tauri::command]
fn get_download_progress(state: State<'_, DesktopState>) -> Result<DownloadState, String> {
    let guard = state.downloads.lock().map_err(|e| e.to_string())?;
    Ok(guard.clone())
}

#[tauri::command]
fn delete_book_audio(
    state: State<'_, DesktopState>,
    version_id: Option<String>,
    book_nr: u32,
) -> Result<RemovedResult, String> {
    let vid = version_id.unwrap_or_else(|| "ls1910".to_string());
    let removed = bible_core::audio::delete_book_audio_for_version(&state.db, &vid, book_nr)
        .map_err(|e| e.to_string())?;
    Ok(RemovedResult { removed })
}

#[tauri::command]
fn import_audio_folder(
    state: State<'_, DesktopState>,
    folder_path: String,
) -> Result<ImportedResult, String> {
    let imported = import_local_mp3_folder(&state.db, &PathBuf::from(folder_path))
        .map_err(|e| e.to_string())?;
    Ok(ImportedResult { imported })
}

#[tauri::command]
fn import_verse_timestamps(
    state: State<'_, DesktopState>,
    items: Vec<VerseTimestampInput>,
) -> Result<ImportedResult, String> {
    let imported = state
        .db
        .save_verse_timestamps(&items)
        .map_err(|e| e.to_string())?;
    Ok(ImportedResult { imported })
}

#[tauri::command]
async fn ai_study(request: AiStudyRequest) -> Result<AiStudyResponse, String> {
    run_ai_study(&request).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn ai_test_connection(request: AiTestRequest) -> Result<AiTestResponse, String> {
    Ok(test_ai_connection(&request).await)
}

#[tauri::command]
fn list_ai_conversations(
    state: State<'_, DesktopState>,
) -> Result<Vec<AiConversationRecord>, String> {
    state
        .db
        .list_ai_conversations(100)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_ai_conversation(
    state: State<'_, DesktopState>,
    conversation: AiConversationRecord,
) -> Result<AiConversationRecord, String> {
    state
        .db
        .save_ai_conversation(&conversation)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_ai_conversation(state: State<'_, DesktopState>, id: String) -> Result<bool, String> {
    state
        .db
        .delete_ai_conversation(&id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_ai_projects(state: State<'_, DesktopState>) -> Result<Vec<AiProjectRecord>, String> {
    state.db.list_ai_projects().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_ai_project(
    state: State<'_, DesktopState>,
    project: AiProjectRecord,
) -> Result<AiProjectRecord, String> {
    state.db.save_ai_project(&project).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_ai_project(state: State<'_, DesktopState>, id: String) -> Result<bool, String> {
    state.db.delete_ai_project(&id).map_err(|e| e.to_string())
}

#[cfg(has_starter_db)]
fn ensure_bundled_db_copied(_app: &tauri::App, target_dir: &std::path::Path) {
    let target_db = target_dir.join("bible.sqlite");
    if target_db.exists() {
        return;
    }
    if let Err(err) = std::fs::create_dir_all(target_dir) {
        eprintln!("Impossible de créer {:?}: {}", target_dir, err);
        return;
    }
    let tmp_db = target_dir.join("bible.sqlite.tmp");
    let mut decoder = flate2::read::GzDecoder::new(STARTER_DB_GZ);
    match std::fs::File::create(&tmp_db) {
        Ok(mut out) => {
            if let Err(err) = std::io::copy(&mut decoder, &mut out) {
                eprintln!("Échec décompression base embarquée: {}", err);
                let _ = std::fs::remove_file(&tmp_db);
                return;
            }
            drop(out);
            if let Err(err) = std::fs::rename(&tmp_db, &target_db) {
                eprintln!("Échec renommage base embarquée: {}", err);
                let _ = std::fs::remove_file(&tmp_db);
            }
        }
        Err(err) => {
            eprintln!("Impossible de créer {:?}: {}", tmp_db, err);
        }
    }
}

#[cfg(not(has_starter_db))]
fn ensure_bundled_db_copied(_app: &tauri::App, _target_dir: &std::path::Path) {}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            #[cfg(mobile)]
            let data_dir = app
                .path()
                .app_local_data_dir()
                .expect("Impossible de résoudre app_local_data_dir sur mobile");
            #[cfg(not(mobile))]
            let data_dir = resolve_data_dir();

            ensure_bundled_db_copied(app, &data_dir);
            let db = Database::open(&data_dir).expect("Impossible d'ouvrir la base SQLite");
            let audio_port = tauri::async_runtime::block_on(spawn_audio_server(db.clone()))
                .expect("Impossible de démarrer le serveur audio local");

            app.manage(DesktopState {
                db,
                downloads: new_download_state(),
                version_install: new_version_install_state(),
                audio_port,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_audio_base_url,
            get_versions,
            get_catalog,
            install_version,
            get_version_install_progress,
            delete_version,
            get_books,
            get_chapter,
            search_verses,
            get_cross_references,
            get_chapter_cross_references,
            get_verses_batch,
            list_bookmarks,
            save_bookmark,
            delete_bookmark,
            get_preferences,
            save_preferences,
            get_audio_stats,
            check_download_storage,
            download_chapter_audio,
            download_books_audio,
            cancel_audio_download,
            get_download_progress,
            delete_book_audio,
            import_audio_folder,
            import_verse_timestamps,
            ai_study,
            ai_test_connection,
            list_ai_conversations,
            save_ai_conversation,
            delete_ai_conversation,
            list_ai_projects,
            save_ai_project,
            delete_ai_project,
        ])
        .run(tauri::generate_context!())
        .expect("Erreur au lancement de Bible Locale");
}
