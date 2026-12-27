use crate::db::Database;
use crate::{AudioStatsResponse, BookAudioStats, DownloadState, SharedDownloadState};
use anyhow::{anyhow, Context, Result};
use futures_util::StreamExt;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::sync::Semaphore;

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

async fn download_url_to_file(
    client: &reqwest::Client,
    url: &str,
    final_path: &PathBuf,
) -> Result<u64> {
    let part_path = final_path.with_extension("mp3.part");
    let resp = client
        .get(url)
        .send()
        .await
        .with_context(|| format!("Échec connexion audio {}", url))?;

    if !resp.status().is_success() {
        return Err(anyhow!("HTTP {} lors du téléchargement de {}", resp.status(), url));
    }

    let mut file = tokio::fs::File::create(&part_path)
        .await
        .with_context(|| format!("Impossible de créer {:?}", part_path))?;
    let mut stream = resp.bytes_stream();
    let mut total_bytes = 0u64;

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

/// Lance un téléchargement groupé asynchrone (concurrence max = 3) pour une liste de livres.
pub fn start_batch_download(
    db: Database,
    state: SharedDownloadState,
    mut book_nrs: Vec<u32>,
) -> Result<u32> {
    {
        let guard = state.lock().unwrap();
        if guard.active {
            return Err(anyhow!("Un téléchargement est déjà en cours"));
        }
    }

    if book_nrs.is_empty() {
        book_nrs = db.get_all_book_nrs()?;
    }

    let tracks = db.get_tracks_for_books(&book_nrs)?;
    let total = tracks.len() as u32;
    if total == 0 {
        return Err(anyhow!("Aucune piste audio à télécharger (manifeste vide ?)"));
    }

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
        guard.current_label = if guard.cancel_requested {
            "Téléchargement annulé".to_string()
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

    let client = build_audio_client()?;
    let url = format!("{}/api/audio/stream/{}/{}/{}", sela_audio_base_url(), vid, book_nr, chapter);
    let len = download_url_to_file(&client, &url, &final_path).await?;
    Ok((final_path, len))
}

pub fn start_batch_download_for_version(
    db: Database,
    state: SharedDownloadState,
    version_id: String,
    mut book_nrs: Vec<u32>,
) -> Result<u32> {
    let vid = version_id.trim().to_ascii_lowercase();
    if vid.is_empty() || vid == "ls1910" {
        return start_batch_download(db, state, book_nrs);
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
                    Ok(_) => {
                        let mut guard = state_clone.lock().unwrap();
                        guard.completed += 1;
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
        guard.current_label = if guard.cancel_requested {
            "Téléchargement annulé".to_string()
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
