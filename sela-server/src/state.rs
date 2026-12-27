use crate::config::Config;
use crate::error::AppError;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgPool};
use std::sync::Arc;
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Arc<Config>,
}

#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct PlanRecord {
    pub id: String,
    pub name: String,
    pub description: String,
    pub monthly_tokens: i64,
    pub daily_requests: i32,
    pub rpm_limit: i32,
    pub allowed_tiers: Vec<String>,
    pub price_eur_cents: i32,
    pub price_xaf: i32,
    pub is_active: bool,
    pub sort_order: i32,
}

#[derive(Debug, Clone, Serialize)]
pub struct UserPublic {
    pub id: Uuid,
    pub email: String,
    pub display_name: String,
    pub avatar_color: String,
    pub bio: String,
    pub plan_id: String,
    pub plan_name: String,
    pub plan_expires_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub last_login_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize)]
pub struct QuotaInfo {
    pub billing_period: String,
    pub plan_id: String,
    pub plan_name: String,
    pub monthly_tokens_limit: i64,
    pub monthly_tokens_used: i64,
    pub monthly_tokens_remaining: i64,
    pub daily_requests_limit: i32,
    pub daily_requests_used: i64,
    pub rpm_limit: i32,
    pub allowed_tiers: Vec<String>,
    pub resets_at: String,
}

pub fn current_billing_period(now: DateTime<Utc>) -> String {
    now.format("%Y-%m").to_string()
}

pub fn next_billing_reset_iso(now: DateTime<Utc>) -> String {
    use chrono::{Datelike, NaiveDate, TimeZone};
    let (year, month) = if now.month() == 12 {
        (now.year() + 1, 1)
    } else {
        (now.year(), now.month() + 1)
    };
    let next = NaiveDate::from_ymd_opt(year, month, 1)
        .and_then(|d| d.and_hms_opt(0, 0, 0))
        .map(|dt| Utc.from_utc_datetime(&dt))
        .unwrap_or(now);
    next.to_rfc3339()
}

pub fn compute_remaining(limit: i64, used: i64) -> i64 {
    (limit - used).max(0)
}

#[derive(Debug, FromRow)]
struct UserRowForQuota {
    plan_id: String,
    plan_expires_at: Option<DateTime<Utc>>,
}

pub async fn resolve_effective_plan(
    pool: &PgPool,
    user_id: Uuid,
) -> Result<PlanRecord, AppError> {
    let row: UserRowForQuota = sqlx::query_as(
        "SELECT plan_id, plan_expires_at FROM users WHERE id = $1 AND is_active = TRUE",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::unauthorized("Compte introuvable ou désactivé."))?;

    let effective_plan_id = match row.plan_expires_at {
        Some(exp) if exp < Utc::now() && row.plan_id != "free" => "free".to_string(),
        _ => row.plan_id,
    };

    let plan: Option<PlanRecord> = sqlx::query_as(
        r#"
        SELECT id, name, description, monthly_tokens, daily_requests, rpm_limit,
               allowed_tiers, price_eur_cents, price_xaf, is_active, sort_order
        FROM plans
        WHERE id = $1
        "#,
    )
    .bind(&effective_plan_id)
    .fetch_optional(pool)
    .await?;

    if let Some(p) = plan {
        return Ok(p);
    }

    sqlx::query_as(
        r#"
        SELECT id, name, description, monthly_tokens, daily_requests, rpm_limit,
               allowed_tiers, price_eur_cents, price_xaf, is_active, sort_order
        FROM plans
        WHERE id = 'free'
        "#,
    )
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::internal("Plan gratuit par défaut introuvable."))
}

pub async fn fetch_user_quota(pool: &PgPool, user_id: Uuid) -> Result<QuotaInfo, AppError> {
    let now = Utc::now();
    let period = current_billing_period(now);
    let plan = resolve_effective_plan(pool, user_id).await?;

    let monthly_used: i64 = sqlx::query_scalar(
        r#"
        SELECT COALESCE(SUM(total_tokens), 0)::BIGINT
        FROM ai_usage_logs
        WHERE user_id = $1 AND billing_period = $2
        "#,
    )
    .bind(user_id)
    .bind(&period)
    .fetch_one(pool)
    .await?;

    let daily_used: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*)::BIGINT
        FROM ai_usage_logs
        WHERE user_id = $1
          AND blocked_by_guard = FALSE
          AND created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC')
        "#,
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?;

    Ok(QuotaInfo {
        billing_period: period,
        plan_id: plan.id,
        plan_name: plan.name,
        monthly_tokens_limit: plan.monthly_tokens,
        monthly_tokens_used: monthly_used,
        monthly_tokens_remaining: compute_remaining(plan.monthly_tokens, monthly_used),
        daily_requests_limit: plan.daily_requests,
        daily_requests_used: daily_used,
        rpm_limit: plan.rpm_limit,
        allowed_tiers: plan.allowed_tiers,
        resets_at: next_billing_reset_iso(now),
    })
}

pub async fn fetch_user_public(pool: &PgPool, user_id: Uuid) -> Result<UserPublic, AppError> {
    #[derive(FromRow)]
    struct Row {
        id: Uuid,
        email: String,
        display_name: String,
        avatar_color: String,
        bio: String,
        plan_expires_at: Option<DateTime<Utc>>,
        created_at: DateTime<Utc>,
        last_login_at: Option<DateTime<Utc>>,
    }

    let row: Row = sqlx::query_as(
        r#"
        SELECT id, email, display_name, avatar_color, bio, plan_expires_at, created_at, last_login_at
        FROM users
        WHERE id = $1
        "#,
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::unauthorized("Utilisateur introuvable."))?;

    let plan = resolve_effective_plan(pool, user_id).await?;

    Ok(UserPublic {
        id: row.id,
        email: row.email,
        display_name: row.display_name,
        avatar_color: row.avatar_color,
        bio: row.bio,
        plan_id: plan.id,
        plan_name: plan.name,
        plan_expires_at: row.plan_expires_at,
        created_at: row.created_at,
        last_login_at: row.last_login_at,
    })
}
