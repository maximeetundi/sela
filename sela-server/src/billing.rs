use crate::auth::{normalize_email, verify_hmac_hex, AuthUser};
use crate::error::AppError;
use crate::state::{fetch_user_public, fetch_user_quota, AppState, PlanRecord, QuotaInfo, UserPublic};
use axum::body::Bytes;
use axum::extract::State;
use axum::http::HeaderMap;
use axum::Json;
use chrono::{Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Debug, Serialize)]
pub struct PlansResponse {
    pub plans: Vec<PlanRecord>,
}

pub async fn list_plans(State(state): State<AppState>) -> Result<Json<PlansResponse>, AppError> {
    let plans: Vec<PlanRecord> = sqlx::query_as(
        r#"
        SELECT id, name, description, monthly_tokens, daily_requests, rpm_limit,
               allowed_tiers, price_eur_cents, price_xaf, is_active, sort_order
        FROM plans
        WHERE is_active = TRUE
        ORDER BY sort_order ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(PlansResponse { plans }))
}

#[derive(Debug, Deserialize)]
pub struct CheckoutRequest {
    pub plan_id: String,
    #[serde(default = "default_provider")]
    pub provider: String, // "stripe" | "cinetpay" | "fedapay" | "flutterwave"
    #[serde(default)]
    pub currency: String,
}

fn default_provider() -> String {
    "stripe".to_string()
}

pub async fn start_checkout(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<CheckoutRequest>,
) -> Result<Json<Value>, AppError> {
    let plan: PlanRecord = sqlx::query_as(
        r#"
        SELECT id, name, description, monthly_tokens, daily_requests, rpm_limit,
               allowed_tiers, price_eur_cents, price_xaf, is_active, sort_order
        FROM plans
        WHERE id = $1 AND is_active = TRUE
        "#,
    )
    .bind(req.plan_id.trim())
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::not_found("Plan introuvable."))?;

    if plan.id == "free" {
        return Err(AppError::bad_request("Le plan gratuit ne nécessite aucun paiement."));
    }

    let provider = req.provider.trim().to_ascii_lowercase();
    let currency = if req.currency.trim().is_empty() {
        if provider == "stripe" { "EUR" } else { "XAF" }
    } else {
        req.currency.trim()
    }
    .to_ascii_uppercase();
    let amount_minor = if currency == "XAF" {
        plan.price_xaf
    } else {
        plan.price_eur_cents
    };

    let sub_id = Uuid::new_v4();
    sqlx::query(
        r#"
        INSERT INTO subscriptions (id, user_id, plan_id, provider, currency, amount_minor, status)
        VALUES ($1, $2, $3, $4, $5, $6, 'pending')
        "#,
    )
    .bind(sub_id)
    .bind(auth.user_id)
    .bind(&plan.id)
    .bind(&provider)
    .bind(&currency)
    .bind(amount_minor)
    .execute(&state.pool)
    .await?;

    if provider == "stripe" && state.config.stripe_secret_key.trim().is_empty() {
        return Err(AppError::not_implemented(
            "Le paiement Stripe est prêt côté base de données et webhook, mais STRIPE_SECRET_KEY n'est pas encore renseigné sur le serveur.",
        ));
    }
    if provider != "stripe" && state.config.mobile_money_webhook_secret.trim().is_empty() {
        return Err(AppError::not_implemented(format!(
            "Le paiement Mobile Money ({provider}) est prêt côté webhook, mais les clés marchand ne sont pas encore configurées sur le serveur."
        )));
    }

    Ok(Json(serde_json::json!({
        "subscription_id": sub_id,
        "plan_id": plan.id,
        "provider": provider,
        "currency": currency,
        "amount_minor": amount_minor,
        "status": "pending",
        "message": "Souscription enregistrée. Configurez l'URL de redirection du prestataire."
    })))
}

async fn apply_webhook_upgrade(
    state: &AppState,
    provider: &str,
    event_id: &str,
    payload: &Value,
    email: &str,
    plan_id: &str,
    days: i64,
) -> Result<bool, AppError> {
    let inserted: Option<Uuid> = sqlx::query_scalar(
        r#"
        INSERT INTO payment_events (id, provider, external_event_id, payload)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (provider, external_event_id) DO NOTHING
        RETURNING id
        "#,
    )
    .bind(Uuid::new_v4())
    .bind(provider)
    .bind(event_id)
    .bind(payload)
    .fetch_optional(&state.pool)
    .await?;

    if inserted.is_none() {
        return Ok(false); // déjà traité (idempotent)
    }

    let expires_at = Utc::now() + Duration::days(days.max(1));
    let email_norm = normalize_email(email)?;

    sqlx::query(
        r#"
        UPDATE users
        SET plan_id = $1, plan_expires_at = $2, updated_at = NOW()
        WHERE email = $3
        "#,
    )
    .bind(plan_id)
    .bind(expires_at)
    .bind(&email_norm)
    .execute(&state.pool)
    .await?;

    Ok(true)
}

pub async fn webhook_stripe(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let secret = state.config.stripe_webhook_secret.trim();
    if secret.is_empty() {
        return Err(AppError::not_implemented("STRIPE_WEBHOOK_SECRET non configuré."));
    }
    let sig = headers
        .get("x-sela-signature")
        .or_else(|| headers.get("stripe-signature"))
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let body_str = std::str::from_utf8(&body)
        .map_err(|_| AppError::bad_request("Corps webhook invalide."))?;
    if !verify_hmac_hex(secret, body_str, sig) {
        return Err(AppError::unauthorized("Signature webhook invalide."));
    }

    let payload: Value = serde_json::from_str(body_str)
        .map_err(|_| AppError::bad_request("JSON webhook invalide."))?;
    let event_id = payload
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| AppError::bad_request("Champ 'id' manquant."))?;
    let email = payload
        .pointer("/data/object/customer_email")
        .or_else(|| payload.get("email"))
        .and_then(|v| v.as_str())
        .ok_or_else(|| AppError::bad_request("E-mail client manquant."))?;
    let plan_id = payload
        .pointer("/data/object/metadata/plan_id")
        .or_else(|| payload.get("plan_id"))
        .and_then(|v| v.as_str())
        .unwrap_or("pro");

    let processed =
        apply_webhook_upgrade(&state, "stripe", event_id, &payload, email, plan_id, 30).await?;
    Ok(Json(serde_json::json!({ "ok": true, "processed": processed })))
}

pub async fn webhook_mobile_money(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let secret = state.config.mobile_money_webhook_secret.trim();
    if secret.is_empty() {
        return Err(AppError::not_implemented(
            "MOBILE_MONEY_WEBHOOK_SECRET non configuré.",
        ));
    }
    let sig = headers
        .get("x-sela-signature")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let body_str = std::str::from_utf8(&body)
        .map_err(|_| AppError::bad_request("Corps webhook invalide."))?;
    if !verify_hmac_hex(secret, body_str, sig) {
        return Err(AppError::unauthorized("Signature webhook Mobile Money invalide."));
    }

    let payload: Value = serde_json::from_str(body_str)
        .map_err(|_| AppError::bad_request("JSON webhook invalide."))?;
    let provider = payload
        .get("provider")
        .and_then(|v| v.as_str())
        .unwrap_or("mobile_money");
    let event_id = payload
        .get("transaction_id")
        .or_else(|| payload.get("id"))
        .and_then(|v| v.as_str())
        .ok_or_else(|| AppError::bad_request("Champ 'transaction_id' manquant."))?;
    let email = payload
        .get("email")
        .and_then(|v| v.as_str())
        .ok_or_else(|| AppError::bad_request("Champ 'email' manquant."))?;
    let plan_id = payload
        .get("plan_id")
        .and_then(|v| v.as_str())
        .unwrap_or("pro");
    let days = payload.get("days").and_then(|v| v.as_i64()).unwrap_or(30);

    let processed =
        apply_webhook_upgrade(&state, provider, event_id, &payload, email, plan_id, days).await?;
    Ok(Json(serde_json::json!({ "ok": true, "processed": processed })))
}

#[derive(Debug, Deserialize)]
pub struct AdminGrantPlanRequest {
    pub email: String,
    pub plan_id: String,
    #[serde(default = "default_days")]
    pub days: i64,
}

fn default_days() -> i64 {
    30
}

#[derive(Debug, Serialize)]
pub struct AdminGrantPlanResponse {
    pub ok: bool,
    pub user: UserPublic,
    pub quota: QuotaInfo,
}

pub async fn admin_grant_plan(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<AdminGrantPlanRequest>,
) -> Result<Json<AdminGrantPlanResponse>, AppError> {
    let provided = headers
        .get("x-admin-key")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if provided.is_empty() || provided != state.config.admin_api_key {
        return Err(AppError::unauthorized("Clé administrateur invalide."));
    }

    let email = normalize_email(&req.email)?;
    let plan_id = req.plan_id.trim();

    let plan_exists: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM plans WHERE id = $1)")
            .bind(plan_id)
            .fetch_one(&state.pool)
            .await?;
    if !plan_exists {
        return Err(AppError::not_found("Plan introuvable."));
    }

    let expires_at = if plan_id == "free" {
        None
    } else {
        Some(Utc::now() + Duration::days(req.days.max(1)))
    };

    let user_id: Uuid = sqlx::query_scalar(
        r#"
        UPDATE users
        SET plan_id = $1, plan_expires_at = $2, updated_at = NOW()
        WHERE email = $3
        RETURNING id
        "#,
    )
    .bind(plan_id)
    .bind(expires_at)
    .bind(&email)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::not_found("Utilisateur introuvable."))?;

    let user = fetch_user_public(&state.pool, user_id).await?;
    let quota = fetch_user_quota(&state.pool, user_id).await?;

    Ok(Json(AdminGrantPlanResponse {
        ok: true,
        user,
        quota,
    }))
}
