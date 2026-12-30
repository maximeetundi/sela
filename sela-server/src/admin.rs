use crate::error::AppError;
use crate::state::{current_billing_period, AppState, PlanRecord};
use axum::extract::{FromRequestParts, Path, Query, State};
use axum::http::request::Parts;
use axum::Json;
use chrono::{DateTime, Duration, Utc};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

const ADMIN_TOKEN_HOURS: i64 = 12;

#[derive(Debug, Serialize, Deserialize)]
pub struct AdminClaims {
    pub sub: String,
    pub role: String,
    pub iat: usize,
    pub exp: usize,
}

pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() || ab.is_empty() {
        return false;
    }
    let mut diff: u8 = 0;
    for (x, y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn issue_admin_token(jwt_secret: &str) -> Result<String, AppError> {
    let now = Utc::now();
    let exp = now + Duration::hours(ADMIN_TOKEN_HOURS);
    let claims = AdminClaims {
        sub: "admin".to_string(),
        role: "admin".to_string(),
        iat: now.timestamp() as usize,
        exp: exp.timestamp() as usize,
    };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(jwt_secret.as_bytes()),
    )
    .map_err(|_| AppError::internal("Impossible de générer le jeton admin."))
}

pub fn verify_admin_token(jwt_secret: &str, token: &str) -> Result<AdminClaims, AppError> {
    let data = decode::<AdminClaims>(
        token,
        &DecodingKey::from_secret(jwt_secret.as_bytes()),
        &Validation::default(),
    )
    .map_err(|_| AppError::unauthorized("Session admin invalide ou expirée."))?;
    if data.claims.role != "admin" {
        return Err(AppError::unauthorized("Rôle administrateur requis."));
    }
    Ok(data.claims)
}

#[derive(Debug, Clone)]
pub struct AdminAuth;

impl FromRequestParts<AppState> for AdminAuth {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        if let Some(key) = parts.headers.get("x-admin-key").and_then(|v| v.to_str().ok()) {
            if constant_time_eq(key.trim(), state.config.admin_api_key.trim()) {
                return Ok(AdminAuth);
            }
        }
        if let Some(auth_val) = parts
            .headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
        {
            if let Some(tok) = auth_val.strip_prefix("Bearer ").map(|s| s.trim()) {
                verify_admin_token(&state.config.jwt_secret, tok)?;
                return Ok(AdminAuth);
            }
        }
        Err(AppError::unauthorized("Authentification administrateur requise."))
    }
}

#[derive(Debug, Deserialize)]
pub struct AdminLoginRequest {
    pub admin_key: String,
}

#[derive(Debug, Serialize)]
pub struct AdminLoginResponse {
    pub token: String,
    pub expires_in_seconds: i64,
}

pub async fn admin_login(
    State(state): State<AppState>,
    Json(req): Json<AdminLoginRequest>,
) -> Result<Json<AdminLoginResponse>, AppError> {
    let configured = state.config.admin_api_key.trim();
    if configured.is_empty() || !constant_time_eq(req.admin_key.trim(), configured) {
        return Err(AppError::unauthorized("Clé administrateur invalide."));
    }
    let token = issue_admin_token(&state.config.jwt_secret)?;
    Ok(Json(AdminLoginResponse {
        token,
        expires_in_seconds: ADMIN_TOKEN_HOURS * 3600,
    }))
}

#[derive(Debug, Serialize, FromRow)]
pub struct DailyMetricPoint {
    pub day: String,
    pub count: i64,
}

#[derive(Debug, Serialize, FromRow)]
pub struct TopAiUser {
    pub user_id: Uuid,
    pub email: String,
    pub display_name: String,
    pub plan_id: String,
    pub requests: i64,
    pub total_tokens: i64,
}

#[derive(Debug, Serialize)]
pub struct AdminOverviewResponse {
    pub total_users: i64,
    pub active_users: i64,
    pub new_users_7d: i64,
    pub new_users_30d: i64,
    pub active_pro_users: i64,
    pub active_sessions: i64,
    pub paid_subscriptions: i64,
    pub pending_subscriptions: i64,
    pub failed_subscriptions: i64,
    pub revenue_xaf_total: i64,
    pub revenue_xaf_30d: i64,
    pub revenue_eur_cents_total: i64,
    pub revenue_eur_cents_30d: i64,
    pub ai_requests_today: i64,
    pub ai_requests_month: i64,
    pub ai_tokens_month: i64,
    pub ai_blocked_month: i64,
    pub daily_signups_14d: Vec<DailyMetricPoint>,
    pub daily_ai_tokens_14d: Vec<DailyMetricPoint>,
    pub top_ai_users: Vec<TopAiUser>,
}

pub async fn admin_overview(
    State(state): State<AppState>,
    _admin: AdminAuth,
) -> Result<Json<AdminOverviewResponse>, AppError> {
    let period = current_billing_period(Utc::now());

    let (
        total_users,
        active_users,
        new_users_7d,
        new_users_30d,
        active_pro_users,
    ): (i64, i64, i64, i64, i64) = sqlx::query_as(
        r#"
        SELECT
            COUNT(*)::BIGINT,
            COUNT(*) FILTER (WHERE is_active = TRUE)::BIGINT,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::BIGINT,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::BIGINT,
            COUNT(*) FILTER (WHERE plan_id <> 'free' AND is_active = TRUE AND (plan_expires_at IS NULL OR plan_expires_at > NOW()))::BIGINT
        FROM users
        "#,
    )
    .fetch_one(&state.pool)
    .await?;

    let active_sessions: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT FROM auth_sessions WHERE revoked_at IS NULL AND expires_at > NOW()",
    )
    .fetch_one(&state.pool)
    .await?;

    let (
        paid_subscriptions,
        pending_subscriptions,
        failed_subscriptions,
        revenue_xaf_total,
        revenue_xaf_30d,
        revenue_eur_cents_total,
        revenue_eur_cents_30d,
    ): (i64, i64, i64, i64, i64, i64, i64) = sqlx::query_as(
        r#"
        SELECT
            COUNT(*) FILTER (WHERE status = 'paid')::BIGINT,
            COUNT(*) FILTER (WHERE status = 'pending')::BIGINT,
            COUNT(*) FILTER (WHERE status IN ('failed', 'refunded'))::BIGINT,
            COALESCE(SUM(amount_minor) FILTER (WHERE status = 'paid' AND UPPER(currency) = 'XAF'), 0)::BIGINT,
            COALESCE(SUM(amount_minor) FILTER (WHERE status = 'paid' AND UPPER(currency) = 'XAF' AND created_at >= NOW() - INTERVAL '30 days'), 0)::BIGINT,
            COALESCE(SUM(amount_minor) FILTER (WHERE status = 'paid' AND UPPER(currency) = 'EUR'), 0)::BIGINT,
            COALESCE(SUM(amount_minor) FILTER (WHERE status = 'paid' AND UPPER(currency) = 'EUR' AND created_at >= NOW() - INTERVAL '30 days'), 0)::BIGINT
        FROM subscriptions
        "#,
    )
    .fetch_one(&state.pool)
    .await?;

    let (ai_requests_today, ai_requests_month, ai_tokens_month, ai_blocked_month): (i64, i64, i64, i64) =
        sqlx::query_as(
            r#"
            SELECT
                COUNT(*) FILTER (WHERE blocked_by_guard = FALSE AND created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC'))::BIGINT,
                COUNT(*) FILTER (WHERE billing_period = $1 AND blocked_by_guard = FALSE)::BIGINT,
                COALESCE(SUM(total_tokens) FILTER (WHERE billing_period = $1), 0)::BIGINT,
                COUNT(*) FILTER (WHERE billing_period = $1 AND blocked_by_guard = TRUE)::BIGINT
            FROM ai_usage_logs
            "#,
        )
        .bind(&period)
        .fetch_one(&state.pool)
        .await?;

    let daily_signups_14d: Vec<DailyMetricPoint> = sqlx::query_as(
        r#"
        WITH days AS (
            SELECT generate_series(
                (NOW() AT TIME ZONE 'UTC')::date - INTERVAL '13 days',
                (NOW() AT TIME ZONE 'UTC')::date,
                INTERVAL '1 day'
            )::date AS d
        )
        SELECT to_char(days.d, 'YYYY-MM-DD') AS day,
               COUNT(u.id)::BIGINT AS count
        FROM days
        LEFT JOIN users u ON (u.created_at AT TIME ZONE 'UTC')::date = days.d
        GROUP BY days.d
        ORDER BY days.d ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let daily_ai_tokens_14d: Vec<DailyMetricPoint> = sqlx::query_as(
        r#"
        WITH days AS (
            SELECT generate_series(
                (NOW() AT TIME ZONE 'UTC')::date - INTERVAL '13 days',
                (NOW() AT TIME ZONE 'UTC')::date,
                INTERVAL '1 day'
            )::date AS d
        )
        SELECT to_char(days.d, 'YYYY-MM-DD') AS day,
               COALESCE(SUM(l.total_tokens), 0)::BIGINT AS count
        FROM days
        LEFT JOIN ai_usage_logs l ON (l.created_at AT TIME ZONE 'UTC')::date = days.d
        GROUP BY days.d
        ORDER BY days.d ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let top_ai_users: Vec<TopAiUser> = sqlx::query_as(
        r#"
        SELECT u.id AS user_id, u.email, u.display_name, u.plan_id,
               COUNT(l.id)::BIGINT AS requests,
               COALESCE(SUM(l.total_tokens), 0)::BIGINT AS total_tokens
        FROM ai_usage_logs l
        JOIN users u ON u.id = l.user_id
        WHERE l.billing_period = $1 AND l.blocked_by_guard = FALSE
        GROUP BY u.id, u.email, u.display_name, u.plan_id
        ORDER BY total_tokens DESC
        LIMIT 10
        "#,
    )
    .bind(&period)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(AdminOverviewResponse {
        total_users,
        active_users,
        new_users_7d,
        new_users_30d,
        active_pro_users,
        active_sessions,
        paid_subscriptions,
        pending_subscriptions,
        failed_subscriptions,
        revenue_xaf_total,
        revenue_xaf_30d,
        revenue_eur_cents_total,
        revenue_eur_cents_30d,
        ai_requests_today,
        ai_requests_month,
        ai_tokens_month,
        ai_blocked_month,
        daily_signups_14d,
        daily_ai_tokens_14d,
        top_ai_users,
    }))
}

#[derive(Debug, Deserialize)]
pub struct AdminUsersQuery {
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub plan: String,
    #[serde(default)]
    pub status: String,
    #[serde(default = "default_limit")]
    pub limit: i64,
    #[serde(default)]
    pub offset: i64,
}

fn default_limit() -> i64 {
    50
}

#[derive(Debug, Serialize, FromRow)]
pub struct AdminUserRow {
    pub id: Uuid,
    pub email: String,
    pub display_name: String,
    pub plan_id: String,
    pub plan_name: String,
    pub monthly_tokens_limit: i64,
    pub plan_expires_at: Option<DateTime<Utc>>,
    pub is_active: bool,
    pub failed_pin_attempts: i32,
    pub locked_until: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub last_login_at: Option<DateTime<Utc>>,
    pub tokens_used_month: i64,
    pub requests_today: i64,
    pub active_sessions: i64,
}

#[derive(Debug, Serialize)]
pub struct AdminUsersResponse {
    pub users: Vec<AdminUserRow>,
    pub total: i64,
}

pub async fn admin_list_users(
    State(state): State<AppState>,
    _admin: AdminAuth,
    Query(query): Query<AdminUsersQuery>,
) -> Result<Json<AdminUsersResponse>, AppError> {
    let period = current_billing_period(Utc::now());
    let limit = query.limit.clamp(1, 200);
    let offset = query.offset.max(0);
    let q_like = format!("%{}%", query.q.trim().to_ascii_lowercase());
    let has_q = !query.q.trim().is_empty();
    let plan_filter = query.plan.trim().to_ascii_lowercase();
    let has_plan = !plan_filter.is_empty() && plan_filter != "all";
    let status_filter = query.status.trim().to_ascii_lowercase();

    let total: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*)::BIGINT
        FROM users u
        WHERE ($1 = FALSE OR LOWER(u.email) LIKE $2 OR LOWER(u.display_name) LIKE $2)
          AND ($3 = FALSE OR u.plan_id = $4)
          AND ($5 = '' OR $5 = 'all'
               OR ($5 = 'active' AND u.is_active = TRUE)
               OR ($5 = 'suspended' AND u.is_active = FALSE)
               OR ($5 = 'locked' AND u.locked_until IS NOT NULL AND u.locked_until > NOW()))
        "#,
    )
    .bind(has_q)
    .bind(&q_like)
    .bind(has_plan)
    .bind(&plan_filter)
    .bind(&status_filter)
    .fetch_one(&state.pool)
    .await?;

    let users: Vec<AdminUserRow> = sqlx::query_as(
        r#"
        SELECT
            u.id, u.email, u.display_name, u.plan_id,
            COALESCE(p.name, u.plan_id) AS plan_name,
            COALESCE(p.monthly_tokens, 0)::BIGINT AS monthly_tokens_limit,
            u.plan_expires_at, u.is_active, u.failed_pin_attempts, u.locked_until,
            u.created_at, u.last_login_at,
            COALESCE((
                SELECT SUM(l.total_tokens)::BIGINT
                FROM ai_usage_logs l
                WHERE l.user_id = u.id AND l.billing_period = $6
            ), 0)::BIGINT AS tokens_used_month,
            COALESCE((
                SELECT COUNT(*)::BIGINT
                FROM ai_usage_logs l
                WHERE l.user_id = u.id AND l.blocked_by_guard = FALSE
                  AND l.created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC')
            ), 0)::BIGINT AS requests_today,
            COALESCE((
                SELECT COUNT(*)::BIGINT
                FROM auth_sessions s
                WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > NOW()
            ), 0)::BIGINT AS active_sessions
        FROM users u
        LEFT JOIN plans p ON p.id = u.plan_id
        WHERE ($1 = FALSE OR LOWER(u.email) LIKE $2 OR LOWER(u.display_name) LIKE $2)
          AND ($3 = FALSE OR u.plan_id = $4)
          AND ($5 = '' OR $5 = 'all'
               OR ($5 = 'active' AND u.is_active = TRUE)
               OR ($5 = 'suspended' AND u.is_active = FALSE)
               OR ($5 = 'locked' AND u.locked_until IS NOT NULL AND u.locked_until > NOW()))
        ORDER BY u.created_at DESC
        LIMIT $7 OFFSET $8
        "#,
    )
    .bind(has_q)
    .bind(&q_like)
    .bind(has_plan)
    .bind(&plan_filter)
    .bind(&status_filter)
    .bind(&period)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(AdminUsersResponse { users, total }))
}

#[derive(Debug, Deserialize)]
pub struct AdminUserStatusRequest {
    #[serde(default)]
    pub is_active: Option<bool>,
    #[serde(default)]
    pub unlock_pin: bool,
    #[serde(default)]
    pub revoke_sessions: bool,
}

pub async fn admin_update_user_status(
    State(state): State<AppState>,
    _admin: AdminAuth,
    Path(user_id): Path<Uuid>,
    Json(req): Json<AdminUserStatusRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    if let Some(active) = req.is_active {
        let updated = sqlx::query(
            "UPDATE users SET is_active = $1, updated_at = NOW() WHERE id = $2",
        )
        .bind(active)
        .bind(user_id)
        .execute(&state.pool)
        .await?;
        if updated.rows_affected() == 0 {
            return Err(AppError::not_found("Utilisateur introuvable."));
        }
        if !active {
            sqlx::query(
                "UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL",
            )
            .bind(user_id)
            .execute(&state.pool)
            .await?;
        }
    }

    if req.unlock_pin {
        sqlx::query(
            "UPDATE users SET failed_pin_attempts = 0, locked_until = NULL, updated_at = NOW() WHERE id = $1",
        )
        .bind(user_id)
        .execute(&state.pool)
        .await?;
    }

    if req.revoke_sessions {
        sqlx::query(
            "UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL",
        )
        .bind(user_id)
        .execute(&state.pool)
        .await?;
    }

    Ok(Json(serde_json::json!({ "ok": true })))
}

#[derive(Debug, Deserialize)]
pub struct AdminSubscriptionsQuery {
    #[serde(default)]
    pub status: String,
    #[serde(default = "default_limit")]
    pub limit: i64,
    #[serde(default)]
    pub offset: i64,
}

#[derive(Debug, Serialize, FromRow)]
pub struct AdminSubscriptionRow {
    pub id: Uuid,
    pub user_id: Uuid,
    pub email: String,
    pub display_name: String,
    pub plan_id: String,
    pub provider: String,
    pub currency: String,
    pub amount_minor: i32,
    pub duration_months: i32,
    pub duration_days: i32,
    pub external_ref: Option<String>,
    pub status: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
pub struct AdminSubscriptionsResponse {
    pub subscriptions: Vec<AdminSubscriptionRow>,
    pub total: i64,
}

pub async fn admin_list_subscriptions(
    State(state): State<AppState>,
    _admin: AdminAuth,
    Query(query): Query<AdminSubscriptionsQuery>,
) -> Result<Json<AdminSubscriptionsResponse>, AppError> {
    let limit = query.limit.clamp(1, 200);
    let offset = query.offset.max(0);
    let status = query.status.trim().to_ascii_lowercase();
    let has_status = !status.is_empty() && status != "all";

    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT FROM subscriptions WHERE ($1 = FALSE OR LOWER(status) = $2)",
    )
    .bind(has_status)
    .bind(&status)
    .fetch_one(&state.pool)
    .await?;

    let subscriptions: Vec<AdminSubscriptionRow> = sqlx::query_as(
        r#"
        SELECT s.id, s.user_id, u.email, u.display_name, s.plan_id, s.provider,
               s.currency, s.amount_minor, s.duration_months, s.duration_days,
               s.external_ref, s.status, s.created_at, s.updated_at
        FROM subscriptions s
        JOIN users u ON u.id = s.user_id
        WHERE ($1 = FALSE OR LOWER(s.status) = $2)
        ORDER BY s.created_at DESC
        LIMIT $3 OFFSET $4
        "#,
    )
    .bind(has_status)
    .bind(&status)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(AdminSubscriptionsResponse { subscriptions, total }))
}

#[derive(Debug, Deserialize)]
pub struct AdminUpdateSubscriptionStatusRequest {
    pub status: String,
}

pub async fn admin_update_subscription_status(
    State(state): State<AppState>,
    _admin: AdminAuth,
    Path(sub_id): Path<Uuid>,
    Json(req): Json<AdminUpdateSubscriptionStatusRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    let next_status = req.status.trim().to_ascii_lowercase();
    if !matches!(next_status.as_str(), "paid" | "failed" | "refunded" | "pending") {
        return Err(AppError::bad_request("Statut invalide (paid, pending, failed, refunded)."));
    }

    let mut tx = state.pool.begin().await?;

    #[derive(FromRow)]
    struct SubInfo {
        user_id: Uuid,
        plan_id: String,
        duration_days: i32,
        status: String,
    }

    let sub: SubInfo = sqlx::query_as(
        "SELECT user_id, plan_id, duration_days, status FROM subscriptions WHERE id = $1 FOR UPDATE",
    )
    .bind(sub_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::not_found("Abonnement introuvable."))?;

    sqlx::query("UPDATE subscriptions SET status = $1, updated_at = NOW() WHERE id = $2")
        .bind(&next_status)
        .bind(sub_id)
        .execute(&mut *tx)
        .await?;

    if next_status == "paid" && sub.status != "paid" {
        let base_exp: Option<DateTime<Utc>> = sqlx::query_scalar(
            "SELECT plan_expires_at FROM users WHERE id = $1",
        )
        .bind(sub.user_id)
        .fetch_optional(&mut *tx)
        .await?
        .flatten();
        let now = Utc::now();
        let start = base_exp.filter(|d| *d > now).unwrap_or(now);
        let new_exp = start + Duration::days(sub.duration_days.max(1) as i64);

        sqlx::query(
            "UPDATE users SET plan_id = $1, plan_expires_at = $2, updated_at = NOW() WHERE id = $3",
        )
        .bind(&sub.plan_id)
        .bind(new_exp)
        .bind(sub.user_id)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true, "status": next_status })))
}

pub async fn admin_list_plans(
    State(state): State<AppState>,
    _admin: AdminAuth,
) -> Result<Json<Vec<PlanRecord>>, AppError> {
    let plans: Vec<PlanRecord> = sqlx::query_as(
        r#"
        SELECT id, name, description, monthly_tokens, daily_requests, rpm_limit,
               allowed_tiers, price_eur_cents, price_xaf, is_active, sort_order
        FROM plans
        ORDER BY sort_order ASC, id ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(plans))
}

#[derive(Debug, Deserialize)]
pub struct AdminUpdatePlanRequest {
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub monthly_tokens: i64,
    pub daily_requests: i32,
    pub rpm_limit: i32,
    pub allowed_tiers: Vec<String>,
    pub price_eur_cents: i32,
    pub price_xaf: i32,
    pub is_active: bool,
}

pub async fn admin_update_plan(
    State(state): State<AppState>,
    _admin: AdminAuth,
    Path(plan_id): Path<String>,
    Json(req): Json<AdminUpdatePlanRequest>,
) -> Result<Json<PlanRecord>, AppError> {
    if req.monthly_tokens < 0 || req.daily_requests < 0 || req.rpm_limit < 1 {
        return Err(AppError::bad_request("Valeurs de quotas invalides."));
    }
    let clean_tiers: Vec<String> = req
        .allowed_tiers
        .into_iter()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| matches!(s.as_str(), "fast" | "balanced" | "deep"))
        .collect();
    if clean_tiers.is_empty() {
        return Err(AppError::bad_request("Au moins un niveau IA doit être autorisé."));
    }

    let updated: PlanRecord = sqlx::query_as(
        r#"
        UPDATE plans
        SET name = $1, description = $2, monthly_tokens = $3, daily_requests = $4,
            rpm_limit = $5, allowed_tiers = $6, price_eur_cents = $7, price_xaf = $8, is_active = $9
        WHERE id = $10
        RETURNING id, name, description, monthly_tokens, daily_requests, rpm_limit,
                  allowed_tiers, price_eur_cents, price_xaf, is_active, sort_order
        "#,
    )
    .bind(req.name.trim())
    .bind(req.description.trim())
    .bind(req.monthly_tokens)
    .bind(req.daily_requests)
    .bind(req.rpm_limit)
    .bind(&clean_tiers)
    .bind(req.price_eur_cents.max(0))
    .bind(req.price_xaf.max(0))
    .bind(req.is_active)
    .bind(plan_id.trim())
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::not_found("Plan introuvable."))?;

    Ok(Json(updated))
}

#[derive(Debug, Deserialize)]
pub struct AdminAiLogsQuery {
    #[serde(default = "default_logs_limit")]
    pub limit: i64,
    #[serde(default)]
    pub blocked_only: bool,
}

fn default_logs_limit() -> i64 {
    60
}

#[derive(Debug, Serialize, FromRow)]
pub struct AdminAiLogRow {
    pub id: Uuid,
    pub user_id: Uuid,
    pub email: String,
    pub tier: String,
    pub provider: String,
    pub model: String,
    pub mode: String,
    pub prompt_tokens: i32,
    pub completion_tokens: i32,
    pub total_tokens: i32,
    pub blocked_by_guard: bool,
    pub created_at: DateTime<Utc>,
}

pub async fn admin_list_ai_logs(
    State(state): State<AppState>,
    _admin: AdminAuth,
    Query(query): Query<AdminAiLogsQuery>,
) -> Result<Json<Vec<AdminAiLogRow>>, AppError> {
    let limit = query.limit.clamp(1, 200);
    let logs: Vec<AdminAiLogRow> = sqlx::query_as(
        r#"
        SELECT l.id, l.user_id, u.email, l.tier, l.provider, l.model, l.mode,
               l.prompt_tokens, l.completion_tokens, l.total_tokens, l.blocked_by_guard, l.created_at
        FROM ai_usage_logs l
        JOIN users u ON u.id = l.user_id
        WHERE ($1 = FALSE OR l.blocked_by_guard = TRUE)
        ORDER BY l.created_at DESC
        LIMIT $2
        "#,
    )
    .bind(query.blocked_only)
    .bind(limit)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(logs))
}

#[derive(Debug, Serialize)]
pub struct AdminSystemTier {
    pub id: String,
    pub provider: String,
    pub model: String,
    pub configured: bool,
}

#[derive(Debug, Serialize)]
pub struct AdminSystemResponse {
    pub uptime_seconds: i64,
    pub pg_pool_size: u32,
    pub pg_pool_idle: usize,
    pub ai_search_cache_entries: usize,
    pub ai_search_cache_hits: u64,
    pub ai_search_cache_misses: u64,
    pub bible_db_loaded: bool,
    pub brevo_configured: bool,
    pub sebpay_configured: bool,
    pub ai_tiers: Vec<AdminSystemTier>,
}

pub async fn admin_system_info(
    State(state): State<AppState>,
    _admin: AdminAuth,
) -> Result<Json<AdminSystemResponse>, AppError> {
    let (cache_entries, cache_hits, cache_misses) = state.ai_search_cache.stats();
    let tiers = state
        .config
        .ai_tiers
        .iter()
        .map(|t| AdminSystemTier {
            id: t.id.clone(),
            provider: t.provider.clone(),
            model: t.model.clone(),
            configured: t.is_configured(),
        })
        .collect();

    Ok(Json(AdminSystemResponse {
        uptime_seconds: (Utc::now() - state.started_at).num_seconds().max(0),
        pg_pool_size: state.pool.size(),
        pg_pool_idle: state.pool.num_idle(),
        ai_search_cache_entries: cache_entries,
        ai_search_cache_hits: cache_hits,
        ai_search_cache_misses: cache_misses,
        bible_db_loaded: state.bible_db.is_some(),
        brevo_configured: !state.config.brevo_api_key.trim().is_empty(),
        sebpay_configured: !state.config.sebpay_public_key.trim().is_empty()
            && !state.config.sebpay_secret_key.trim().is_empty(),
        ai_tiers: tiers,
    }))
}
