use crate::auth::AuthUser;
use crate::error::AppError;
use crate::state::AppState;
use axum::extract::{Query, State};
use axum::Json;
use chrono::{DateTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::FromRow;

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct SyncBookmark {
    pub version_id: String,
    pub book_nr: i32,
    pub chapter: i32,
    pub verse: i32,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub color: String,
    #[serde(default = "default_now")]
    pub created_at: DateTime<Utc>,
    #[serde(default = "default_now")]
    pub updated_at: DateTime<Utc>,
    #[serde(default)]
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct SyncReadingGoal {
    pub id: String,
    pub payload: Value,
    #[serde(default = "default_now")]
    pub updated_at: DateTime<Utc>,
    #[serde(default)]
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct SyncAiProject {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub instructions: String,
    #[serde(default = "default_color")]
    pub color: String,
    #[serde(default = "default_now")]
    pub created_at: DateTime<Utc>,
    #[serde(default = "default_now")]
    pub updated_at: DateTime<Utc>,
    #[serde(default)]
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct SyncAiConversation {
    pub id: String,
    #[serde(default)]
    pub project_id: String,
    pub title: String,
    #[serde(default)]
    pub version_id: String,
    #[serde(default)]
    pub version_short: String,
    #[serde(default)]
    pub version_name: String,
    #[serde(default)]
    pub book_nr: i32,
    #[serde(default)]
    pub book_name: String,
    #[serde(default)]
    pub chapter: i32,
    #[serde(default = "default_empty_arr")]
    pub verses_json: String,
    #[serde(default = "default_scope")]
    pub scope: String,
    #[serde(default)]
    pub passage_text: String,
    #[serde(default)]
    pub surrounding_context: String,
    #[serde(default)]
    pub chapter_full_text: String,
    #[serde(default)]
    pub chapter_verse_count: i32,
    #[serde(default = "default_empty_arr")]
    pub messages_json: String,
    #[serde(default = "default_now")]
    pub created_at: DateTime<Utc>,
    #[serde(default = "default_now")]
    pub updated_at: DateTime<Utc>,
    #[serde(default)]
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct SyncPreference {
    pub key: String,
    pub value: String,
    #[serde(default = "default_now")]
    pub updated_at: DateTime<Utc>,
    #[serde(default)]
    pub deleted_at: Option<DateTime<Utc>>,
}

fn default_now() -> DateTime<Utc> {
    Utc::now()
}
fn default_color() -> String {
    "#3b82f6".to_string()
}
fn default_empty_arr() -> String {
    "[]".to_string()
}
fn default_scope() -> String {
    "chapter".to_string()
}

#[derive(Debug, Deserialize)]
pub struct SyncPushRequest {
    #[serde(default)]
    pub bookmarks: Vec<SyncBookmark>,
    #[serde(default)]
    pub reading_goals: Vec<SyncReadingGoal>,
    #[serde(default)]
    pub ai_projects: Vec<SyncAiProject>,
    #[serde(default)]
    pub ai_conversations: Vec<SyncAiConversation>,
    #[serde(default)]
    pub preferences: Vec<SyncPreference>,
}

#[derive(Debug, Serialize)]
pub struct SyncCounts {
    pub bookmarks: usize,
    pub reading_goals: usize,
    pub ai_projects: usize,
    pub ai_conversations: usize,
    pub preferences: usize,
}

#[derive(Debug, Serialize)]
pub struct SyncPushResponse {
    pub server_time: DateTime<Utc>,
    pub counts: SyncCounts,
}

pub async fn push_sync(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<SyncPushRequest>,
) -> Result<Json<SyncPushResponse>, AppError> {
    let mut tx = state.pool.begin().await?;

    for b in &req.bookmarks {
        sqlx::query(
            r#"
            INSERT INTO user_bookmarks
                (user_id, version_id, book_nr, chapter, verse, note, color, created_at, updated_at, deleted_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            ON CONFLICT (user_id, version_id, book_nr, chapter, verse) DO UPDATE SET
                note = EXCLUDED.note,
                color = EXCLUDED.color,
                updated_at = EXCLUDED.updated_at,
                deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= user_bookmarks.updated_at
            "#,
        )
        .bind(auth.user_id)
        .bind(&b.version_id)
        .bind(b.book_nr)
        .bind(b.chapter)
        .bind(b.verse)
        .bind(&b.note)
        .bind(&b.color)
        .bind(b.created_at)
        .bind(b.updated_at)
        .bind(b.deleted_at)
        .execute(&mut *tx)
        .await?;
    }

    for g in &req.reading_goals {
        sqlx::query(
            r#"
            INSERT INTO user_reading_goals (user_id, id, payload, updated_at, deleted_at)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (user_id, id) DO UPDATE SET
                payload = EXCLUDED.payload,
                updated_at = EXCLUDED.updated_at,
                deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= user_reading_goals.updated_at
            "#,
        )
        .bind(auth.user_id)
        .bind(&g.id)
        .bind(&g.payload)
        .bind(g.updated_at)
        .bind(g.deleted_at)
        .execute(&mut *tx)
        .await?;
    }

    for p in &req.ai_projects {
        sqlx::query(
            r#"
            INSERT INTO user_ai_projects
                (user_id, id, name, description, instructions, color, created_at, updated_at, deleted_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            ON CONFLICT (user_id, id) DO UPDATE SET
                name = EXCLUDED.name,
                description = EXCLUDED.description,
                instructions = EXCLUDED.instructions,
                color = EXCLUDED.color,
                updated_at = EXCLUDED.updated_at,
                deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= user_ai_projects.updated_at
            "#,
        )
        .bind(auth.user_id)
        .bind(&p.id)
        .bind(&p.name)
        .bind(&p.description)
        .bind(&p.instructions)
        .bind(&p.color)
        .bind(p.created_at)
        .bind(p.updated_at)
        .bind(p.deleted_at)
        .execute(&mut *tx)
        .await?;
    }

    for c in &req.ai_conversations {
        sqlx::query(
            r#"
            INSERT INTO user_ai_conversations
                (user_id, id, project_id, title, version_id, version_short, version_name,
                 book_nr, book_name, chapter, verses_json, scope, passage_text,
                 surrounding_context, chapter_full_text, chapter_verse_count, messages_json,
                 created_at, updated_at, deleted_at)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
            ON CONFLICT (user_id, id) DO UPDATE SET
                project_id = EXCLUDED.project_id,
                title = EXCLUDED.title,
                version_id = EXCLUDED.version_id,
                version_short = EXCLUDED.version_short,
                version_name = EXCLUDED.version_name,
                book_nr = EXCLUDED.book_nr,
                book_name = EXCLUDED.book_name,
                chapter = EXCLUDED.chapter,
                verses_json = EXCLUDED.verses_json,
                scope = EXCLUDED.scope,
                passage_text = EXCLUDED.passage_text,
                surrounding_context = EXCLUDED.surrounding_context,
                chapter_full_text = EXCLUDED.chapter_full_text,
                chapter_verse_count = EXCLUDED.chapter_verse_count,
                messages_json = EXCLUDED.messages_json,
                updated_at = EXCLUDED.updated_at,
                deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= user_ai_conversations.updated_at
            "#,
        )
        .bind(auth.user_id)
        .bind(&c.id)
        .bind(&c.project_id)
        .bind(&c.title)
        .bind(&c.version_id)
        .bind(&c.version_short)
        .bind(&c.version_name)
        .bind(c.book_nr)
        .bind(&c.book_name)
        .bind(c.chapter)
        .bind(&c.verses_json)
        .bind(&c.scope)
        .bind(&c.passage_text)
        .bind(&c.surrounding_context)
        .bind(&c.chapter_full_text)
        .bind(c.chapter_verse_count)
        .bind(&c.messages_json)
        .bind(c.created_at)
        .bind(c.updated_at)
        .bind(c.deleted_at)
        .execute(&mut *tx)
        .await?;
    }

    for pref in &req.preferences {
        sqlx::query(
            r#"
            INSERT INTO user_preferences (user_id, key, value, updated_at, deleted_at)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (user_id, key) DO UPDATE SET
                value = EXCLUDED.value,
                updated_at = EXCLUDED.updated_at,
                deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= user_preferences.updated_at
            "#,
        )
        .bind(auth.user_id)
        .bind(&pref.key)
        .bind(&pref.value)
        .bind(pref.updated_at)
        .bind(pref.deleted_at)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    Ok(Json(SyncPushResponse {
        server_time: Utc::now(),
        counts: SyncCounts {
            bookmarks: req.bookmarks.len(),
            reading_goals: req.reading_goals.len(),
            ai_projects: req.ai_projects.len(),
            ai_conversations: req.ai_conversations.len(),
            preferences: req.preferences.len(),
        },
    }))
}

#[derive(Debug, Deserialize)]
pub struct SyncPullQuery {
    pub since: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct SyncPullResponse {
    pub server_time: DateTime<Utc>,
    pub bookmarks: Vec<SyncBookmark>,
    pub reading_goals: Vec<SyncReadingGoal>,
    pub ai_projects: Vec<SyncAiProject>,
    pub ai_conversations: Vec<SyncAiConversation>,
    pub preferences: Vec<SyncPreference>,
}

pub async fn pull_sync(
    State(state): State<AppState>,
    auth: AuthUser,
    Query(query): Query<SyncPullQuery>,
) -> Result<Json<SyncPullResponse>, AppError> {
    let since: DateTime<Utc> = match query.since.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => DateTime::parse_from_rfc3339(raw)
            .map(|dt| dt.with_timezone(&Utc))
            .map_err(|_| AppError::bad_request("Paramètre 'since' invalide (format RFC3339 attendu)."))?,
        None => Utc.timestamp_opt(0, 0).single().unwrap(),
    };

    let bookmarks: Vec<SyncBookmark> = sqlx::query_as(
        r#"
        SELECT version_id, book_nr, chapter, verse, note, color, created_at, updated_at, deleted_at
        FROM user_bookmarks
        WHERE user_id = $1 AND updated_at > $2
        ORDER BY updated_at ASC
        "#,
    )
    .bind(auth.user_id)
    .bind(since)
    .fetch_all(&state.pool)
    .await?;

    let reading_goals: Vec<SyncReadingGoal> = sqlx::query_as(
        r#"
        SELECT id, payload, updated_at, deleted_at
        FROM user_reading_goals
        WHERE user_id = $1 AND updated_at > $2
        ORDER BY updated_at ASC
        "#,
    )
    .bind(auth.user_id)
    .bind(since)
    .fetch_all(&state.pool)
    .await?;

    let ai_projects: Vec<SyncAiProject> = sqlx::query_as(
        r#"
        SELECT id, name, description, instructions, color, created_at, updated_at, deleted_at
        FROM user_ai_projects
        WHERE user_id = $1 AND updated_at > $2
        ORDER BY updated_at ASC
        "#,
    )
    .bind(auth.user_id)
    .bind(since)
    .fetch_all(&state.pool)
    .await?;

    let ai_conversations: Vec<SyncAiConversation> = sqlx::query_as(
        r#"
        SELECT id, project_id, title, version_id, version_short, version_name,
               book_nr, book_name, chapter, verses_json, scope, passage_text,
               surrounding_context, chapter_full_text, chapter_verse_count, messages_json,
               created_at, updated_at, deleted_at
        FROM user_ai_conversations
        WHERE user_id = $1 AND updated_at > $2
        ORDER BY updated_at ASC
        "#,
    )
    .bind(auth.user_id)
    .bind(since)
    .fetch_all(&state.pool)
    .await?;

    let preferences: Vec<SyncPreference> = sqlx::query_as(
        r#"
        SELECT key, value, updated_at, deleted_at
        FROM user_preferences
        WHERE user_id = $1 AND updated_at > $2
        ORDER BY updated_at ASC
        "#,
    )
    .bind(auth.user_id)
    .bind(since)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(SyncPullResponse {
        server_time: Utc::now(),
        bookmarks,
        reading_goals,
        ai_projects,
        ai_conversations,
        preferences,
    }))
}
