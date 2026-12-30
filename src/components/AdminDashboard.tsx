import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  Crown,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from "./Icons";
import {
  adminApi,
  AdminAiLogRow,
  AdminOverview,
  AdminSubscriptionRow,
  AdminSystemInfo,
  AdminUserRow,
  BillingPlan,
  getStoredAdminToken,
} from "../lib/cloud";

type AdminTab = "overview" | "users" | "subscriptions" | "plans" | "logs" | "system";

function formatNumber(n: number): string {
  return new Intl.NumberFormat("fr-FR").format(n || 0);
}

function formatEur(cents: number): string {
  return `${((cents || 0) / 100).toFixed(2)} €`;
}

function formatUptime(secs: number): string {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}j ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export const AdminDashboard: React.FC = () => {
  const [authenticated, setAuthenticated] = useState<boolean>(() => Boolean(getStoredAdminToken()));
  const [adminKeyInput, setAdminKeyInput] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [tab, setTab] = useState<AdminTab>("overview");
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userQuery, setUserQuery] = useState("");
  const [userPlanFilter, setUserPlanFilter] = useState("all");
  const [userStatusFilter, setUserStatusFilter] = useState("all");

  const [grantModal, setGrantModal] = useState<{
    email: string;
    planId: string;
    days: number;
  } | null>(null);

  const [subs, setSubs] = useState<AdminSubscriptionRow[]>([]);
  const [subsTotal, setSubsTotal] = useState(0);
  const [subStatusFilter, setSubStatusFilter] = useState("all");

  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [logs, setLogs] = useState<AdminAiLogRow[]>([]);
  const [blockedOnly, setBlockedOnly] = useState(false);
  const [systemInfo, setSystemInfo] = useState<AdminSystemInfo | null>(null);

  const notify = (kind: "ok" | "err", msg: string) => {
    setBanner({ kind, msg });
    window.setTimeout(() => setBanner(null), 4000);
  };

  const loadCurrentTab = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    try {
      if (tab === "overview") {
        setOverview(await adminApi.overview());
      } else if (tab === "users") {
        const res = await adminApi.listUsers({
          q: userQuery,
          plan: userPlanFilter,
          status: userStatusFilter,
          limit: 80,
        });
        setUsers(res.users);
        setUsersTotal(res.total);
      } else if (tab === "subscriptions") {
        const res = await adminApi.listSubscriptions({
          status: subStatusFilter,
          limit: 80,
        });
        setSubs(res.subscriptions);
        setSubsTotal(res.total);
      } else if (tab === "plans") {
        setPlans(await adminApi.listPlans());
      } else if (tab === "logs") {
        setLogs(await adminApi.listAiLogs({ limit: 80, blocked_only: blockedOnly }));
      } else if (tab === "system") {
        setSystemInfo(await adminApi.systemInfo());
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erreur de chargement";
      if (msg.toLowerCase().includes("session admin") || msg.toLowerCase().includes("401")) {
        setAuthenticated(false);
      }
      notify("err", msg);
    } finally {
      setLoading(false);
    }
  }, [authenticated, tab, userQuery, userPlanFilter, userStatusFilter, subStatusFilter, blockedOnly]);

  useEffect(() => {
    document.title = "Sela Admin — Back-Office";
  }, []);

  useEffect(() => {
    void loadCurrentTab();
  }, [loadCurrentTab]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminKeyInput.trim()) return;
    setLoginLoading(true);
    setLoginError(null);
    try {
      await adminApi.login(adminKeyInput.trim());
      setAdminKeyInput("");
      setAuthenticated(true);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Connexion refusée");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = () => {
    adminApi.logout();
    setAuthenticated(false);
  };

  const handleGrantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantModal) return;
    try {
      await adminApi.grantPlan({
        email: grantModal.email,
        plan_id: grantModal.planId,
        days: Number(grantModal.days) || 30,
      });
      notify("ok", `Plan mis à jour pour ${grantModal.email}`);
      setGrantModal(null);
      void loadCurrentTab();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Échec de mise à jour");
    }
  };

  const handleUserAction = async (
    u: AdminUserRow,
    payload: { is_active?: boolean; unlock_pin?: boolean; revoke_sessions?: boolean },
    label: string,
  ) => {
    try {
      await adminApi.updateUserStatus(u.id, payload);
      notify("ok", `${label} (${u.email})`);
      void loadCurrentTab();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Action refusée");
    }
  };

  const handleSubStatus = async (sub: AdminSubscriptionRow, next: "paid" | "failed" | "refunded") => {
    try {
      await adminApi.updateSubscriptionStatus(sub.id, next);
      notify("ok", `Transaction marquée « ${next} »`);
      void loadCurrentTab();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Échec de mise à jour");
    }
  };

  const handlePlanSave = async (p: BillingPlan) => {
    try {
      const updated = await adminApi.updatePlan(p.id, {
        name: p.name,
        description: p.description,
        monthly_tokens: Number(p.monthly_tokens),
        daily_requests: Number(p.daily_requests),
        rpm_limit: Number(p.rpm_limit),
        allowed_tiers: p.allowed_tiers,
        price_eur_cents: Number(p.price_eur_cents),
        price_xaf: Number(p.price_xaf),
        is_active: p.is_active,
      });
      setPlans((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      notify("ok", `Plan « ${updated.name} » enregistré`);
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Erreur de sauvegarde");
    }
  };

  if (!authenticated) {
    return (
      <div
        className="flex min-h-screen items-center justify-center p-4"
        style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
      >
        <form
          onSubmit={handleLogin}
          className="w-full max-w-md rounded-3xl border p-7"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            boxShadow: "var(--shadow-soft)",
          }}
        >
          <div className="mb-5 flex items-center gap-3">
            <img src="/icon.png" alt="Sela" className="h-10 w-10 rounded-xl object-cover" />
            <div>
              <h1 className="text-lg font-extrabold">Sela Back-Office</h1>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Accès administrateur protégé (session 12h)
              </p>
            </div>
          </div>

          <label className="mb-1.5 block text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
            Clé administrateur (ADMIN_API_KEY)
          </label>
          <div
            className="flex items-center gap-2 rounded-2xl border px-3.5 py-2.5"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <KeyRound className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
            <input
              type="password"
              value={adminKeyInput}
              onChange={(e) => setAdminKeyInput(e.target.value)}
              placeholder="••••••••••••"
              className="w-full bg-transparent text-sm outline-none"
              autoFocus
            />
          </div>

          {loginError && (
            <p className="mt-3 text-xs font-semibold" style={{ color: "var(--accent)" }}>
              {loginError}
            </p>
          )}

          <button
            type="submit"
            disabled={loginLoading || !adminKeyInput.trim()}
            className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-bold text-white disabled:opacity-50"
            style={{ background: "linear-gradient(135deg, #7d1f1a 0%, #c9332b 100%)" }}
          >
            {loginLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
            <span>Ouvrir le Back-Office</span>
          </button>

          <a
            href="/"
            className="mt-4 block text-center text-xs font-medium hover:underline"
            style={{ color: "var(--text-muted)" }}
          >
            ← Retour sur selabible.online
          </a>
        </form>
      </div>
    );
  }

  const tabs: Array<{ id: AdminTab; label: string; Icon: React.FC<{ className?: string }> }> = [
    { id: "overview", label: "Vue d'ensemble", Icon: ShieldCheck },
    { id: "users", label: "Utilisateurs", Icon: User },
    { id: "subscriptions", label: "Abonnements", Icon: Crown },
    { id: "plans", label: "Plans & Quotas", Icon: KeyRound },
    { id: "logs", label: "Journal IA", Icon: Sparkles },
    { id: "system", label: "Système", Icon: Server },
  ];

  const maxSignups = Math.max(1, ...(overview?.daily_signups_14d.map((d) => d.count) ?? [1]));
  const maxTokens = Math.max(1, ...(overview?.daily_ai_tokens_14d.map((d) => d.count) ?? [1]));

  return (
    <div
      className="min-h-screen w-full"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      {/* Header */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-xl"
        style={{ backgroundColor: "var(--player-bg)", borderColor: "var(--border-subtle)" }}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <img src="/icon.png" alt="Sela" className="h-8 w-8 rounded-lg object-cover" />
            <div>
              <div className="text-sm font-extrabold leading-tight">Sela Back-Office</div>
              <div className="text-[11px] leading-tight" style={{ color: "var(--text-muted)" }}>
                Administration & supervision
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadCurrentTab()}
              className="flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-elevated)" }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
            <a
              href="/read"
              className="hidden h-9 items-center rounded-full border px-3 text-xs font-semibold sm:flex"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-nav)" }}
            >
              Lecteur Web
            </a>
            <button
              type="button"
              onClick={handleLogout}
              className="flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold"
              style={{ borderColor: "var(--border-subtle)", color: "var(--accent)" }}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Déconnexion</span>
            </button>
          </div>
        </div>

        {/* Navigation par onglets */}
        <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2.5 sm:px-6">
          {tabs.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors"
                style={{
                  backgroundColor: active ? "var(--inverse-bg-pure)" : "var(--bg-elevated)",
                  color: active ? "var(--inverse-fg)" : "var(--text-secondary)",
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {banner && (
          <div
            className="mb-4 flex items-center justify-between rounded-2xl border px-4 py-2.5 text-xs font-semibold"
            style={{
              borderColor:
                banner.kind === "ok" ? "rgba(34,197,94,0.4)" : "rgba(240,76,89,0.4)",
              backgroundColor: banner.kind === "ok" ? "var(--green-soft)" : "var(--accent-soft)",
              color: banner.kind === "ok" ? "var(--green)" : "var(--accent)",
            }}
          >
            <span>{banner.msg}</span>
            <button type="button" onClick={() => setBanner(null)}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* VUE D'ENSEMBLE */}
        {tab === "overview" && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: "Utilisateurs", value: formatNumber(overview.total_users), sub: `+${overview.new_users_7d} / 7j` },
                { label: "Sela Plus actifs", value: formatNumber(overview.active_pro_users), sub: `${overview.active_sessions} sessions` },
                { label: "Revenus XAF (30j)", value: `${formatNumber(overview.revenue_xaf_30d)} F`, sub: `Total ${formatNumber(overview.revenue_xaf_total)} F` },
                { label: "Revenus EUR (30j)", value: formatEur(overview.revenue_eur_cents_30d), sub: `Total ${formatEur(overview.revenue_eur_cents_total)}` },
                { label: "Tokens IA (mois)", value: formatNumber(overview.ai_tokens_month), sub: `${overview.ai_requests_today} req ajd` },
                { label: "Bloqués Guard", value: formatNumber(overview.ai_blocked_month), sub: `${overview.pending_subscriptions} paiements en att.` },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-2xl border p-4"
                  style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
                >
                  <div className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                    {kpi.label}
                  </div>
                  <div className="mt-1 text-xl font-extrabold tracking-tight">{kpi.value}</div>
                  <div className="mt-0.5 text-[11px]" style={{ color: "var(--text-secondary)" }}>
                    {kpi.sub}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div
                className="rounded-3xl border p-5"
                style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
              >
                <h2 className="mb-4 text-sm font-bold">Inscriptions (14 derniers jours)</h2>
                <div className="flex h-36 items-end gap-1.5">
                  {overview.daily_signups_14d.map((pt) => (
                    <div key={pt.day} className="flex flex-1 flex-col items-center gap-1" title={`${pt.day}: ${pt.count}`}>
                      <div
                        className="w-full rounded-t-md transition-all"
                        style={{
                          height: `${Math.max(4, Math.round((pt.count / maxSignups) * 112))}px`,
                          backgroundColor: "var(--green)",
                        }}
                      />
                      <span className="text-[9px]" style={{ color: "var(--text-muted)" }}>
                        {pt.day.slice(8)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className="rounded-3xl border p-5"
                style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
              >
                <h2 className="mb-4 text-sm font-bold">Tokens IA consommés (14 derniers jours)</h2>
                <div className="flex h-36 items-end gap-1.5">
                  {overview.daily_ai_tokens_14d.map((pt) => (
                    <div key={pt.day} className="flex flex-1 flex-col items-center gap-1" title={`${pt.day}: ${formatNumber(pt.count)} tokens`}>
                      <div
                        className="w-full rounded-t-md transition-all"
                        style={{
                          height: `${Math.max(4, Math.round((pt.count / maxTokens) * 112))}px`,
                          backgroundColor: "var(--blue)",
                        }}
                      />
                      <span className="text-[9px]" style={{ color: "var(--text-muted)" }}>
                        {pt.day.slice(8)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div
              className="rounded-3xl border p-5"
              style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
            >
              <h2 className="mb-3 text-sm font-bold">Top 10 utilisateurs IA ce mois</h2>
              {overview.top_ai_users.length === 0 ? (
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  Aucune consommation IA enregistrée ce mois-ci.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b" style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}>
                        <th className="py-2 pr-3">Utilisateur</th>
                        <th className="py-2 pr-3">Plan</th>
                        <th className="py-2 pr-3 text-right">Requêtes</th>
                        <th className="py-2 text-right">Tokens</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.top_ai_users.map((u) => (
                        <tr key={u.user_id} className="border-b last:border-b-0" style={{ borderColor: "var(--border-subtle)" }}>
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold">{u.display_name || u.email}</div>
                            <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>{u.email}</div>
                          </td>
                          <td className="py-2.5 pr-3 uppercase font-bold text-[10px]">{u.plan_id}</td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">{formatNumber(u.requests)}</td>
                          <td className="py-2.5 text-right font-mono font-bold">{formatNumber(u.total_tokens)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* UTILISATEURS */}
        {tab === "users" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="flex flex-1 min-w-[200px] items-center gap-2 rounded-full border px-3.5 py-2"
                style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
              >
                <Search className="h-4 w-4" style={{ color: "var(--text-muted)" }} />
                <input
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="Rechercher par e-mail ou nom…"
                  className="w-full bg-transparent text-xs outline-none"
                />
              </div>
              <select
                value={userPlanFilter}
                onChange={(e) => setUserPlanFilter(e.target.value)}
                className="rounded-full border px-3 py-2 text-xs font-semibold outline-none"
                style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
              >
                <option value="all">Tous plans</option>
                <option value="free">Gratuit</option>
                <option value="pro">Sela Plus</option>
              </select>
              <select
                value={userStatusFilter}
                onChange={(e) => setUserStatusFilter(e.target.value)}
                className="rounded-full border px-3 py-2 text-xs font-semibold outline-none"
                style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
              >
                <option value="all">Tous statuts</option>
                <option value="active">Actifs</option>
                <option value="suspended">Suspendus</option>
                <option value="locked">PIN bloqué</option>
              </select>
              <span className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                {usersTotal} compte(s)
              </span>
            </div>

            <div className="space-y-2.5">
              {users.map((u) => {
                const pct =
                  u.monthly_tokens_limit > 0
                    ? Math.min(100, Math.round((u.tokens_used_month / u.monthly_tokens_limit) * 100))
                    : 0;
                const locked = Boolean(u.locked_until && new Date(u.locked_until) > new Date());
                return (
                  <div
                    key={u.id}
                    className="rounded-2xl border p-4"
                    style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
                  >
                    <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm">{u.display_name || "Sans nom"}</span>
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                            style={{
                              backgroundColor: u.plan_id === "pro" ? "var(--accent-soft)" : "var(--bg-secondary)",
                              color: u.plan_id === "pro" ? "var(--accent)" : "var(--text-secondary)",
                            }}
                          >
                            {u.plan_name}
                          </span>
                          {!u.is_active && (
                            <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}>
                              Suspendu
                            </span>
                          )}
                          {locked && (
                            <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ backgroundColor: "rgba(245,158,11,0.2)", color: "#f59e0b" }}>
                              PIN bloqué
                            </span>
                          )}
                        </div>
                        <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                          {u.email} • Créé {formatDate(u.created_at)} • Sessions : {u.active_sessions}
                        </div>
                        <div className="mt-2 flex max-w-sm items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: "var(--bg-secondary)" }}>
                            <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: pct > 90 ? "var(--accent)" : "var(--blue)" }} />
                          </div>
                          <span className="font-mono text-[10px]" style={{ color: "var(--text-muted)" }}>
                            {formatNumber(u.tokens_used_month)} / {formatNumber(u.monthly_tokens_limit)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setGrantModal({ email: u.email, planId: u.plan_id === "pro" ? "pro" : "pro", days: 30 })}
                          className="rounded-full px-3 py-1.5 text-[11px] font-bold text-white"
                          style={{ backgroundColor: "var(--blue)" }}
                        >
                          Plan / Durée
                        </button>
                        {locked && (
                          <button
                            type="button"
                            onClick={() => void handleUserAction(u, { unlock_pin: true }, "PIN débloqué")}
                            className="rounded-full border px-3 py-1.5 text-[11px] font-bold"
                            style={{ borderColor: "var(--border-subtle)" }}
                          >
                            Débloquer PIN
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleUserAction(u, { revoke_sessions: true }, "Sessions révoquées")}
                          className="rounded-full border px-3 py-1.5 text-[11px] font-semibold"
                          style={{ borderColor: "var(--border-subtle)" }}
                        >
                          Déco. partout
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleUserAction(
                              u,
                              { is_active: !u.is_active },
                              u.is_active ? "Compte suspendu" : "Compte réactivé",
                            )
                          }
                          className="rounded-full border px-3 py-1.5 text-[11px] font-semibold"
                          style={{
                            borderColor: "var(--border-subtle)",
                            color: u.is_active ? "var(--accent)" : "var(--green)",
                          }}
                        >
                          {u.is_active ? "Suspendre" : "Réactiver"}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ABONNEMENTS */}
        {tab === "subscriptions" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {["all", "paid", "pending", "failed", "refunded"].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setSubStatusFilter(st)}
                    className="rounded-full px-3 py-1.5 text-xs font-bold capitalize"
                    style={{
                      backgroundColor: subStatusFilter === st ? "var(--accent)" : "var(--bg-elevated)",
                      color: subStatusFilter === st ? "#fff" : "var(--text-secondary)",
                    }}
                  >
                    {st === "all" ? "Tous" : st}
                  </button>
                ))}
              </div>
              <span className="text-xs" style={{ color: "var(--text-muted)" }}>{subsTotal} transaction(s)</span>
            </div>

            <div className="overflow-x-auto rounded-3xl border" style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}>
                    <th className="p-3.5">Utilisateur</th>
                    <th className="p-3.5">Plan / Durée</th>
                    <th className="p-3.5">Montant</th>
                    <th className="p-3.5">Fournisseur</th>
                    <th className="p-3.5">Statut</th>
                    <th className="p-3.5">Date</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {subs.map((s) => (
                    <tr key={s.id} className="border-b last:border-b-0" style={{ borderColor: "var(--border-subtle)" }}>
                      <td className="p-3.5">
                        <div className="font-semibold">{s.email}</div>
                        <div className="font-mono text-[10px]" style={{ color: "var(--text-muted)" }}>{s.external_ref || s.id.slice(0, 8)}</div>
                      </td>
                      <td className="p-3.5 font-semibold uppercase">{s.plan_id} · {s.duration_months}m ({s.duration_days}j)</td>
                      <td className="p-3.5 font-mono font-bold">{s.currency === "EUR" ? formatEur(s.amount_minor) : `${formatNumber(s.amount_minor)} ${s.currency}`}</td>
                      <td className="p-3.5 uppercase">{s.provider}</td>
                      <td className="p-3.5">
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                          style={{
                            backgroundColor:
                              s.status === "paid"
                                ? "var(--green-soft)"
                                : s.status === "pending"
                                  ? "var(--blue-soft)"
                                  : "var(--accent-soft)",
                            color:
                              s.status === "paid"
                                ? "var(--green)"
                                : s.status === "pending"
                                  ? "var(--blue)"
                                  : "var(--accent)",
                          }}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="p-3.5 whitespace-nowrap">{formatDate(s.created_at)}</td>
                      <td className="p-3.5 text-right">
                        {s.status !== "paid" && (
                          <button
                            type="button"
                            onClick={() => void handleSubStatus(s, "paid")}
                            className="mr-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold text-white"
                            style={{ backgroundColor: "var(--green)" }}
                          >
                            Valider
                          </button>
                        )}
                        {s.status === "pending" && (
                          <button
                            type="button"
                            onClick={() => void handleSubStatus(s, "failed")}
                            className="rounded-full border px-2.5 py-1 text-[10px] font-bold"
                            style={{ borderColor: "var(--border-subtle)", color: "var(--accent)" }}
                          >
                            Échoué
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* PLANS & QUOTAS */}
        {tab === "plans" && (
          <div className="grid gap-4 md:grid-cols-2">
            {plans.map((p) => (
              <div
                key={p.id}
                className="rounded-3xl border p-5 space-y-3"
                style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-extrabold">{p.name} <span className="font-mono text-xs opacity-60">({p.id})</span></h3>
                  <label className="flex items-center gap-1.5 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={p.is_active}
                      onChange={(e) => setPlans((prev) => prev.map((x) => (x.id === p.id ? { ...x, is_active: e.target.checked } : x)))}
                    />
                    Actif
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span style={{ color: "var(--text-muted)" }}>Tokens / mois</span>
                    <input
                      type="number"
                      value={p.monthly_tokens}
                      onChange={(e) => setPlans((prev) => prev.map((x) => (x.id === p.id ? { ...x, monthly_tokens: Number(e.target.value) } : x)))}
                      className="w-full rounded-xl border px-3 py-2 font-mono"
                      style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
                    />
                  </label>
                  <label className="space-y-1">
                    <span style={{ color: "var(--text-muted)" }}>Requêtes / jour</span>
                    <input
                      type="number"
                      value={p.daily_requests}
                      onChange={(e) => setPlans((prev) => prev.map((x) => (x.id === p.id ? { ...x, daily_requests: Number(e.target.value) } : x)))}
                      className="w-full rounded-xl border px-3 py-2 font-mono"
                      style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
                    />
                  </label>
                  <label className="space-y-1">
                    <span style={{ color: "var(--text-muted)" }}>Limite RPM</span>
                    <input
                      type="number"
                      value={p.rpm_limit}
                      onChange={(e) => setPlans((prev) => prev.map((x) => (x.id === p.id ? { ...x, rpm_limit: Number(e.target.value) } : x)))}
                      className="w-full rounded-xl border px-3 py-2 font-mono"
                      style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
                    />
                  </label>
                  <label className="space-y-1">
                    <span style={{ color: "var(--text-muted)" }}>Prix XAF</span>
                    <input
                      type="number"
                      value={p.price_xaf}
                      onChange={(e) => setPlans((prev) => prev.map((x) => (x.id === p.id ? { ...x, price_xaf: Number(e.target.value) } : x)))}
                      className="w-full rounded-xl border px-3 py-2 font-mono"
                      style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
                    />
                  </label>
                  <label className="space-y-1">
                    <span style={{ color: "var(--text-muted)" }}>Prix EUR (centimes)</span>
                    <input
                      type="number"
                      value={p.price_eur_cents}
                      onChange={(e) => setPlans((prev) => prev.map((x) => (x.id === p.id ? { ...x, price_eur_cents: Number(e.target.value) } : x)))}
                      className="w-full rounded-xl border px-3 py-2 font-mono"
                      style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
                    />
                  </label>
                  <div className="space-y-1">
                    <span style={{ color: "var(--text-muted)" }}>Niveaux IA</span>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {["fast", "balanced", "deep"].map((tId) => {
                        const on = p.allowed_tiers.includes(tId);
                        return (
                          <button
                            key={tId}
                            type="button"
                            onClick={() =>
                              setPlans((prev) =>
                                prev.map((x) =>
                                  x.id === p.id
                                    ? {
                                        ...x,
                                        allowed_tiers: on
                                          ? x.allowed_tiers.filter((k) => k !== tId)
                                          : [...x.allowed_tiers, tId],
                                      }
                                    : x,
                                ),
                              )
                            }
                            className="rounded-full px-2.5 py-1 text-[10px] font-bold uppercase"
                            style={{
                              backgroundColor: on ? "var(--blue)" : "var(--bg-secondary)",
                              color: on ? "#fff" : "var(--text-muted)",
                            }}
                          >
                            {tId}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handlePlanSave(p)}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-full text-xs font-bold text-white"
                  style={{ backgroundColor: "var(--green)" }}
                >
                  <Check className="h-4 w-4" />
                  <span>Enregistrer ce plan</span>
                </button>
              </div>
            ))}
          </div>
        )}

        {/* JOURNAL IA */}
        {tab === "logs" && (
          <div className="space-y-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={blockedOnly}
                onChange={(e) => setBlockedOnly(e.target.checked)}
              />
              Afficher uniquement les requêtes bloquées par Sela Guard
            </label>

            <div className="overflow-x-auto rounded-3xl border" style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}>
                    <th className="p-3">Date</th>
                    <th className="p-3">Utilisateur</th>
                    <th className="p-3">Mode</th>
                    <th className="p-3">Modèle</th>
                    <th className="p-3 text-right">Tokens</th>
                    <th className="p-3">Guard</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id} className="border-b last:border-b-0" style={{ borderColor: "var(--border-subtle)" }}>
                      <td className="p-3 whitespace-nowrap">{formatDate(l.created_at)}</td>
                      <td className="p-3">{l.email}</td>
                      <td className="p-3 font-mono text-[11px]">{l.mode || "study"}</td>
                      <td className="p-3 font-mono text-[11px]">{l.model}</td>
                      <td className="p-3 text-right font-mono">{formatNumber(l.total_tokens)}</td>
                      <td className="p-3">
                        {l.blocked_by_guard ? (
                          <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}>
                            Bloqué
                          </span>
                        ) : (
                          <span className="text-[11px]" style={{ color: "var(--green)" }}>OK</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SYSTÈME */}
        {tab === "system" && systemInfo && (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-3xl border p-5 space-y-2.5 text-sm" style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}>
              <h3 className="font-bold">Infrastructure & Cache</h3>
              <div className="flex justify-between"><span style={{ color: "var(--text-secondary)" }}>Uptime serveur</span><span className="font-mono font-bold">{formatUptime(systemInfo.uptime_seconds)}</span></div>
              <div className="flex justify-between"><span style={{ color: "var(--text-secondary)" }}>Pool PostgreSQL</span><span className="font-mono">{systemInfo.pg_pool_size} conns ({systemInfo.pg_pool_idle} idle)</span></div>
              <div className="flex justify-between"><span style={{ color: "var(--text-secondary)" }}>Cache Recherche IA</span><span className="font-mono">{systemInfo.ai_search_cache_entries} entrées</span></div>
              <div className="flex justify-between"><span style={{ color: "var(--text-secondary)" }}>Hits / Misses IA</span><span className="font-mono">{systemInfo.ai_search_cache_hits} / {systemInfo.ai_search_cache_misses}</span></div>
              <div className="flex justify-between"><span style={{ color: "var(--text-secondary)" }}>Base Bible SQLite</span><span style={{ color: systemInfo.bible_db_loaded ? "var(--green)" : "var(--accent)" }}>{systemInfo.bible_db_loaded ? "Chargée (RO)" : "Absente"}</span></div>
              <div className="flex justify-between"><span style={{ color: "var(--text-secondary)" }}>E-mail Brevo API</span><span style={{ color: systemInfo.brevo_configured ? "var(--green)" : "var(--accent)" }}>{systemInfo.brevo_configured ? "Actif" : "Non configuré"}</span></div>
              <div className="flex justify-between"><span style={{ color: "var(--text-secondary)" }}>Paiements SebPay</span><span style={{ color: systemInfo.sebpay_configured ? "var(--green)" : "var(--accent)" }}>{systemInfo.sebpay_configured ? "Actif" : "Non configuré"}</span></div>
            </div>

            <div className="rounded-3xl border p-5 space-y-2.5 text-sm" style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}>
              <h3 className="font-bold">Fournisseurs IA configurés</h3>
              {systemInfo.ai_tiers.map((t) => (
                <div key={t.id} className="flex items-center justify-between rounded-xl border px-3 py-2" style={{ borderColor: "var(--border-subtle)" }}>
                  <div>
                    <div className="text-xs font-bold uppercase">{t.id} · {t.provider}</div>
                    <div className="font-mono text-[11px]" style={{ color: "var(--text-muted)" }}>{t.model}</div>
                  </div>
                  <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ backgroundColor: t.configured ? "var(--green-soft)" : "var(--accent-soft)", color: t.configured ? "var(--green)" : "var(--accent)" }}>
                    {t.configured ? "OK" : "Manquant"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Modale attribution plan */}
      {grantModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setGrantModal(null);
          }}
        >
          <form
            onSubmit={handleGrantSubmit}
            className="w-full max-w-sm rounded-3xl border p-5 space-y-4"
            style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
          >
            <h3 className="text-base font-bold">Modifier le plan</h3>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>{grantModal.email}</p>
            <select
              value={grantModal.planId}
              onChange={(e) => setGrantModal({ ...grantModal, planId: e.target.value })}
              className="w-full rounded-xl border px-3 py-2 text-sm"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
            >
              <option value="free">Gratuit (free)</option>
              <option value="pro">Sela Plus (pro)</option>
            </select>
            <input
              type="number"
              min={1}
              max={3650}
              value={grantModal.days}
              onChange={(e) => setGrantModal({ ...grantModal, days: Number(e.target.value) })}
              className="w-full rounded-xl border px-3 py-2 text-sm font-mono"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
              placeholder="Durée en jours (ex: 30)"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setGrantModal(null)} className="rounded-full border px-4 py-2 text-xs font-semibold" style={{ borderColor: "var(--border-subtle)" }}>
                Annuler
              </button>
              <button type="submit" className="rounded-full px-4 py-2 text-xs font-bold text-white" style={{ backgroundColor: "var(--blue)" }}>
                Appliquer
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
