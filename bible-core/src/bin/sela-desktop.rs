#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("sela-desktop est réservé à Linux (GTK3/WebKit2GTK).");
}

#[cfg(target_os = "linux")]
mod linux_app {
    use anyhow::{anyhow, Context, Result};
    use bible_core::audio::new_download_state;
    use bible_core::db::Database;
    use bible_core::server::build_api_router_with_desktop_hooks;
    use bible_core::{resolve_data_dir, DesktopMediaState};
    use std::collections::HashMap;
    use std::ffi::{c_char, c_int, c_void, CString};
    use std::io::{Read, Write};
    use std::net::{SocketAddr, TcpStream};
    use std::path::{Path, PathBuf};
    use std::process::Command;
    use std::ptr::{null, null_mut};
    use std::sync::atomic::{AtomicBool, AtomicPtr, Ordering};
    use std::sync::{mpsc, Arc, Mutex};
    use std::time::{Duration, Instant};
    use tokio::sync::mpsc as tokio_mpsc;
    use zbus::object_server::SignalEmitter;
    use zbus::zvariant::{ObjectPath, Value};

    const RTLD_LAZY: c_int = 0x1;
    const RTLD_GLOBAL: c_int = 0x100;
    const GTK_WINDOW_TOPLEVEL: c_int = 0;
    const GTK_WIN_POS_CENTER: c_int = 1;
    const APP_INDICATOR_CATEGORY_APPLICATION_STATUS: c_int = 0;
    const APP_INDICATOR_STATUS_ACTIVE: c_int = 1;
    const G_SOURCE_REMOVE: c_int = 0;

    static GTK_MAIN_QUIT_FN: AtomicPtr<c_void> = AtomicPtr::new(null_mut());
    static GTK_WIDGET_SHOW_FN: AtomicPtr<c_void> = AtomicPtr::new(null_mut());
    static GTK_WIDGET_HIDE_FN: AtomicPtr<c_void> = AtomicPtr::new(null_mut());
    static GTK_WINDOW_PRESENT_FN: AtomicPtr<c_void> = AtomicPtr::new(null_mut());
    static GTK_MENU_ITEM_SET_LABEL_FN: AtomicPtr<c_void> = AtomicPtr::new(null_mut());
    static G_IDLE_ADD_FN: AtomicPtr<c_void> = AtomicPtr::new(null_mut());
    static WEBKIT_RUN_JS_FN: AtomicPtr<c_void> = AtomicPtr::new(null_mut());

    static MAIN_WINDOW_PTR: AtomicPtr<c_void> = AtomicPtr::new(null_mut());
    static MAIN_WEBVIEW_PTR: AtomicPtr<c_void> = AtomicPtr::new(null_mut());
    static TRAY_STATUS_ITEM_PTR: AtomicPtr<c_void> = AtomicPtr::new(null_mut());
    static TRAY_PLAY_PAUSE_ITEM_PTR: AtomicPtr<c_void> = AtomicPtr::new(null_mut());

    static IS_AUDIO_PLAYING: AtomicBool = AtomicBool::new(false);
    static FORCE_QUIT: AtomicBool = AtomicBool::new(false);
    static TRAY_AVAILABLE: AtomicBool = AtomicBool::new(false);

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

    type GSourceFunc = extern "C" fn(*mut c_void) -> c_int;
    type GIdleAddFn = extern "C" fn(GSourceFunc, *mut c_void) -> u32;
    type GtkWidgetFn = extern "C" fn(*mut c_void);
    type GtkMenuItemSetLabelFn = extern "C" fn(*mut c_void, *const c_char);
    type WebkitRunJsFn = extern "C" fn(*mut c_void, *const c_char, *mut c_void, *mut c_void, *mut c_void);

    struct TrayLabelsUpdate {
        status_text: String,
        play_pause_text: String,
    }

    fn schedule_on_gtk(func: GSourceFunc, data: *mut c_void) {
        let ptr = G_IDLE_ADD_FN.load(Ordering::Acquire);
        if !ptr.is_null() {
            let idle_add: GIdleAddFn = unsafe { std::mem::transmute(ptr) };
            idle_add(func, data);
        }
    }

    extern "C" fn idle_show_window(_data: *mut c_void) -> c_int {
        let win = MAIN_WINDOW_PTR.load(Ordering::Acquire);
        let show_ptr = GTK_WIDGET_SHOW_FN.load(Ordering::Acquire);
        let present_ptr = GTK_WINDOW_PRESENT_FN.load(Ordering::Acquire);
        if !win.is_null() {
            if !show_ptr.is_null() {
                let show_fn: GtkWidgetFn = unsafe { std::mem::transmute(show_ptr) };
                show_fn(win);
            }
            if !present_ptr.is_null() {
                let present_fn: GtkWidgetFn = unsafe { std::mem::transmute(present_ptr) };
                present_fn(win);
            }
        }
        G_SOURCE_REMOVE
    }

    extern "C" fn idle_quit_app(_data: *mut c_void) -> c_int {
        FORCE_QUIT.store(true, Ordering::SeqCst);
        let ptr = GTK_MAIN_QUIT_FN.load(Ordering::Acquire);
        if !ptr.is_null() {
            let quit: extern "C" fn() = unsafe { std::mem::transmute(ptr) };
            quit();
        }
        G_SOURCE_REMOVE
    }

    extern "C" fn idle_run_js(data: *mut c_void) -> c_int {
        if data.is_null() {
            return G_SOURCE_REMOVE;
        }
        let js_box = unsafe { Box::from_raw(data as *mut String) };
        let wv = MAIN_WEBVIEW_PTR.load(Ordering::Acquire);
        let run_ptr = WEBKIT_RUN_JS_FN.load(Ordering::Acquire);
        if !wv.is_null() && !run_ptr.is_null() {
            if let Ok(c_js) = CString::new(js_box.as_str()) {
                let run_js: WebkitRunJsFn = unsafe { std::mem::transmute(run_ptr) };
                run_js(wv, c_js.as_ptr(), null_mut(), null_mut(), null_mut());
            }
        }
        G_SOURCE_REMOVE
    }

    extern "C" fn idle_update_tray_labels(data: *mut c_void) -> c_int {
        if data.is_null() {
            return G_SOURCE_REMOVE;
        }
        let upd = unsafe { Box::from_raw(data as *mut TrayLabelsUpdate) };
        let set_lbl_ptr = GTK_MENU_ITEM_SET_LABEL_FN.load(Ordering::Acquire);
        if !set_lbl_ptr.is_null() {
            let set_lbl: GtkMenuItemSetLabelFn = unsafe { std::mem::transmute(set_lbl_ptr) };
            let status_item = TRAY_STATUS_ITEM_PTR.load(Ordering::Acquire);
            if !status_item.is_null() {
                if let Ok(c_text) = CString::new(upd.status_text.as_str()) {
                    set_lbl(status_item, c_text.as_ptr());
                }
            }
            let pp_item = TRAY_PLAY_PAUSE_ITEM_PTR.load(Ordering::Acquire);
            if !pp_item.is_null() {
                if let Ok(c_pp) = CString::new(upd.play_pause_text.as_str()) {
                    set_lbl(pp_item, c_pp.as_ptr());
                }
            }
        }
        G_SOURCE_REMOVE
    }

    fn show_window_async() {
        schedule_on_gtk(idle_show_window, null_mut());
    }

    fn quit_app_async() {
        schedule_on_gtk(idle_quit_app, null_mut());
    }

    fn dispatch_media_js(action: &str, value: Option<f64>) {
        let js = match value {
            Some(v) => format!(
                "window.__selaMediaAction && window.__selaMediaAction('{action}', {v});"
            ),
            None => format!("window.__selaMediaAction && window.__selaMediaAction('{action}');"),
        };
        let ptr = Box::into_raw(Box::new(js)) as *mut c_void;
        schedule_on_gtk(idle_run_js, ptr);
    }

    fn send_background_notification() {
        let _ = Command::new("notify-send")
            .args([
                "-a",
                "Sela",
                "-i",
                "sela-bible",
                "Sela continue en arrière-plan",
                "La Bible audio continue de jouer. Utilise l'icône Sela dans la barre système pour rouvrir ou contrôler la lecture.",
            ])
            .spawn();
    }

    extern "C" fn on_delete_event(
        window: *mut c_void,
        _event: *mut c_void,
        _data: *mut c_void,
    ) -> c_int {
        if !FORCE_QUIT.load(Ordering::SeqCst)
            && IS_AUDIO_PLAYING.load(Ordering::SeqCst)
            && TRAY_AVAILABLE.load(Ordering::SeqCst)
        {
            let hide_ptr = GTK_WIDGET_HIDE_FN.load(Ordering::Acquire);
            if !hide_ptr.is_null() {
                let hide_fn: GtkWidgetFn = unsafe { std::mem::transmute(hide_ptr) };
                hide_fn(window);
                send_background_notification();
                return 1; // TRUE : conserve la fenêtre cachée et laisse l'audio jouer
            }
        }
        0 // FALSE : ferme normalement
    }

    extern "C" fn on_destroy(_widget: *mut c_void, _data: *mut c_void) {
        let ptr = GTK_MAIN_QUIT_FN.load(Ordering::Relaxed);
        if !ptr.is_null() {
            let quit: extern "C" fn() = unsafe { std::mem::transmute(ptr) };
            quit();
        }
    }

    extern "C" fn on_tray_show(_item: *mut c_void, _data: *mut c_void) {
        idle_show_window(null_mut());
    }

    extern "C" fn on_tray_toggle(_item: *mut c_void, _data: *mut c_void) {
        dispatch_media_js("toggle", None);
    }

    extern "C" fn on_tray_prev(_item: *mut c_void, _data: *mut c_void) {
        dispatch_media_js("prev", None);
    }

    extern "C" fn on_tray_seek_back(_item: *mut c_void, _data: *mut c_void) {
        dispatch_media_js("seek_back", Some(10.0));
    }

    extern "C" fn on_tray_seek_fwd(_item: *mut c_void, _data: *mut c_void) {
        dispatch_media_js("seek_fwd", Some(10.0));
    }

    extern "C" fn on_tray_next(_item: *mut c_void, _data: *mut c_void) {
        dispatch_media_js("next", None);
    }

    extern "C" fn on_tray_quit(_item: *mut c_void, _data: *mut c_void) {
        FORCE_QUIT.store(true, Ordering::SeqCst);
        let ptr = GTK_MAIN_QUIT_FN.load(Ordering::Acquire);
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

    fn http_local_request(port: u16, method: &str, path: &str) -> Option<String> {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(250)).ok()?;
        let _ = stream.set_read_timeout(Some(Duration::from_millis(450)));
        let _ = stream.set_write_timeout(Some(Duration::from_millis(450)));
        let req = format!(
            "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        );
        stream.write_all(req.as_bytes()).ok()?;
        let mut buf = String::new();
        let _ = stream.read_to_string(&mut buf);
        Some(buf)
    }

    fn is_sela_server_healthy(port: u16) -> bool {
        let Some(buf) = http_local_request(port, "GET", "/api/health") else {
            return false;
        };
        buf.contains("200 OK") && buf.contains("\"ok\":true")
    }

    fn try_raise_existing_instance(port: u16) -> bool {
        let Some(buf) = http_local_request(port, "POST", "/api/desktop/window/show") else {
            return false;
        };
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

    fn resolve_art_url() -> Option<String> {
        let mut candidates = Vec::new();
        if let Ok(home) = std::env::var("HOME") {
            candidates.push(
                Path::new(&home).join(".local/share/icons/hicolor/512x512/apps/sela-bible.png"),
            );
            candidates.push(
                Path::new(&home).join(".local/share/icons/hicolor/128x128/apps/sela-bible.png"),
            );
        }
        candidates.push(PathBuf::from("public/icon.png"));
        candidates.push(PathBuf::from("src-tauri/icons/icon.png"));
        candidates
            .into_iter()
            .find(|p| p.is_file())
            .map(|p| format!("file://{}", p.to_string_lossy()))
    }

    #[derive(Clone)]
    struct SharedMprisSnapshot {
        state: DesktopMediaState,
        updated_at: Instant,
        art_url: String,
    }

    impl SharedMprisSnapshot {
        fn extrapolated_position_us(&self) -> i64 {
            let base_us = (self.state.position_ms as i64).saturating_mul(1000);
            if !self.state.active || !self.state.playing {
                return base_us;
            }
            let elapsed_us = self.updated_at.elapsed().as_micros() as f64;
            let rate = self.state.playback_rate.clamp(0.5, 3.5);
            let est = base_us.saturating_add((elapsed_us * rate) as i64);
            let max_us = (self.state.duration_ms as i64).saturating_mul(1000);
            if max_us > 0 {
                est.min(max_us)
            } else {
                est
            }
        }
    }

    struct MprisRoot;

    #[zbus::interface(name = "org.mpris.MediaPlayer2")]
    impl MprisRoot {
        #[zbus(property)]
        fn can_quit(&self) -> bool {
            true
        }

        #[zbus(property)]
        fn can_raise(&self) -> bool {
            true
        }

        #[zbus(property)]
        fn has_track_list(&self) -> bool {
            false
        }

        #[zbus(property)]
        fn identity(&self) -> &str {
            "Sela"
        }

        #[zbus(property)]
        fn desktop_entry(&self) -> &str {
            "sela-bible"
        }

        #[zbus(property)]
        fn supported_uri_schemes(&self) -> Vec<String> {
            vec!["https".to_string(), "http".to_string()]
        }

        #[zbus(property)]
        fn supported_mime_types(&self) -> Vec<String> {
            vec!["audio/mpeg".to_string()]
        }

        fn raise(&self) {
            show_window_async();
        }

        fn quit(&self) {
            quit_app_async();
        }
    }

    struct MprisPlayer {
        snap: Arc<Mutex<SharedMprisSnapshot>>,
    }

    #[zbus::interface(name = "org.mpris.MediaPlayer2.Player")]
    impl MprisPlayer {
        #[zbus(property)]
        fn playback_status(&self) -> String {
            let guard = self.snap.lock().unwrap();
            if !guard.state.active {
                "Stopped".to_string()
            } else if guard.state.playing {
                "Playing".to_string()
            } else {
                "Paused".to_string()
            }
        }

        #[zbus(property)]
        fn rate(&self) -> f64 {
            let guard = self.snap.lock().unwrap();
            if guard.state.playback_rate > 0.0 {
                guard.state.playback_rate
            } else {
                1.0
            }
        }

        #[zbus(property)]
        fn metadata(&self) -> HashMap<String, Value<'static>> {
            let guard = self.snap.lock().unwrap();
            let mut map: HashMap<String, Value<'static>> = HashMap::new();
            let track_id = ObjectPath::try_from("/org/sela/bible/track/current")
                .unwrap()
                .to_owned();
            map.insert("mpris:trackid".to_string(), Value::from(track_id));

            let title = if guard.state.title.trim().is_empty() {
                "Sela — Bible & Audio".to_string()
            } else {
                guard.state.title.clone()
            };
            let artist = if guard.state.subtitle.trim().is_empty() {
                "Sela".to_string()
            } else {
                guard.state.subtitle.clone()
            };

            map.insert("xesam:title".to_string(), Value::from(title));
            map.insert(
                "xesam:artist".to_string(),
                Value::from(vec![artist]),
            );
            map.insert(
                "xesam:album".to_string(),
                Value::from("Sela — Bible & Audio".to_string()),
            );

            if guard.state.duration_ms > 0 {
                let len_us = (guard.state.duration_ms as i64).saturating_mul(1000);
                map.insert("mpris:length".to_string(), Value::from(len_us));
            }
            if !guard.art_url.is_empty() {
                map.insert(
                    "mpris:artUrl".to_string(),
                    Value::from(guard.art_url.clone()),
                );
            }
            map
        }

        #[zbus(property)]
        fn position(&self) -> i64 {
            self.snap.lock().unwrap().extrapolated_position_us()
        }

        #[zbus(property)]
        fn minimum_rate(&self) -> f64 {
            0.5
        }

        #[zbus(property)]
        fn maximum_rate(&self) -> f64 {
            3.0
        }

        #[zbus(property)]
        fn can_go_next(&self) -> bool {
            true
        }

        #[zbus(property)]
        fn can_go_previous(&self) -> bool {
            true
        }

        #[zbus(property)]
        fn can_play(&self) -> bool {
            true
        }

        #[zbus(property)]
        fn can_pause(&self) -> bool {
            true
        }

        #[zbus(property)]
        fn can_seek(&self) -> bool {
            true
        }

        #[zbus(property)]
        fn can_control(&self) -> bool {
            true
        }

        fn next(&self) {
            dispatch_media_js("next", None);
        }

        fn previous(&self) {
            dispatch_media_js("prev", None);
        }

        fn pause(&self) {
            dispatch_media_js("pause", None);
        }

        fn play_pause(&self) {
            dispatch_media_js("toggle", None);
        }

        fn stop(&self) {
            dispatch_media_js("stop", None);
        }

        fn play(&self) {
            dispatch_media_js("play", None);
        }

        fn seek(&self, offset_us: i64) {
            let delta_sec = offset_us as f64 / 1_000_000.0;
            if delta_sec >= 0.0 {
                dispatch_media_js("seek_fwd", Some(delta_sec));
            } else {
                dispatch_media_js("seek_back", Some(-delta_sec));
            }
        }

        fn set_position(&self, _track_id: ObjectPath<'_>, position_us: i64) {
            let pos_ms = (position_us.max(0) as f64) / 1000.0;
            dispatch_media_js("seek_to", Some(pos_ms));
        }

        #[zbus(signal)]
        async fn seeked(emitter: &SignalEmitter<'_>, position: i64) -> zbus::Result<()>;
    }

    async fn run_mpris_server(mut rx: tokio_mpsc::UnboundedReceiver<DesktopMediaState>) {
        let snap = Arc::new(Mutex::new(SharedMprisSnapshot {
            state: DesktopMediaState::default(),
            updated_at: Instant::now(),
            art_url: resolve_art_url().unwrap_or_default(),
        }));

        let conn = match zbus::connection::Builder::session() {
            Ok(b) => match b
                .name("org.mpris.MediaPlayer2.sela")
                .and_then(|b| b.serve_at("/org/mpris/MediaPlayer2", MprisRoot))
                .and_then(|b| {
                    b.serve_at(
                        "/org/mpris/MediaPlayer2",
                        MprisPlayer {
                            snap: Arc::clone(&snap),
                        },
                    )
                }) {
                Ok(b) => match b.build().await {
                    Ok(c) => c,
                    Err(err) => {
                        eprintln!("MPRIS2 indisponible : {err}");
                        return;
                    }
                },
                Err(err) => {
                    eprintln!("MPRIS2 config invalide : {err}");
                    return;
                }
            },
            Err(err) => {
                eprintln!("Session D-Bus indisponible : {err}");
                return;
            }
        };

        let Ok(iface_ref) = conn
            .object_server()
            .interface::<_, MprisPlayer>("/org/mpris/MediaPlayer2")
            .await
        else {
            return;
        };

        while let Some(next_state) = rx.recv().await {
            let pos_changed = {
                let mut g = snap.lock().unwrap();
                let old_pos = g.extrapolated_position_us();
                let new_pos = (next_state.position_ms as i64).saturating_mul(1000);
                let jumped = (new_pos - old_pos).abs() > 2_000_000;
                g.state = next_state;
                g.updated_at = Instant::now();
                (jumped, new_pos)
            };

            let player = iface_ref.get().await;
            let emitter = iface_ref.signal_emitter();
            let _ = player.playback_status_changed(emitter).await;
            let _ = player.metadata_changed(emitter).await;
            let _ = player.rate_changed(emitter).await;
            if pos_changed.0 {
                let _ = MprisPlayer::seeked(emitter, pos_changed.1).await;
            }
        }
    }

    fn setup_tray_icon(gtk: *mut c_void, gobject: *mut c_void) {
        let appind = load_lib("libayatana-appindicator3.so.1")
            .or_else(|_| load_lib("libappindicator3.so.1"));
        let Ok(appind) = appind else {
            eprintln!("AppIndicator indisponible : lecture arrière-plan sans icône tray.");
            return;
        };

        unsafe {
            let Ok(g_signal_connect_data): Result<
                extern "C" fn(
                    *mut c_void,
                    *const c_char,
                    extern "C" fn(*mut c_void, *mut c_void),
                    *mut c_void,
                    *mut c_void,
                    c_int,
                ) -> usize,
            > = load_sym(gobject, "g_signal_connect_data") else {
                return;
            };

            let (
                Ok(gtk_menu_new),
                Ok(gtk_menu_item_new_with_label),
                Ok(gtk_separator_menu_item_new),
                Ok(gtk_menu_shell_append),
                Ok(gtk_widget_set_sensitive),
                Ok(gtk_widget_show_all),
            ) = (
                load_sym::<extern "C" fn() -> *mut c_void>(gtk, "gtk_menu_new"),
                load_sym::<extern "C" fn(*const c_char) -> *mut c_void>(
                    gtk,
                    "gtk_menu_item_new_with_label",
                ),
                load_sym::<extern "C" fn() -> *mut c_void>(gtk, "gtk_separator_menu_item_new"),
                load_sym::<extern "C" fn(*mut c_void, *mut c_void)>(gtk, "gtk_menu_shell_append"),
                load_sym::<extern "C" fn(*mut c_void, c_int)>(gtk, "gtk_widget_set_sensitive"),
                load_sym::<extern "C" fn(*mut c_void)>(gtk, "gtk_widget_show_all"),
            ) else {
                return;
            };

            let (
                Ok(app_indicator_new_with_path),
                Ok(app_indicator_set_status),
                Ok(app_indicator_set_title),
                Ok(app_indicator_set_menu),
            ) = (
                load_sym::<
                    extern "C" fn(*const c_char, *const c_char, c_int, *const c_char) -> *mut c_void,
                >(appind, "app_indicator_new_with_path"),
                load_sym::<extern "C" fn(*mut c_void, c_int)>(appind, "app_indicator_set_status"),
                load_sym::<extern "C" fn(*mut c_void, *const c_char)>(
                    appind,
                    "app_indicator_set_title",
                ),
                load_sym::<extern "C" fn(*mut c_void, *mut c_void)>(
                    appind,
                    "app_indicator_set_menu",
                ),
            ) else {
                return;
            };

            let icon_theme_path = resolve_icon_path()
                .and_then(|p| p.parent().map(|d| d.to_string_lossy().to_string()))
                .unwrap_or_else(|| "/usr/share/icons".to_string());
            let c_id = CString::new("sela-bible").unwrap();
            let c_icon_name = CString::new("sela-bible").unwrap();
            let c_theme_path = CString::new(icon_theme_path).unwrap();
            let c_title = CString::new("Sela — Bible & Audio").unwrap();

            let indicator = app_indicator_new_with_path(
                c_id.as_ptr(),
                c_icon_name.as_ptr(),
                APP_INDICATOR_CATEGORY_APPLICATION_STATUS,
                c_theme_path.as_ptr(),
            );
            if indicator.is_null() {
                return;
            }
            app_indicator_set_title(indicator, c_title.as_ptr());
            app_indicator_set_status(indicator, APP_INDICATOR_STATUS_ACTIVE);

            let menu = gtk_menu_new();
            let sig_activate = CString::new("activate").unwrap();

            let status_item =
                gtk_menu_item_new_with_label(CString::new("Sela — Bible & Audio").unwrap().as_ptr());
            gtk_widget_set_sensitive(status_item, 0);
            gtk_menu_shell_append(menu, status_item);
            TRAY_STATUS_ITEM_PTR.store(status_item, Ordering::Release);

            gtk_menu_shell_append(menu, gtk_separator_menu_item_new());

            let open_item =
                gtk_menu_item_new_with_label(CString::new("Ouvrir Sela").unwrap().as_ptr());
            g_signal_connect_data(open_item, sig_activate.as_ptr(), on_tray_show, null_mut(), null_mut(), 0);
            gtk_menu_shell_append(menu, open_item);

            let pp_item =
                gtk_menu_item_new_with_label(CString::new("Lecture / Pause").unwrap().as_ptr());
            g_signal_connect_data(pp_item, sig_activate.as_ptr(), on_tray_toggle, null_mut(), null_mut(), 0);
            gtk_menu_shell_append(menu, pp_item);
            TRAY_PLAY_PAUSE_ITEM_PTR.store(pp_item, Ordering::Release);

            let prev_item = gtk_menu_item_new_with_label(
                CString::new("Chapitre précédent").unwrap().as_ptr(),
            );
            g_signal_connect_data(prev_item, sig_activate.as_ptr(), on_tray_prev, null_mut(), null_mut(), 0);
            gtk_menu_shell_append(menu, prev_item);

            let back_item =
                gtk_menu_item_new_with_label(CString::new("Reculer 10 s").unwrap().as_ptr());
            g_signal_connect_data(back_item, sig_activate.as_ptr(), on_tray_seek_back, null_mut(), null_mut(), 0);
            gtk_menu_shell_append(menu, back_item);

            let fwd_item =
                gtk_menu_item_new_with_label(CString::new("Avancer 10 s").unwrap().as_ptr());
            g_signal_connect_data(fwd_item, sig_activate.as_ptr(), on_tray_seek_fwd, null_mut(), null_mut(), 0);
            gtk_menu_shell_append(menu, fwd_item);

            let next_item =
                gtk_menu_item_new_with_label(CString::new("Chapitre suivant").unwrap().as_ptr());
            g_signal_connect_data(next_item, sig_activate.as_ptr(), on_tray_next, null_mut(), null_mut(), 0);
            gtk_menu_shell_append(menu, next_item);

            gtk_menu_shell_append(menu, gtk_separator_menu_item_new());

            let quit_item =
                gtk_menu_item_new_with_label(CString::new("Quitter Sela").unwrap().as_ptr());
            g_signal_connect_data(quit_item, sig_activate.as_ptr(), on_tray_quit, null_mut(), null_mut(), 0);
            gtk_menu_shell_append(menu, quit_item);

            gtk_widget_show_all(menu);
            app_indicator_set_menu(indicator, menu);
            TRAY_AVAILABLE.store(true, Ordering::SeqCst);
            let _ = indicator;
        }
    }

    enum BackendStart {
        Url(String),
        RaisedExisting,
    }

    fn ensure_backend_url() -> Result<BackendStart> {
        let preferred_port: u16 = std::env::var("BIBLE_PORT")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(3421);

        if is_sela_server_healthy(preferred_port) {
            if try_raise_existing_instance(preferred_port) {
                return Ok(BackendStart::RaisedExisting);
            }
            return Ok(BackendStart::Url(format!("http://127.0.0.1:{preferred_port}")));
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

                    let (mpris_tx, mpris_rx) = tokio_mpsc::unbounded_channel::<DesktopMediaState>();
                    tokio::spawn(run_mpris_server(mpris_rx));

                    let media_cb: bible_core::DesktopMediaCallback = Arc::new(move |state| {
                        IS_AUDIO_PLAYING.store(state.active && state.playing, Ordering::SeqCst);
                        let status_text = if !state.active {
                            "Sela — Bible & Audio".to_string()
                        } else {
                            let sym = if state.playing { "▶" } else { "⏸" };
                            if state.subtitle.trim().is_empty() {
                                format!("{sym} {}", state.title)
                            } else {
                                format!("{sym} {} • {}", state.title, state.subtitle)
                            }
                        };
                        let play_pause_text = if state.active && state.playing {
                            "Pause".to_string()
                        } else {
                            "Lecture".to_string()
                        };
                        let upd = Box::new(TrayLabelsUpdate {
                            status_text,
                            play_pause_text,
                        });
                        schedule_on_gtk(idle_update_tray_labels, Box::into_raw(upd) as *mut c_void);
                        let _ = mpris_tx.send(state);
                    });

                    let show_cb: bible_core::DesktopShowWindowCallback = Arc::new(|| {
                        show_window_async();
                    });

                    let app = build_api_router_with_desktop_hooks(
                        db,
                        new_download_state(),
                        static_dir,
                        Some(media_cb),
                        Some(show_cb),
                    );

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

        let url = rx
            .recv_timeout(Duration::from_secs(10))
            .context("Délai dépassé lors du démarrage du serveur local Sela")??;
        Ok(BackendStart::Url(url))
    }

    pub fn run() -> Result<()> {
        let url = match ensure_backend_url()? {
            BackendStart::RaisedExisting => return Ok(()),
            BackendStart::Url(u) => u,
        };

        let glib = load_lib("libglib-2.0.so.0")?;
        let gobject = load_lib("libgobject-2.0.so.0")?;
        let gtk = load_lib("libgtk-3.so.0")?;
        let webkit = load_lib("libwebkit2gtk-4.1.so.0")?;

        unsafe {
            let g_set_prgname: extern "C" fn(*const c_char) = load_sym(glib, "g_set_prgname")?;
            let g_set_application_name: extern "C" fn(*const c_char) =
                load_sym(glib, "g_set_application_name")?;
            let g_idle_add: GIdleAddFn = load_sym(glib, "g_idle_add")?;
            G_IDLE_ADD_FN.store(g_idle_add as *mut c_void, Ordering::Release);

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
            let g_signal_connect_delete: extern "C" fn(
                *mut c_void,
                *const c_char,
                extern "C" fn(*mut c_void, *mut c_void, *mut c_void) -> c_int,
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
            let gtk_window_present: GtkWidgetFn = load_sym(gtk, "gtk_window_present")?;
            let gtk_widget_show: GtkWidgetFn = load_sym(gtk, "gtk_widget_show")?;
            let gtk_widget_hide: GtkWidgetFn = load_sym(gtk, "gtk_widget_hide")?;
            let gtk_menu_item_set_label: GtkMenuItemSetLabelFn =
                load_sym(gtk, "gtk_menu_item_set_label")?;
            let gtk_container_add: extern "C" fn(*mut c_void, *mut c_void) =
                load_sym(gtk, "gtk_container_add")?;
            let gtk_widget_show_all: extern "C" fn(*mut c_void) =
                load_sym(gtk, "gtk_widget_show_all")?;
            let gtk_main: extern "C" fn() = load_sym(gtk, "gtk_main")?;
            let gtk_main_quit: extern "C" fn() = load_sym(gtk, "gtk_main_quit")?;

            GTK_MAIN_QUIT_FN.store(gtk_main_quit as *mut c_void, Ordering::Release);
            GTK_WIDGET_SHOW_FN.store(gtk_widget_show as *mut c_void, Ordering::Release);
            GTK_WIDGET_HIDE_FN.store(gtk_widget_hide as *mut c_void, Ordering::Release);
            GTK_WINDOW_PRESENT_FN.store(gtk_window_present as *mut c_void, Ordering::Release);
            GTK_MENU_ITEM_SET_LABEL_FN.store(gtk_menu_item_set_label as *mut c_void, Ordering::Release);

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
            let webkit_run_js: WebkitRunJsFn = load_sym(webkit, "webkit_web_view_run_javascript")?;
            WEBKIT_RUN_JS_FN.store(webkit_run_js as *mut c_void, Ordering::Release);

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
            MAIN_WINDOW_PTR.store(window, Ordering::Release);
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
            MAIN_WEBVIEW_PTR.store(webview, Ordering::Release);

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

            setup_tray_icon(gtk, gobject);

            let sig_delete = CString::new("delete-event")?;
            g_signal_connect_delete(window, sig_delete.as_ptr(), on_delete_event, null_mut(), null_mut(), 0);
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
