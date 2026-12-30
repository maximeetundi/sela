use anyhow::{anyhow, Context, Result};
use std::env;

#[derive(Debug, Clone)]
pub struct AiTierConfig {
    pub id: String,
    pub label: String,
    pub description: String,
    pub provider: String,
    pub base_url: String,
    pub api_key: String,
    pub model: String,
}

impl AiTierConfig {
    pub fn is_configured(&self) -> bool {
        if self.model.trim().is_empty() {
            return false;
        }
        let needs_key = bible_core::ai::provider_requires_api_key(&self.provider);
        !needs_key || !self.api_key.trim().is_empty()
    }
}

#[derive(Debug, Clone)]
pub struct Config {
    pub database_url: String,
    pub server_port: u16,
    pub jwt_secret: String,
    pub admin_api_key: String,
    pub cors_origin: String,
    pub smtp_host: String,
    pub smtp_port: u16,
    pub smtp_user: String,
    pub smtp_pass: String,
    pub smtp_from: String,
    pub smtp_tls: String, // "none" | "starttls" | "tls"
    pub brevo_api_key: String,
    pub brevo_api_url: String,
    pub r2_public_base_url: String,
    pub stripe_secret_key: String,
    pub stripe_webhook_secret: String,
    pub mobile_money_webhook_secret: String,
    pub sebpay_public_key: String,
    pub sebpay_secret_key: String,
    pub sebpay_base_url: String,
    pub sebpay_countries: Vec<String>,
    pub ai_tiers: Vec<AiTierConfig>,
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let _ = dotenvy::dotenv();

        let database_url = env::var("DATABASE_URL")
            .unwrap_or_else(|_| "postgres://sela:sela_dev_password@127.0.0.1:5432/sela".to_string());
        let server_port = env::var("SERVER_PORT")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(8080);

        let jwt_secret = env::var("JWT_SECRET")
            .unwrap_or_else(|_| "sela-dev-jwt-secret-change-in-production-32bytes".to_string());
        if jwt_secret.len() < 16 {
            return Err(anyhow!("JWT_SECRET doit contenir au moins 16 caractères."));
        }

        let admin_api_key =
            env::var("ADMIN_API_KEY").unwrap_or_else(|_| "sela-dev-admin-key".to_string());
        let cors_origin = env::var("CORS_ORIGIN").unwrap_or_else(|_| "*".to_string());

        let smtp_host = env::var("SMTP_HOST").unwrap_or_else(|_| "127.0.0.1".to_string());
        let smtp_port = env::var("SMTP_PORT")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(1025);
        let smtp_user = env::var("SMTP_USER").unwrap_or_default();
        let smtp_pass = env::var("SMTP_PASS").unwrap_or_default();
        let smtp_from = env::var("SMTP_FROM")
            .unwrap_or_else(|_| "Sela Bible Support <noreply@selabible.online>".to_string());
        let smtp_tls = env::var("SMTP_TLS").unwrap_or_else(|_| "none".to_string());
        let brevo_api_key = env::var("BREVO_API_KEY")
            .unwrap_or_default()
            .trim()
            .to_string();
        let brevo_api_url = env::var("BREVO_API_URL")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "https://api.brevo.com/v3/smtp/email".to_string());

        let r2_public_base_url = env::var("PUBLIC_BASE_URL")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| env::var("R2_PUBLIC_BASE_URL").ok().filter(|s| !s.trim().is_empty()))
            .unwrap_or_else(|| "https://selabible.online".to_string())
            .trim_end_matches('/')
            .to_string();

        let stripe_secret_key = env::var("STRIPE_SECRET_KEY").unwrap_or_default();
        let stripe_webhook_secret = env::var("STRIPE_WEBHOOK_SECRET").unwrap_or_default();
        let mobile_money_webhook_secret =
            env::var("MOBILE_MONEY_WEBHOOK_SECRET").unwrap_or_default();

        let sebpay_public_key = env::var("SEBPAY_PUBLIC_KEY").unwrap_or_default();
        let sebpay_secret_key = env::var("SEBPAY_SECRET_KEY").unwrap_or_default();
        let sebpay_base_url = env::var("SEBPAY_BASE")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "https://newapi.sebpay.bj/api/v1".to_string())
            .trim_end_matches('/')
            .to_string();
        let sebpay_countries: Vec<String> = env::var("SEBPAY_COUNTRIES")
            .unwrap_or_default()
            .split(|c: char| c == ',' || c == ';' || c.is_whitespace())
            .map(|s| s.trim().to_ascii_uppercase())
            .filter(|s| !s.is_empty())
            .collect();

        let ai_tiers = vec![
            load_tier(
                "fast",
                "AI_FAST",
                "Rapide",
                "Réponses rapides pour les explications et questions quotidiennes.",
                "gemini",
                "gemini-2.0-flash",
            ),
            load_tier(
                "balanced",
                "AI_BALANCED",
                "Équilibré",
                "Meilleur compromis pour le contexte historique, la méditation et les résumés de chapitres.",
                "openai",
                "gpt-4o-mini",
            ),
            load_tier(
                "deep",
                "AI_DEEP",
                "Approfondi",
                "Étude approfondie, interlinéaire hébreu/grec et théologie biblique (Sela Plus).",
                "anthropic",
                "claude-sonnet-4-20250514",
            ),
        ];

        Ok(Self {
            database_url,
            server_port,
            jwt_secret,
            admin_api_key,
            cors_origin,
            smtp_host,
            smtp_port,
            smtp_user,
            smtp_pass,
            smtp_from,
            smtp_tls,
            brevo_api_key,
            brevo_api_url,
            r2_public_base_url,
            stripe_secret_key,
            stripe_webhook_secret,
            mobile_money_webhook_secret,
            sebpay_public_key,
            sebpay_secret_key,
            sebpay_base_url,
            sebpay_countries,
            ai_tiers,
        })
    }

    pub fn find_tier(&self, id: &str) -> Option<&AiTierConfig> {
        let norm = id.trim().to_ascii_lowercase();
        self.ai_tiers.iter().find(|t| t.id == norm)
    }

    pub fn parse_from_address(&self) -> Result<lettre::message::Mailbox> {
        self.smtp_from
            .parse::<lettre::message::Mailbox>()
            .with_context(|| format!("SMTP_FROM invalide : {}", self.smtp_from))
    }
}

fn load_tier(
    id: &str,
    prefix: &str,
    default_label: &str,
    default_desc: &str,
    default_provider: &str,
    default_model: &str,
) -> AiTierConfig {
    let provider = env::var(format!("{prefix}_PROVIDER"))
        .unwrap_or_else(|_| default_provider.to_string())
        .trim()
        .to_ascii_lowercase();
    let base_url = env::var(format!("{prefix}_BASE_URL"))
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| bible_core::ai::default_base_url(&provider).to_string());
    let api_key = env::var(format!("{prefix}_API_KEY")).unwrap_or_default();
    let model = env::var(format!("{prefix}_MODEL"))
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| default_model.to_string());
    let label = env::var(format!("{prefix}_LABEL"))
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| default_label.to_string());
    let description = env::var(format!("{prefix}_DESCRIPTION"))
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| default_desc.to_string());

    AiTierConfig {
        id: id.to_string(),
        label,
        description,
        provider,
        base_url,
        api_key,
        model,
    }
}
