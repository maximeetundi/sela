use crate::auth::{normalize_email, verify_hmac_hex, AuthUser};
use crate::error::AppError;
use crate::state::{fetch_user_public, fetch_user_quota, AppState, PlanRecord, QuotaInfo, UserPublic};
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use chrono::{Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
pub struct SebPayOperator {
    pub code: &'static str,
    pub name: &'static str,
}

#[derive(Debug, Clone, Serialize)]
pub struct SebPayCountry {
    pub code: &'static str,
    pub name: &'static str,
    pub prefix: &'static str,
    pub currency: &'static str,
    pub operators: Vec<SebPayOperator>,
}

struct CountryDef {
    code: &'static str,
    name: &'static str,
    prefix: &'static str,
    currency: &'static str,
    ops: &'static [(&'static str, &'static str)],
}

// Liste alignée exactement sur /opt/wdm/src/countries.js (zones CFA XAF / XOF supportées par SebPay)
const SEBPAY_COUNTRIES_TABLE: &[CountryDef] = &[
    CountryDef {
        code: "CM",
        name: "Cameroun",
        prefix: "237",
        currency: "XAF",
        ops: &[("mtn", "MTN MoMo"), ("orange", "Orange Money")],
    },
    CountryDef {
        code: "BJ",
        name: "Bénin",
        prefix: "229",
        currency: "XOF",
        ops: &[
            ("mtn", "MTN MoMo"),
            ("moov", "Moov Money"),
            ("celtiis", "Celtiis Cash"),
        ],
    },
    CountryDef {
        code: "CI",
        name: "Côte d'Ivoire",
        prefix: "225",
        currency: "XOF",
        ops: &[("mtn", "MTN MoMo"), ("moov", "Moov Money")],
    },
    CountryDef {
        code: "TG",
        name: "Togo",
        prefix: "228",
        currency: "XOF",
        ops: &[("moov", "Moov Money"), ("togocom", "Togocom (TMoney)")],
    },
    CountryDef {
        code: "BF",
        name: "Burkina Faso",
        prefix: "226",
        currency: "XOF",
        ops: &[("moov", "Moov Money")],
    },
    CountryDef {
        code: "ML",
        name: "Mali",
        prefix: "223",
        currency: "XOF",
        ops: &[("moov", "Moov Money")],
    },
    CountryDef {
        code: "NE",
        name: "Niger",
        prefix: "227",
        currency: "XOF",
        ops: &[("airtel", "Airtel Money"), ("moov", "Moov Money")],
    },
    CountryDef {
        code: "GA",
        name: "Gabon",
        prefix: "241",
        currency: "XAF",
        ops: &[("airtel", "Airtel Money"), ("moov", "Moov Money")],
    },
    CountryDef {
        code: "CG",
        name: "Congo",
        prefix: "242",
        currency: "XAF",
        ops: &[("mtn", "MTN MoMo")],
    },
    CountryDef {
        code: "TD",
        name: "Tchad",
        prefix: "235",
        currency: "XAF",
        ops: &[("moov", "Moov Money")],
    },
    CountryDef {
        code: "GW",
        name: "Guinée-Bissau",
        prefix: "245",
        currency: "XOF",
        ops: &[("orange", "Orange Money")],
    },
];

fn sebpay_configured(state: &AppState) -> bool {
    !state.config.sebpay_public_key.trim().is_empty()
        && !state.config.sebpay_secret_key.trim().is_empty()
}

fn find_country_def(code: &str, filter: &[String]) -> Option<&'static CountryDef> {
    let upper = code.trim().to_ascii_uppercase();
    if !filter.is_empty() && !filter.iter().any(|c| c == &upper) {
        return None;
    }
    SEBPAY_COUNTRIES_TABLE.iter().find(|c| c.code == upper)
}

pub fn normalize_sebpay_phone(
    country_code: &str,
    prefix: &str,
    operator: &str,
    raw: &str,
) -> Result<String, AppError> {
    let mut digits: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
    if let Some(stripped) = digits.strip_prefix("00") {
        digits = stripped.to_string();
    }
    if !digits.starts_with(prefix) {
        digits = format!("{prefix}{digits}");
    }
    if digits.len() < 9 || digits.len() > 15 {
        return Err(AppError::bad_request(
            "Numéro de téléphone Mobile Money invalide.",
        ));
    }

    // Même contrôle opérateur Cameroun que dans /opt/wdm/src/payments.js
    if country_code.eq_ignore_ascii_case("CM") {
        if let Some(local) = digits.strip_prefix("237") {
            let is_orange = local.starts_with("69")
                || local.starts_with("655")
                || local.starts_with("656")
                || local.starts_with("657")
                || local.starts_with("658")
                || local.starts_with("659")
                || local.starts_with("685")
                || local.starts_with("686")
                || local.starts_with("687")
                || local.starts_with("688")
                || local.starts_with("689");
            let is_mtn = local.starts_with("67")
                || local.starts_with("680")
                || local.starts_with("681")
                || local.starts_with("682")
                || local.starts_with("683")
                || local.starts_with("684")
                || local.starts_with("650")
                || local.starts_with("651")
                || local.starts_with("652")
                || local.starts_with("653")
                || local.starts_with("654");
            let op_lower = operator.trim().to_ascii_lowercase();
            if op_lower == "mtn" && is_orange {
                return Err(AppError::bad_request(
                    "Ce numéro semble être Orange Money : sélectionne Orange Money.",
                ));
            }
            if op_lower == "orange" && is_mtn {
                return Err(AppError::bad_request(
                    "Ce numéro semble être MTN MoMo : sélectionne MTN MoMo.",
                ));
            }
        }
    }

    Ok(digits)
}

fn unwrap_sebpay_data(v: &Value) -> &Value {
    match v.get("data") {
        Some(d) if d.is_object() => d,
        _ => v,
    }
}

fn round_up_to_5(amount: i32) -> i32 {
    if amount <= 0 {
        0
    } else {
        ((amount + 4) / 5) * 5
    }
}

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

#[derive(Debug, Clone, Copy, Serialize)]
pub struct BillingDurationSpec {
    pub months: i32,
    pub days: i32,
    pub discount_percent: i32,
}

pub const BILLING_DURATIONS: &[BillingDurationSpec] = &[
    BillingDurationSpec {
        months: 1,
        days: 30,
        discount_percent: 0,
    },
    BillingDurationSpec {
        months: 3,
        days: 90,
        discount_percent: 10,
    },
    BillingDurationSpec {
        months: 6,
        days: 180,
        discount_percent: 15,
    },
    BillingDurationSpec {
        months: 12,
        days: 365,
        discount_percent: 20,
    },
    BillingDurationSpec {
        months: 24,
        days: 730,
        discount_percent: 30,
    },
];

pub fn resolve_billing_duration(months: i32) -> Result<BillingDurationSpec, AppError> {
    BILLING_DURATIONS
        .iter()
        .copied()
        .find(|d| d.months == months)
        .ok_or_else(|| {
            AppError::bad_request(
                "Durée d'abonnement invalide (choisis 1, 3, 6, 12 ou 24 mois).",
            )
        })
}

pub fn compute_duration_amount_xaf(monthly_price_xaf: i32, spec: BillingDurationSpec) -> i32 {
    let raw = (monthly_price_xaf as i64)
        * (spec.months as i64)
        * ((100 - spec.discount_percent) as i64)
        / 100;
    round_up_to_5(raw.max(0) as i32)
}

#[derive(Debug, Serialize)]
pub struct PaymentCountriesResponse {
    pub configured: bool,
    pub provider: &'static str,
    pub countries: Vec<SebPayCountry>,
    pub durations: Vec<BillingDurationSpec>,
}

pub async fn list_payment_countries(
    State(state): State<AppState>,
) -> Result<Json<PaymentCountriesResponse>, AppError> {
    let filter = &state.config.sebpay_countries;
    let countries: Vec<SebPayCountry> = SEBPAY_COUNTRIES_TABLE
        .iter()
        .filter(|c| filter.is_empty() || filter.iter().any(|f| f == c.code))
        .map(|c| SebPayCountry {
            code: c.code,
            name: c.name,
            prefix: c.prefix,
            currency: c.currency,
            operators: c
                .ops
                .iter()
                .map(|(code, name)| SebPayOperator { code, name })
                .collect(),
        })
        .collect();

    Ok(Json(PaymentCountriesResponse {
        configured: sebpay_configured(&state),
        provider: "sebpay",
        countries,
        durations: BILLING_DURATIONS.to_vec(),
    }))
}

#[derive(Debug, Deserialize)]
pub struct CheckoutRequest {
    pub plan_id: String,
    #[serde(default = "default_provider")]
    pub provider: String, // "sebpay" | "stripe" | ...
    #[serde(default)]
    pub currency: String,
    #[serde(default)]
    pub country: String,
    #[serde(default)]
    pub operator: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default = "default_duration_months")]
    pub duration_months: i32,
}

fn default_provider() -> String {
    "sebpay".to_string()
}

fn default_duration_months() -> i32 {
    1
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
        return Err(AppError::bad_request(
            "Le plan gratuit ne nécessite aucun paiement.",
        ));
    }

    let provider = req.provider.trim().to_ascii_lowercase();

    if provider == "sebpay" {
        if !sebpay_configured(&state) {
            return Err(AppError::not_implemented(
                "Le paiement Mobile Money SebPay n'est pas encore configuré sur le serveur.",
            ));
        }

        let country_def = find_country_def(&req.country, &state.config.sebpay_countries)
            .ok_or_else(|| {
                AppError::bad_request("Pays non pris en charge ou non activé pour Mobile Money.")
            })?;

        let op_raw = req.operator.trim().to_ascii_lowercase();
        let op_def = country_def
            .ops
            .iter()
            .find(|(code, _)| code.eq_ignore_ascii_case(&op_raw))
            .ok_or_else(|| {
                AppError::bad_request("Opérateur Mobile Money invalide pour ce pays.")
            })?;

        let dur = resolve_billing_duration(req.duration_months)?;
        let normalized_phone =
            normalize_sebpay_phone(country_def.code, country_def.prefix, op_def.0, &req.phone)?;
        let amount = compute_duration_amount_xaf(plan.price_xaf, dur);
        if amount <= 0 {
            return Err(AppError::bad_request("Montant du plan invalide."));
        }
        let currency = country_def.currency;

        let sub_id = Uuid::new_v4();
        let external_ref = format!("SELA-{sub_id}");
        sqlx::query(
            r#"
            INSERT INTO subscriptions (id, user_id, plan_id, provider, currency, amount_minor, external_ref, duration_months, duration_days, status)
            VALUES ($1, $2, $3, 'sebpay', $4, $5, $6, $7, $8, 'pending')
            "#,
        )
        .bind(sub_id)
        .bind(auth.user_id)
        .bind(&plan.id)
        .bind(currency)
        .bind(amount)
        .bind(&external_ref)
        .bind(dur.months)
        .bind(dur.days)
        .execute(&state.pool)
        .await?;

        let user = fetch_user_public(&state.pool, auth.user_id).await?;
        let callback_url = format!(
            "{}/api/v1/billing/webhooks/sebpay",
            state.config.r2_public_base_url
        );

        let payload = serde_json::json!({
            "amount": amount,
            "currency": currency,
            "phone": normalized_phone,
            "operator": op_def.0,
            "country": country_def.code,
            "external_reference": external_ref,
            "callback_url": callback_url,
            "customer_name": if user.display_name.trim().is_empty() { Value::Null } else { Value::String(user.display_name.clone()) },
            "customer_email": user.email,
        });

        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(45))
            .build()
            .map_err(|_| AppError::internal("Impossible d'initialiser le client HTTP SebPay."))?;

        let url = format!("{}/collections", state.config.sebpay_base_url);
        let resp = client
            .post(&url)
            .header("X-Public-Key", state.config.sebpay_public_key.trim())
            .header("X-Secret-Key", state.config.sebpay_secret_key.trim())
            .header("Content-Type", "application/json")
            .json(&payload)
            .send()
            .await
            .map_err(|e| {
                tracing::error!("Erreur réseau SebPay POST /collections : {}", e);
                AppError::service_unavailable("Passerelle SebPay temporairement inaccessible.")
            })?;

        let status = resp.status();
        let body_json: Value = resp.json().await.unwrap_or(Value::Object(Default::default()));
        let data = unwrap_sebpay_data(&body_json);
        let err_code = body_json
            .pointer("/errors/code")
            .or_else(|| body_json.get("code"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let has_ref = data.get("transaction_id").is_some() || data.get("external_reference").is_some();

        if !status.is_success() || !has_ref {
            let _ = sqlx::query(
                "UPDATE subscriptions SET status = 'failed', updated_at = NOW() WHERE id = $1",
            )
            .bind(sub_id)
            .execute(&state.pool)
            .await;

            tracing::warn!(
                "SebPay collection refusée ({}, code={}): {}",
                status,
                err_code,
                serde_json::to_string(&body_json)
                    .unwrap_or_default()
                    .chars()
                    .take(260)
                    .collect::<String>()
            );

            if matches!(err_code, "PAYMENT_DECLINED" | "OTP_REQUIRED")
                || (status == StatusCode::UNPROCESSABLE_ENTITY && err_code != "AMOUNT_TOO_LOW")
            {
                return Err(AppError::bad_request(
                    "Numéro Mobile Money refusé ou invalide. Vérifie le numéro et l'opérateur.",
                ));
            }
            if status == StatusCode::SERVICE_UNAVAILABLE
                || err_code.contains("COUNTRY_UNAVAILABLE")
                || err_code.contains("OPERATOR_MAINTENANCE")
                || err_code.contains("AGGREGATOR_MAINTENANCE")
                || err_code.contains("ACCOUNT_PAYIN_DISABLED")
            {
                return Err(AppError::service_unavailable(
                    "Ce pays ou cet opérateur Mobile Money est temporairement indisponible.",
                ));
            }
            return Err(AppError::service_unavailable(
                "Impossible d'initier le paiement SebPay pour le moment.",
            ));
        }

        let tx_id = data
            .get("transaction_id")
            .and_then(|v| v.as_str())
            .unwrap_or(&external_ref)
            .to_string();

        return Ok(Json(serde_json::json!({
            "subscription_id": sub_id,
            "external_reference": external_ref,
            "transaction_id": tx_id,
            "plan_id": plan.id,
            "provider": "sebpay",
            "currency": currency,
            "amount_minor": amount,
            "duration_months": dur.months,
            "duration_days": dur.days,
            "status": "pending",
            "message": "Demande envoyée. Valide le paiement Mobile Money sur ton téléphone."
        })));
    }

    let currency = if req.currency.trim().is_empty() {
        if provider == "stripe" { "EUR" } else { "XAF" }
    } else {
        req.currency.trim()
    }
    .to_ascii_uppercase();
    let amount_minor = if currency == "XAF" || currency == "XOF" {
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
            "Le paiement Stripe n'est pas configuré sur le serveur. Utilise Mobile Money (SebPay).",
        ));
    }

    Err(AppError::not_implemented(
        "Utilise le paiement Mobile Money (SebPay).",
    ))
}

#[derive(Debug, sqlx::FromRow)]
struct SubscriptionRow {
    id: Uuid,
    user_id: Uuid,
    plan_id: String,
    provider: String,
    currency: String,
    amount_minor: i32,
    external_ref: Option<String>,
    duration_months: i32,
    duration_days: i32,
    status: String,
}

async fn fulfil_sebpay_subscription(
    state: &AppState,
    sub: &SubscriptionRow,
    external_ref: &str,
    payload: &Value,
) -> Result<(), AppError> {
    let inserted: Option<Uuid> = sqlx::query_scalar(
        r#"
        INSERT INTO payment_events (id, provider, external_event_id, payload)
        VALUES ($1, 'sebpay', $2, $3)
        ON CONFLICT (provider, external_event_id) DO NOTHING
        RETURNING id
        "#,
    )
    .bind(Uuid::new_v4())
    .bind(external_ref)
    .bind(payload)
    .fetch_optional(&state.pool)
    .await?;

    if inserted.is_none() {
        return Ok(());
    }

    sqlx::query(
        "UPDATE subscriptions SET status = 'paid', updated_at = NOW() WHERE id = $1",
    )
    .bind(sub.id)
    .execute(&state.pool)
    .await?;

    sqlx::query(
        r#"
        UPDATE users
        SET plan_id = $1,
            plan_expires_at = CASE
                WHEN plan_id = $1 AND plan_expires_at IS NOT NULL AND plan_expires_at > NOW()
                THEN plan_expires_at + ($2::int * INTERVAL '1 day')
                ELSE NOW() + ($2::int * INTERVAL '1 day')
            END,
            updated_at = NOW()
        WHERE id = $3
        "#,
    )
    .bind(&sub.plan_id)
    .bind(sub.duration_days.max(1))
    .bind(sub.user_id)
    .execute(&state.pool)
    .await?;

    Ok(())
}

/// Vérifie le statut réel directement auprès de SebPay (exactement comme WDM) :
/// le webhook ne sert qu'à déclencher cette lecture de confirmation.
async fn refresh_sebpay_subscription(
    state: &AppState,
    sub: SubscriptionRow,
) -> Result<SubscriptionRow, AppError> {
    if sub.status != "pending" || sub.provider != "sebpay" || !sebpay_configured(state) {
        return Ok(sub);
    }
    let external_ref = match sub.external_ref.as_deref() {
        Some(r) if !r.trim().is_empty() => r.to_string(),
        _ => format!("SELA-{}", sub.id),
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|_| AppError::internal("Client HTTP SebPay indisponible."))?;

    let url = format!(
        "{}/collections/{}",
        state.config.sebpay_base_url, external_ref
    );
    let resp = match client
        .get(&url)
        .header("X-Public-Key", state.config.sebpay_public_key.trim())
        .header("X-Secret-Key", state.config.sebpay_secret_key.trim())
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!("SebPay GET /collections/{} échec réseau : {}", external_ref, e);
            return Ok(sub);
        }
    };

    if !resp.status().is_success() {
        return Ok(sub);
    }

    let body_json: Value = resp.json().await.unwrap_or(Value::Object(Default::default()));
    let data = unwrap_sebpay_data(&body_json);
    let st = data
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if st == "approved" {
        if let Some(got_ref) = data.get("external_reference").and_then(|v| v.as_str()) {
            if got_ref != external_ref {
                tracing::warn!(
                    "SebPay mismatch external_reference: expected {}, got {}",
                    external_ref,
                    got_ref
                );
                return Ok(sub);
            }
        }
        if let Some(got_amount) = data.get("amount").and_then(|v| v.as_f64()) {
            if (got_amount.round() as i32) != sub.amount_minor {
                tracing::warn!(
                    "SebPay mismatch amount for {}: expected {}, got {}",
                    external_ref,
                    sub.amount_minor,
                    got_amount
                );
                return Ok(sub);
            }
        }
        fulfil_sebpay_subscription(state, &sub, &external_ref, &body_json).await?;
    } else if matches!(st.as_str(), "rejected" | "failed" | "cancelled" | "canceled") {
        let _ = sqlx::query(
            "UPDATE subscriptions SET status = 'failed', updated_at = NOW() WHERE id = $1",
        )
        .bind(sub.id)
        .execute(&state.pool)
        .await;
    }

    let updated: SubscriptionRow = sqlx::query_as(
        r#"
        SELECT id, user_id, plan_id, provider, currency, amount_minor, external_ref, duration_months, duration_days, status
        FROM subscriptions
        WHERE id = $1
        "#,
    )
    .bind(sub.id)
    .fetch_one(&state.pool)
    .await?;

    Ok(updated)
}

#[derive(Debug, Serialize)]
pub struct SubscriptionStatusResponse {
    pub subscription_id: Uuid,
    pub plan_id: String,
    pub provider: String,
    pub currency: String,
    pub amount_minor: i32,
    pub duration_months: i32,
    pub duration_days: i32,
    pub status: String,
    pub user: UserPublic,
    pub quota: QuotaInfo,
}

pub async fn get_subscription_status(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(sub_id): Path<Uuid>,
) -> Result<Json<SubscriptionStatusResponse>, AppError> {
    let sub: SubscriptionRow = sqlx::query_as(
        r#"
        SELECT id, user_id, plan_id, provider, currency, amount_minor, external_ref, duration_months, duration_days, status
        FROM subscriptions
        WHERE id = $1 AND user_id = $2
        "#,
    )
    .bind(sub_id)
    .bind(auth.user_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::not_found("Transaction introuvable."))?;

    let refreshed = refresh_sebpay_subscription(&state, sub).await?;
    let user = fetch_user_public(&state.pool, auth.user_id).await?;
    let quota = fetch_user_quota(&state.pool, auth.user_id).await?;

    Ok(Json(SubscriptionStatusResponse {
        subscription_id: refreshed.id,
        plan_id: refreshed.plan_id,
        provider: refreshed.provider,
        currency: refreshed.currency,
        amount_minor: refreshed.amount_minor,
        duration_months: refreshed.duration_months,
        duration_days: refreshed.duration_days,
        status: refreshed.status,
        user,
        quota,
    }))
}

pub async fn webhook_sebpay(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let secret = state.config.sebpay_secret_key.trim();
    if secret.is_empty() {
        return Err(AppError::not_implemented("SEBPAY_SECRET_KEY non configuré."));
    }
    let sig = headers
        .get("x-sebpay-signature")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let body_str = std::str::from_utf8(&body)
        .map_err(|_| AppError::bad_request("Corps webhook invalide."))?;
    if !verify_hmac_hex(secret, body_str, &sig) {
        tracing::warn!("SebPay webhook : signature invalide.");
        return Err(AppError::unauthorized("Signature webhook SebPay invalide."));
    }

    let payload: Value = serde_json::from_str(body_str)
        .map_err(|_| AppError::bad_request("JSON webhook invalide."))?;
    let data = unwrap_sebpay_data(&payload);
    let external_ref = data
        .get("external_reference")
        .or_else(|| payload.get("external_reference"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();

    if external_ref.is_empty() {
        return Ok(Json(serde_json::json!({ "ok": true, "ignored": true })));
    }

    let sub: Option<SubscriptionRow> = sqlx::query_as(
        r#"
        SELECT id, user_id, plan_id, provider, currency, amount_minor, external_ref, duration_months, duration_days, status
        FROM subscriptions
        WHERE provider = 'sebpay' AND external_ref = $1
        "#,
    )
    .bind(external_ref)
    .fetch_optional(&state.pool)
    .await?;

    let Some(sub) = sub else {
        return Ok(Json(serde_json::json!({ "ok": true, "ignored": true })));
    };
    if sub.status == "paid" {
        return Ok(Json(serde_json::json!({ "ok": true, "already": true })));
    }

    let after = refresh_sebpay_subscription(&state, sub).await?;
    Ok(Json(serde_json::json!({
        "ok": true,
        "status": after.status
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
        return Ok(false);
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
        return Err(AppError::unauthorized(
            "Signature webhook Mobile Money invalide.",
        ));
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
