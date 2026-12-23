fn main() {
    println!("cargo:rustc-check-cfg=cfg(has_starter_db)");
    println!("cargo:rerun-if-changed=assets/starter_bible.sqlite.gz");
    if std::path::Path::new("assets/starter_bible.sqlite.gz").exists() {
        println!("cargo:rustc-cfg=has_starter_db");
    }
    tauri_build::build()
}
