use crate::auth::{AuthUser, MaybeAuthUser};
use crate::error::AppError;
use crate::state::{current_billing_period, fetch_user_quota, AiSearchPassage, AppState, QuotaInfo};
use axum::extract::State;
use axum::Json;
use bible_core::ai::{detect_prompt_injection, run_ai_raw_prompt, run_ai_study};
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

#[derive(Debug, Deserialize)]
pub struct AiSearchRequest {
    pub query: String,
    #[serde(default = "default_version_id")]
    pub version_id: String,
    #[serde(default)]
    pub version_name: String,
    #[serde(default = "default_scope")]
    pub scope: String,
    #[serde(default)]
    pub language: String,
}

fn default_version_id() -> String {
    "ls1910".to_string()
}

fn default_scope() -> String {
    "all".to_string()
}

#[derive(Debug, Serialize)]
pub struct AiSearchResponse {
    pub summary: String,
    pub passages: Vec<AiSearchPassage>,
    pub cached: bool,
    pub model: String,
    pub quota: QuotaInfo,
}

#[derive(Debug, Deserialize)]
struct RawAiSearchJson {
    #[serde(default)]
    summary: String,
    #[serde(default)]
    passages: Vec<RawAiSearchPassage>,
}

#[derive(Debug, Deserialize)]
struct RawAiSearchPassage {
    book_nr: u32,
    chapter: u32,
    verse: u32,
    #[serde(default)]
    end_verse: Option<u32>,
    #[serde(default)]
    reference: String,
    #[serde(default)]
    reason: String,
}

pub fn parse_ai_search_json(raw: &str) -> Result<(String, Vec<(u32, u32, u32, Option<u32>, String, String)>), String> {
    let trimmed = raw.trim();
    let stripped = trimmed
        .strip_prefix("```json")
        .or_else(|| trimmed.strip_prefix("```JSON"))
        .or_else(|| trimmed.strip_prefix("```"))
        .map(|s| s.trim_start())
        .and_then(|s| s.strip_suffix("```"))
        .map(|s| s.trim())
        .unwrap_or(trimmed);

    let json_slice = match (stripped.find('{'), stripped.rfind('}')) {
        (Some(start), Some(end)) if end > start => &stripped[start..=end],
        _ => stripped,
    };

    let parsed: RawAiSearchJson =
        serde_json::from_str(json_slice).map_err(|e| format!("JSON invalide: {e}"))?;

    let mut out = Vec::new();
    for p in parsed.passages.into_iter().take(10) {
        if !(1..=66).contains(&p.book_nr) || p.chapter == 0 || p.verse == 0 {
            continue;
        }
        let end_v = p.end_verse.filter(|&ev| ev >= p.verse && ev - p.verse <= 10);
        out.push((p.book_nr, p.chapter, p.verse, end_v, p.reference.trim().to_string(), p.reason.trim().to_string()));
    }
    Ok((parsed.summary.trim().to_string(), out))
}

pub async fn ai_search(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<AiSearchRequest>,
) -> Result<Json<AiSearchResponse>, AppError> {
    let query = req.query.trim();
    if query.chars().count() < 3 || query.chars().count() > 300 {
        return Err(AppError::bad_request(
            "La recherche IA doit contenir entre 3 et 300 caractères.",
        ));
    }

    let version_id = req.version_id.trim().to_ascii_lowercase();
    let scope = match req.scope.trim().to_ascii_uppercase().as_str() {
        "AT" => "AT",
        "NT" => "NT",
        _ => "all",
    };
    let language = if req.language.trim().is_empty() {
        "français".to_string()
    } else {
        req.language.trim().to_string()
    };

    let quota = fetch_user_quota(&state.pool, auth.user_id).await?;

    // Guardrail anti-injection avant tout appel LLM
    if detect_prompt_injection(query) {
        let period = current_billing_period(Utc::now());
        sqlx::query(
            r#"
            INSERT INTO ai_usage_logs
                (id, user_id, billing_period, tier, provider, model, mode, prompt_tokens, completion_tokens, total_tokens, blocked_by_guard)
            VALUES ($1, $2, $3, 'fast', 'guard', 'sela-guard', 'ai_search', 0, 0, 0, TRUE)
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(auth.user_id)
        .bind(&period)
        .execute(&state.pool)
        .await?;

        return Ok(Json(AiSearchResponse {
            summary: "La recherche IA de Sela est dédiée uniquement à la découverte de passages bibliques et de thèmes des Écritures.".to_string(),
            passages: Vec::new(),
            cached: false,
            model: "sela-guard".to_string(),
            quota,
        }));
    }

    // Cache mémoire 10 minutes (0 token facturé sur un hit)
    let cache_key = format!(
        "{}|{}|{}|{}",
        query.to_ascii_lowercase(),
        version_id,
        scope,
        language.to_ascii_lowercase()
    );
    if let Some(hit) = state.ai_search_cache.get(&cache_key) {
        return Ok(Json(AiSearchResponse {
            summary: hit.summary,
            passages: hit.passages,
            cached: true,
            model: hit.model,
            quota,
        }));
    }

    // Contrôles de débit et quotas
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
                "Limite quotidienne atteinte ({} requêtes/jour).",
                quota.daily_requests_limit
            ),
            Some(serde_json::json!({ "quota": quota })),
        ));
    }

    if quota.monthly_tokens_used >= quota.monthly_tokens_limit {
        return Err(AppError::too_many(
            "QUOTA_EXCEEDED",
            "Ton quota mensuel de tokens IA est épuisé.",
            Some(serde_json::json!({ "quota": quota })),
        ));
    }

    let tier = state
        .config
        .find_tier("fast")
        .filter(|t| t.is_configured())
        .or_else(|| state.config.ai_tiers.iter().find(|t| t.is_configured()))
        .ok_or_else(|| {
            AppError::service_unavailable(
                "Aucun modèle IA n'est configuré côté serveur pour la recherche.",
            )
        })?;

    let scope_instruction = match scope {
        "AT" => "Limite strictement les passages à l'Ancien Testament (book_nr entre 1 et 39).",
        "NT" => "Limite strictement les passages au Nouveau Testament (book_nr entre 40 et 66).",
        _ => "Tu peux puiser dans tout le canon biblique (Ancien et Nouveau Testament, book_nr 1 à 66).",
    };

    let system_prompt = format!(
        "Tu es un moteur de recherche biblique sémantique pour Sela Bible.\n\
         Tu dois répondre EXCLUSIVEMENT en JSON valide (sans texte avant ni après, sans bloc markdown).\n\
         Règles strictes :\n\
         1. Trouve les 5 à 8 passages bibliques les plus pertinents pour la demande de l'utilisateur.\n\
         2. Utilise la numérotation canonique protestante standard : Genèse=1, ..., Malachie=39, Matthieu=40, ..., Apocalypse=66.\n\
         3. {scope_instruction}\n\
         4. Rédige « summary » (1 à 2 phrases concises) et chaque « reason » (1 phrase courte) en {language}.\n\
         5. Si la demande n'a aucun rapport avec la Bible, la foi ou la vie spirituelle, retourne {{\"summary\":\"Recherche réservée aux thèmes bibliques.\",\"passages\":[]}}.\n\
         Schéma JSON exact :\n\
         {{\"summary\":\"...\",\"passages\":[{{\"book_nr\":43,\"chapter\":3,\"verse\":16,\"end_verse\":null,\"reference\":\"Jean 3:16\",\"reason\":\"...\"}}]}}"
    );

    let user_prompt = format!(
        "Recherche thématique : \"{}\"\nVersion cible : {} ({})",
        query,
        if req.version_name.trim().is_empty() {
            version_id.as_str()
        } else {
            req.version_name.trim()
        },
        version_id
    );

    let result = run_ai_raw_prompt(
        &tier.provider,
        &tier.base_url,
        &tier.api_key,
        &tier.model,
        &system_prompt,
        &user_prompt,
        0.2,
    )
    .await
    .map_err(|e| AppError::service_unavailable(e.to_string()))?;

    let (summary, raw_passages) = parse_ai_search_json(&result.content).map_err(|e| {
        tracing::warn!("Échec parsing JSON ai_search ({}) : {}", e, result.content);
        AppError::service_unavailable("Réponse de recherche IA invalide, réessaie dans un instant.")
    })?;

    let filtered: Vec<_> = raw_passages
        .into_iter()
        .filter(|(b, _, _, _, _, _)| match scope {
            "AT" => (1..=39).contains(b),
            "NT" => (40..=66).contains(b),
            _ => (1..=66).contains(b),
        })
        .collect();

    let passages: Vec<AiSearchPassage> = if let Some(db) = state.bible_db.clone() {
        let vid = version_id.clone();
        let refs: Vec<(u32, u32, u32, u32)> = filtered
            .iter()
            .map(|(b, c, v, ev, _, _)| (*b, *c, *v, ev.unwrap_or(*v)))
            .collect();
        let hydrated = tokio::task::spawn_blocking(move || db.get_verses_batch(&vid, &refs))
            .await
            .ok()
            .and_then(|r| r.ok())
            .unwrap_or_default();

        let mut out = Vec::new();
        for (idx, (b, c, v, ev, reference, reason)) in filtered.into_iter().enumerate() {
            if let Some(item) = hydrated.get(idx) {
                if item.text.trim().is_empty() {
                    continue;
                }
                let testament = if b <= 39 { "AT" } else { "NT" }.to_string();
                let final_ref = if let Some(end_v) = ev {
                    if end_v > v {
                        format!("{} {}:{}-{}", item.book_name, c, v, end_v)
                    } else {
                        format!("{} {}:{}", item.book_name, c, v)
                    }
                } else if !item.book_name.is_empty() {
                    format!("{} {}:{}", item.book_name, c, v)
                } else {
                    reference
                };
                out.push(AiSearchPassage {
                    book_nr: b,
                    book_name: item.book_name.clone(),
                    chapter: c,
                    verse: v,
                    end_verse: ev,
                    reference: final_ref,
                    reason,
                    text: item.text.clone(),
                    testament,
                });
            }
        }
        out
    } else {
        filtered
            .into_iter()
            .map(|(b, c, v, ev, reference, reason)| AiSearchPassage {
                book_nr: b,
                book_name: String::new(),
                chapter: c,
                verse: v,
                end_verse: ev,
                reference,
                reason,
                text: String::new(),
                testament: if b <= 39 { "AT" } else { "NT" }.to_string(),
            })
            .collect()
    };

    let period = current_billing_period(Utc::now());
    sqlx::query(
        r#"
        INSERT INTO ai_usage_logs
            (id, user_id, billing_period, tier, provider, model, mode, prompt_tokens, completion_tokens, total_tokens, blocked_by_guard)
        VALUES ($1, $2, $3, $4, $5, $6, 'ai_search', $7, $8, $9, FALSE)
        "#,
    )
    .bind(Uuid::new_v4())
    .bind(auth.user_id)
    .bind(&period)
    .bind(&tier.id)
    .bind(&tier.provider)
    .bind(&result.model)
    .bind(result.prompt_tokens as i32)
    .bind(result.completion_tokens as i32)
    .bind(result.total_tokens as i32)
    .execute(&state.pool)
    .await?;

    state
        .ai_search_cache
        .insert(cache_key, summary.clone(), passages.clone(), result.model.clone());

    let updated_quota = fetch_user_quota(&state.pool, auth.user_id).await?;

    Ok(Json(AiSearchResponse {
        summary,
        passages,
        cached: false,
        model: result.model,
        quota: updated_quota,
    }))
}
