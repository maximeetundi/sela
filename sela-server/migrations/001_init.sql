-- Sela Cloud PostgreSQL initial schema

CREATE TABLE IF NOT EXISTS plans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    monthly_tokens BIGINT NOT NULL,
    daily_requests INTEGER NOT NULL,
    rpm_limit INTEGER NOT NULL,
    allowed_tiers TEXT[] NOT NULL DEFAULT ARRAY['fast', 'balanced'],
    price_eur_cents INTEGER NOT NULL DEFAULT 0,
    price_xaf INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO plans (id, name, description, monthly_tokens, daily_requests, rpm_limit, allowed_tiers, price_eur_cents, price_xaf, sort_order)
VALUES
    (
        'free',
        'Gratuit',
        'Lecture biblique illimitée hors-ligne + quota IA généreux chaque mois pour l''étude et la méditation.',
        150000,
        40,
        6,
        ARRAY['fast', 'balanced'],
        0,
        0,
        0
    ),
    (
        'pro',
        'Sela Plus',
        'Quota IA étendu pour l''étude approfondie, l''interlinéaire hébreu/grec et les projets thématiques.',
        2000000,
        500,
        30,
        ARRAY['fast', 'balanced', 'deep'],
        499,
        3000,
        1
    )
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    monthly_tokens = EXCLUDED.monthly_tokens,
    daily_requests = EXCLUDED.daily_requests,
    rpm_limit = EXCLUDED.rpm_limit,
    allowed_tiers = EXCLUDED.allowed_tiers,
    price_eur_cents = EXCLUDED.price_eur_cents,
    price_xaf = EXCLUDED.price_xaf,
    sort_order = EXCLUDED.sort_order;

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    pin_hash TEXT NOT NULL,
    plan_id TEXT NOT NULL REFERENCES plans(id) DEFAULT 'free',
    plan_expires_at TIMESTAMPTZ,
    failed_pin_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);

CREATE TABLE IF NOT EXISTS auth_otps (
    id UUID PRIMARY KEY,
    email TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'auth',
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_otps_email_created ON auth_otps (email, created_at DESC);

CREATE TABLE IF NOT EXISTS auth_sessions (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash TEXT UNIQUE NOT NULL,
    device_name TEXT NOT NULL DEFAULT '',
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions (user_id);

CREATE TABLE IF NOT EXISTS ai_usage_logs (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    billing_period TEXT NOT NULL,
    tier TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT '',
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    blocked_by_guard BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_user_period ON ai_usage_logs (user_id, billing_period);
CREATE INDEX IF NOT EXISTS idx_ai_usage_user_created ON ai_usage_logs (user_id, created_at DESC);

-- Synchronisation cloud <-> SQLite local (Last-Write-Wins via updated_at)

CREATE TABLE IF NOT EXISTS user_bookmarks (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    version_id TEXT NOT NULL,
    book_nr INTEGER NOT NULL,
    chapter INTEGER NOT NULL,
    verse INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    PRIMARY KEY (user_id, version_id, book_nr, chapter, verse)
);

CREATE INDEX IF NOT EXISTS idx_user_bookmarks_sync ON user_bookmarks (user_id, updated_at);

CREATE TABLE IF NOT EXISTS user_reading_goals (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    payload JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_user_goals_sync ON user_reading_goals (user_id, updated_at);

CREATE TABLE IF NOT EXISTS user_ai_projects (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    instructions TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '#3b82f6',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_user_ai_projects_sync ON user_ai_projects (user_id, updated_at);

CREATE TABLE IF NOT EXISTS user_ai_conversations (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    project_id TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    version_id TEXT NOT NULL DEFAULT '',
    version_short TEXT NOT NULL DEFAULT '',
    version_name TEXT NOT NULL DEFAULT '',
    book_nr INTEGER NOT NULL DEFAULT 0,
    book_name TEXT NOT NULL DEFAULT '',
    chapter INTEGER NOT NULL DEFAULT 0,
    verses_json TEXT NOT NULL DEFAULT '[]',
    scope TEXT NOT NULL DEFAULT 'chapter',
    passage_text TEXT NOT NULL DEFAULT '',
    surrounding_context TEXT NOT NULL DEFAULT '',
    chapter_full_text TEXT NOT NULL DEFAULT '',
    chapter_verse_count INTEGER NOT NULL DEFAULT 0,
    messages_json TEXT NOT NULL DEFAULT '[]',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_user_ai_convs_sync ON user_ai_conversations (user_id, updated_at);

CREATE TABLE IF NOT EXISTS user_preferences (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    PRIMARY KEY (user_id, key)
);

CREATE INDEX IF NOT EXISTS idx_user_prefs_sync ON user_preferences (user_id, updated_at);

-- Socle de paiement (Stripe + Mobile Money : CinetPay / FedaPay / Flutterwave)

CREATE TABLE IF NOT EXISTS subscriptions (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan_id TEXT NOT NULL REFERENCES plans(id),
    provider TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'EUR',
    amount_minor INTEGER NOT NULL DEFAULT 0,
    external_ref TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_events (
    id UUID PRIMARY KEY,
    provider TEXT NOT NULL,
    external_event_id TEXT NOT NULL,
    payload JSONB NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (provider, external_event_id)
);

-- Catalogue distribué (Bibles, timestamps et manifests audio R2)

CREATE TABLE IF NOT EXISTS catalog_assets (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL, -- 'bible_db' | 'audio_manifest' | 'timestamps'
    version_id TEXT NOT NULL,
    language TEXT NOT NULL,
    title TEXT NOT NULL,
    size_bytes BIGINT NOT NULL DEFAULT 0,
    sha256 TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO catalog_assets (id, kind, version_id, language, title, size_bytes, url)
VALUES
    ('audio-ls1910', 'audio_manifest', 'ls1910', 'fr', 'Louis Segond 1910 — Audio complet', 0, '/audio/ls1910/version.json'),
    ('timestamps-ls1910-nt', 'timestamps', 'ls1910', 'fr', 'Louis Segond 1910 — Timestamps NT', 0, '/audio/ls1910/timestamps_nt.json'),
    ('bible-ls1910', 'bible_db', 'ls1910', 'fr', 'Louis Segond 1910 (FR)', 0, '/bibles/ls1910.sqlite.gz'),
    ('bible-kjv', 'bible_db', 'kjv', 'en', 'King James Version (EN)', 0, '/bibles/kjv.sqlite.gz')
ON CONFLICT (id) DO NOTHING;
