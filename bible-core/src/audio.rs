use crate::db::Database;
use crate::{AudioStatsResponse, BookAudioStats, DownloadState, SharedDownloadState, StorageCheckResult};
use anyhow::{anyhow, Context, Result};
use futures_util::StreamExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::sync::Semaphore;

/// Espace libre minimal conservé sur l'appareil pour éviter tout ralentissement ou blocage (500 Mo).
pub const MIN_DEVICE_RESERVE_BYTES: u64 = 500 * 1024 * 1024;
/// Estimation moyenne par chapitre MP3 si aucune statistique locale n'est disponible (~1,91 Mo).
pub const AVG_AUDIO_CHAPTER_BYTES: u64 = 2_000_000;
/// Estimation de stockage pour une version texte téléchargée + index FTS5 (~15 Mo).
pub const ESTIMATED_TEXT_VERSION_BYTES: u64 = 15 * 1024 * 1024;

pub fn format_bytes_human(bytes: u64) -> String {
    const KB: f64 = 1024.0;
    const MB: f64 = KB * 1024.0;
    const GB: f64 = MB * 1024.0;
    let b = bytes as f64;
    if b >= GB {
        format!("{:.2} Go", b / GB)
    } else if b >= MB {
        format!("{:.0} Mo", (b / MB).ceil())
    } else if b >= KB {
        format!("{:.0} Ko", (b / KB).ceil())
    } else {
        format!("{} o", bytes)
    }
}

/// Retourne `(octets_disponibles, octets_totaux)` pour le système de fichiers hébergeant `path`.
#[cfg(unix)]
pub fn query_available_storage(path: &Path) -> Option<(u64, u64)> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;

    let mut probe = path.to_path_buf();
    while !probe.exists() {
        if let Some(parent) = probe.parent() {
            if parent == probe {
                break;
            }
            probe = parent.to_path_buf();
        } else {
            break;
        }
    }
    if !probe.exists() {
        probe = PathBuf::from("/");
    }

    let c_path = CString::new(probe.as_os_str().as_bytes()).ok()?;
    let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
    let rc = unsafe { libc::statvfs(c_path.as_ptr(), &mut stat) };
    if rc != 0 {
        return None;
    }

    // Cast explicite u64 pour compatibilité 32-bit Android (armv7 / i686)
    let block_size = stat.f_frsize as u64;
    let effective_block = if block_size > 0 { block_size } else { stat.f_bsize as u64 };
    let available = (stat.f_bavail as u64).saturating_mul(effective_block);
    let total = (stat.f_blocks as u64).saturating_mul(effective_block);
    Some((available, total))
}

#[cfg(not(unix))]
pub fn query_available_storage(_path: &Path) -> Option<(u64, u64)> {
    None
}

fn estimate_chapter_size_bytes(db: &Database, version_id: &str) -> u64 {
    let min_floor: u64 = 1_600_000;
    let sample = if version_id == "ls1910" {
        db.get_audio_stats()
            .ok()
            .filter(|s| s.downloaded_tracks >= 3)
            .map(|s| s.total_bytes_local / (s.downloaded_tracks as u64))
    } else {
        get_audio_stats_for_version(db, version_id)
            .ok()
            .filter(|s| s.downloaded_tracks >= 3)
            .map(|s| s.total_bytes_local / (s.downloaded_tracks as u64))
    };
    sample.unwrap_or(AVG_AUDIO_CHAPTER_BYTES).max(min_floor)
}

pub fn compute_storage_check_from_values(
    available_opt: Option<(u64, u64)>,
    estimated_download_bytes: u64,
    total_chapters: u32,
    already_downloaded_chapters: u32,
) -> StorageCheckResult {
    let missing_chapters = total_chapters.saturating_sub(already_downloaded_chapters);
    let reserve_bytes = MIN_DEVICE_RESERVE_BYTES;
    let (supported, available_bytes, total_bytes) = match available_opt {
        Some((avail, total)) => (true, avail, total),
        None => (false, 0, 0),
    };
    let required = estimated_download_bytes.saturating_add(reserve_bytes);
    let enough_space = !supported || available_bytes >= required;
    let remaining_after_bytes = if supported {
        available_bytes.saturating_sub(estimated_download_bytes)
    } else {
        0
    };
    let shortfall_bytes = if supported {
        required.saturating_sub(available_bytes)
    } else {
        0
    };

    StorageCheckResult {
        supported,
        available_bytes,
        total_bytes,
        reserve_bytes,
        estimated_download_bytes,
        remaining_after_bytes,
        missing_chapters,
        total_chapters,
        already_downloaded_chapters,
        enough_space,
        shortfall_bytes,
    }
}

pub fn check_storage_for_download(
    db: &Database,
    kind: &str,
    version_id: Option<&str>,
    book_nrs: &[u32],
) -> Result<StorageCheckResult> {
    let _ = std::fs::create_dir_all(&db.data_dir);
    let avail_opt = query_available_storage(&db.data_dir);

    let (estimated_download_bytes, total_chapters, already_downloaded_chapters) = match kind {
        "audio" => {
            let vid = version_id.unwrap_or("ls1910").trim().to_ascii_lowercase();
            let avg_bytes = estimate_chapter_size_bytes(db, &vid);
            let target_books: Vec<u32> = if book_nrs.is_empty() {
                (1..=66).collect()
            } else {
                book_nrs.to_vec()
            };

            let (total_ch, already_ch) = if vid == "ls1910" {
                let tracks = db.get_tracks_for_books(&target_books)?;
                let audio_dir = db.data_dir.join("audio");
                let mut done = 0u32;
                for (_, _, filename, _, already_dl) in &tracks {
                    if *already_dl && audio_dir.join(filename).is_file() {
                        done += 1;
                    }
                }
                (tracks.len() as u32, done)
            } else {
                if find_server_audio_version(&vid).is_none() {
                    return Err(anyhow!(
                        "Audio non disponible sur le serveur pour la version '{}'.",
                        vid
                    ));
                }
                let dir = db.data_dir.join("audio").join(&vid);
                let mut total = 0u32;
                let mut done = 0u32;
                for bn in &target_books {
                    if *bn >= 1 && *bn <= 66 {
                        let max_ch = STANDARD_BOOK_CHAPTERS[(*bn - 1) as usize];
                        for ch in 1..=max_ch {
                            total += 1;
                            let p = dir.join(format!("{bn:02}_{ch:03}.mp3"));
                            if let Ok(m) = std::fs::metadata(&p) {
                                if m.is_file() && m.len() > 10_240 {
                                    done += 1;
                                }
                            }
                        }
                    }
                }
                (total, done)
            };

            let missing = total_ch.saturating_sub(already_ch) as u64;
            (missing.saturating_mul(avg_bytes), total_ch, already_ch)
        }
        "version" => (ESTIMATED_TEXT_VERSION_BYTES, 0, 0),
        _ => (0, 0, 0),
    };

    Ok(compute_storage_check_from_values(
        avail_opt,
        estimated_download_bytes,
        total_chapters,
        already_downloaded_chapters,
    ))
}

fn ensure_enough_space_error(check: &StorageCheckResult) -> Result<()> {
    if check.enough_space {
        return Ok(());
    }
    Err(anyhow!(
        "Espace insuffisant sur ton appareil : ce téléchargement nécessite environ {} (+ {} de réserve de sécurité). Espace libre : {}. Libère au moins {}.",
        format_bytes_human(check.estimated_download_bytes),
        format_bytes_human(check.reserve_bytes),
        format_bytes_human(check.available_bytes),
        format_bytes_human(check.shortfall_bytes),
    ))
}

pub const SERVER_AUDIO_VERSIONS: [(&str, &str, &str); 4] = [
    ("ls1910", "Louis Segond 1910", "fr"),
    ("kjv", "King James Version", "en"),
    ("web", "World English Bible", "en"),
    ("valera", "Reina-Valera 1909", "es"),
];

/// Nombre standard de chapitres par livre (Genèse = 1 .. Apocalypse = 66, total = 1 189).
pub const STANDARD_BOOK_CHAPTERS: [u32; 66] = [
    50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31, 12, 8, 66, 52,
    5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4, 28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4,
    5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22,
];

pub fn is_valid_audio_version_id(v: &str) -> bool {
    let s = v.trim();
    !s.is_empty()
        && s.len() <= 24
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-')
}

pub fn find_server_audio_version(v: &str) -> Option<(&'static str, &'static str, &'static str)> {
    let norm = v.trim().to_ascii_lowercase();
    SERVER_AUDIO_VERSIONS
        .iter()
        .copied()
        .find(|(id, _, _)| *id == norm)
}

pub fn local_audio_path_for_version(
    db: &Database,
    version_id: &str,
    book_nr: u32,
    chapter: u32,
) -> Option<PathBuf> {
    if !is_valid_audio_version_id(version_id) {
        return None;
    }
    if version_id == "ls1910" {
        if let Ok(Some(info)) = db.get_audio_info(book_nr, chapter) {
            let p = db.data_dir.join("audio").join(&info.filename);
            if p.is_file() {
                return Some(p);
            }
        }
        let alt = db
            .data_dir
            .join("audio")
            .join("ls1910")
            .join(format!("{book_nr:02}_{chapter:03}.mp3"));
        if alt.is_file() {
            return Some(alt);
        }
        return None;
    }
    let p = db
        .data_dir
        .join("audio")
        .join(version_id)
        .join(format!("{book_nr:02}_{chapter:03}.mp3"));
    if p.is_file() {
        Some(p)
    } else {
        None
    }
}

pub fn new_download_state() -> SharedDownloadState {
    Arc::new(Mutex::new(DownloadState::default()))
}

pub fn build_audio_client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .user_agent("BibleLocale/0.1 (Desktop Rust offline audio reader)")
        .build()
        .context("Impossible de créer le client HTTP audio")
}

pub fn sela_audio_base_url() -> String {
    std::env::var("SELA_AUDIO_BASE_URL")
        .ok()
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "https://sela.wdmanager.store".to_string())
}

async fn download_chapter_prefer_vps(
    client: &reqwest::Client,
    book_nr: u32,
    chapter: u32,
    fallback_url: &str,
    final_path: &PathBuf,
) -> Result<u64> {
    let vps_url = format!("{}/api/audio/stream/{}/{}", sela_audio_base_url(), book_nr, chapter);
    match download_url_to_file(client, &vps_url, final_path).await {
        Ok(len) => Ok(len),
        Err(vps_err) => {
            if !fallback_url.trim().is_empty() && fallback_url != vps_url {
                download_url_to_file(client, fallback_url, final_path).await
            } else {
                Err(vps_err)
            }
        }
    }
}

/// Télécharge de manière atomique le MP3 d'un chapitre dans `<data_dir>/audio/<filename>`.
pub async fn download_chapter(
    db: &Database,
    book_nr: u32,
    chapter: u32,
) -> Result<(PathBuf, u64)> {
    let info = db
        .get_audio_info(book_nr, chapter)?
        .ok_or_else(|| anyhow!("Aucune piste audio référencée pour livre {} ch. {}", book_nr, chapter))?;

    let audio_dir = db.data_dir.join("audio");
    std::fs::create_dir_all(&audio_dir)?;
    let final_path = audio_dir.join(&info.filename);

    if final_path.is_file() {
        let len = std::fs::metadata(&final_path)?.len();
        if len > 10_240 {
            db.mark_audio_downloaded(book_nr, chapter, len)?;
            return Ok((final_path, len));
        }
    }

    let client = build_audio_client()?;
    let len = download_chapter_prefer_vps(&client, book_nr, chapter, &info.remote_url, &final_path).await?;
    db.mark_audio_downloaded(book_nr, chapter, len)?;
    Ok((final_path, len))
}

async fn download_url_to_file_once(
    client: &reqwest::Client,
    url: &str,
    final_path: &PathBuf,
) -> Result<u64> {
    let part_path = final_path.with_extension("mp3.part");
    let existing_len = std::fs::metadata(&part_path)
        .map(|m| if m.is_file() { m.len() } else { 0 })
        .unwrap_or(0);

    let mut req = client.get(url);
    if existing_len > 0 {
        req = req.header(reqwest::header::RANGE, format!("bytes={existing_len}-"));
    }

    let resp = req
        .send()
        .await
        .with_context(|| format!("Échec connexion audio {}", url))?;

    if resp.status() == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(anyhow!("Plage Range invalide, reprise depuis 0 nécessaire"));
    }

    let resumed = resp.status() == reqwest::StatusCode::PARTIAL_CONTENT && existing_len > 0;
    if !resp.status().is_success() {
        return Err(anyhow!("HTTP {} lors du téléchargement de {}", resp.status(), url));
    }

    let mut file = if resumed {
        tokio::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&part_path)
            .await
            .with_context(|| format!("Impossible d'ouvrir en reprise {:?}", part_path))?
    } else {
        tokio::fs::File::create(&part_path)
            .await
            .with_context(|| format!("Impossible de créer {:?}", part_path))?
    };

    let mut stream = resp.bytes_stream();
    let mut total_bytes = if resumed { existing_len } else { 0u64 };

    while let Some(chunk) = stream.next().await {
        let data = chunk.with_context(|| format!("Erreur lecture flux audio {}", url))?;
        file.write_all(&data).await?;
        total_bytes += data.len() as u64;
    }

    file.flush().await?;
    drop(file);

    if total_bytes < 10_240 {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(anyhow!(
            "Fichier audio trop petit ({} octets) pour {}",
            total_bytes,
            url
        ));
    }

    tokio::fs::rename(&part_path, final_path)
        .await
        .with_context(|| format!("Impossible de renommer {:?} en {:?}", part_path, final_path))?;

    Ok(total_bytes)
}

async fn download_url_to_file(
    client: &reqwest::Client,
    url: &str,
    final_path: &PathBuf,
) -> Result<u64> {
    let mut last_err = None;
    for attempt in 0..3 {
        match download_url_to_file_once(client, url, final_path).await {
            Ok(bytes) => return Ok(bytes),
            Err(e) => {
                last_err = Some(e);
                if attempt < 2 {
                    let delay_ms = if attempt == 0 { 1500 } else { 3000 };
                    tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                }
            }
        }
    }
    Err(last_err.unwrap_or_else(|| anyhow!("Échec téléchargement audio")))
}

/// Lance un téléchargement groupé asynchrone (concurrence max = 3) pour une liste de livres.
pub fn start_batch_download(
    db: Database,
    state: SharedDownloadState,
    mut book_nrs: Vec<u32>,
) -> Result<u32> {
    start_batch_download_with_label(db, state, std::mem::take(&mut book_nrs), None)
}

pub fn start_batch_download_with_label(
    db: Database,
    state: SharedDownloadState,
    mut book_nrs: Vec<u32>,
    job_label: Option<String>,
) -> Result<u32> {
    {
        let guard = state.lock().unwrap();
        if guard.active {
            return Err(anyhow!("Un téléchargement est déjà en cours"));
        }
    }

    let check = check_storage_for_download(&db, "audio", Some("ls1910"), &book_nrs)?;
    ensure_enough_space_error(&check)?;

    if book_nrs.is_empty() {
        book_nrs = db.get_all_book_nrs()?;
    }

    let tracks = db.get_tracks_for_books(&book_nrs)?;
    let total = tracks.len() as u32;
    if total == 0 {
        return Err(anyhow!("Aucune piste audio à télécharger (manifeste vide ?)"));
    }

    let stored_books = book_nrs.clone();
    let display_label = job_label
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "LSG 1910".to_string());

    {
        let mut guard = state.lock().unwrap();
        *guard = DownloadState {
            active: true,
            total,
            completed: 0,
            failed: 0,
            skipped: 0,
            current_label: "Préparation...".to_string(),
            last_error: None,
            cancel_requested: false,
            version_id: "ls1910".to_string(),
            label: display_label,
            book_nrs: stored_books,
            bytes_downloaded: 0,
            paused_low_storage: false,
        };
    }

    tokio::spawn(async move {
        let client = match build_audio_client() {
            Ok(c) => c,
            Err(e) => {
                let mut guard = state.lock().unwrap();
                guard.active = false;
                guard.last_error = Some(e.to_string());
                return;
            }
        };

        let semaphore = Arc::new(Semaphore::new(3));
        let mut handles = Vec::new();
        let audio_dir = db.data_dir.join("audio");

        for (book_nr, chapter, filename, remote_url, already_dl) in tracks {
            {
                let guard = state.lock().unwrap();
                if guard.cancel_requested {
                    break;
                }
            }

            let local_path = audio_dir.join(&filename);
            if already_dl && local_path.is_file() {
                let mut guard = state.lock().unwrap();
                guard.completed += 1;
                guard.skipped += 1;
                continue;
            }

            // Garde de sécurité espace disque avant chaque nouveau chapitre
            if let Some((avail, _)) = query_available_storage(&db.data_dir) {
                if avail < MIN_DEVICE_RESERVE_BYTES {
                    let mut guard = state.lock().unwrap();
                    guard.cancel_requested = true;
                    guard.paused_low_storage = true;
                    guard.last_error = Some(format!(
                        "Téléchargement mis en pause automatiquement : espace libre ({}) proche de la réserve de sécurité ({}).",
                        format_bytes_human(avail),
                        format_bytes_human(MIN_DEVICE_RESERVE_BYTES)
                    ));
                    break;
                }
            }

            let permit = match semaphore.clone().acquire_owned().await {
                Ok(p) => p,
                Err(_) => break,
            };

            {
                let guard = state.lock().unwrap();
                if guard.cancel_requested {
                    drop(permit);
                    break;
                }
            }

            let db_clone = db.clone();
            let state_clone = state.clone();
            let client_clone = client.clone();

            let book_name = db
                .get_book_name(book_nr)
                .unwrap_or_else(|_| format!("Livre {}", book_nr));
            let label = format!("{} {}", book_name, chapter);

            {
                let mut guard = state.lock().unwrap();
                guard.current_label = label.clone();
            }

            handles.push(tokio::spawn(async move {
                let _permit = permit;
                match download_chapter_prefer_vps(&client_clone, book_nr, chapter, &remote_url, &local_path).await {
                    Ok(len) => {
                        let _ = db_clone.mark_audio_downloaded(book_nr, chapter, len);
                        let mut guard = state_clone.lock().unwrap();
                        guard.completed += 1;
                        guard.bytes_downloaded = guard.bytes_downloaded.saturating_add(len);
                    }
                    Err(e) => {
                        let mut guard = state_clone.lock().unwrap();
                        guard.failed += 1;
                        guard.last_error = Some(format!("{} : {}", label, e));
                    }
                }
            }));
        }

        for h in handles {
            let _ = h.await;
        }

        let mut guard = state.lock().unwrap();
        guard.active = false;
        guard.current_label = if guard.paused_low_storage {
            "En pause (espace faible)".to_string()
        } else if guard.cancel_requested {
            "Téléchargement mis en pause".to_string()
        } else {
            "Terminé".to_string()
        };
    });

    Ok(total)
}

pub fn delete_book_audio(db: &Database, book_nr: u32) -> Result<usize> {
    let filenames = db.mark_book_audio_deleted(book_nr)?;
    let audio_dir = db.data_dir.join("audio");
    let mut removed = 0usize;
    for f in filenames {
        let p = audio_dir.join(f);
        if p.exists() && std::fs::remove_file(&p).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

pub async fn download_chapter_for_version(
    db: &Database,
    version_id: &str,
    book_nr: u32,
    chapter: u32,
) -> Result<(PathBuf, u64)> {
    let vid = version_id.trim().to_ascii_lowercase();
    if vid.is_empty() || vid == "ls1910" {
        return download_chapter(db, book_nr, chapter).await;
    }
    if find_server_audio_version(&vid).is_none() {
        return Err(anyhow!(
            "Audio non disponible sur le serveur pour la version '{}'.",
            version_id
        ));
    }

    let version_dir = db.data_dir.join("audio").join(&vid);
    std::fs::create_dir_all(&version_dir)?;
    let final_path = version_dir.join(format!("{book_nr:02}_{chapter:03}.mp3"));

    if final_path.is_file() {
        let len = std::fs::metadata(&final_path)?.len();
        if len > 10_240 {
            return Ok((final_path, len));
        }
    }

    let check = check_storage_for_download(db, "audio", Some(&vid), &[book_nr])?;
    if check.supported && check.available_bytes < AVG_AUDIO_CHAPTER_BYTES.saturating_add(MIN_DEVICE_RESERVE_BYTES) {
        return Err(anyhow!(
            "Espace insuffisant sur ton appareil ({} libres, {} de réserve de sécurité requis).",
            format_bytes_human(check.available_bytes),
            format_bytes_human(MIN_DEVICE_RESERVE_BYTES)
        ));
    }

    let client = build_audio_client()?;
    let url = format!("{}/api/audio/stream/{}/{}/{}", sela_audio_base_url(), vid, book_nr, chapter);
    let len = download_url_to_file(&client, &url, &final_path).await?;
    Ok((final_path, len))
}

pub fn start_batch_download_for_version(
    db: Database,
    state: SharedDownloadState,
    version_id: String,
    book_nrs: Vec<u32>,
) -> Result<u32> {
    start_batch_download_for_version_with_label(db, state, version_id, book_nrs, None)
}

pub fn start_batch_download_for_version_with_label(
    db: Database,
    state: SharedDownloadState,
    version_id: String,
    mut book_nrs: Vec<u32>,
    job_label: Option<String>,
) -> Result<u32> {
    let vid = version_id.trim().to_ascii_lowercase();
    if vid.is_empty() || vid == "ls1910" {
        return start_batch_download_with_label(db, state, book_nrs, job_label);
    }
    if find_server_audio_version(&vid).is_none() {
        return Err(anyhow!(
            "Audio non disponible sur le serveur pour la version '{}'.",
            version_id
        ));
    }

    {
        let guard = state.lock().unwrap();
        if guard.active {
            return Err(anyhow!("Un téléchargement est déjà en cours"));
        }
    }

    let check = check_storage_for_download(&db, "audio", Some(&vid), &book_nrs)?;
    ensure_enough_space_error(&check)?;

    if book_nrs.is_empty() {
        book_nrs = (1..=66).collect();
    }

    let mut tracks: Vec<(u32, u32)> = Vec::new();
    for bn in &book_nrs {
        if *bn >= 1 && *bn <= 66 {
            let max_ch = STANDARD_BOOK_CHAPTERS[(*bn - 1) as usize];
            for ch in 1..=max_ch {
                tracks.push((*bn, ch));
            }
        }
    }

    let total = tracks.len() as u32;
    if total == 0 {
        return Err(anyhow!("Aucune piste audio à télécharger"));
    }

    let version_dir = db.data_dir.join("audio").join(&vid);
    std::fs::create_dir_all(&version_dir)?;

    let stored_books = book_nrs.clone();
    let display_label = job_label
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| vid.to_uppercase());

    {
        let mut guard = state.lock().unwrap();
        *guard = DownloadState {
            active: true,
            total,
            completed: 0,
            failed: 0,
            skipped: 0,
            current_label: format!("Préparation ({})...", vid.to_uppercase()),
            last_error: None,
            cancel_requested: false,
            version_id: vid.clone(),
            label: display_label,
            book_nrs: stored_books,
            bytes_downloaded: 0,
            paused_low_storage: false,
        };
    }

    tokio::spawn(async move {
        let client = match build_audio_client() {
            Ok(c) => c,
            Err(e) => {
                let mut guard = state.lock().unwrap();
                guard.active = false;
                guard.last_error = Some(e.to_string());
                return;
            }
        };

        let semaphore = Arc::new(Semaphore::new(3));
        let mut handles = Vec::new();
        let base_url = sela_audio_base_url();

        for (book_nr, chapter) in tracks {
            {
                let guard = state.lock().unwrap();
                if guard.cancel_requested {
                    break;
                }
            }

            let local_path = version_dir.join(format!("{book_nr:02}_{chapter:03}.mp3"));
            if local_path.is_file() {
                if let Ok(m) = std::fs::metadata(&local_path) {
                    if m.len() > 10_240 {
                        let mut guard = state.lock().unwrap();
                        guard.completed += 1;
                        guard.skipped += 1;
                        continue;
                    }
                }
            }

            // Garde de sécurité espace disque avant chaque nouveau chapitre
            if let Some((avail, _)) = query_available_storage(&db.data_dir) {
                if avail < MIN_DEVICE_RESERVE_BYTES {
                    let mut guard = state.lock().unwrap();
                    guard.cancel_requested = true;
                    guard.paused_low_storage = true;
                    guard.last_error = Some(format!(
                        "Téléchargement mis en pause automatiquement : espace libre ({}) proche de la réserve de sécurité ({}).",
                        format_bytes_human(avail),
                        format_bytes_human(MIN_DEVICE_RESERVE_BYTES)
                    ));
                    break;
                }
            }

            let permit = match semaphore.clone().acquire_owned().await {
                Ok(p) => p,
                Err(_) => break,
            };

            {
                let guard = state.lock().unwrap();
                if guard.cancel_requested {
                    drop(permit);
                    break;
                }
            }

            let state_clone = state.clone();
            let client_clone = client.clone();
            let url = format!("{base_url}/api/audio/stream/{vid}/{book_nr}/{chapter}");
            let label = format!("{} {} {}", vid.to_uppercase(), book_nr, chapter);

            {
                let mut guard = state.lock().unwrap();
                guard.current_label = label.clone();
            }

            handles.push(tokio::spawn(async move {
                let _permit = permit;
                match download_url_to_file(&client_clone, &url, &local_path).await {
                    Ok(len) => {
                        let mut guard = state_clone.lock().unwrap();
                        guard.completed += 1;
                        guard.bytes_downloaded = guard.bytes_downloaded.saturating_add(len);
                    }
                    Err(e) => {
                        let mut guard = state_clone.lock().unwrap();
                        guard.failed += 1;
                        guard.last_error = Some(format!("{} : {}", label, e));
                    }
                }
            }));
        }

        for h in handles {
            let _ = h.await;
        }

        let mut guard = state.lock().unwrap();
        guard.active = false;
        guard.current_label = if guard.paused_low_storage {
            "En pause (espace faible)".to_string()
        } else if guard.cancel_requested {
            "Téléchargement mis en pause".to_string()
        } else {
            "Terminé".to_string()
        };
    });

    Ok(total)
}

pub fn delete_book_audio_for_version(
    db: &Database,
    version_id: &str,
    book_nr: u32,
) -> Result<usize> {
    let vid = version_id.trim().to_ascii_lowercase();
    if vid.is_empty() || vid == "ls1910" {
        return delete_book_audio(db, book_nr);
    }
    if !is_valid_audio_version_id(&vid) {
        return Ok(0);
    }
    let dir = db.data_dir.join("audio").join(&vid);
    if !dir.is_dir() {
        return Ok(0);
    }
    let prefix = format!("{book_nr:02}_");
    let mut removed = 0usize;
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with(&prefix) && name.ends_with(".mp3") {
                if std::fs::remove_file(entry.path()).is_ok() {
                    removed += 1;
                }
            }
        }
    }
    Ok(removed)
}

pub fn get_audio_stats_for_version(db: &Database, version_id: &str) -> Result<AudioStatsResponse> {
    let vid = version_id.trim().to_ascii_lowercase();
    if vid.is_empty() || vid == "ls1910" {
        let mut stats = db.get_audio_stats()?;
        stats.source_label = "Louis Segond 1910 — Serveur Sela".to_string();
        return Ok(stats);
    }
    let (_, label, _) = find_server_audio_version(&vid)
        .ok_or_else(|| anyhow!("Audio non disponible pour la version '{}'.", version_id))?;

    let book_names_map: std::collections::HashMap<u32, String> = db
        .get_books(&vid)
        .unwrap_or_default()
        .into_iter()
        .map(|b| (b.book_nr, b.name))
        .collect();

    let dir = db.data_dir.join("audio").join(&vid);
    let mut total_tracks = 0u32;
    let mut downloaded_tracks = 0u32;
    let mut total_bytes_local = 0u64;
    let mut books = Vec::with_capacity(66);

    for idx in 0..66 {
        let book_nr = (idx + 1) as u32;
        let total_chapters = STANDARD_BOOK_CHAPTERS[idx];
        let mut dl_ch = 0u32;
        let mut bytes_local = 0u64;
        for ch in 1..=total_chapters {
            let p = dir.join(format!("{book_nr:02}_{ch:03}.mp3"));
            if let Ok(m) = std::fs::metadata(&p) {
                if m.is_file() && m.len() > 10_240 {
                    dl_ch += 1;
                    bytes_local += m.len();
                }
            }
        }
        total_tracks += total_chapters;
        downloaded_tracks += dl_ch;
        total_bytes_local += bytes_local;

        let name = book_names_map
            .get(&book_nr)
            .cloned()
            .unwrap_or_else(|| crate::importer::BOOKS_FR[idx].to_string());
        let testament = if book_nr <= 39 { "AT" } else { "NT" }.to_string();
        books.push(BookAudioStats {
            book_nr,
            book_name: name,
            testament,
            total_chapters,
            downloaded_chapters: dl_ch,
            bytes_local,
        });
    }

    Ok(AudioStatsResponse {
        total_tracks,
        downloaded_tracks,
        total_bytes_local,
        source_label: format!("{label} — Serveur Sela"),
        audio_dir: dir.to_string_lossy().to_string(),
        books,
    })
}

pub fn list_available_audio_versions(db: &Database) -> Vec<serde_json::Value> {
    SERVER_AUDIO_VERSIONS
        .iter()
        .map(|(id, label, lang)| {
            let (dl, bytes) = if *id == "ls1910" {
                db.get_audio_stats()
                    .map(|s| (s.downloaded_tracks, s.total_bytes_local))
                    .unwrap_or((0, 0))
            } else {
                let dir = db.data_dir.join("audio").join(id);
                let mut count = 0u32;
                let mut sz = 0u64;
                if let Ok(entries) = std::fs::read_dir(&dir) {
                    for e in entries.flatten() {
                        if let Ok(m) = e.metadata() {
                            let name = e.file_name().to_string_lossy().to_string();
                            if m.is_file() && name.ends_with(".mp3") && m.len() > 10_240 {
                                count += 1;
                                sz += m.len();
                            }
                        }
                    }
                }
                (count, sz)
            };
            serde_json::json!({
                "version_id": id,
                "label": label,
                "language": lang,
                "total_chapters": 1189,
                "downloaded_chapters": dl,
                "total_bytes": bytes,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compute_storage_check_reserve_and_shortfall() {
        let mb = 1024 * 1024;
        // 600 Mo libres, téléchargement de 200 Mo, réserve 500 Mo => manque 100 Mo
        let res = compute_storage_check_from_values(Some((600 * mb, 10_000 * mb)), 200 * mb, 100, 20);
        assert!(res.supported);
        assert!(!res.enough_space);
        assert_eq!(res.missing_chapters, 80);
        assert_eq!(res.reserve_bytes, 500 * mb);
        assert_eq!(res.shortfall_bytes, 100 * mb);
        assert_eq!(res.remaining_after_bytes, 400 * mb);

        // 800 Mo libres, téléchargement de 200 Mo, réserve 500 Mo => OK, 600 Mo restants
        let ok_res = compute_storage_check_from_values(Some((800 * mb, 10_000 * mb)), 200 * mb, 100, 0);
        assert!(ok_res.enough_space);
        assert_eq!(ok_res.shortfall_bytes, 0);
        assert_eq!(ok_res.remaining_after_bytes, 600 * mb);

        // Plateforme non supportée => ne bloque pas
        let unsup = compute_storage_check_from_values(None, 200 * mb, 100, 0);
        assert!(!unsup.supported);
        assert!(unsup.enough_space);
    }

    #[cfg(unix)]
    #[test]
    fn test_query_available_storage_unix() {
        let res = query_available_storage(Path::new("/tmp"));
        assert!(res.is_some());
        let (avail, total) = res.unwrap();
        assert!(total > 0);
        assert!(avail <= total);
    }
}
