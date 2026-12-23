fn main() {
    println!("cargo:rustc-check-cfg=cfg(has_starter_db)");
    println!("cargo:rerun-if-changed=assets/starter_bible.sqlite.gz");
    let target_os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if target_os != "android" && std::path::Path::new("assets/starter_bible.sqlite.gz").exists() {
        println!("cargo:rustc-cfg=has_starter_db");
    }
    tauri_build::build()
}
