#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("sela-desktop est réservé à Linux (GTK3/WebKit2GTK).");
}

#[cfg(target_os = "linux")]
mod linux_app {
    use anyhow::{anyhow, Context, Result};
    use bible_core::audio::new_download_state;
    use bible_core::db::Database;
    use bible_core::resolve_data_dir;
    use bible_core::server::build_api_router;
    use std::ffi::{c_char, c_int, c_void, CString};
    use std::io::{Read, Write};
    use std::net::{SocketAddr, TcpStream};
    use std::path::{Path, PathBuf};
    use std::ptr::{null, null_mut};
    use std::sync::atomic::{AtomicPtr, Ordering};
    use std::sync::mpsc;
    use std::time::Duration;

    const RTLD_LAZY: c_int = 0x1;
    const RTLD_GLOBAL: c_int = 0x100;
    const GTK_WINDOW_TOPLEVEL: c_int = 0;
    const GTK_WIN_POS_CENTER: c_int = 1;

    static GTK_MAIN_QUIT_FN: AtomicPtr<c_void> = AtomicPtr::new(null_mut());

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct GdkRGBA {
        red: f64,
        green: f64,
        blue: f64,
        alpha: f64,
    }

    extern "C" {
        fn dlopen(filename: *const c_char, flags: c_int) -> *mut c_void;
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
    }

    extern "C" fn on_destroy(_widget: *mut c_void, _data: *mut c_void) {
        let ptr = GTK_MAIN_QUIT_FN.load(Ordering::Relaxed);
        if !ptr.is_null() {
            let quit: extern "C" fn() = unsafe { std::mem::transmute(ptr) };
            quit();
        }
    }

    fn load_lib(name: &str) -> Result<*mut c_void> {
        let c_name = CString::new(name)?;
        let handle = unsafe { dlopen(c_name.as_ptr(), RTLD_LAZY | RTLD_GLOBAL) };
        if handle.is_null() {
            return Err(anyhow!("Impossible de charger la bibliothèque système {name}"));
        }
        Ok(handle)
    }

    unsafe fn load_sym<T: Copy>(handle: *mut c_void, name: &str) -> Result<T> {
        let c_name = CString::new(name)?;
        let ptr = dlsym(handle, c_name.as_ptr());
        if ptr.is_null() {
            return Err(anyhow!("Symbole introuvable : {name}"));
        }
        Ok(std::mem::transmute_copy(&ptr))
    }

    fn is_sela_server_healthy(port: u16) -> bool {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(250)) else {
            return false;
        };
        let _ = stream.set_read_timeout(Some(Duration::from_millis(400)));
        let _ = stream.set_write_timeout(Some(Duration::from_millis(400)));
        let req = format!(
            "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
        );
        if stream.write_all(req.as_bytes()).is_err() {
            return false;
        }
        let mut buf = String::new();
        let _ = stream.read_to_string(&mut buf);
        buf.contains("200 OK") && buf.contains("\"ok\":true")
    }

    fn resolve_static_dir() -> Option<PathBuf> {
        if let Ok(raw) = std::env::var("BIBLE_DIST_DIR") {
            let p = PathBuf::from(raw);
            if p.join("index.html").exists() {
                return Some(p);
            }
        }
        let mut candidates = vec![PathBuf::from("dist"), PathBuf::from("../dist")];
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.join("dist"));
                candidates.push(dir.join("../../../dist"));
            }
        }
        candidates.into_iter().find(|p| p.join("index.html").exists())
    }

    fn resolve_icon_path() -> Option<PathBuf> {
        let mut candidates = Vec::new();
        if let Ok(raw) = std::env::var("SELA_ICON_PATH") {
            candidates.push(PathBuf::from(raw));
        }
        if let Ok(home) = std::env::var("HOME") {
            candidates.push(
                Path::new(&home).join(".local/share/icons/hicolor/128x128/apps/sela-bible.png"),
            );
        }
        candidates.push(PathBuf::from("src-tauri/icons/128x128.png"));
        candidates.push(PathBuf::from("../src-tauri/icons/128x128.png"));
        candidates.into_iter().find(|p| p.is_file())
    }

    fn ensure_backend_url() -> Result<String> {
        let preferred_port: u16 = std::env::var("BIBLE_PORT")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(3421);

        if is_sela_server_healthy(preferred_port) {
            return Ok(format!("http://127.0.0.1:{preferred_port}"));
        }

        let data_dir = resolve_data_dir();
        let static_dir = resolve_static_dir();
        let (tx, rx) = mpsc::channel::<Result<String>>();

        std::thread::Builder::new()
            .name("sela-backend".to_string())
            .spawn(move || {
                let rt = match tokio::runtime::Runtime::new() {
                    Ok(rt) => rt,
                    Err(err) => {
                        let _ = tx.send(Err(anyhow!("Erreur Tokio runtime : {err}")));
                        return;
                    }
                };
                rt.block_on(async move {
                    let db = match Database::open(&data_dir) {
                        Ok(db) => db,
                        Err(err) => {
                            let _ = tx.send(Err(err.context("Impossible d'ouvrir la base SQLite")));
                            return;
                        }
                    };
                    let app = build_api_router(db, new_download_state(), static_dir);

                    let preferred_addr = SocketAddr::from(([127, 0, 0, 1], preferred_port));
                    let listener = match tokio::net::TcpListener::bind(preferred_addr).await {
                        Ok(l) => l,
                        Err(_) => match tokio::net::TcpListener::bind(SocketAddr::from((
                            [127, 0, 0, 1],
                            0,
                        )))
                        .await
                        {
                            Ok(l) => l,
                            Err(err) => {
                                let _ = tx.send(Err(anyhow!("Impossible d'écouter en local : {err}")));
                                return;
                            }
                        },
                    };

                    let port = match listener.local_addr() {
                        Ok(addr) => addr.port(),
                        Err(err) => {
                            let _ = tx.send(Err(anyhow!("Impossible de lire le port local : {err}")));
                            return;
                        }
                    };

                    let _ = tx.send(Ok(format!("http://127.0.0.1:{port}")));
                    let _ = axum::serve(listener, app).await;
                });
            })
            .context("Impossible de démarrer le thread serveur Sela")?;

        rx.recv_timeout(Duration::from_secs(10))
            .context("Délai dépassé lors du démarrage du serveur local Sela")?
    }

    pub fn run() -> Result<()> {
        let url = ensure_backend_url()?;

        let glib = load_lib("libglib-2.0.so.0")?;
        let gobject = load_lib("libgobject-2.0.so.0")?;
        let gtk = load_lib("libgtk-3.so.0")?;
        let webkit = load_lib("libwebkit2gtk-4.1.so.0")?;

        unsafe {
            let g_set_prgname: extern "C" fn(*const c_char) = load_sym(glib, "g_set_prgname")?;
            let g_set_application_name: extern "C" fn(*const c_char) =
                load_sym(glib, "g_set_application_name")?;

            let g_object_set: extern "C" fn(*mut c_void, *const c_char, c_int, *const c_void) =
                load_sym(gobject, "g_object_set")?;
            let g_signal_connect_data: extern "C" fn(
                *mut c_void,
                *const c_char,
                extern "C" fn(*mut c_void, *mut c_void),
                *mut c_void,
                *mut c_void,
                c_int,
            ) -> usize = load_sym(gobject, "g_signal_connect_data")?;

            let gtk_init: extern "C" fn(*mut c_int, *mut *mut *mut c_char) =
                load_sym(gtk, "gtk_init")?;
            let gtk_settings_get_default: extern "C" fn() -> *mut c_void =
                load_sym(gtk, "gtk_settings_get_default")?;
            let gtk_window_new: extern "C" fn(c_int) -> *mut c_void =
                load_sym(gtk, "gtk_window_new")?;
            let gtk_window_set_title: extern "C" fn(*mut c_void, *const c_char) =
                load_sym(gtk, "gtk_window_set_title")?;
            let gtk_window_set_default_size: extern "C" fn(*mut c_void, c_int, c_int) =
                load_sym(gtk, "gtk_window_set_default_size")?;
            let gtk_window_set_position: extern "C" fn(*mut c_void, c_int) =
                load_sym(gtk, "gtk_window_set_position")?;
            let gtk_window_set_wmclass: extern "C" fn(*mut c_void, *const c_char, *const c_char) =
                load_sym(gtk, "gtk_window_set_wmclass")?;
            let gtk_window_set_icon_from_file: extern "C" fn(
                *mut c_void,
                *const c_char,
                *mut *mut c_void,
            ) -> c_int = load_sym(gtk, "gtk_window_set_icon_from_file")?;
            let gtk_container_add: extern "C" fn(*mut c_void, *mut c_void) =
                load_sym(gtk, "gtk_container_add")?;
            let gtk_widget_show_all: extern "C" fn(*mut c_void) =
                load_sym(gtk, "gtk_widget_show_all")?;
            let gtk_main: extern "C" fn() = load_sym(gtk, "gtk_main")?;
            let gtk_main_quit: extern "C" fn() = load_sym(gtk, "gtk_main_quit")?;
            GTK_MAIN_QUIT_FN.store(gtk_main_quit as *mut c_void, Ordering::Relaxed);

            let webkit_website_data_manager_new: extern "C" fn(
                *const c_char,
                *const c_char,
                *const c_char,
                *const c_char,
                *const c_void,
            ) -> *mut c_void = load_sym(webkit, "webkit_website_data_manager_new")?;
            let webkit_web_context_new_with_website_data_manager: extern "C" fn(
                *mut c_void,
            ) -> *mut c_void = load_sym(webkit, "webkit_web_context_new_with_website_data_manager")?;
            let webkit_web_view_new_with_context: extern "C" fn(*mut c_void) -> *mut c_void =
                load_sym(webkit, "webkit_web_view_new_with_context")?;
            let webkit_web_view_get_settings: extern "C" fn(*mut c_void) -> *mut c_void =
                load_sym(webkit, "webkit_web_view_get_settings")?;
            let webkit_settings_set_enable_javascript: extern "C" fn(*mut c_void, c_int) =
                load_sym(webkit, "webkit_settings_set_enable_javascript")?;
            let webkit_settings_set_enable_html5_local_storage: extern "C" fn(*mut c_void, c_int) =
                load_sym(webkit, "webkit_settings_set_enable_html5_local_storage")?;
            let webkit_settings_set_enable_smooth_scrolling: extern "C" fn(*mut c_void, c_int) =
                load_sym(webkit, "webkit_settings_set_enable_smooth_scrolling")?;
            let webkit_settings_set_enable_webaudio: extern "C" fn(*mut c_void, c_int) =
                load_sym(webkit, "webkit_settings_set_enable_webaudio")?;
            let webkit_settings_set_media_playback_requires_user_gesture: extern "C" fn(
                *mut c_void,
                c_int,
            ) = load_sym(webkit, "webkit_settings_set_media_playback_requires_user_gesture")?;
            let webkit_settings_set_javascript_can_access_clipboard: extern "C" fn(
                *mut c_void,
                c_int,
            ) = load_sym(webkit, "webkit_settings_set_javascript_can_access_clipboard")?;
            let webkit_settings_set_enable_developer_extras: extern "C" fn(*mut c_void, c_int) =
                load_sym(webkit, "webkit_settings_set_enable_developer_extras")?;
            let webkit_web_view_set_background_color: extern "C" fn(*mut c_void, *const GdkRGBA) =
                load_sym(webkit, "webkit_web_view_set_background_color")?;
            let webkit_web_view_load_uri: extern "C" fn(*mut c_void, *const c_char) =
                load_sym(webkit, "webkit_web_view_load_uri")?;

            let prgname = CString::new("sela-bible")?;
            let app_name = CString::new("Sela")?;
            g_set_prgname(prgname.as_ptr());
            g_set_application_name(app_name.as_ptr());

            let mut argc: c_int = 0;
            gtk_init(&mut argc, null_mut());

            let settings = gtk_settings_get_default();
            if !settings.is_null() {
                let dark_prop = CString::new("gtk-application-prefer-dark-theme")?;
                g_object_set(settings, dark_prop.as_ptr(), 1, null());
            }

            let window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
            let title = CString::new("Sela — Bible & Audio")?;
            gtk_window_set_title(window, title.as_ptr());
            gtk_window_set_wmclass(window, prgname.as_ptr(), prgname.as_ptr());
            gtk_window_set_default_size(window, 1280, 840);
            gtk_window_set_position(window, GTK_WIN_POS_CENTER);

            if let Some(icon_path) = resolve_icon_path() {
                if let Ok(c_icon) = CString::new(icon_path.to_string_lossy().as_bytes()) {
                    let mut err_ptr: *mut c_void = null_mut();
                    let _ = gtk_window_set_icon_from_file(window, c_icon.as_ptr(), &mut err_ptr);
                }
            }

            let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
            let data_path = Path::new(&home).join(".local/share/sela-bible/webkit-data");
            let cache_path = Path::new(&home).join(".cache/sela-bible/webkit-cache");
            let _ = std::fs::create_dir_all(&data_path);
            let _ = std::fs::create_dir_all(&cache_path);

            let prop_data = CString::new("base-data-directory")?;
            let prop_cache = CString::new("base-cache-directory")?;
            let c_data_dir = CString::new(data_path.to_string_lossy().as_bytes())?;
            let c_cache_dir = CString::new(cache_path.to_string_lossy().as_bytes())?;

            let manager = webkit_website_data_manager_new(
                prop_data.as_ptr(),
                c_data_dir.as_ptr(),
                prop_cache.as_ptr(),
                c_cache_dir.as_ptr(),
                null(),
            );
            let context = webkit_web_context_new_with_website_data_manager(manager);
            let webview = webkit_web_view_new_with_context(context);

            let wk_settings = webkit_web_view_get_settings(webview);
            if !wk_settings.is_null() {
                webkit_settings_set_enable_javascript(wk_settings, 1);
                webkit_settings_set_enable_html5_local_storage(wk_settings, 1);
                webkit_settings_set_enable_smooth_scrolling(wk_settings, 1);
                webkit_settings_set_enable_webaudio(wk_settings, 1);
                webkit_settings_set_media_playback_requires_user_gesture(wk_settings, 0);
                webkit_settings_set_javascript_can_access_clipboard(wk_settings, 1);
                let devtools = if std::env::var("SELA_DEVTOOLS").is_ok() {
                    1
                } else {
                    0
                };
                webkit_settings_set_enable_developer_extras(wk_settings, devtools);
            }

            let bg = GdkRGBA {
                red: 18.0 / 255.0,
                green: 18.0 / 255.0,
                blue: 18.0 / 255.0,
                alpha: 1.0,
            };
            webkit_web_view_set_background_color(webview, &bg);

            let sig_destroy = CString::new("destroy")?;
            g_signal_connect_data(window, sig_destroy.as_ptr(), on_destroy, null_mut(), null_mut(), 0);

            gtk_container_add(window, webview);
            let c_url = CString::new(url.as_str())?;
            webkit_web_view_load_uri(webview, c_url.as_ptr());

            gtk_widget_show_all(window);
            gtk_main();
        }

        Ok(())
    }
}

#[cfg(target_os = "linux")]
fn main() {
    if let Err(err) = linux_app::run() {
        eprintln!("Erreur Sela Desktop : {err:#}");
        std::process::exit(1);
    }
}
