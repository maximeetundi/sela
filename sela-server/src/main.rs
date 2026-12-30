mod admin;
mod ai_gateway;
mod auth;
mod billing;
mod catalog;
mod config;
mod error;
mod state;
mod sync;

use crate::config::Config;
use crate::state::{AiSearchCache, AppState};
use axum::http::header::{AUTHORIZATION, CONTENT_TYPE};
use axum::http::{HeaderValue, Method};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use chrono::Utc;
use sqlx::postgres::PgPoolOptions;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use tower_http::cors::{Any, CorsLayer};
use tracing_subscriber::EnvFilter;

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({
        "ok": true,
        "service": "sela-server",
        "version": env!("CARGO_PKG_VERSION"),
    }))
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new("sela_server=info,tower_http=info")),
        )
        .init();

    let config = Arc::new(Config::from_env()?);

    tracing::info!("Connexion à PostgreSQL (pool max 50)...");
    let pool = PgPoolOptions::new()
        .max_connections(50)
        .min_connections(4)
        .acquire_timeout(Duration::from_secs(10))
        .idle_timeout(Duration::from_secs(300))
        .max_lifetime(Duration::from_secs(1800))
        .connect(&config.database_url)
        .await?;

    tracing::info!("Application des migrations PostgreSQL...");
    sqlx::migrate!("./migrations").run(&pool).await?;

    let http_client = reqwest::Client::builder()
        .pool_max_idle_per_host(32)
        .tcp_keepalive(Duration::from_secs(60))
        .timeout(Duration::from_secs(30))
        .build()?;

    let bible_dir = std::env::var("BIBLE_DATA_DIR").unwrap_or_else(|_| "/app/data".to_string());
    let bible_db_path = std::path::Path::new(&bible_dir).join("bible.sqlite");
    let bible_db = if bible_db_path.is_file() {
        match bible_core::db::Database::open(&bible_dir) {
            Ok(db) => {
                tracing::info!("API biblique publique activée depuis {:?}", bible_db_path);
                Some(db)
            }
            Err(err) => {
                tracing::warn!(
                    "Impossible d'ouvrir {:?} pour l'API biblique publique : {}",
                    bible_db_path,
                    err
                );
                None
            }
        }
    } else {
        tracing::warn!(
            "Fichier {:?} absent : API biblique publique désactivée.",
            bible_db_path
        );
        None
    };

    let state = AppState {
        pool,
        config: Arc::clone(&config),
        http_client,
        bible_db: bible_db.clone(),
        ai_search_cache: Arc::new(AiSearchCache::default()),
        started_at: Utc::now(),
    };

    let cors = if config.cors_origin.trim() == "*" {
        CorsLayer::new()
            .allow_origin(Any)
            .allow_methods([Method::GET, Method::POST, Method::PUT, Method::DELETE, Method::OPTIONS])
            .allow_headers(Any)
    } else {
        let origins: Vec<HeaderValue> = config
            .cors_origin
            .split(',')
            .filter_map(|s| HeaderValue::from_str(s.trim()).ok())
            .collect();
        CorsLayer::new()
            .allow_origin(origins)
            .allow_methods([Method::GET, Method::POST, Method::PUT, Method::DELETE, Method::OPTIONS])
            .allow_headers([AUTHORIZATION, CONTENT_TYPE])
    };

    let app = Router::new()
        .route("/health", get(health))
        .route("/api/v1/auth/start", post(auth::start_auth))
        .route("/api/v1/auth/register", post(auth::register))
        .route("/api/v1/auth/login", post(auth::login))
        .route("/api/v1/auth/reset-pin", post(auth::reset_pin))
        .route("/api/v1/auth/refresh", post(auth::refresh))
        .route("/api/v1/auth/logout", post(auth::logout))
        .route("/api/v1/auth/me", get(auth::me))
        .route("/api/v1/auth/profile", put(auth::update_profile))
        .route("/api/v1/auth/change-pin", post(auth::change_pin))
        .route("/api/v1/ai/models", get(ai_gateway::list_models))
        .route("/api/v1/ai/study", post(ai_gateway::ai_study))
        .route("/api/v1/ai/search", post(ai_gateway::ai_search))
        .route("/api/v1/sync/push", post(sync::push_sync))
        .route("/api/v1/sync/pull", get(sync::pull_sync))
        .route("/api/v1/billing/plans", get(billing::list_plans))
        .route("/api/v1/billing/countries", get(billing::list_payment_countries))
        .route("/api/v1/billing/checkout", post(billing::start_checkout))
        .route(
            "/api/v1/billing/subscriptions/{id}",
            get(billing::get_subscription_status),
        )
        .route("/api/v1/billing/webhooks/sebpay", post(billing::webhook_sebpay))
        .route("/api/v1/billing/webhooks/stripe", post(billing::webhook_stripe))
        .route(
            "/api/v1/billing/webhooks/mobile-money",
            post(billing::webhook_mobile_money),
        )
        .route("/api/v1/admin/login", post(admin::admin_login))
        .route("/api/v1/admin/overview", get(admin::admin_overview))
        .route("/api/v1/admin/users", get(admin::admin_list_users))
        .route("/api/v1/admin/users/grant-plan", post(billing::admin_grant_plan))
        .route(
            "/api/v1/admin/users/{id}/status",
            post(admin::admin_update_user_status),
        )
        .route(
            "/api/v1/admin/subscriptions",
            get(admin::admin_list_subscriptions),
        )
        .route(
            "/api/v1/admin/subscriptions/{id}/status",
            post(admin::admin_update_subscription_status),
        )
        .route("/api/v1/admin/plans", get(admin::admin_list_plans))
        .route("/api/v1/admin/plans/{id}", put(admin::admin_update_plan))
        .route("/api/v1/admin/ai-logs", get(admin::admin_list_ai_logs))
        .route("/api/v1/admin/system", get(admin::admin_system_info))
        .route("/api/v1/catalog/assets", get(catalog::list_catalog_assets))
        .with_state(state);

    let app = if let Some(db) = bible_db {
        app.merge(bible_core::server::build_public_web_bible_router(db))
    } else {
        app
    };

    let app = app.layer(cors);

    let addr = SocketAddr::from(([0, 0, 0, 0], config.server_port));
    tracing::info!("Sela Server à l'écoute sur http://{}", addr);
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::auth::{
        generate_otp_code, hash_hmac_hex, hash_pin, issue_access_token, normalize_avatar_color,
        normalize_email, validate_pin, verify_access_token, verify_hmac_hex, verify_pin_hash,
    };
    use super::state::compute_remaining;
    use uuid::Uuid;

    #[test]
    fn test_pin_and_email_validation() {
        assert_eq!(normalize_email("  User@Example.COM ").unwrap(), "user@example.com");
        assert!(normalize_email("invalid-email").is_err());
        assert_eq!(validate_pin("12345").unwrap(), "12345");
        assert!(validate_pin("1234").is_err());
        assert!(validate_pin("123456").is_err());
        assert!(validate_pin("12a45").is_err());
    }

    #[test]
    fn test_otp_hmac_pin_argon2_and_jwt() {
        let secret = "test-secret-key-at-least-32-chars-long";
        let otp = generate_otp_code();
        assert_eq!(otp.len(), 6);
        assert!(otp.chars().all(|c| c.is_ascii_digit()));

        let otp_hash = hash_hmac_hex(secret, &format!("a@b.co:{otp}"));
        assert!(verify_hmac_hex(secret, &format!("a@b.co:{otp}"), &otp_hash));
        assert!(!verify_hmac_hex(secret, "a@b.co:000000", &otp_hash));

        let pin_hash = hash_pin("54321").unwrap();
        assert!(verify_pin_hash("54321", &pin_hash));
        assert!(!verify_pin_hash("12345", &pin_hash));

        let uid = Uuid::new_v4();
        let sid = Uuid::new_v4();
        let tok = issue_access_token(secret, uid, "a@b.co", sid).unwrap();
        let claims = verify_access_token(secret, &tok).unwrap();
        assert_eq!(claims.sub, uid.to_string());
        assert_eq!(claims.sid, sid.to_string());
        assert_eq!(claims.email, "a@b.co");
    }

    #[test]
    fn test_quota_remaining_never_negative() {
        assert_eq!(compute_remaining(150_000, 12_500), 137_500);
        assert_eq!(compute_remaining(150_000, 200_000), 0);
    }

    #[test]
    fn test_avatar_color_normalization() {
        assert_eq!(normalize_avatar_color("#22C55E"), "#22c55e");
        assert_eq!(normalize_avatar_color("  #f04c59 "), "#f04c59");
        assert_eq!(normalize_avatar_color("invalid"), "#3b82f6");
        assert_eq!(normalize_avatar_color("#fff"), "#3b82f6");
    }

    #[test]
    fn test_display_name_and_sebpay_phone_validation() {
        use super::auth::validate_display_name;
        use super::billing::normalize_sebpay_phone;

        assert_eq!(validate_display_name("  Samuel Mbarga  ").unwrap(), "Samuel Mbarga");
        assert!(validate_display_name("").is_err());
        assert!(validate_display_name("A").is_err());

        assert_eq!(
            normalize_sebpay_phone("CM", "237", "mtn", "670 12 34 56").unwrap(),
            "237670123456"
        );
        assert_eq!(
            normalize_sebpay_phone("CM", "237", "orange", "+237 699 11 22 33").unwrap(),
            "237699112233"
        );
        // Operator mismatch rejected
        assert!(normalize_sebpay_phone("CM", "237", "mtn", "699112233").is_err());
        assert!(normalize_sebpay_phone("CM", "237", "orange", "670123456").is_err());
        assert!(normalize_sebpay_phone("CM", "237", "mtn", "12").is_err());
    }

    #[test]
    fn test_billing_duration_pricing() {
        use super::billing::{compute_duration_amount_xaf, resolve_billing_duration};

        let d1 = resolve_billing_duration(1).unwrap();
        let d3 = resolve_billing_duration(3).unwrap();
        let d6 = resolve_billing_duration(6).unwrap();
        let d12 = resolve_billing_duration(12).unwrap();
        let d24 = resolve_billing_duration(24).unwrap();

        assert_eq!(d1.days, 30);
        assert_eq!(d3.days, 90);
        assert_eq!(d6.days, 180);
        assert_eq!(d12.days, 365);
        assert_eq!(d24.days, 730);

        assert_eq!(compute_duration_amount_xaf(3000, d1), 3000);
        assert_eq!(compute_duration_amount_xaf(3000, d3), 8100);
        assert_eq!(compute_duration_amount_xaf(3000, d6), 15300);
        assert_eq!(compute_duration_amount_xaf(3000, d12), 28800);
        assert_eq!(compute_duration_amount_xaf(3000, d24), 50400);

        assert!(resolve_billing_duration(0).is_err());
        assert!(resolve_billing_duration(2).is_err());
        assert!(resolve_billing_duration(36).is_err());
    }

    #[test]
    fn test_admin_auth_and_ai_search_parser() {
        use super::admin::{constant_time_eq, issue_admin_token, verify_admin_token};
        use super::ai_gateway::parse_ai_search_json;

        assert!(constant_time_eq("secret-123", "secret-123"));
        assert!(!constant_time_eq("secret-123", "secret-124"));
        assert!(!constant_time_eq("", ""));

        let secret = "admin-test-jwt-secret-key-at-least-32-chars";
        let tok = issue_admin_token(secret).unwrap();
        let claims = verify_admin_token(secret, &tok).unwrap();
        assert_eq!(claims.role, "admin");

        let fenced = "```json\n{\"summary\":\"Paix en Dieu\",\"passages\":[{\"book_nr\":50,\"chapter\":4,\"verse\":6,\"end_verse\":7,\"reference\":\"Philippiens 4:6-7\",\"reason\":\"Surmonter l'angoisse\"},{\"book_nr\":99,\"chapter\":1,\"verse\":1}]}\n```";
        let (summary, passages) = parse_ai_search_json(fenced).unwrap();
        assert_eq!(summary, "Paix en Dieu");
        assert_eq!(passages.len(), 1);
        assert_eq!(passages[0].0, 50);
        assert_eq!(passages[0].3, Some(7));
    }
}
