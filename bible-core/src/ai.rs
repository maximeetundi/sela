use crate::{AiChatMessage, AiStudyRequest, AiStudyResponse, AiTestRequest, AiTestResponse};
use anyhow::{anyhow, Result};
use serde_json::{json, Value};
use std::time::Duration;

pub fn default_base_url(provider: &str) -> &'static str {
    match provider.trim().to_ascii_lowercase().as_str() {
        "ollama" => "http://127.0.0.1:11434",
        "lmstudio" => "http://127.0.0.1:1234/v1",
        "gemini" => "https://generativelanguage.googleapis.com/v1beta",
        "openai" => "https://api.openai.com/v1",
        "anthropic" => "https://api.anthropic.com/v1",
        "mistral" => "https://api.mistral.ai/v1",
        "groq" => "https://api.groq.com/openai/v1",
        "openrouter" => "https://openrouter.ai/api/v1",
        _ => "http://127.0.0.1:11434",
    }
}

pub fn provider_requires_api_key(provider: &str) -> bool {
    matches!(
        provider.trim().to_ascii_lowercase().as_str(),
        "gemini" | "openai" | "anthropic" | "mistral" | "groq" | "openrouter"
    )
}

fn resolve_base_url(provider: &str, raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        default_base_url(provider).to_string()
    } else {
        trimmed.to_string()
    }
}

fn build_http_client(timeout_secs: u64) -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent("SelaBible/0.1 (Desktop local AI study client)")
        .build()
        .map_err(|e| anyhow!("Impossible de créer le client HTTP : {}", e))
}

fn extract_api_error(status: reqwest::StatusCode, body: &str) -> String {
    if let Ok(v) = serde_json::from_str::<Value>(body) {
        if let Some(msg) = v
            .pointer("/error/message")
            .or_else(|| v.pointer("/error"))
            .or_else(|| v.pointer("/message"))
            .and_then(|x| x.as_str())
        {
            return format!("Erreur HTTP {} : {}", status.as_u16(), msg);
        }
    }
    let snippet: String = body.chars().take(240).collect();
    if snippet.trim().is_empty() {
        format!("Erreur HTTP {} du fournisseur IA.", status.as_u16())
    } else {
        format!("Erreur HTTP {} : {}", status.as_u16(), snippet.trim())
    }
}

pub fn build_prompts(req: &AiStudyRequest) -> (String, String) {
    let lang = if req.language.trim().is_empty() {
        "français"
    } else {
        req.language.trim()
    };

    let mode_task = match req.mode.trim().to_ascii_lowercase().as_str() {
        "context" => {
            "Présente le contexte historique, culturel, géographique et littéraire du passage (auteur, destinataires, époque, place dans le livre et thèmes liés). Structure avec des titres courts."
        }
        "meditate" => {
            "Accompagne la méditation personnelle (lectio divina bienveillante) : 1) Ce que le texte révèle sur Dieu et l'être humain, 2) 2 à 3 questions d'introspection douce, 3) Une application concrète pour aujourd'hui, 4) Une courte prière inspirée du passage."
        }
        "custom" => {
            "Réponds précisément et avec justesse à la question de l'utilisateur en t'appuyant sur le passage biblique et son contexte."
        }
        _ => {
            "Explique clairement le sens du passage : 1) Résumé simple, 2) Expressions ou mots clés importants, 3) Message principal et parallèles bibliques utiles. Sois clair, nuancé et accessible."
        }
    };

    let mut system = format!(
        "Tu es l'assistant d'étude biblique intégré à l'application Sela. \
Tu réponds toujours en {lang}, dans un ton respectueux, clair, fidèle au texte biblique, non dogmatique et pédagogique. \
{mode_task} \
Utilise un format Markdown léger et aéré (titres `###`, gras `**...**`, listes à puces `-`). \
Ne prétends jamais inventer une citation biblique : appuie-toi d'abord sur le texte fourni."
    );

    let custom = req.custom_instructions.trim();
    if !custom.is_empty() {
        system.push_str("\n\nInstructions supplémentaires de l'utilisateur :\n");
        system.push_str(custom);
    }

    let mut user = format!(
        "Référence : {}\nVersion : {}\n\nTexte du passage :\n« {} »",
        req.reference.trim(),
        req.version_name.trim(),
        req.passage_text.trim()
    );

    let surrounding = req.surrounding_context.trim();
    if !surrounding.is_empty() {
        user.push_str("\n\nContexte immédiat (versets voisins) :\n");
        user.push_str(surrounding);
    }

    let question = req.user_question.trim();
    if !question.is_empty() {
        user.push_str("\n\nQuestion de l'utilisateur :\n");
        user.push_str(question);
    }

    (system, user)
}

pub fn normalize_strict_turns(turns: &[AiChatMessage]) -> Vec<AiChatMessage> {
    let mut normalized: Vec<AiChatMessage> = Vec::new();
    for msg in turns {
        let role = if msg.role.trim().eq_ignore_ascii_case("assistant") {
            "assistant"
        } else {
            "user"
        };
        let content = msg.content.trim();
        if content.is_empty() {
            continue;
        }
        if normalized.is_empty() && role == "assistant" {
            continue;
        }
        if let Some(last) = normalized.last_mut() {
            if last.role == role {
                last.content.push_str("\n\n");
                last.content.push_str(content);
                continue;
            }
        }
        normalized.push(AiChatMessage {
            role: role.to_string(),
            content: content.to_string(),
        });
    }
    normalized
}

pub fn build_chat_messages(req: &AiStudyRequest) -> (String, Vec<AiChatMessage>) {
    let lang = if req.language.trim().is_empty() {
        "français"
    } else {
        req.language.trim()
    };

    let mut system = format!(
        "Tu es l'assistant d'étude biblique intégré à l'application Sela. \
Tu réponds toujours en {lang}, dans un ton respectueux, clair, fidèle au texte biblique, non dogmatique et pédagogique. \
Utilise un format Markdown léger et aéré (titres `###`, gras `**...**`, listes à puces `-`, citations `>`). \
Lorsque tu cites d'autres passages bibliques en lien avec le texte, écris toujours chaque référence au format clair `Livre Chapitre:Verset` (par ex. `Romains 8:28`, `1 Corinthiens 13:4-7`, `Psaumes 23:1`) afin qu'elle soit directement cliquable. \
Ne prétends jamais inventer une citation biblique : appuie-toi d'abord sur le texte fourni. \
Tu tiens compte des échanges précédents de la conversation pour répondre naturellement aux questions de suivi."
    );

    let custom = req.custom_instructions.trim();
    if !custom.is_empty() {
        system.push_str("\n\nInstructions supplémentaires de l'utilisateur :\n");
        system.push_str(custom);
    }

    let passage = req.passage_text.trim();
    if !passage.is_empty() {
        system.push_str("\n\n=== PASSAGE BIBLIQUE ÉTUDIÉ ===");
        system.push_str(&format!("\nRéférence : {}", req.reference.trim()));
        if !req.version_name.trim().is_empty() {
            system.push_str(&format!("\nVersion : {}", req.version_name.trim()));
        }
        system.push_str(&format!("\nTexte :\n« {} »", passage));
        let surrounding = req.surrounding_context.trim();
        if !surrounding.is_empty() {
            system.push_str(&format!("\n\nContexte immédiat (versets voisins) :\n{}", surrounding));
        }
    }

    let mut turns: Vec<AiChatMessage> = req
        .history
        .iter()
        .filter_map(|m| {
            let role = m.role.trim().to_ascii_lowercase();
            let content = m.content.trim();
            if content.is_empty() || (role != "user" && role != "assistant") {
                None
            } else {
                Some(AiChatMessage {
                    role,
                    content: content.to_string(),
                })
            }
        })
        .collect();

    if turns.len() > 24 {
        let keep_from = turns.len() - 24;
        turns = turns.split_off(keep_from);
    }

    let current_user_msg = if !req.user_question.trim().is_empty() {
        req.user_question.trim().to_string()
    } else {
        match req.mode.trim().to_ascii_lowercase().as_str() {
            "context" => format!(
                "Présente le contexte historique, culturel, géographique et littéraire de {} (auteur, destinataires, époque, place dans le livre et thèmes liés). Structure avec des titres courts.",
                req.reference.trim()
            ),
            "meditate" => format!(
                "Accompagne ma méditation personnelle (lectio divina bienveillante) sur {} : 1) Ce que le texte révèle sur Dieu et l'être humain, 2) 2 à 3 questions d'introspection douce, 3) Une application concrète pour aujourd'hui, 4) Une courte prière inspirée du passage.",
                req.reference.trim()
            ),
            _ => format!(
                "Explique clairement le sens de {} : 1) Résumé simple, 2) Expressions ou mots clés importants, 3) Message principal et parallèles bibliques utiles. Sois clair, nuancé et accessible.",
                req.reference.trim()
            ),
        }
    };

    turns.push(AiChatMessage {
        role: "user".to_string(),
        content: current_user_msg,
    });

    (system, turns)
}

pub async fn run_ai_study(req: &AiStudyRequest) -> Result<AiStudyResponse> {
    let provider = req.provider.trim().to_ascii_lowercase();
    let model = req.model.trim();
    if model.is_empty() {
        return Err(anyhow!(
            "Aucun modèle sélectionné. Configure un modèle dans les Paramètres IA."
        ));
    }

    let api_key = req.api_key.trim();
    if provider_requires_api_key(&provider) && api_key.is_empty() {
        return Err(anyhow!(
            "Clé API requise pour {}. Ajoute-la dans les Paramètres IA (stockée uniquement en local).",
            provider
        ));
    }

    let base_url = resolve_base_url(&provider, &req.base_url);
    let temperature = req.temperature.clamp(0.0, 1.5);
    let (system_prompt, turns) = build_chat_messages(req);
    let client = build_http_client(120)?;

    let content = match provider.as_str() {
        "ollama" => {
            let url = format!("{}/api/chat", base_url);
            let mut messages = vec![json!({ "role": "system", "content": system_prompt })];
            for t in &turns {
                messages.push(json!({ "role": t.role, "content": t.content }));
            }
            let payload = json!({
                "model": model,
                "stream": false,
                "options": { "temperature": temperature },
                "messages": messages
            });
            let resp = client.post(&url).json(&payload).send().await.map_err(|e| {
                anyhow!(
                    "Impossible de joindre Ollama sur {} ({}). Vérifie qu'Ollama est lancé.",
                    base_url,
                    e
                )
            })?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(anyhow!("{}", extract_api_error(status, &text)));
            }
            let v: Value = serde_json::from_str(&text)
                .map_err(|_| anyhow!("Réponse JSON Ollama invalide."))?;
            v.pointer("/message/content")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .trim()
                .to_string()
        }
        "gemini" => {
            let url = format!(
                "{}/models/{}:generateContent?key={}",
                base_url, model, api_key
            );
            let strict_turns = normalize_strict_turns(&turns);
            let contents: Vec<Value> = strict_turns
                .iter()
                .map(|t| {
                    let role = if t.role == "assistant" { "model" } else { "user" };
                    json!({
                        "role": role,
                        "parts": [{ "text": t.content }]
                    })
                })
                .collect();
            let payload = json!({
                "systemInstruction": {
                    "parts": [{ "text": system_prompt }]
                },
                "contents": contents,
                "generationConfig": {
                    "temperature": temperature
                }
            });
            let resp = client.post(&url).json(&payload).send().await.map_err(|e| {
                anyhow!("Impossible de joindre Google Gemini ({}).", e)
            })?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(anyhow!("{}", extract_api_error(status, &text)));
            }
            let v: Value = serde_json::from_str(&text)
                .map_err(|_| anyhow!("Réponse JSON Gemini invalide."))?;
            let mut out = String::new();
            if let Some(parts) = v
                .pointer("/candidates/0/content/parts")
                .and_then(|x| x.as_array())
            {
                for p in parts {
                    if let Some(t) = p.get("text").and_then(|x| x.as_str()) {
                        out.push_str(t);
                    }
                }
            }
            out.trim().to_string()
        }
        "anthropic" => {
            let url = format!("{}/messages", base_url);
            let strict_turns = normalize_strict_turns(&turns);
            let messages: Vec<Value> = strict_turns
                .iter()
                .map(|t| json!({ "role": t.role, "content": t.content }))
                .collect();
            let payload = json!({
                "model": model,
                "max_tokens": 2400,
                "temperature": temperature,
                "system": system_prompt,
                "messages": messages
            });
            let resp = client
                .post(&url)
                .header("x-api-key", api_key)
                .header("anthropic-version", "2023-06-01")
                .json(&payload)
                .send()
                .await
                .map_err(|e| anyhow!("Impossible de joindre Anthropic Claude ({}).", e))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(anyhow!("{}", extract_api_error(status, &text)));
            }
            let v: Value = serde_json::from_str(&text)
                .map_err(|_| anyhow!("Réponse JSON Anthropic invalide."))?;
            let mut out = String::new();
            if let Some(blocks) = v.get("content").and_then(|x| x.as_array()) {
                for b in blocks {
                    if b.get("type").and_then(|x| x.as_str()) == Some("text") {
                        if let Some(t) = b.get("text").and_then(|x| x.as_str()) {
                            out.push_str(t);
                        }
                    }
                }
            }
            out.trim().to_string()
        }
        _ => {
            // Protocole compatible OpenAI : openai, lmstudio, mistral, groq, openrouter, custom
            let url = format!("{}/chat/completions", base_url);
            let mut messages = vec![json!({ "role": "system", "content": system_prompt })];
            for t in &turns {
                messages.push(json!({ "role": t.role, "content": t.content }));
            }
            let payload = json!({
                "model": model,
                "temperature": temperature,
                "messages": messages
            });
            let mut request = client.post(&url).json(&payload);
            if !api_key.is_empty() {
                request = request.bearer_auth(api_key);
            }
            if provider == "openrouter" {
                request = request
                    .header("HTTP-Referer", "http://127.0.0.1:3421")
                    .header("X-Title", "Sela Bible");
            }
            let resp = request.send().await.map_err(|e| {
                anyhow!(
                    "Impossible de joindre {} sur {} ({}).",
                    provider,
                    base_url,
                    e
                )
            })?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(anyhow!("{}", extract_api_error(status, &text)));
            }
            let v: Value = serde_json::from_str(&text)
                .map_err(|_| anyhow!("Réponse JSON invalide du fournisseur IA."))?;
            v.pointer("/choices/0/message/content")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .trim()
                .to_string()
        }
    };

    if content.is_empty() {
        return Err(anyhow!("Le modèle a renvoyé une réponse vide."));
    }

    Ok(AiStudyResponse {
        content,
        model: model.to_string(),
        provider,
    })
}

pub async fn list_provider_models(provider: &str, base_url: &str, api_key: &str) -> Result<Vec<String>> {
    let provider_lc = provider.trim().to_ascii_lowercase();
    let resolved = resolve_base_url(&provider_lc, base_url);
    let client = build_http_client(12)?;

    match provider_lc.as_str() {
        "ollama" => {
            let url = format!("{}/api/tags", resolved);
            let resp = client.get(&url).send().await?;
            if !resp.status().is_success() {
                return Err(anyhow!("HTTP {}", resp.status().as_u16()));
            }
            let v: Value = resp.json().await?;
            let mut models = Vec::new();
            if let Some(arr) = v.get("models").and_then(|x| x.as_array()) {
                for item in arr {
                    if let Some(name) = item.get("name").and_then(|x| x.as_str()) {
                        models.push(name.to_string());
                    }
                }
            }
            models.sort();
            Ok(models)
        }
        "gemini" => {
            let key = api_key.trim();
            if key.is_empty() {
                return Err(anyhow!("Clé API requise"));
            }
            let url = format!("{}/models?key={}", resolved, key);
            let resp = client.get(&url).send().await?;
            if !resp.status().is_success() {
                let status = resp.status();
                let body = resp.text().await.unwrap_or_default();
                return Err(anyhow!("{}", extract_api_error(status, &body)));
            }
            let v: Value = resp.json().await?;
            let mut models = Vec::new();
            if let Some(arr) = v.get("models").and_then(|x| x.as_array()) {
                for item in arr {
                    let supports_gen = item
                        .get("supportedGenerationMethods")
                        .and_then(|x| x.as_array())
                        .map(|ms| ms.iter().any(|m| m.as_str() == Some("generateContent")))
                        .unwrap_or(false);
                    if !supports_gen {
                        continue;
                    }
                    if let Some(name) = item.get("name").and_then(|x| x.as_str()) {
                        models.push(name.strip_prefix("models/").unwrap_or(name).to_string());
                    }
                }
            }
            models.sort();
            Ok(models)
        }
        "anthropic" => Ok(vec![
            "claude-sonnet-4-20250514".to_string(),
            "claude-3-5-sonnet-latest".to_string(),
            "claude-3-5-haiku-latest".to_string(),
        ]),
        _ => {
            let url = format!("{}/models", resolved);
            let mut req = client.get(&url);
            if !api_key.trim().is_empty() {
                req = req.bearer_auth(api_key.trim());
            }
            let resp = req.send().await?;
            if !resp.status().is_success() {
                let status = resp.status();
                let body = resp.text().await.unwrap_or_default();
                return Err(anyhow!("{}", extract_api_error(status, &body)));
            }
            let v: Value = resp.json().await?;
            let mut models = Vec::new();
            if let Some(arr) = v.get("data").and_then(|x| x.as_array()) {
                for item in arr {
                    if let Some(id) = item.get("id").and_then(|x| x.as_str()) {
                        models.push(id.to_string());
                    }
                }
            }
            models.sort();
            models.truncate(60);
            Ok(models)
        }
    }
}

pub async fn test_ai_connection(req: &AiTestRequest) -> AiTestResponse {
    let provider = req.provider.trim().to_ascii_lowercase();
    let api_key = req.api_key.trim();
    if provider_requires_api_key(&provider) && api_key.is_empty() {
        return AiTestResponse {
            ok: false,
            message: format!(
                "Clé API requise pour {}. Ajoute-la puis relance le test.",
                provider
            ),
            models: Vec::new(),
        };
    }

    let base_url = resolve_base_url(&provider, &req.base_url);
    let models_res = list_provider_models(&provider, &base_url, api_key).await;
    let models = models_res.as_ref().cloned().unwrap_or_default();

    let model_to_test = req.model.trim();
    if !model_to_test.is_empty() {
        let probe = AiStudyRequest {
            provider: provider.clone(),
            base_url: base_url.clone(),
            api_key: api_key.to_string(),
            model: model_to_test.to_string(),
            temperature: 0.0,
            mode: "custom".to_string(),
            reference: "Test".to_string(),
            version_name: "Sela".to_string(),
            passage_text: "Test de connexion.".to_string(),
            surrounding_context: String::new(),
            user_question: "Réponds uniquement par : OK".to_string(),
            language: "français".to_string(),
            custom_instructions: String::new(),
            history: Vec::new(),
        };
        match run_ai_study(&probe).await {
            Ok(_) => {
                let extra = if models.is_empty() {
                    String::new()
                } else {
                    format!(" ({} modèle(s) détecté(s))", models.len())
                };
                return AiTestResponse {
                    ok: true,
                    message: format!("Connexion réussie avec {} • {}{}", provider, model_to_test, extra),
                    models,
                };
            }
            Err(e) => {
                return AiTestResponse {
                    ok: false,
                    message: e.to_string(),
                    models,
                };
            }
        }
    }

    match models_res {
        Ok(list) => AiTestResponse {
            ok: true,
            message: if list.is_empty() {
                format!("Serveur {} joignable (aucun modèle installé détecté).", provider)
            } else {
                format!("Serveur {} joignable • {} modèle(s) détecté(s).", provider, list.len())
            },
            models: list,
        },
        Err(e) => AiTestResponse {
            ok: false,
            message: format!("Impossible de joindre {} sur {} ({}).", provider, base_url, e),
            models: Vec::new(),
        },
    }
}
