use anyhow::Result;
use bible_core::audio::new_download_state;
use bible_core::db::Database;
use bible_core::resolve_data_dir;
use bible_core::server::build_api_router;
use std::net::SocketAddr;
use std::path::PathBuf;

#[tokio::main]
async fn main() -> Result<()> {
    let data_dir = resolve_data_dir();
    let db = Database::open(&data_dir)?;

    let port: u16 = std::env::var("BIBLE_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(3421);

    let static_dir = std::env::var("BIBLE_DIST_DIR")
        .ok()
        .map(PathBuf::from)
        .or_else(|| {
            let candidates = [PathBuf::from("dist"), PathBuf::from("../dist")];
            candidates.into_iter().find(|p| p.join("index.html").exists())
        });

    if let Some(ref d) = static_dir {
        println!("==> Interface statique servie depuis {:?}", d);
    } else {
        println!("==> Aucun dossier dist/ trouvé : mode API seule");
    }
    println!("==> Base SQLite : {:?}", db.path);
    println!("==> Serveur prêt : http://127.0.0.1:{}", port);

    let app = build_api_router(db, new_download_state(), static_dir);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;
    Ok(())
}
