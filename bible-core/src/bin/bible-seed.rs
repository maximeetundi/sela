use anyhow::Result;
use bible_core::audio::download_chapter;
use bible_core::db::Database;
use bible_core::importer::{
    download_and_import_cross_references, install_catalog_version, sync_archive_audio_manifest,
};
use bible_core::resolve_data_dir;

#[tokio::main]
async fn main() -> Result<()> {
    let data_dir = resolve_data_dir();
    println!("==> Dossier de données : {:?}", data_dir);
    let db = Database::open(&data_dir)?;

    let initial_versions = ["ls1910", "darby", "martin", "crampon", "kjv", "web"];
    for id in initial_versions {
        print!("==> Import {}... ", id);
        let info = install_catalog_version(&db, id, None).await?;
        let books = db.get_books(&info.id)?;
        println!("OK ({} — {} livres)", info.short_name, books.len());
    }

    print!("==> Import des références croisées (OpenBible.info CC-BY)... ");
    match download_and_import_cross_references(&db).await {
        Ok(cnt) => println!("OK ({} références)", cnt),
        Err(e) => eprintln!("AVERTISSEMENT : échec références croisées ({})", e),
    }

    print!("==> Synchronisation du manifeste audio Archive.org (french_audiobible)... ");
    match sync_archive_audio_manifest(&db).await {
        Ok(cnt) => println!("OK ({} chapitres MP3 référencés)", cnt),
        Err(e) => {
            eprintln!("AVERTISSEMENT : échec manifeste audio ({}).", e);
            return Err(e);
        }
    }

    // Par défaut : 0 Mo d'audio pré-téléchargé (respecte le stockage de chaque appareil).
    // Utiliser INCLUDE_DEMO_AUDIO=1 uniquement pour pré-télécharger Jean 1 à 3 en local.
    let include_demo_audio = std::env::var("INCLUDE_DEMO_AUDIO").ok().as_deref() == Some("1");
    if include_demo_audio {
        for ch in 1..=3 {
            print!("==> Pré-téléchargement audio local : Jean {}... ", ch);
            match download_chapter(&db, 43, ch).await {
                Ok((_, sz)) => println!("OK ({:.2} Mo)", sz as f64 / (1024.0 * 1024.0)),
                Err(e) => eprintln!("ignoré ({})", e),
            }
        }
    }

    let stats = db.get_audio_stats()?;
    println!(
        "\nTerminé ! {} chapitres audio référencés, {} déjà en local ({:.2} Mo).",
        stats.total_tracks,
        stats.downloaded_tracks,
        stats.total_bytes_local as f64 / (1024.0 * 1024.0)
    );
    Ok(())
}
