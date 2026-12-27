use crate::db::Database;
use crate::{DownloadState, SharedDownloadState};
use anyhow::{anyhow, Context, Result};
use futures_util::StreamExt;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::sync::Semaphore;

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
