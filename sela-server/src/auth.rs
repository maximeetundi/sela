use crate::config::Config;
use crate::error::AppError;
use crate::state::{fetch_user_public, fetch_user_quota, AppState, QuotaInfo, UserPublic};
use argon2::password_hash::rand_core::OsRng;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use axum::extract::{FromRequestParts, State};
use axum::http::request::Parts;
use axum::http::header;
use axum::Json;
use chrono::{DateTime, Duration, Utc};
use hmac::{Hmac, Mac};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use lettre::message::SinglePart;
use lettre::transport::smtp::authentication::Credentials;
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use rand::Rng;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

type HmacSha256 = Hmac<Sha256>;

const ACCESS_TOKEN_HOURS: i64 = 12;
const REFRESH_TOKEN_DAYS: i64 = 30;
const OTP_TTL_SECONDS: i64 = 600;
const OTP_COOLDOWN_SECONDS: i64 = 30;
const OTP_MAX_PER_HOUR: i64 = 5;
const OTP_MAX_ATTEMPTS: i32 = 5;
const PIN_MAX_FAILED_ATTEMPTS: i32 = 5;
const PIN_LOCK_MINUTES: i64 = 15;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Claims {
    pub sub: String,
    pub email: String,
    pub sid: String,
    pub exp: usize,
    pub iat: usize,
}

#[derive(Debug, Clone)]
pub struct AuthUser {
    pub user_id: Uuid,
    #[allow(dead_code)]
    pub email: String,
    pub session_id: Uuid,
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let auth_header = parts
            .headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| {
                AppError::unauthorized(
                    "Authentification requise. Connecte-toi avec ton e-mail, ton PIN et ton code OTP.",
                )
            })?;

        let token = auth_header
            .strip_prefix("Bearer ")
            .or_else(|| auth_header.strip_prefix("bearer "))
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .ok_or_else(|| AppError::unauthorized("En-tête Authorization invalide."))?;

        let claims = verify_access_token(&state.config.jwt_secret, token)?;
        let user_id =
            Uuid::parse_str(&claims.sub).map_err(|_| AppError::unauthorized("Jeton invalide."))?;
        let session_id =
            Uuid::parse_str(&claims.sid).map_err(|_| AppError::unauthorized("Session invalide."))?;

        let session_active: Option<bool> = sqlx::query_scalar(
            r#"
            SELECT TRUE
            FROM auth_sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.id = $1
              AND s.user_id = $2
              AND s.revoked_at IS NULL
              AND s.expires_at > NOW()
              AND u.is_active = TRUE
            "#,
        )
        .bind(session_id)
        .bind(user_id)
        .fetch_optional(&state.pool)
        .await?;

        if session_active != Some(true) {
            return Err(AppError::unauthorized(
                "Session expirée ou révoquée. Reconnecte-toi.",
            ));
        }

        Ok(Self {
            user_id,
            email: claims.email,
            session_id,
        })
    }
}

#[derive(Debug, Clone)]
pub struct MaybeAuthUser(pub Option<AuthUser>);

impl FromRequestParts<AppState> for MaybeAuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        match AuthUser::from_request_parts(parts, state).await {
            Ok(user) => Ok(MaybeAuthUser(Some(user))),
            Err(_) => Ok(MaybeAuthUser(None)),
        }
    }
}

pub fn normalize_email(raw: &str) -> Result<String, AppError> {
    let email = raw.trim().to_ascii_lowercase();
    let Some((local, domain)) = email.split_once('@') else {
        return Err(AppError::bad_request("Adresse e-mail invalide."));
    };
    if local.is_empty()
        || domain.is_empty()
        || !domain.contains('.')
        || email.contains(char::is_whitespace)
        || email.len() > 180
    {
        return Err(AppError::bad_request("Adresse e-mail invalide."));
    }
    Ok(email)
}

pub fn validate_pin(raw: &str) -> Result<&str, AppError> {
    let pin = raw.trim();
    if pin.len() != 5 || !pin.chars().all(|c| c.is_ascii_digit()) {
        return Err(AppError::bad_request(
            "Le code PIN doit contenir exactement 5 chiffres.",
        ));
    }
    Ok(pin)
}

pub fn generate_otp_code() -> String {
    let num: u32 = rand::thread_rng().gen_range(0..1_000_000);
    format!("{num:06}")
}

pub fn generate_refresh_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill(&mut bytes);
    hex::encode(bytes)
}

pub fn hash_hmac_hex(secret: &str, value: &str) -> String {
    let mut mac =
        HmacSha256::new_from_slice(secret.as_bytes()).expect("HMAC accepts keys of any size");
    mac.update(value.as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

pub fn verify_hmac_hex(secret: &str, value: &str, expected_hex: &str) -> bool {
    let Ok(expected) = hex::decode(expected_hex) else {
        return false;
    };
    let mut mac =
        HmacSha256::new_from_slice(secret.as_bytes()).expect("HMAC accepts keys of any size");
    mac.update(value.as_bytes());
    mac.verify_slice(&expected).is_ok()
}

pub fn hash_pin(pin: &str) -> Result<String, AppError> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(pin.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|_| AppError::internal("Impossible de chiffrer le code PIN."))
}

pub fn verify_pin_hash(pin: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(pin.as_bytes(), &parsed)
        .is_ok()
}

pub async fn hash_pin_async(pin: String) -> Result<String, AppError> {
    tokio::task::spawn_blocking(move || hash_pin(&pin))
        .await
        .map_err(|_| AppError::internal("Erreur interne de hachage."))?
}

pub async fn verify_pin_hash_async(pin: String, hash: String) -> bool {
    tokio::task::spawn_blocking(move || verify_pin_hash(&pin, &hash))
        .await
        .unwrap_or(false)
}

pub fn issue_access_token(
    jwt_secret: &str,
    user_id: Uuid,
    email: &str,
    session_id: Uuid,
) -> Result<String, AppError> {
    let now = Utc::now();
    let exp = now + Duration::hours(ACCESS_TOKEN_HOURS);
    let claims = Claims {
        sub: user_id.to_string(),
        email: email.to_string(),
        sid: session_id.to_string(),
        iat: now.timestamp() as usize,
        exp: exp.timestamp() as usize,
    };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(jwt_secret.as_bytes()),
    )
    .map_err(|_| AppError::internal("Impossible de générer le jeton d'accès."))
}

pub fn verify_access_token(jwt_secret: &str, token: &str) -> Result<Claims, AppError> {
    decode::<Claims>(
        token,
        &DecodingKey::from_secret(jwt_secret.as_bytes()),
        &Validation::default(),
    )
    .map(|data| data.claims)
    .map_err(|_| AppError::unauthorized("Jeton d'accès invalide ou expiré."))
}

async fn send_otp_email(
    config: &Config,
    http_client: &reqwest::Client,
    to_email: &str,
    code: &str,
    exists: bool,
) -> Result<(), AppError> {
    let from = config.parse_from_address()?;
    let to = to_email
        .parse::<lettre::message::Mailbox>()
        .map_err(|_| AppError::bad_request("Adresse e-mail destinataire invalide."))?;

    let subject = if exists {
        format!("Sela — Code de connexion : {code}")
    } else {
        format!("Sela — Code de vérification : {code}")
    };

    let body = format!(
        "Paix et grâce,\n\nVoici votre code de vérification à usage unique pour Sela Bible :\n\n    {code}\n\nCe code est valable 10 minutes.\nSi vous n'êtes pas à l'origine de cette demande, ignorez simplement cet e-mail.\n\n— L'équipe Sela"
    );

    if !config.brevo_api_key.is_empty() {
        let html_body = format!(
            "<div style=\"font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#0f172a;\">\
             <h2 style=\"margin:0 0 12px;\">Sela Bible</h2>\
             <p style=\"margin:0 0 16px;\">Paix et grâce,<br>Voici votre code de vérification à usage unique :</p>\
             <div style=\"font-size:28px;font-weight:800;letter-spacing:6px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px 20px;text-align:center;margin:16px 0;\">{code}</div>\
             <p style=\"color:#475569;font-size:13px;margin:16px 0 0;\">Ce code est valable 10 minutes.<br>Si vous n'êtes pas à l'origine de cette demande, ignorez simplement cet e-mail.</p>\
             <p style=\"color:#64748b;font-size:13px;margin:16px 0 0;\">— L'équipe Sela</p>\
             </div>"
        );

        let payload = serde_json::json!({
            "sender": {
                "name": from.name.clone().unwrap_or_else(|| "Sela Bible Support".to_string()),
                "email": from.email.to_string(),
            },
            "to": [{ "email": to.email.to_string() }],
            "subject": subject,
            "textContent": body,
            "htmlContent": html_body,
        });

        let resp = http_client
            .post(&config.brevo_api_url)
            .header("api-key", &config.brevo_api_key)
            .header("accept", "application/json")
            .timeout(std::time::Duration::from_secs(15))
            .json(&payload)
            .send()
            .await
            .map_err(|e| {
                tracing::error!("Échec réseau Brevo API vers {}: {}", to_email, e);
                AppError::service_unavailable(
                    "Impossible d'envoyer l'e-mail OTP pour le moment. Réessaie dans un instant.",
                )
            })?;

        let status = resp.status();
        if !status.is_success() {
            let err_text = resp.text().await.unwrap_or_default();
            tracing::error!("Échec Brevo API ({}) vers {}: {}", status, to_email, err_text);
            return Err(AppError::service_unavailable(
                "Impossible d'envoyer l'e-mail OTP pour le moment. Réessaie dans un instant.",
            ));
        }

        tracing::info!("E-mail OTP envoyé via Brevo API vers {}", to_email);
        return Ok(());
    }

    let email = Message::builder()
        .from(from)
        .to(to)
        .subject(subject)
        .singlepart(SinglePart::plain(body))
        .map_err(|e| AppError::internal(format!("Impossible de construire l'e-mail OTP : {e}")))?;

    let mut builder = match config.smtp_tls.trim().to_ascii_lowercase().as_str() {
        "tls" => AsyncSmtpTransport::<Tokio1Executor>::relay(&config.smtp_host)
            .map_err(|e| AppError::internal(format!("Configuration SMTP TLS invalide : {e}")))?
            .port(config.smtp_port),
        "starttls" => AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&config.smtp_host)
            .map_err(|e| {
                AppError::internal(format!("Configuration SMTP STARTTLS invalide : {e}"))
            })?
            .port(config.smtp_port),
        _ => AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&config.smtp_host)
            .port(config.smtp_port),
    };

    if !config.smtp_user.trim().is_empty() {
        builder = builder.credentials(Credentials::new(
            config.smtp_user.clone(),
            config.smtp_pass.clone(),
        ));
    }

    let mailer = builder.build();
    mailer.send(email).await.map_err(|e| {
        tracing::error!("Échec d'envoi SMTP vers {}: {:?}", to_email, e);
        AppError::service_unavailable(
            "Impossible d'envoyer l'e-mail OTP pour le moment. Réessaie dans un instant.",
        )
    })?;

    Ok(())
}

async fn consume_latest_otp(state: &AppState, email: &str, raw_otp: &str) -> Result<(), AppError> {
    let code = raw_otp.trim();
    if code.len() != 6 || !code.chars().all(|c| c.is_ascii_digit()) {
        return Err(AppError::bad_request(
            "Le code OTP doit contenir exactement 6 chiffres.",
        ));
    }

    #[derive(FromRow)]
    struct OtpRow {
        id: Uuid,
        code_hash: String,
        attempts: i32,
        expires_at: DateTime<Utc>,
    }

    let row: OtpRow = sqlx::query_as(
        r#"
        SELECT id, code_hash, attempts, expires_at
        FROM auth_otps
        WHERE email = $1 AND consumed_at IS NULL
        ORDER BY created_at DESC
        LIMIT 1
        "#,
    )
    .bind(email)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| {
        AppError::unauthorized("Aucun code OTP actif. Demande d'abord un nouveau code par e-mail.")
    })?;

    if row.expires_at < Utc::now() {
        return Err(AppError::unauthorized(
            "Ce code OTP a expiré. Demande un nouveau code.",
        ));
    }
    if row.attempts >= OTP_MAX_ATTEMPTS {
        return Err(AppError::too_many(
            "OTP_MAX_ATTEMPTS",
            "Trop de tentatives pour ce code OTP. Demande un nouveau code.",
            None,
        ));
    }

    let expected_input = format!("{email}:{code}");
    if !verify_hmac_hex(&state.config.jwt_secret, &expected_input, &row.code_hash) {
        sqlx::query("UPDATE auth_otps SET attempts = attempts + 1 WHERE id = $1")
            .bind(row.id)
            .execute(&state.pool)
            .await?;
        return Err(AppError::unauthorized("Code OTP incorrect."));
    }

    sqlx::query("UPDATE auth_otps SET consumed_at = NOW() WHERE id = $1")
        .bind(row.id)
        .execute(&state.pool)
        .await?;

    Ok(())
}

async fn create_session_response(
    state: &AppState,
    user_id: Uuid,
    email: &str,
    device_name: &str,
) -> Result<AuthSessionResponse, AppError> {
    let session_id = Uuid::new_v4();
    let refresh_token = generate_refresh_token();
    let refresh_hash = hash_hmac_hex(&state.config.jwt_secret, &refresh_token);
    let expires_at = Utc::now() + Duration::days(REFRESH_TOKEN_DAYS);

    sqlx::query(
        r#"
        INSERT INTO auth_sessions (id, user_id, refresh_token_hash, device_name, expires_at)
        VALUES ($1, $2, $3, $4, $5)
        "#,
    )
    .bind(session_id)
    .bind(user_id)
    .bind(&refresh_hash)
    .bind(device_name.trim())
    .bind(expires_at)
    .execute(&state.pool)
    .await?;

    let access_token =
        issue_access_token(&state.config.jwt_secret, user_id, email, session_id)?;
    let user = fetch_user_public(&state.pool, user_id).await?;
    let quota = fetch_user_quota(&state.pool, user_id).await?;

    Ok(AuthSessionResponse {
        access_token,
        refresh_token,
        user,
        quota,
    })
}

async fn enforce_otp_rate_limit(pool: &PgPool, email: &str) -> Result<(), AppError> {
    let last_created: Option<DateTime<Utc>> = sqlx::query_scalar(
        "SELECT created_at FROM auth_otps WHERE email = $1 ORDER BY created_at DESC LIMIT 1",
    )
    .bind(email)
    .fetch_optional(pool)
    .await?;

    if let Some(last) = last_created {
        let elapsed = (Utc::now() - last).num_seconds();
        if elapsed < OTP_COOLDOWN_SECONDS {
            let wait = OTP_COOLDOWN_SECONDS - elapsed;
            return Err(AppError::too_many(
                "OTP_COOLDOWN",
                format!("Attends {wait} secondes avant de redemander un code OTP."),
                Some(serde_json::json!({ "retry_after_seconds": wait })),
            ));
        }
    }

    let hourly_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT FROM auth_otps WHERE email = $1 AND created_at > NOW() - INTERVAL '1 hour'",
    )
    .bind(email)
    .fetch_one(pool)
    .await?;

    if hourly_count >= OTP_MAX_PER_HOUR {
        return Err(AppError::too_many(
            "OTP_HOURLY_LIMIT",
            "Limite d'envois OTP atteinte pour cette heure. Réessaie plus tard.",
            None,
        ));
    }

    Ok(())
}

#[derive(Debug, Deserialize)]
pub struct StartAuthRequest {
    pub email: String,
}

#[derive(Debug, Serialize)]
pub struct StartAuthResponse {
    pub email: String,
    pub exists: bool,
    pub otp_sent: bool,
    pub expires_in_seconds: i64,
}

pub async fn start_auth(
    State(state): State<AppState>,
    Json(req): Json<StartAuthRequest>,
) -> Result<Json<StartAuthResponse>, AppError> {
    let email = normalize_email(&req.email)?;
    enforce_otp_rate_limit(&state.pool, &email).await?;

    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users WHERE email = $1)")
            .bind(&email)
            .fetch_one(&state.pool)
            .await?;

    let otp_code = generate_otp_code();
    let code_hash = hash_hmac_hex(&state.config.jwt_secret, &format!("{email}:{otp_code}"));
    let expires_at = Utc::now() + Duration::seconds(OTP_TTL_SECONDS);

    sqlx::query(
        r#"
        INSERT INTO auth_otps (id, email, purpose, code_hash, expires_at)
        VALUES ($1, $2, $3, $4, $5)
        "#,
    )
    .bind(Uuid::new_v4())
    .bind(&email)
    .bind(if exists { "login" } else { "register" })
    .bind(&code_hash)
    .bind(expires_at)
    .execute(&state.pool)
    .await?;

    send_otp_email(&state.config, &state.http_client, &email, &otp_code, exists).await?;

    Ok(Json(StartAuthResponse {
        email,
        exists,
        otp_sent: true,
        expires_in_seconds: OTP_TTL_SECONDS,
    }))
}

pub fn validate_display_name(raw: &str) -> Result<String, AppError> {
    let cleaned: String = raw.trim().chars().take(80).collect();
    if cleaned.chars().count() < 2 {
        return Err(AppError::bad_request(
            "Le nom complet est obligatoire (au moins 2 caractères).",
        ));
    }
    Ok(cleaned)
}

#[derive(Debug, Deserialize)]
pub struct RegisterRequest {
    pub email: String,
    pub otp: String,
    pub pin: String,
    #[serde(default)]
    pub display_name: String,
    #[serde(default)]
    pub device_name: String,
}

#[derive(Debug, Serialize)]
pub struct AuthSessionResponse {
    pub access_token: String,
    pub refresh_token: String,
    pub user: UserPublic,
    pub quota: QuotaInfo,
}

pub async fn register(
    State(state): State<AppState>,
    Json(req): Json<RegisterRequest>,
) -> Result<Json<AuthSessionResponse>, AppError> {
    let email = normalize_email(&req.email)?;
    let pin = validate_pin(&req.pin)?;

    let already_exists: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users WHERE email = $1)")
            .bind(&email)
            .fetch_one(&state.pool)
            .await?;
    if already_exists {
        return Err(AppError::conflict(
            "Un compte existe déjà avec cet e-mail. Connecte-toi avec ton PIN et ton code OTP.",
        ));
    }

    let display_name = validate_display_name(&req.display_name)?;
    consume_latest_otp(&state, &email, &req.otp).await?;
    let pin_hash = hash_pin_async(pin.to_string()).await?;
    let user_id = Uuid::new_v4();

    sqlx::query(
        r#"
        INSERT INTO users (id, email, display_name, pin_hash, plan_id, last_login_at)
        VALUES ($1, $2, $3, $4, 'free', NOW())
        "#,
    )
    .bind(user_id)
    .bind(&email)
    .bind(&display_name)
    .bind(&pin_hash)
    .execute(&state.pool)
    .await?;

    let resp = create_session_response(&state, user_id, &email, &req.device_name).await?;
    Ok(Json(resp))
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub pin: String,
    pub otp: String,
    #[serde(default)]
    pub device_name: String,
}

pub async fn login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> Result<Json<AuthSessionResponse>, AppError> {
    let email = normalize_email(&req.email)?;
    let pin = validate_pin(&req.pin)?;

    #[derive(FromRow)]
    struct UserAuthRow {
        id: Uuid,
        pin_hash: String,
        failed_pin_attempts: i32,
        locked_until: Option<DateTime<Utc>>,
        is_active: bool,
    }

    let user: UserAuthRow = sqlx::query_as(
        r#"
        SELECT id, pin_hash, failed_pin_attempts, locked_until, is_active
        FROM users
        WHERE email = $1
        "#,
    )
    .bind(&email)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::unauthorized("Identifiants invalides."))?;

    if !user.is_active {
        return Err(AppError::forbidden("Ce compte est désactivé."));
    }

    if let Some(locked_until) = user.locked_until {
        if locked_until > Utc::now() {
            let mins = ((locked_until - Utc::now()).num_seconds() + 59) / 60;
            return Err(AppError::too_many(
                "ACCOUNT_LOCKED",
                format!("Compte temporairement verrouillé. Réessaie dans {mins} minute(s)."),
                None,
            ));
        }
    }

    if !verify_pin_hash_async(pin.to_string(), user.pin_hash.clone()).await {
        let next_attempts = user.failed_pin_attempts + 1;
        if next_attempts >= PIN_MAX_FAILED_ATTEMPTS {
            let lock_until = Utc::now() + Duration::minutes(PIN_LOCK_MINUTES);
            sqlx::query(
                "UPDATE users SET failed_pin_attempts = $1, locked_until = $2, updated_at = NOW() WHERE id = $3",
            )
            .bind(next_attempts)
            .bind(lock_until)
            .bind(user.id)
            .execute(&state.pool)
            .await?;
            return Err(AppError::too_many(
                "ACCOUNT_LOCKED",
                "Trop de codes PIN erronés. Compte verrouillé pendant 15 minutes.",
                None,
            ));
        } else {
            sqlx::query(
                "UPDATE users SET failed_pin_attempts = $1, updated_at = NOW() WHERE id = $2",
            )
            .bind(next_attempts)
            .bind(user.id)
            .execute(&state.pool)
            .await?;
            return Err(AppError::unauthorized("Code PIN incorrect."));
        }
    }

    // Double vérification obligatoire à chaque connexion : PIN 5 chiffres + OTP e-mail frais
    consume_latest_otp(&state, &email, &req.otp).await?;

    sqlx::query(
        r#"
        UPDATE users
        SET failed_pin_attempts = 0, locked_until = NULL, last_login_at = NOW(), updated_at = NOW()
        WHERE id = $1
        "#,
    )
    .bind(user.id)
    .execute(&state.pool)
    .await?;

    let resp = create_session_response(&state, user.id, &email, &req.device_name).await?;
    Ok(Json(resp))
}

#[derive(Debug, Deserialize)]
pub struct ResetPinRequest {
    pub email: String,
    pub otp: String,
    pub new_pin: String,
}

pub async fn reset_pin(
    State(state): State<AppState>,
    Json(req): Json<ResetPinRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    let email = normalize_email(&req.email)?;
    let new_pin = validate_pin(&req.new_pin)?;

    let user_id: Uuid = sqlx::query_scalar("SELECT id FROM users WHERE email = $1")
        .bind(&email)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::not_found("Aucun compte associé à cet e-mail."))?;

    consume_latest_otp(&state, &email, &req.otp).await?;
    let pin_hash = hash_pin_async(new_pin.to_string()).await?;

    sqlx::query(
        r#"
        UPDATE users
        SET pin_hash = $1, failed_pin_attempts = 0, locked_until = NULL, updated_at = NOW()
        WHERE id = $2
        "#,
    )
    .bind(&pin_hash)
    .bind(user_id)
    .execute(&state.pool)
    .await?;

    sqlx::query(
        "UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL",
    )
    .bind(user_id)
    .execute(&state.pool)
    .await?;

    Ok(Json(serde_json::json!({
        "ok": true,
        "message": "Code PIN mis à jour. Tu peux maintenant te reconnecter."
    })))
}

#[derive(Debug, Deserialize)]
pub struct RefreshRequest {
    pub refresh_token: String,
}

#[derive(Debug, Serialize)]
pub struct RefreshResponse {
    pub access_token: String,
    pub user: UserPublic,
    pub quota: QuotaInfo,
}

pub async fn refresh(
    State(state): State<AppState>,
    Json(req): Json<RefreshRequest>,
) -> Result<Json<RefreshResponse>, AppError> {
    let raw = req.refresh_token.trim();
    if raw.is_empty() {
        return Err(AppError::unauthorized("Jeton de rafraîchissement manquant."));
    }
    let token_hash = hash_hmac_hex(&state.config.jwt_secret, raw);

    #[derive(FromRow)]
    struct SessionRow {
        id: Uuid,
        user_id: Uuid,
        email: String,
    }

    let row: SessionRow = sqlx::query_as(
        r#"
        SELECT s.id, s.user_id, u.email
        FROM auth_sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.refresh_token_hash = $1
          AND s.revoked_at IS NULL
          AND s.expires_at > NOW()
          AND u.is_active = TRUE
        "#,
    )
    .bind(&token_hash)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::unauthorized("Session expirée. Reconnecte-toi."))?;

    sqlx::query("UPDATE auth_sessions SET last_used_at = NOW() WHERE id = $1")
        .bind(row.id)
        .execute(&state.pool)
        .await?;

    let access_token =
        issue_access_token(&state.config.jwt_secret, row.user_id, &row.email, row.id)?;
    let user = fetch_user_public(&state.pool, row.user_id).await?;
    let quota = fetch_user_quota(&state.pool, row.user_id).await?;

    Ok(Json(RefreshResponse {
        access_token,
        user,
        quota,
    }))
}

pub async fn logout(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<serde_json::Value>, AppError> {
    sqlx::query("UPDATE auth_sessions SET revoked_at = NOW() WHERE id = $1")
        .bind(auth.session_id)
        .execute(&state.pool)
        .await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

#[derive(Debug, Serialize)]
pub struct MeResponse {
    pub user: UserPublic,
    pub quota: QuotaInfo,
}

pub async fn me(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<MeResponse>, AppError> {
    let user = fetch_user_public(&state.pool, auth.user_id).await?;
    let quota = fetch_user_quota(&state.pool, auth.user_id).await?;
    Ok(Json(MeResponse { user, quota }))
}

pub fn normalize_avatar_color(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() == 7
        && trimmed.starts_with('#')
        && trimmed.bytes().skip(1).all(|b| b.is_ascii_hexdigit())
    {
        trimmed.to_ascii_lowercase()
    } else {
        "#3b82f6".to_string()
    }
}

#[derive(Debug, Deserialize)]
pub struct UpdateProfileRequest {
    #[serde(default)]
    pub display_name: String,
    #[serde(default)]
    pub avatar_color: String,
    #[serde(default)]
    pub bio: String,
}

#[derive(Debug, Serialize)]
pub struct UpdateProfileResponse {
    pub user: UserPublic,
}

pub async fn update_profile(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<UpdateProfileRequest>,
) -> Result<Json<UpdateProfileResponse>, AppError> {
    let display_name = validate_display_name(&req.display_name)?;
    let avatar_color = normalize_avatar_color(&req.avatar_color);
    let bio = req.bio.trim().chars().take(180).collect::<String>();

    sqlx::query(
        r#"
        UPDATE users
        SET display_name = $1, avatar_color = $2, bio = $3, updated_at = NOW()
        WHERE id = $4
        "#,
    )
    .bind(&display_name)
    .bind(&avatar_color)
    .bind(&bio)
    .bind(auth.user_id)
    .execute(&state.pool)
    .await?;

    let user = fetch_user_public(&state.pool, auth.user_id).await?;
    Ok(Json(UpdateProfileResponse { user }))
}

#[derive(Debug, Deserialize)]
pub struct ChangePinRequest {
    pub current_pin: String,
    pub new_pin: String,
}

pub async fn change_pin(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<ChangePinRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    let current_pin = validate_pin(&req.current_pin)?;
    let new_pin = validate_pin(&req.new_pin)?;

    let pin_hash: String = sqlx::query_scalar("SELECT pin_hash FROM users WHERE id = $1")
        .bind(auth.user_id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::unauthorized("Utilisateur introuvable."))?;

    if !verify_pin_hash_async(current_pin.to_string(), pin_hash).await {
        return Err(AppError::unauthorized("Code PIN actuel incorrect."));
    }

    let next_hash = hash_pin_async(new_pin.to_string()).await?;
    sqlx::query(
        "UPDATE users SET pin_hash = $1, failed_pin_attempts = 0, locked_until = NULL, updated_at = NOW() WHERE id = $2",
    )
    .bind(&next_hash)
    .bind(auth.user_id)
    .execute(&state.pool)
    .await?;

    Ok(Json(serde_json::json!({
        "ok": true,
        "message": "Code PIN mis à jour avec succès."
    })))
}
