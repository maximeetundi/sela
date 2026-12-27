use crate::error::AppError;
use crate::state::AppState;
use axum::extract::State;
use axum::Json;
use serde::Serialize;
use sqlx::FromRow;

#[derive(Debug, Serialize, FromRow)]
struct CatalogAssetRow {
    id: String,
    kind: String,
    version_id: String,
    language: String,
    title: String,
    size_bytes: i64,
    sha256: String,
    url: String,
}

#[derive(Debug, Serialize)]
pub struct CatalogAssetPublic {
    pub id: String,
    pub kind: String,
    pub version_id: String,
    pub language: String,
    pub title: String,
    pub size_bytes: i64,
    pub sha256: String,
    pub url: String,
}

#[derive(Debug, Serialize)]
pub struct CatalogAssetsResponse {
    pub base_url: String,
    pub assets: Vec<CatalogAssetPublic>,
}

pub async fn list_catalog_assets(
    State(state): State<AppState>,
) -> Result<Json<CatalogAssetsResponse>, AppError> {
    let rows: Vec<CatalogAssetRow> = sqlx::query_as(
        r#"
        SELECT id, kind, version_id, language, title, size_bytes, sha256, url
        FROM catalog_assets
        WHERE is_active = TRUE
        ORDER BY kind ASC, language ASC, version_id ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let base = state.config.r2_public_base_url.clone();
    let assets = rows
        .into_iter()
        .map(|r| {
            let full_url = if r.url.starts_with("http://") || r.url.starts_with("https://") || base.is_empty() {
                r.url
            } else {
                format!("{base}{}", r.url)
            };
            CatalogAssetPublic {
                id: r.id,
                kind: r.kind,
                version_id: r.version_id,
                language: r.language,
                title: r.title,
                size_bytes: r.size_bytes,
                sha256: r.sha256,
                url: full_url,
            }
        })
        .collect();

    Ok(Json(CatalogAssetsResponse {
        base_url: base,
        assets,
    }))
}
