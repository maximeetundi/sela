use crate::ai::{run_ai_study, test_ai_connection};
use crate::audio::{
    check_storage_for_download, delete_book_audio_for_version, download_chapter_for_version,
    get_audio_stats_for_version, is_valid_audio_version_id, list_available_audio_versions,
    local_audio_path_for_version, new_download_state, start_batch_download_for_version_with_label,
};
use crate::db::Database;
use crate::importer::{
    builtin_catalog, fetch_full_getbible_catalog, import_local_mp3_folder,
    install_catalog_version_with_progress, new_version_install_state,
};
use crate::{
    AiConversationRecord, AiProjectRecord, AiStudyRequest, AiTestRequest, BookmarkInput,
    DesktopMediaCallback, DesktopMediaState, DesktopShowWindowCallback, PreferencesMap,
    SharedDownloadState, SharedVersionInstallState, VerseTimestampInput,
};
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use std::io::{Read, Seek, SeekFrom};
use std::net::SocketAddr;
use std::path::PathBuf;
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::ServeDir;

#[derive(Clone)]
pub struct AppState {
    pub db: Database,
    pub downloads: SharedDownloadState,
    pub version_install: SharedVersionInstallState,
    pub on_desktop_media: Option<DesktopMediaCallback>,
    pub on_desktop_show: Option<DesktopShowWindowCallback>,
}

#[derive(Debug, Deserialize)]
struct BooksQuery {
    version: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ChapterQuery {
    version: Option<String>,
    book: u32,
    chapter: u32,
}

#[derive(Debug, Deserialize)]
struct SearchQuery {
    version: Option<String>,
    q: String,
    testament: Option<String>,
    limit: Option<u32>,
}

#[derive(Debug, Deserialize)]
struct DownloadChapterBody {
    #[serde(default)]
    version_id: Option<String>,
    book_nr: u32,
    chapter: u32,
}

#[derive(Debug, Deserialize)]
struct DownloadBooksBody {
    #[serde(default)]
    version_id: Option<String>,
    #[serde(default)]
    book_nrs: Vec<u32>,
    #[serde(default)]
    label: Option<String>,
}

#[derive(Debug, Deserialize)]
struct StorageCheckBody {
    #[serde(default = "default_storage_kind")]
    kind: String,
    #[serde(default)]
    version_id: Option<String>,
    #[serde(default)]
    book_nrs: Vec<u32>,
}

fn default_storage_kind() -> String {
    "info".to_string()
}

#[derive(Debug, Deserialize)]
struct AudioVersionQuery {
    version: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ImportFolderBody {
    folder_path: String,
}

#[derive(Debug, Deserialize)]
struct ImportTimestampsBody {
    items: Vec<VerseTimestampInput>,
}

#[derive(Debug, Deserialize)]
struct CatalogQuery {
    full: Option<String>,
}

#[derive(Debug, Deserialize)]
struct InstallVersionBody {
    id: String,
    short_name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CrossRefsQuery {
    version: Option<String>,
    book: u32,
    chapter: u32,
    verse: u32,
    limit: Option<u32>,
}

#[derive(Debug, Deserialize)]
struct ChapterCrossRefsQuery {
    version: Option<String>,
    book: u32,
    chapter: u32,
    limit: Option<u32>,
}

#[derive(Debug, Deserialize)]
struct VersesBatchBody {
    version_id: Option<String>,
    refs: Vec<[u32; 4]>,
}

fn api_error(status: StatusCode, msg: impl std::fmt::Display) -> Response {
    (status, Json(json!({ "error": msg.to_string() }))).into_response()
}

async fn handle_versions(State(state): State<AppState>) -> Response {
    match state.db.get_versions() {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_catalog(State(state): State<AppState>, Query(q): Query<CatalogQuery>) -> Response {
    let want_full = matches!(q.full.as_deref(), Some("1") | Some("true"));
    let res = if want_full {
        fetch_full_getbible_catalog(&state.db).await
    } else {
        builtin_catalog(&state.db)
    };
    match res {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_error(StatusCode::BAD_GATEWAY, e),
    }
}

async fn handle_install_version(
    State(state): State<AppState>,
    Json(body): Json<InstallVersionBody>,
) -> Response {
    if let Ok(check) = check_storage_for_download(&state.db, "version", Some(&body.id), &[]) {
        if !check.enough_space {
            return api_error(
                StatusCode::INSUFFICIENT_STORAGE,
                format!(
                    "Espace insuffisant sur ton appareil ({} libres, {} de réserve de sécurité requis).",
                    crate::audio::format_bytes_human(check.available_bytes),
                    crate::audio::format_bytes_human(check.reserve_bytes),
                ),
            );
        }
    }
    match install_catalog_version_with_progress(
        &state.db,
        &body.id,
        body.short_name.as_deref(),
        Some(state.version_install.clone()),
    )
    .await
    {
        Ok(v) => (StatusCode::CREATED, Json(v)).into_response(),
        Err(e) => api_error(StatusCode::BAD_GATEWAY, e),
    }
}

async fn handle_version_install_progress(State(state): State<AppState>) -> Response {
    let snap = state
        .version_install
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    Json(snap).into_response()
}

async fn handle_storage_check(
    State(state): State<AppState>,
    Json(body): Json<StorageCheckBody>,
) -> Response {
    match check_storage_for_download(
        &state.db,
        body.kind.trim(),
        body.version_id.as_deref(),
        &body.book_nrs,
    ) {
        Ok(res) => Json(res).into_response(),
        Err(e) => api_error(StatusCode::BAD_REQUEST, e),
    }
}

async fn handle_delete_version(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    match state.db.delete_version(&id) {
        Ok(deleted) => Json(json!({ "deleted": deleted })).into_response(),
        Err(e) => api_error(StatusCode::BAD_REQUEST, e),
    }
}

async fn handle_books(State(state): State<AppState>, Query(q): Query<BooksQuery>) -> Response {
    let version = q.version.unwrap_or_else(|| "ls1910".to_string());
    match state.db.get_books(&version) {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_chapter(State(state): State<AppState>, Query(q): Query<ChapterQuery>) -> Response {
    let version = q.version.unwrap_or_else(|| "ls1910".to_string());
    match state.db.get_chapter(&version, q.book, q.chapter) {
        Ok(ch) => Json(ch).into_response(),
        Err(e) => api_error(StatusCode::NOT_FOUND, e),
    }
}

async fn handle_search(State(state): State<AppState>, Query(q): Query<SearchQuery>) -> Response {
    let version = q.version.unwrap_or_else(|| "ls1910".to_string());
    let limit = q.limit.unwrap_or(60);
    match state
        .db
        .search_verses(&version, &q.q, q.testament.as_deref(), limit)
    {
        Ok(res) => Json(res).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_cross_references(
    State(state): State<AppState>,
    Query(q): Query<CrossRefsQuery>,
) -> Response {
    let version = q.version.unwrap_or_else(|| "ls1910".to_string());
    let limit = q.limit.unwrap_or(25);
    match state
        .db
        .get_cross_references(&version, q.book, q.chapter, q.verse, limit)
    {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_chapter_cross_references(
    State(state): State<AppState>,
    Query(q): Query<ChapterCrossRefsQuery>,
) -> Response {
    let version = q.version.unwrap_or_else(|| "ls1910".to_string());
    let limit = q.limit.unwrap_or(12);
    match state
        .db
        .get_chapter_cross_references(&version, q.book, q.chapter, limit)
    {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_verses_batch(
    State(state): State<AppState>,
    Json(body): Json<VersesBatchBody>,
) -> Response {
    let version = body.version_id.unwrap_or_else(|| "ls1910".to_string());
    let refs: Vec<(u32, u32, u32, u32)> = body
        .refs
        .into_iter()
        .map(|r| (r[0], r[1], r[2], r[3]))
        .collect();
    match state.db.get_verses_batch(&version, &refs) {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_list_bookmarks(State(state): State<AppState>) -> Response {
    match state.db.list_bookmarks() {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_save_bookmark(
    State(state): State<AppState>,
    Json(input): Json<BookmarkInput>,
) -> Response {
    match state.db.save_bookmark(&input) {
        Ok(bm) => (StatusCode::CREATED, Json(bm)).into_response(),
        Err(e) => api_error(StatusCode::BAD_REQUEST, e),
    }
}

async fn handle_delete_bookmark(State(state): State<AppState>, Path(id): Path<i64>) -> Response {
    match state.db.delete_bookmark(id) {
        Ok(deleted) => Json(json!({ "deleted": deleted })).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_get_preferences(State(state): State<AppState>) -> Response {
    match state.db.get_preferences() {
        Ok(p) => Json(p).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_set_preferences(
    State(state): State<AppState>,
    Json(prefs): Json<PreferencesMap>,
) -> Response {
    match state.db.set_preferences(&prefs) {
        Ok(p) => Json(p).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_audio_versions(State(state): State<AppState>) -> Response {
    Json(list_available_audio_versions(&state.db)).into_response()
}

async fn handle_audio_stats(
    State(state): State<AppState>,
    Query(q): Query<AudioVersionQuery>,
) -> Response {
    let version = q.version.unwrap_or_else(|| "ls1910".to_string());
    match get_audio_stats_for_version(&state.db, &version) {
        Ok(stats) => Json(stats).into_response(),
        Err(e) => api_error(StatusCode::BAD_REQUEST, e),
    }
}

async fn handle_download_chapter(
    State(state): State<AppState>,
    Json(body): Json<DownloadChapterBody>,
) -> Response {
    let version = body.version_id.unwrap_or_else(|| "ls1910".to_string());
    match download_chapter_for_version(&state.db, &version, body.book_nr, body.chapter).await {
        Ok((_path, size_bytes)) => Json(json!({
            "version_id": version,
            "book_nr": body.book_nr,
            "chapter": body.chapter,
            "downloaded": true,
            "size_bytes": size_bytes
        }))
        .into_response(),
        Err(e) => api_error(StatusCode::BAD_GATEWAY, e),
    }
}

async fn handle_download_books(
    State(state): State<AppState>,
    Json(body): Json<DownloadBooksBody>,
) -> Response {
    let version = body.version_id.unwrap_or_else(|| "ls1910".to_string());
    match start_batch_download_for_version_with_label(
        state.db.clone(),
        state.downloads.clone(),
        version,
        body.book_nrs,
        body.label,
    ) {
        Ok(total) => Json(json!({ "started": true, "total": total })).into_response(),
        Err(e) => api_error(StatusCode::CONFLICT, e),
    }
}

async fn handle_download_cancel(State(state): State<AppState>) -> Response {
    let mut guard = state.downloads.lock().unwrap();
    guard.cancel_requested = true;
    Json(json!({ "cancel_requested": true })).into_response()
}

async fn handle_download_progress(State(state): State<AppState>) -> Response {
    let guard = state.downloads.lock().unwrap();
    Json(guard.clone()).into_response()
}

async fn handle_delete_book_audio(
    State(state): State<AppState>,
    Path(book_nr): Path<u32>,
    Query(q): Query<AudioVersionQuery>,
) -> Response {
    let version = q.version.unwrap_or_else(|| "ls1910".to_string());
    match delete_book_audio_for_version(&state.db, &version, book_nr) {
        Ok(removed) => Json(json!({ "removed": removed })).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_import_folder(
    State(state): State<AppState>,
    Json(body): Json<ImportFolderBody>,
) -> Response {
    let path = PathBuf::from(body.folder_path);
    match import_local_mp3_folder(&state.db, &path) {
        Ok(imported) => Json(json!({ "imported": imported })).into_response(),
        Err(e) => api_error(StatusCode::BAD_REQUEST, e),
    }
}

/// Sert un MP3 local avec support HTTP Range (206 Partial Content),
/// ou redirige vers le serveur Sela si non encore téléchargé en local.
async fn handle_audio_stream(
    State(state): State<AppState>,
    Path((book_nr, chapter)): Path<(u32, u32)>,
    headers: HeaderMap,
) -> Response {
    handle_audio_stream_inner(state, "ls1910".to_string(), book_nr, chapter, headers).await
}

async fn handle_audio_stream_version(
    State(state): State<AppState>,
    Path((version_id, book_nr, chapter)): Path<(String, u32, u32)>,
    headers: HeaderMap,
) -> Response {
    handle_audio_stream_inner(state, version_id, book_nr, chapter, headers).await
}

async fn handle_audio_stream_inner(
    state: AppState,
    version_id: String,
    book_nr: u32,
    chapter: u32,
    headers: HeaderMap,
) -> Response {
    let vid = version_id.trim().to_ascii_lowercase();
    if !is_valid_audio_version_id(&vid) {
        return api_error(StatusCode::BAD_REQUEST, "Version audio invalide");
    }

    if let Some(local_path) = local_audio_path_for_version(&state.db, &vid, book_nr, chapter) {
        if std::fs::metadata(&local_path).map(|m| m.len() > 10_240).unwrap_or(false) {
            return serve_mp3_with_range(&local_path, &headers);
        }
    }

    if std::env::var("SELA_AUDIO_ORIGIN").ok().as_deref() == Some("1") {
        if vid == "ls1910" {
            if let Ok(Some(info)) = state.db.get_audio_info(book_nr, chapter) {
                return Redirect::temporary(&info.remote_url).into_response();
            }
        }
        return api_error(StatusCode::NOT_FOUND, "Audio non disponible pour cette version");
    }

    let vps_url = format!(
        "{}/api/audio/stream/{}/{}/{}",
        crate::audio::sela_audio_base_url(),
        vid,
        book_nr,
        chapter
    );
    Redirect::temporary(&vps_url).into_response()
}

pub fn serve_mp3_with_range(path: &std::path::Path, headers: &HeaderMap) -> Response {
    let mut file = match std::fs::File::open(path) {
        Ok(f) => f,
        Err(e) => return api_error(StatusCode::NOT_FOUND, e),
    };
    let file_size = match file.metadata() {
        Ok(m) => m.len(),
        Err(e) => return api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    };

    if let Some(range_header) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        if let Some((start, end)) = parse_byte_range(range_header, file_size) {
            let length = end - start + 1;
            let mut buf = vec![0u8; length as usize];
            if file.seek(SeekFrom::Start(start)).is_err() || file.read_exact(&mut buf).is_err() {
                return api_error(StatusCode::INTERNAL_SERVER_ERROR, "Erreur lecture plage audio");
            }
            let mut resp = Response::new(Body::from(buf));
            *resp.status_mut() = StatusCode::PARTIAL_CONTENT;
            let h = resp.headers_mut();
            h.insert(header::CONTENT_TYPE, HeaderValue::from_static("audio/mpeg"));
            h.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
            h.insert(
                header::CONTENT_LENGTH,
                HeaderValue::from_str(&length.to_string()).unwrap(),
            );
            h.insert(
                header::CONTENT_RANGE,
                HeaderValue::from_str(&format!("bytes {}-{}/{}", start, end, file_size)).unwrap(),
            );
            return resp;
        } else {
            let mut resp = Response::new(Body::empty());
            *resp.status_mut() = StatusCode::RANGE_NOT_SATISFIABLE;
            resp.headers_mut().insert(
                header::CONTENT_RANGE,
                HeaderValue::from_str(&format!("bytes */{}", file_size)).unwrap(),
            );
            return resp;
        }
    }

    let mut buf = Vec::with_capacity(file_size as usize);
    if let Err(e) = file.read_to_end(&mut buf) {
        return api_error(StatusCode::INTERNAL_SERVER_ERROR, e);
    }
    let mut resp = Response::new(Body::from(buf));
    *resp.status_mut() = StatusCode::OK;
    let h = resp.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static("audio/mpeg"));
    h.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    h.insert(
        header::CONTENT_LENGTH,
        HeaderValue::from_str(&file_size.to_string()).unwrap(),
    );
    resp
}

async fn handle_import_timestamps(
    State(state): State<AppState>,
    Json(body): Json<ImportTimestampsBody>,
) -> Response {
    match state.db.save_verse_timestamps(&body.items) {
        Ok(imported) => Json(json!({ "imported": imported })).into_response(),
        Err(e) => api_error(StatusCode::BAD_REQUEST, e),
    }
}

async fn handle_get_chapter_timestamps(
    State(state): State<AppState>,
    Path((version_id, book_nr, chapter)): Path<(String, u32, u32)>,
) -> Response {
    match state.db.get_chapter_timestamps(&version_id, book_nr, chapter) {
        Ok(items) => Json(items).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_timestamp_stats(State(state): State<AppState>) -> Response {
    match state.db.get_timestamp_stats() {
        Ok(stats) => Json(stats).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_ai_study(Json(body): Json<AiStudyRequest>) -> Response {
    match run_ai_study(&body).await {
        Ok(res) => Json(res).into_response(),
        Err(e) => api_error(StatusCode::BAD_GATEWAY, e),
    }
}

async fn handle_ai_test(Json(body): Json<AiTestRequest>) -> Response {
    let res = test_ai_connection(&body).await;
    Json(res).into_response()
}

async fn handle_list_ai_conversations(State(state): State<AppState>) -> Response {
    match state.db.list_ai_conversations(100) {
        Ok(items) => Json(items).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_save_ai_conversation(
    State(state): State<AppState>,
    Json(body): Json<AiConversationRecord>,
) -> Response {
    match state.db.save_ai_conversation(&body) {
        Ok(saved) => Json(saved).into_response(),
        Err(e) => api_error(StatusCode::BAD_REQUEST, e),
    }
}

async fn handle_delete_ai_conversation(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    match state.db.delete_ai_conversation(&id) {
        Ok(deleted) => Json(json!({ "deleted": deleted })).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_list_ai_projects(State(state): State<AppState>) -> Response {
    match state.db.list_ai_projects() {
        Ok(items) => Json(items).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_save_ai_project(
    State(state): State<AppState>,
    Json(body): Json<AiProjectRecord>,
) -> Response {
    match state.db.save_ai_project(&body) {
        Ok(saved) => Json(saved).into_response(),
        Err(e) => api_error(StatusCode::BAD_REQUEST, e),
    }
}

async fn handle_delete_ai_project(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    match state.db.delete_ai_project(&id) {
        Ok(deleted) => Json(json!({ "deleted": deleted })).into_response(),
        Err(e) => api_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

pub fn parse_byte_range(header_val: &str, total_len: u64) -> Option<(u64, u64)> {
    let spec = header_val.trim().strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_s, end_s) = first.split_once('-')?;

    if total_len == 0 {
        return None;
    }

    if start_s.is_empty() {
        let suffix: u64 = end_s.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }

    let start: u64 = start_s.parse().ok()?;
    if start >= total_len {
        return None;
    }
    let end = if end_s.is_empty() {
        total_len - 1
    } else {
        end_s.parse::<u64>().ok()?.min(total_len - 1)
    };

    if end < start {
        return None;
    }
    Some((start, end))
}

/// Routeur HTTP public en lecture seule pour la version Web hébergée (aucune route d'écriture privée).
async fn handle_desktop_media_state(
    State(state): State<AppState>,
    Json(body): Json<DesktopMediaState>,
) -> Response {
    if let Some(cb) = &state.on_desktop_media {
        cb(body);
    }
    Json(json!({ "ok": true })).into_response()
}

async fn handle_desktop_window_show(State(state): State<AppState>) -> Response {
    if let Some(cb) = &state.on_desktop_show {
        cb();
    }
    Json(json!({ "ok": true })).into_response()
}

pub fn build_public_web_bible_router(db: Database) -> Router {
    let state = AppState {
        db,
        downloads: new_download_state(),
        version_install: new_version_install_state(),
        on_desktop_media: None,
        on_desktop_show: None,
    };
    Router::new()
        .route("/api/health", get(|| async { Json(json!({ "ok": true })) }))
        .route("/api/versions", get(handle_versions))
        .route("/api/catalog", get(handle_catalog))
        .route("/api/books", get(handle_books))
        .route("/api/chapter", get(handle_chapter))
        .route("/api/search", get(handle_search))
        .route("/api/cross-references", get(handle_cross_references))
        .route("/api/chapter-cross-references", get(handle_chapter_cross_references))
        .route("/api/verses/batch", post(handle_verses_batch))
        .route("/api/audio/versions", get(handle_audio_versions))
        .route("/api/storage/check", post(handle_storage_check))
        .route("/api/audio/stats", get(handle_audio_stats))
        .route("/api/audio/timestamps/status", get(handle_timestamp_stats))
        .route(
            "/api/audio/timestamps/{version_id}/{book_nr}/{chapter}",
            get(handle_get_chapter_timestamps),
        )
        .route("/api/audio/stream/{version_id}/{book_nr}/{chapter}", get(handle_audio_stream_version))
        .route("/api/audio/stream/{book_nr}/{chapter}", get(handle_audio_stream))
        .with_state(state)
}

async fn serve_index_no_store(index_path: PathBuf) -> Response {
    match tokio::fs::read(&index_path).await {
        Ok(bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
            .header(header::CACHE_CONTROL, "no-store, must-revalidate")
            .body(Body::from(bytes))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response()),
        Err(_) => (StatusCode::NOT_FOUND, "index.html introuvable").into_response(),
    }
}

pub fn build_api_router(db: Database, downloads: SharedDownloadState, static_dir: Option<PathBuf>) -> Router {
    build_api_router_with_desktop_hooks(db, downloads, static_dir, None, None)
}

pub fn build_api_router_with_desktop_hooks(
    db: Database,
    downloads: SharedDownloadState,
    static_dir: Option<PathBuf>,
    on_desktop_media: Option<DesktopMediaCallback>,
    on_desktop_show: Option<DesktopShowWindowCallback>,
) -> Router {
    let state = AppState {
        db,
        downloads,
        version_install: new_version_install_state(),
        on_desktop_media,
        on_desktop_show,
    };
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let router = Router::new()
        .route("/api/health", get(|| async { Json(json!({ "ok": true })) }))
        .route("/api/versions", get(handle_versions))
        .route("/api/versions/install", post(handle_install_version))
        .route("/api/versions/install/progress", get(handle_version_install_progress))
        .route("/api/versions/{id}", delete(handle_delete_version))
        .route("/api/catalog", get(handle_catalog))
        .route("/api/books", get(handle_books))
        .route("/api/chapter", get(handle_chapter))
        .route("/api/search", get(handle_search))
        .route("/api/cross-references", get(handle_cross_references))
        .route("/api/chapter-cross-references", get(handle_chapter_cross_references))
        .route("/api/verses/batch", post(handle_verses_batch))
        .route("/api/bookmarks", get(handle_list_bookmarks).post(handle_save_bookmark))
        .route("/api/bookmarks/{id}", delete(handle_delete_bookmark))
        .route("/api/preferences", get(handle_get_preferences).post(handle_set_preferences))
        .route("/api/audio/versions", get(handle_audio_versions))
        .route("/api/storage/check", post(handle_storage_check))
        .route("/api/audio/stats", get(handle_audio_stats))
        .route("/api/audio/download/chapter", post(handle_download_chapter))
        .route("/api/audio/download/books", post(handle_download_books))
        .route("/api/audio/download/cancel", post(handle_download_cancel))
        .route("/api/audio/download/progress", get(handle_download_progress))
        .route("/api/audio/book/{book_nr}", delete(handle_delete_book_audio))
        .route("/api/audio/import-folder", post(handle_import_folder))
        .route("/api/audio/timestamps/status", get(handle_timestamp_stats))
        .route("/api/audio/timestamps/import", post(handle_import_timestamps))
        .route(
            "/api/audio/timestamps/{version_id}/{book_nr}/{chapter}",
            get(handle_get_chapter_timestamps),
        )
        .route("/api/ai/study", post(handle_ai_study))
        .route("/api/ai/test", post(handle_ai_test))
        .route(
            "/api/ai/conversations",
            get(handle_list_ai_conversations).post(handle_save_ai_conversation),
        )
        .route("/api/ai/conversations/{id}", delete(handle_delete_ai_conversation))
        .route(
            "/api/ai/projects",
            get(handle_list_ai_projects).post(handle_save_ai_project),
        )
        .route("/api/ai/projects/{id}", delete(handle_delete_ai_project))
        .route("/api/audio/stream/{version_id}/{book_nr}/{chapter}", get(handle_audio_stream_version))
        .route("/api/audio/stream/{book_nr}/{chapter}", get(handle_audio_stream))
        .route("/api/desktop/media/state", post(handle_desktop_media_state))
        .route("/api/desktop/window/show", post(handle_desktop_window_show))
        .with_state(state)
        .layer(cors);

    if let Some(dir) = static_dir {
        if dir.is_dir() {
            let index = dir.join("index.html");
            let root_index = index.clone();
            let fallback_index = index.clone();
            let serve_assets = ServeDir::new(dir).fallback(get(move || {
                let p = fallback_index.clone();
                async move { serve_index_no_store(p).await }
            }));
            return router
                .route(
                    "/",
                    get(move || {
                        let p = root_index.clone();
                        async move { serve_index_no_store(p).await }
                    }),
                )
                .fallback_service(serve_assets);
        }
    }

    router
}

/// Démarre un mini serveur audio Range sur 127.0.0.1:0 (utilisé par Tauri v2)
/// et retourne le port attribué.
pub async fn spawn_audio_server(db: Database) -> anyhow::Result<u16> {
    let state = AppState {
        db,
        downloads: new_download_state(),
        version_install: new_version_install_state(),
        on_desktop_media: None,
        on_desktop_show: None,
    };
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);
    let app = Router::new()
        .route("/api/audio/stream/{version_id}/{book_nr}/{chapter}", get(handle_audio_stream_version))
        .route("/api/audio/stream/{book_nr}/{chapter}", get(handle_audio_stream))
        .route("/api/desktop/media/state", post(handle_desktop_media_state))
        .route("/api/desktop/window/show", post(handle_desktop_window_show))
        .with_state(state)
        .layer(cors);

    let addr = SocketAddr::from(([127, 0, 0, 1], 0));
    let listener = tokio::net::TcpListener::bind(addr).await?;
    let port = listener.local_addr()?.port();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    Ok(port)
}
