use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::{json, Value};

#[derive(Debug)]
pub struct AppError {
    pub status: StatusCode,
    pub code: Option<&'static str>,
    pub message: String,
    pub extra: Option<Value>,
}

impl AppError {
    pub fn bad_request(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            code: Some("BAD_REQUEST"),
            message: msg.into(),
            extra: None,
        }
    }

    pub fn unauthorized(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::UNAUTHORIZED,
            code: Some("UNAUTHORIZED"),
            message: msg.into(),
            extra: None,
        }
    }

    pub fn forbidden(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::FORBIDDEN,
            code: Some("FORBIDDEN"),
            message: msg.into(),
            extra: None,
        }
    }

    pub fn not_found(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::NOT_FOUND,
            code: Some("NOT_FOUND"),
            message: msg.into(),
            extra: None,
        }
    }

    pub fn conflict(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::CONFLICT,
            code: Some("CONFLICT"),
            message: msg.into(),
            extra: None,
        }
    }

    pub fn too_many(code: &'static str, msg: impl Into<String>, extra: Option<Value>) -> Self {
        Self {
            status: StatusCode::TOO_MANY_REQUESTS,
            code: Some(code),
            message: msg.into(),
            extra,
        }
    }

    pub fn service_unavailable(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::SERVICE_UNAVAILABLE,
            code: Some("SERVICE_UNAVAILABLE"),
            message: msg.into(),
            extra: None,
        }
    }

    pub fn not_implemented(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::NOT_IMPLEMENTED,
            code: Some("NOT_IMPLEMENTED"),
            message: msg.into(),
            extra: None,
        }
    }

    pub fn internal(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            code: Some("INTERNAL_ERROR"),
            message: msg.into(),
            extra: None,
        }
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let mut body = json!({
            "error": self.message,
        });
        if let Some(code) = self.code {
            body["code"] = json!(code);
        }
        if let Some(extra) = self.extra {
            if let Some(obj) = extra.as_object() {
                for (k, v) in obj {
                    body[k] = v.clone();
                }
            }
        }
        (self.status, Json(body)).into_response()
    }
}

impl From<sqlx::Error> for AppError {
    fn from(err: sqlx::Error) -> Self {
        tracing::error!("Erreur SQL PostgreSQL : {:?}", err);
        Self::internal("Erreur interne de base de données.")
    }
}

impl From<anyhow::Error> for AppError {
    fn from(err: anyhow::Error) -> Self {
        tracing::error!("Erreur serveur : {:?}", err);
        Self::internal(err.to_string())
    }
}
