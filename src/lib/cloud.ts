import {
  AiChatHistoryItem,
  AiConversationRecord,
  AiProjectRecord,
  AiStudyMode,
  AiTierId,
} from "./ai";
import { api, normalizeServerUrl } from "./api";
import { Bookmark, ReadingGoal } from "./types";

const KEY_SERVER_URL = "sela.cloud.serverUrl";
const KEY_ACCESS_TOKEN = "sela.cloud.accessToken";
const KEY_REFRESH_TOKEN = "sela.cloud.refreshToken";
const KEY_USER = "sela.cloud.user";
const KEY_QUOTA = "sela.cloud.quota";
const KEY_LAST_SYNC = "sela.cloud.lastSyncAt";

export interface CloudUser {
  id: string;
  email: string;
  display_name: string;
  avatar_color?: string;
  bio?: string;
  plan_id: string;
  plan_name: string;
  plan_expires_at: string | null;
  created_at: string;
  last_login_at: string | null;
}

export interface CloudQuota {
  billing_period: string;
  plan_id: string;
  plan_name: string;
  monthly_tokens_limit: number;
  monthly_tokens_used: number;
  monthly_tokens_remaining: number;
  daily_requests_limit: number;
  daily_requests_used: number;
  rpm_limit: number;
  allowed_tiers: string[];
  resets_at: string;
}

export interface CloudSession {
  accessToken: string;
  refreshToken: string;
  user: CloudUser;
}

export interface ServerAiModelTier {
  id: AiTierId;
  label: string;
  description: string;
  configured: boolean;
  allowed_on_plan: boolean;
  requires_upgrade: boolean;
}

export interface BillingPlan {
  id: string;
  name: string;
  description: string;
  monthly_tokens: number;
  daily_requests: number;
  rpm_limit: number;
  allowed_tiers: string[];
  price_eur_cents: number;
  price_xaf: number;
  is_active: boolean;
  sort_order: number;
}

export interface CatalogAssetItem {
  id: string;
  kind: string;
  version_id: string;
  language: string;
  title: string;
  size_bytes: number;
  sha256: string;
  url: string;
}

export interface SebPayOperator {
  code: string;
  name: string;
}

export interface SebPayCountry {
  code: string;
  name: string;
  prefix: string;
  currency: string;
  operators: SebPayOperator[];
}

export interface BillingDurationSpec {
  months: number;
  days: number;
  discount_percent: number;
}

export interface PaymentCountriesResponse {
  configured: boolean;
  provider: string;
  countries: SebPayCountry[];
  durations?: BillingDurationSpec[];
}

export interface CheckoutResponse {
  subscription_id: string;
  external_reference?: string;
  transaction_id?: string;
  plan_id: string;
  provider: string;
  currency: string;
  amount_minor: number;
  duration_months?: number;
  duration_days?: number;
  status: string;
  message?: string;
}

export interface SubscriptionStatusResponse {
  subscription_id: string;
  plan_id: string;
  provider: string;
  currency: string;
  amount_minor: number;
  duration_months?: number;
  duration_days?: number;
  status: "pending" | "paid" | "failed" | string;
  user?: CloudUser;
  quota: CloudQuota;
}

export interface CloudAiStudyPayload {
  tier: AiTierId;
  mode: AiStudyMode;
  reference: string;
  version_name: string;
  passage_text: string;
  surrounding_context: string;
  user_question: string;
  language: string;
  custom_instructions: string;
  history?: AiChatHistoryItem[];
}

export interface CloudAiStudyResponse {
  content: string;
  tier: AiTierId;
  model: string;
  provider_label: string;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    blocked_by_guard: boolean;
  };
  quota: CloudQuota;
}

export class CloudApiError extends Error {
  status: number;
  code?: string;
  quota?: CloudQuota;
  retryAfterSeconds?: number;

  constructor(
    message: string,
    status: number,
    code?: string,
    quota?: CloudQuota,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.quota = quota;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function getCloudServerUrl(): string {
  const saved = typeof localStorage !== "undefined" ? localStorage.getItem(KEY_SERVER_URL) : null;
  const normalized = normalizeServerUrl(saved);
  if (normalized) return normalized;
  const envUrl = (import.meta as unknown as { env?: Record<string, string> }).env
    ?.VITE_SELA_CLOUD_URL;
  if (envUrl && envUrl.trim()) return envUrl.trim().replace(/\/+$/, "");
  if (
    typeof window !== "undefined" &&
    window.location.protocol.startsWith("http") &&
    !["localhost", "127.0.0.1", "[::1]", "tauri.localhost"].includes(window.location.hostname)
  ) {
    return window.location.origin.replace(/\/+$/, "");
  }
  return "https://selabible.online";
}

export function setCloudServerUrl(url: string): string {
  const clean = normalizeServerUrl(url) || "https://selabible.online";
  localStorage.setItem(KEY_SERVER_URL, clean);
  return clean;
}

export function getLastSyncAt(): string {
  return localStorage.getItem(KEY_LAST_SYNC) || "";
}

export function setLastSyncAt(iso: string): void {
  localStorage.setItem(KEY_LAST_SYNC, iso);
}

export function loadStoredSession(): CloudSession | null {
  try {
    const accessToken = localStorage.getItem(KEY_ACCESS_TOKEN) || "";
    const refreshToken = localStorage.getItem(KEY_REFRESH_TOKEN) || "";
    const rawUser = localStorage.getItem(KEY_USER) || "";
    if (!accessToken || !refreshToken || !rawUser) return null;
    const user = JSON.parse(rawUser) as CloudUser;
    if (!user?.id || !user?.email) return null;
    return { accessToken, refreshToken, user };
  } catch {
    return null;
  }
}

export function loadStoredQuota(): CloudQuota | null {
  try {
    const raw = localStorage.getItem(KEY_QUOTA);
    return raw ? (JSON.parse(raw) as CloudQuota) : null;
  } catch {
    return null;
  }
}

export function saveStoredSession(session: CloudSession, quota?: CloudQuota): void {
  localStorage.setItem(KEY_ACCESS_TOKEN, session.accessToken);
  localStorage.setItem(KEY_REFRESH_TOKEN, session.refreshToken);
  localStorage.setItem(KEY_USER, JSON.stringify(session.user));
  if (quota) {
    localStorage.setItem(KEY_QUOTA, JSON.stringify(quota));
  }
}

export function saveStoredQuota(quota: CloudQuota): void {
  localStorage.setItem(KEY_QUOTA, JSON.stringify(quota));
}

export function clearStoredSession(): void {
  localStorage.removeItem(KEY_ACCESS_TOKEN);
  localStorage.removeItem(KEY_REFRESH_TOKEN);
  localStorage.removeItem(KEY_USER);
  localStorage.removeItem(KEY_QUOTA);
}

let refreshPromise: Promise<CloudSession | null> | null = null;

async function refreshAccessToken(): Promise<CloudSession | null> {
  if (refreshPromise) return refreshPromise;
  const current = loadStoredSession();
  if (!current?.refreshToken) return null;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${getCloudServerUrl()}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: current.refreshToken }),
      });
      if (!res.ok) {
        clearStoredSession();
        return null;
      }
      const data = (await res.json()) as {
        access_token: string;
        user: CloudUser;
        quota: CloudQuota;
      };
      const updated: CloudSession = {
        accessToken: data.access_token,
        refreshToken: current.refreshToken,
        user: data.user,
      };
      saveStoredSession(updated, data.quota);
      return updated;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

async function cloudFetch<T>(
  path: string,
  init: RequestInit = {},
  options: { auth?: boolean; retry?: boolean } = {},
): Promise<T> {
  const { auth = true, retry = true } = options;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  };

  if (auth) {
    const session = loadStoredSession();
    if (session?.accessToken) {
      headers.Authorization = `Bearer ${session.accessToken}`;
    }
  }

  let res: Response;
  try {
    res = await fetch(`${getCloudServerUrl()}${path}`, { ...init, headers });
  } catch {
    throw new CloudApiError(
      `Serveur Sela injoignable (${getCloudServerUrl()}). Vérifie ta connexion internet ou l'URL du serveur.`,
      0,
      "NETWORK_ERROR",
    );
  }

  if (res.status === 401 && auth && retry && loadStoredSession()?.refreshToken) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return cloudFetch<T>(path, init, { auth, retry: false });
    }
  }

  if (!res.ok) {
    let message = `Erreur serveur (${res.status})`;
    let code: string | undefined;
    let quota: CloudQuota | undefined;
    let retryAfterSeconds: number | undefined;
    try {
      const body = (await res.json()) as {
        error?: string;
        code?: string;
        quota?: CloudQuota;
        retry_after_seconds?: number;
      };
      if (body.error) message = body.error;
      code = body.code;
      quota = body.quota;
      retryAfterSeconds = body.retry_after_seconds;
      if (quota) saveStoredQuota(quota);
    } catch {
      // ignore non-json
    }
    throw new CloudApiError(message, res.status, code, quota, retryAfterSeconds);
  }

  return (await res.json()) as T;
}

export interface SyncResult {
  serverTime: string;
  pushed: {
    bookmarks: number;
    reading_goals: number;
    ai_projects: number;
    ai_conversations: number;
  };
  pulled: {
    bookmarks: number;
    reading_goals: number;
    ai_projects: number;
    ai_conversations: number;
  };
  mergedGoals?: ReadingGoal[];
}

function normalizeIso(raw?: string): string {
  if (raw && !Number.isNaN(Date.parse(raw))) {
    return new Date(raw).toISOString();
  }
  return new Date().toISOString();
}

export const cloudApi = {
  async health(): Promise<{ ok: boolean; service?: string; version?: string }> {
    return cloudFetch("/health", { method: "GET" }, { auth: false });
  },

  startAuth(email: string): Promise<{
    email: string;
    exists: boolean;
    otp_sent: boolean;
    expires_in_seconds: number;
  }> {
    return cloudFetch(
      "/api/v1/auth/start",
      { method: "POST", body: JSON.stringify({ email }) },
      { auth: false },
    );
  },

  async register(payload: {
    email: string;
    otp: string;
    pin: string;
    display_name?: string;
    device_name?: string;
  }): Promise<{ session: CloudSession; quota: CloudQuota }> {
    const data = await cloudFetch<{
      access_token: string;
      refresh_token: string;
      user: CloudUser;
      quota: CloudQuota;
    }>(
      "/api/v1/auth/register",
      { method: "POST", body: JSON.stringify(payload) },
      { auth: false },
    );
    const session: CloudSession = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      user: data.user,
    };
    saveStoredSession(session, data.quota);
    return { session, quota: data.quota };
  },

  async login(payload: {
    email: string;
    pin: string;
    otp: string;
    device_name?: string;
  }): Promise<{ session: CloudSession; quota: CloudQuota }> {
    const data = await cloudFetch<{
      access_token: string;
      refresh_token: string;
      user: CloudUser;
      quota: CloudQuota;
    }>(
      "/api/v1/auth/login",
      { method: "POST", body: JSON.stringify(payload) },
      { auth: false },
    );
    const session: CloudSession = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      user: data.user,
    };
    saveStoredSession(session, data.quota);
    return { session, quota: data.quota };
  },

  resetPin(payload: { email: string; otp: string; new_pin: string }): Promise<{
    ok: boolean;
    message: string;
  }> {
    return cloudFetch(
      "/api/v1/auth/reset-pin",
      { method: "POST", body: JSON.stringify(payload) },
      { auth: false },
    );
  },

  async me(): Promise<{ user: CloudUser; quota: CloudQuota }> {
    const data = await cloudFetch<{ user: CloudUser; quota: CloudQuota }>("/api/v1/auth/me");
    const existing = loadStoredSession();
    if (existing) {
      saveStoredSession({ ...existing, user: data.user }, data.quota);
    }
    return data;
  },

  async updateProfile(payload: {
    display_name: string;
    avatar_color: string;
    bio: string;
  }): Promise<CloudUser> {
    const data = await cloudFetch<{ user: CloudUser }>("/api/v1/auth/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    const existing = loadStoredSession();
    if (existing) {
      saveStoredSession({ ...existing, user: data.user });
    }
    return data.user;
  },

  changePin(payload: { current_pin: string; new_pin: string }): Promise<{
    ok: boolean;
    message: string;
  }> {
    return cloudFetch("/api/v1/auth/change-pin", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async logout(): Promise<void> {
    try {
      await cloudFetch("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // ignore offline logout errors
    } finally {
      clearStoredSession();
    }
  },

  async getAiModels(): Promise<ServerAiModelTier[]> {
    const data = await cloudFetch<{ models: ServerAiModelTier[] }>("/api/v1/ai/models");
    return data.models;
  },

  async aiStudy(payload: CloudAiStudyPayload): Promise<CloudAiStudyResponse> {
    const data = await cloudFetch<CloudAiStudyResponse>("/api/v1/ai/study", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (data.quota) saveStoredQuota(data.quota);
    return data;
  },

  async getPlans(): Promise<BillingPlan[]> {
    const data = await cloudFetch<{ plans: BillingPlan[] }>("/api/v1/billing/plans", {}, { auth: false });
    return data.plans;
  },

  async getPaymentCountries(): Promise<PaymentCountriesResponse> {
    return cloudFetch<PaymentCountriesResponse>("/api/v1/billing/countries", {}, { auth: false });
  },

  async startCheckout(payload: {
    plan_id: string;
    provider?: "sebpay" | "stripe" | "cinetpay" | "fedapay" | "flutterwave";
    currency?: string;
    country?: string;
    operator?: string;
    phone?: string;
    duration_months?: number;
  }): Promise<CheckoutResponse> {
    return cloudFetch<CheckoutResponse>("/api/v1/billing/checkout", {
      method: "POST",
      body: JSON.stringify({
        plan_id: payload.plan_id,
        provider: payload.provider ?? "sebpay",
        currency: payload.currency ?? "XAF",
        country: payload.country ?? "",
        operator: payload.operator ?? "",
        phone: payload.phone ?? "",
        duration_months: payload.duration_months ?? 1,
      }),
    });
  },

  async getSubscriptionStatus(
    subscriptionId: string,
    force = false,
  ): Promise<SubscriptionStatusResponse> {
    const query = force ? "?force=1" : "";
    const data = await cloudFetch<SubscriptionStatusResponse>(
      `/api/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}${query}`,
    );
    if (data.quota) saveStoredQuota(data.quota);
    if (data.user) {
      const existing = loadStoredSession();
      if (existing) {
        saveStoredSession({ ...existing, user: data.user }, data.quota);
      }
    }
    return data;
  },

  async getCatalogAssets(): Promise<{ base_url: string; assets: CatalogAssetItem[] }> {
    return cloudFetch("/api/v1/catalog/assets", {}, { auth: false });
  },

  async syncNow(localGoals: ReadingGoal[]): Promise<SyncResult> {
    const [localBookmarks, localProjects, localConvs] = await Promise.all([
      api.listBookmarks(),
      api.listAiProjects(),
      api.listAiConversations(),
    ]);

    const pushRes = await cloudFetch<{
      server_time: string;
      counts: {
        bookmarks: number;
        reading_goals: number;
        ai_projects: number;
        ai_conversations: number;
      };
    }>("/api/v1/sync/push", {
      method: "POST",
      body: JSON.stringify({
        bookmarks: localBookmarks.map((b: Bookmark) => ({
          version_id: b.version_id,
          book_nr: b.book_nr,
          chapter: b.chapter,
          verse: b.verse,
          note: b.note || "",
          color: b.color || "",
          created_at: normalizeIso(b.created_at),
          updated_at: normalizeIso(b.created_at),
          deleted_at: null,
        })),
        reading_goals: localGoals.map((g) => ({
          id: g.id,
          payload: g,
          updated_at: normalizeIso(g.updatedAt || g.createdAt),
          deleted_at: null,
        })),
        ai_projects: localProjects.map((p: AiProjectRecord) => ({
          id: p.id,
          name: p.name,
          description: p.description || "",
          instructions: p.instructions || "",
          color: p.color || "#3b82f6",
          created_at: normalizeIso(p.created_at),
          updated_at: normalizeIso(p.updated_at || p.created_at),
          deleted_at: null,
        })),
        ai_conversations: localConvs.map((c: AiConversationRecord) => ({
          id: c.id,
          project_id: c.project_id || "",
          title: c.title,
          version_id: c.version_id || "",
          version_short: c.version_short || "",
          version_name: c.version_name || "",
          book_nr: c.book_nr || 0,
          book_name: c.book_name || "",
          chapter: c.chapter || 0,
          verses_json: c.verses_json || "[]",
          scope: c.scope || "chapter",
          passage_text: c.passage_text || "",
          surrounding_context: c.surrounding_context || "",
          chapter_full_text: c.chapter_full_text || "",
          chapter_verse_count: c.chapter_verse_count || 0,
          messages_json: c.messages_json || "[]",
          created_at: normalizeIso(c.created_at),
          updated_at: normalizeIso(c.updated_at || c.created_at),
          deleted_at: null,
        })),
        preferences: [],
      }),
    });

    const since = getLastSyncAt();
    const pullRes = await cloudFetch<{
      server_time: string;
      bookmarks: Array<{
        version_id: string;
        book_nr: number;
        chapter: number;
        verse: number;
        note: string;
        color: string;
        deleted_at?: string | null;
      }>;
      reading_goals: Array<{
        id: string;
        payload: ReadingGoal;
        updated_at: string;
        deleted_at?: string | null;
      }>;
      ai_projects: Array<AiProjectRecord & { deleted_at?: string | null }>;
      ai_conversations: Array<AiConversationRecord & { deleted_at?: string | null }>;
    }>(`/api/v1/sync/pull${since ? `?since=${encodeURIComponent(since)}` : ""}`);

    for (const b of pullRes.bookmarks) {
      if (b.deleted_at) continue;
      await api.saveBookmark({
        version_id: b.version_id,
        book_nr: b.book_nr,
        chapter: b.chapter,
        verse: b.verse,
        note: b.note || "",
        color: b.color || "",
      });
    }

    for (const p of pullRes.ai_projects) {
      if (p.deleted_at) {
        await api.deleteAiProject(p.id);
      } else {
        await api.saveAiProject({
          id: p.id,
          name: p.name,
          description: p.description || "",
          instructions: p.instructions || "",
          color: p.color || "#3b82f6",
          created_at: p.created_at,
          updated_at: p.updated_at,
        });
      }
    }

    for (const c of pullRes.ai_conversations) {
      if (c.deleted_at) {
        await api.deleteAiConversation(c.id);
      } else {
        await api.saveAiConversation({
          id: c.id,
          title: c.title,
          project_id: c.project_id || "",
          version_id: c.version_id || "",
          version_short: c.version_short || "",
          version_name: c.version_name || "",
          book_nr: c.book_nr || 0,
          book_name: c.book_name || "",
          chapter: c.chapter || 0,
          verses_json: c.verses_json || "[]",
          scope: c.scope || "chapter",
          passage_text: c.passage_text || "",
          surrounding_context: c.surrounding_context || "",
          chapter_full_text: c.chapter_full_text || "",
          chapter_verse_count: c.chapter_verse_count || 0,
          messages_json: c.messages_json || "[]",
          created_at: c.created_at,
          updated_at: c.updated_at,
        });
      }
    }

    const goalMap = new Map<string, ReadingGoal>();
    for (const g of localGoals) {
      goalMap.set(g.id, g);
    }
    for (const rg of pullRes.reading_goals) {
      if (rg.deleted_at) {
        goalMap.delete(rg.id);
      } else if (rg.payload?.id) {
        const prev = goalMap.get(rg.id);
        const prevTs = prev ? Date.parse(prev.updatedAt || prev.createdAt || "") || 0 : 0;
        const incTs = Date.parse(rg.updated_at || "") || 0;
        if (!prev || incTs >= prevTs) {
          goalMap.set(rg.id, rg.payload);
        }
      }
    }

    const finalTime = pullRes.server_time || pushRes.server_time || new Date().toISOString();
    setLastSyncAt(finalTime);

    return {
      serverTime: finalTime,
      pushed: pushRes.counts,
      pulled: {
        bookmarks: pullRes.bookmarks.length,
        reading_goals: pullRes.reading_goals.length,
        ai_projects: pullRes.ai_projects.length,
        ai_conversations: pullRes.ai_conversations.length,
      },
      mergedGoals: Array.from(goalMap.values()),
    };
  },

  async aiSearch(payload: {
    query: string;
    version_id: string;
    version_name: string;
    scope: "all" | "AT" | "NT";
    language: string;
  }): Promise<AiSearchResponse> {
    const res = await cloudFetch<AiSearchResponse>("/api/v1/ai/search", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (res.quota) saveStoredQuota(res.quota);
    return res;
  },
};

export interface AiSearchPassage {
  book_nr: number;
  book_name: string;
  chapter: number;
  verse: number;
  end_verse: number | null;
  reference: string;
  reason: string;
  text: string;
  testament: string;
}

export interface AiSearchResponse {
  summary: string;
  passages: AiSearchPassage[];
  cached: boolean;
  model: string;
  quota: CloudQuota;
}

const KEY_ADMIN_TOKEN = "sela.admin.token";

export interface AdminOverview {
  total_users: number;
  active_users: number;
  new_users_7d: number;
  new_users_30d: number;
  active_pro_users: number;
  active_sessions: number;
  paid_subscriptions: number;
  pending_subscriptions: number;
  failed_subscriptions: number;
  revenue_xaf_total: number;
  revenue_xaf_30d: number;
  revenue_eur_cents_total: number;
  revenue_eur_cents_30d: number;
  ai_requests_today: number;
  ai_requests_month: number;
  ai_tokens_month: number;
  ai_blocked_month: number;
  daily_signups_14d: Array<{ day: string; count: number }>;
  daily_ai_tokens_14d: Array<{ day: string; count: number }>;
  top_ai_users: Array<{
    user_id: string;
    email: string;
    display_name: string;
    plan_id: string;
    requests: number;
    total_tokens: number;
  }>;
}

export interface AdminUserRow {
  id: string;
  email: string;
  display_name: string;
  plan_id: string;
  plan_name: string;
  monthly_tokens_limit: number;
  plan_expires_at: string | null;
  is_active: boolean;
  failed_pin_attempts: number;
  locked_until: string | null;
  created_at: string;
  last_login_at: string | null;
  tokens_used_month: number;
  requests_today: number;
  active_sessions: number;
}

export interface AdminSubscriptionRow {
  id: string;
  user_id: string;
  email: string;
  display_name: string;
  plan_id: string;
  provider: string;
  currency: string;
  amount_minor: number;
  duration_months: number;
  duration_days: number;
  external_ref: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface AdminAiLogRow {
  id: string;
  user_id: string;
  email: string;
  tier: string;
  provider: string;
  model: string;
  mode: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  blocked_by_guard: boolean;
  created_at: string;
}

export interface AdminSystemInfo {
  uptime_seconds: number;
  pg_pool_size: number;
  pg_pool_idle: number;
  ai_search_cache_entries: number;
  ai_search_cache_hits: number;
  ai_search_cache_misses: number;
  bible_db_loaded: boolean;
  brevo_configured: boolean;
  sebpay_configured: boolean;
  ai_tiers: Array<{
    id: string;
    provider: string;
    model: string;
    configured: boolean;
  }>;
}

export function getStoredAdminToken(): string {
  try {
    return sessionStorage.getItem(KEY_ADMIN_TOKEN) || "";
  } catch {
    return "";
  }
}

export function setStoredAdminToken(token: string): void {
  try {
    if (token) sessionStorage.setItem(KEY_ADMIN_TOKEN, token);
    else sessionStorage.removeItem(KEY_ADMIN_TOKEN);
  } catch {
    // ignore
  }
}

async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredAdminToken();
  const base = getCloudServerUrl();
  const headers = new Headers(init.headers || {});
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(`${base}${path}`, { ...init, headers });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    if (res.status === 401 && path !== "/api/v1/admin/login") {
      setStoredAdminToken("");
    }
    const msg =
      (json?.error as string) ||
      (json?.message as string) ||
      `Erreur HTTP ${res.status}`;
    throw new CloudApiError(msg, res.status);
  }
  return json as T;
}

export const adminApi = {
  async login(adminKey: string): Promise<{ token: string; expires_in_seconds: number }> {
    const res = await adminFetch<{ token: string; expires_in_seconds: number }>(
      "/api/v1/admin/login",
      {
        method: "POST",
        body: JSON.stringify({ admin_key: adminKey }),
      },
    );
    setStoredAdminToken(res.token);
    return res;
  },

  logout(): void {
    setStoredAdminToken("");
  },

  overview(): Promise<AdminOverview> {
    return adminFetch<AdminOverview>("/api/v1/admin/overview");
  },

  listUsers(params: { q?: string; plan?: string; status?: string; limit?: number; offset?: number }): Promise<{
    users: AdminUserRow[];
    total: number;
  }> {
    const sp = new URLSearchParams();
    if (params.q) sp.set("q", params.q);
    if (params.plan) sp.set("plan", params.plan);
    if (params.status) sp.set("status", params.status);
    sp.set("limit", String(params.limit ?? 50));
    sp.set("offset", String(params.offset ?? 0));
    return adminFetch(`/api/v1/admin/users?${sp.toString()}`);
  },

  grantPlan(payload: { email: string; plan_id: string; days: number }): Promise<{
    ok: boolean;
    user: CloudUser;
    quota: CloudQuota;
  }> {
    return adminFetch("/api/v1/admin/users/grant-plan", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateUserStatus(
    userId: string,
    payload: { is_active?: boolean; unlock_pin?: boolean; revoke_sessions?: boolean },
  ): Promise<{ ok: boolean }> {
    return adminFetch(`/api/v1/admin/users/${encodeURIComponent(userId)}/status`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  listSubscriptions(params: { status?: string; limit?: number; offset?: number }): Promise<{
    subscriptions: AdminSubscriptionRow[];
    total: number;
  }> {
    const sp = new URLSearchParams();
    if (params.status) sp.set("status", params.status);
    sp.set("limit", String(params.limit ?? 50));
    sp.set("offset", String(params.offset ?? 0));
    return adminFetch(`/api/v1/admin/subscriptions?${sp.toString()}`);
  },

  updateSubscriptionStatus(
    subId: string,
    status: "paid" | "failed" | "refunded" | "pending",
  ): Promise<{ ok: boolean; status: string }> {
    return adminFetch(`/api/v1/admin/subscriptions/${encodeURIComponent(subId)}/status`, {
      method: "POST",
      body: JSON.stringify({ status }),
    });
  },

  listPlans(): Promise<BillingPlan[]> {
    return adminFetch<BillingPlan[]>("/api/v1/admin/plans");
  },

  updatePlan(
    planId: string,
    payload: {
      name: string;
      description: string;
      monthly_tokens: number;
      daily_requests: number;
      rpm_limit: number;
      allowed_tiers: string[];
      price_eur_cents: number;
      price_xaf: number;
      is_active: boolean;
    },
  ): Promise<BillingPlan> {
    return adminFetch<BillingPlan>(`/api/v1/admin/plans/${encodeURIComponent(planId)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  listAiLogs(params: { limit?: number; blocked_only?: boolean }): Promise<AdminAiLogRow[]> {
    const sp = new URLSearchParams();
    sp.set("limit", String(params.limit ?? 60));
    if (params.blocked_only) sp.set("blocked_only", "true");
    return adminFetch(`/api/v1/admin/ai-logs?${sp.toString()}`);
  },

  systemInfo(): Promise<AdminSystemInfo> {
    return adminFetch<AdminSystemInfo>("/api/v1/admin/system");
  },
};
