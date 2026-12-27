use crate::auth::{AuthUser, MaybeAuthUser};
use crate::error::AppError;
use crate::state::{current_billing_period, fetch_user_quota, AppState, QuotaInfo};
use axum::extract::State;
use axum::Json;
use bible_core::ai::{detect_prompt_injection, run_ai_study};
use bible_core::{AiChatMessage, AiStudyRequest};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Serialize)]
pub struct AiModelTierInfo {
    pub id: String,
    pub label: String,
    pub description: String,
    pub configured: bool,
    pub allowed_on_plan: bool,
    pub requires_upgrade: bool,
}

#[derive(Debug, Serialize)]
pub struct AiModelsResponse {
    pub models: Vec<AiModelTierInfo>,
}

pub async fn list_models(
    State(state): State<AppState>,
    MaybeAuthUser(maybe_user): MaybeAuthUser,
) -> Result<Json<AiModelsResponse>, AppError> {
    let allowed_tiers: Vec<String> = if let Some(user) = maybe_user {
        fetch_user_quota(&state.pool, user.user_id)
            .await
            .map(|q| q.allowed_tiers)
            .unwrap_or_else(|_| vec!["fast".to_string(), "balanced".to_string()])
    } else {
        vec!["fast".to_string(), "balanced".to_string()]
    };

    let models = state
        .config
        .ai_tiers
        .iter()
        .map(|t| {
            let allowed = allowed_tiers.iter().any(|a| a == &t.id);
            AiModelTierInfo {
                id: t.id.clone(),
                label: t.label.clone(),
                description: t.description.clone(),
                configured: t.is_configured(),
                allowed_on_plan: allowed,
                requires_upgrade: !allowed,
            }
        })
        .collect();

    Ok(Json(AiModelsResponse { models }))
}

#[derive(Debug, Deserialize)]
pub struct CloudAiStudyRequest {
    #[serde(default = "default_tier")]
    pub tier: String,
    #[serde(default)]
    pub mode: String,
    pub reference: String,
    #[serde(default)]
    pub version_name: String,
    pub passage_text: String,
    #[serde(default)]
    pub surrounding_context: String,
    #[serde(default)]
    pub user_question: String,
    #[serde(default)]
    pub language: String,
    #[serde(default)]
    pub custom_instructions: String,
    #[serde(default)]
    pub history: Vec<AiChatMessage>,
}

fn default_tier() -> String {
    "fast".to_string()
}

#[derive(Debug, Serialize)]
pub struct AiUsageBreakdown {
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub total_tokens: u32,
    pub blocked_by_guard: bool,
}

#[derive(Debug, Serialize)]
pub struct CloudAiStudyResponse {
    pub content: String,
    pub tier: String,
    pub model: String,
    pub provider_label: String,
    pub usage: AiUsageBreakdown,
    pub quota: QuotaInfo,
}

pub async fn ai_study(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<CloudAiStudyRequest>,
) -> Result<Json<CloudAiStudyResponse>, AppError> {
    let tier_id = req.tier.trim().to_ascii_lowercase();
    let tier = state
        .config
        .find_tier(&tier_id)
        .ok_or_else(|| AppError::bad_request("Niveau de modèle IA inconnu."))?;

    let quota = fetch_user_quota(&state.pool, auth.user_id).await?;

    if !quota.allowed_tiers.iter().any(|t| t == &tier.id) {
        return Err(AppError::forbidden(format!(
            "Le niveau « {} » nécessite le plan Sela Plus.",
            tier.label
        )));
    }

    // 1) Guardrail prompt-injection avant même d'appeler le fournisseur IA (0 token facturé)
    if detect_prompt_injection(&req.user_question) {
        let period = current_billing_period(Utc::now());
        sqlx::query(
            r#"
            INSERT INTO ai_usage_logs
                (id, user_id, billing_period, tier, provider, model, mode, prompt_tokens, completion_tokens, total_tokens, blocked_by_guard)
            VALUES ($1, $2, $3, $4, $5, 'sela-guard', $6, 0, 0, 0, TRUE)
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(auth.user_id)
        .bind(&period)
        .bind(&tier.id)
        .bind(&tier.provider)
        .bind(req.mode.trim())
        .execute(&state.pool)
        .await?;

        let guard_resp = run_ai_study(&AiStudyRequest {
            provider: tier.provider.clone(),
            base_url: String::new(),
            api_key: String::new(),
            model: "sela-guard".to_string(),
            temperature: 0.4,
            mode: req.mode.clone(),
            reference: req.reference.clone(),
            version_name: req.version_name.clone(),
            passage_text: req.passage_text.clone(),
            surrounding_context: req.surrounding_context.clone(),
            user_question: req.user_question.clone(),
            language: req.language.clone(),
            custom_instructions: String::new(),
            history: Vec::new(),
        })
        .await?;

        return Ok(Json(CloudAiStudyResponse {
            content: guard_resp.content,
            tier: tier.id.clone(),
            model: guard_resp.model,
            provider_label: "Sela Guard".to_string(),
            usage: AiUsageBreakdown {
                prompt_tokens: 0,
                completion_tokens: 0,
                total_tokens: 0,
                blocked_by_guard: true,
            },
            quota,
        }));
    }

    // 2) Contrôle anti-abus : requêtes/minute, requêtes/jour, tokens/mois
    let rpm_count: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*)::BIGINT
        FROM ai_usage_logs
        WHERE user_id = $1
          AND blocked_by_guard = FALSE
          AND created_at > NOW() - INTERVAL '1 minute'
        "#,
    )
    .bind(auth.user_id)
    .fetch_one(&state.pool)
    .await?;

    if rpm_count >= quota.rpm_limit as i64 {
        return Err(AppError::too_many(
            "RATE_LIMITED",
            "Tu envoies des requêtes trop rapidement. Patiente quelques secondes.",
            Some(serde_json::json!({ "quota": quota })),
        ));
    }

    if quota.daily_requests_used >= quota.daily_requests_limit as i64 {
        return Err(AppError::too_many(
            "DAILY_LIMIT_REACHED",
            format!(
                "Limite quotidienne atteinte ({} requêtes/jour). Reviens demain ou passe à Sela Plus.",
                quota.daily_requests_limit
            ),
            Some(serde_json::json!({ "quota": quota })),
        ));
    }

    if quota.monthly_tokens_used >= quota.monthly_tokens_limit {
        return Err(AppError::too_many(
            "QUOTA_EXCEEDED",
            "Ton quota mensuel de tokens IA est épuisé. Passe à Sela Plus pour continuer ce mois-ci.",
            Some(serde_json::json!({ "quota": quota })),
        ));
    }

    if !tier.is_configured() {
        return Err(AppError::service_unavailable(format!(
            "Le modèle « {} » n'est pas encore configuré côté serveur par l'administrateur.",
            tier.label
        )));
    }

    // 3) Appel serveur avec clés API strictement privées côté serveur
    let upstream_req = AiStudyRequest {
        provider: tier.provider.clone(),
        base_url: tier.base_url.clone(),
        api_key: tier.api_key.clone(),
        model: tier.model.clone(),
        temperature: 0.4,
        mode: req.mode.clone(),
        reference: req.reference,
        version_name: req.version_name,
        passage_text: req.passage_text,
        surrounding_context: req.surrounding_context,
        user_question: req.user_question,
        language: req.language,
        custom_instructions: req.custom_instructions,
        history: req.history,
    };

    let result = run_ai_study(&upstream_req)
        .await
        .map_err(|e| AppError::service_unavailable(e.to_string()))?;

    let period = current_billing_period(Utc::now());
    let blocked = result.model == "sela-guard";

    sqlx::query(
        r#"
        INSERT INTO ai_usage_logs
            (id, user_id, billing_period, tier, provider, model, mode, prompt_tokens, completion_tokens, total_tokens, blocked_by_guard)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        "#,
    )
    .bind(Uuid::new_v4())
    .bind(auth.user_id)
    .bind(&period)
    .bind(&tier.id)
    .bind(&tier.provider)
    .bind(&result.model)
    .bind(req.mode.trim())
    .bind(result.prompt_tokens as i32)
    .bind(result.completion_tokens as i32)
    .bind(result.total_tokens as i32)
    .bind(blocked)
    .execute(&state.pool)
    .await?;

    let updated_quota = fetch_user_quota(&state.pool, auth.user_id).await?;

    Ok(Json(CloudAiStudyResponse {
        content: result.content,
        tier: tier.id.clone(),
        model: result.model,
        provider_label: tier.label.clone(),
        usage: AiUsageBreakdown {
            prompt_tokens: result.prompt_tokens,
            completion_tokens: result.completion_tokens,
            total_tokens: result.total_tokens,
            blocked_by_guard: blocked,
        },
        quota: updated_quota,
    }))
}
