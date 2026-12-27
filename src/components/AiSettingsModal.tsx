import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Crown,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import {
  AI_RESPONSE_LANGUAGES,
  AI_TIERS,
  AiConfig,
  AiTierId,
} from "../lib/ai";
import {
  BillingPlan,
  cloudApi,
  CloudQuota,
  CloudSession,
  getCloudServerUrl,
  getLastSyncAt,
  ServerAiModelTier,
  setCloudServerUrl,
} from "../lib/cloud";

interface AiSettingsModalProps {
  open: boolean;
  config: AiConfig;
  cloudSession: CloudSession | null;
  cloudQuota: CloudQuota | null;
  syncing: boolean;
  onSyncNow: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
  onSaveConfig: (next: AiConfig) => void;
  onClose: () => void;
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat("fr-FR").format(Math.max(0, Math.round(n)));
}

export const AiSettingsModal: React.FC<AiSettingsModalProps> = ({
  open,
  config,
  cloudSession,
  cloudQuota,
  syncing,
  onSyncNow,
  onOpenAuth,
  onLogout,
  onSaveConfig,
  onClose,
}) => {
  const [draft, setDraft] = useState<AiConfig>(config);
  const [models, setModels] = useState<ServerAiModelTier[]>([]);
  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [showPlans, setShowPlans] = useState(false);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrl, setServerUrl] = useState(getCloudServerUrl());
  const [serverMsg, setServerMsg] = useState<string | null>(null);
  const [checkingServer, setCheckingServer] = useState(false);
  const [checkoutMsg, setCheckoutMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft({ ...config });
    setServerUrl(getCloudServerUrl());
    setServerMsg(null);
    setCheckoutMsg(null);

    cloudApi
      .getAiModels()
      .then((list) => setModels(list))
      .catch(() => setModels([]));

    cloudApi
      .getPlans()
      .then((list) => setPlans(list))
      .catch(() => setPlans([]));

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, config, cloudSession, onClose]);

  if (!open) return null;

  const displayTiers =
    models.length > 0
      ? models
      : AI_TIERS.map((t) => ({
          id: t.id,
          label: t.label,
          description: t.description,
          configured: true,
          allowed_on_plan: t.id !== "deep" || cloudQuota?.plan_id === "pro",
          requires_upgrade: t.id === "deep" && cloudQuota?.plan_id !== "pro",
        }));

  const usedTokens = cloudQuota?.monthly_tokens_used ?? 0;
  const limitTokens = cloudQuota?.monthly_tokens_limit ?? 150000;
  const pct = Math.min(100, Math.round((usedTokens / Math.max(1, limitTokens)) * 100));
  const lastSync = getLastSyncAt();

  const handleCheckServer = async () => {
    setCheckingServer(true);
    setServerMsg(null);
    try {
      const clean = setCloudServerUrl(serverUrl);
      setServerUrl(clean);
      const h = await cloudApi.health();
      setServerMsg(h.ok ? `Serveur Sela connecté (${clean})` : "Réponse inattendue du serveur.");
      const list = await cloudApi.getAiModels().catch(() => []);
      setModels(list);
    } catch (e) {
      setServerMsg(e instanceof Error ? e.message : "Serveur injoignable.");
    } finally {
      setCheckingServer(false);
    }
  };

  const handleCheckout = async (planId: string, provider: "stripe" | "cinetpay") => {
    setCheckoutMsg(null);
    if (!cloudSession) {
      onOpenAuth();
      return;
    }
    try {
      await cloudApi.startCheckout(planId, provider, provider === "stripe" ? "EUR" : "XAF");
      setCheckoutMsg("Souscription initialisée.");
    } catch (e) {
      setCheckoutMsg(e instanceof Error ? e.message : "Paiement indisponible pour le moment.");
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveConfig(draft);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <form
        onSubmit={handleSave}
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex shrink-0 items-center justify-between border-b px-5 py-4"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
            >
              <Sparkles className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                Compte, IA &amp; Synchronisation
              </h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                Modèles IA gérés côté serveur • aucune clé API requise
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"
            style={{ color: "var(--text-secondary)" }}
            aria-label="Fermer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Carte Compte & Quota de tokens */}
          <div
            className="rounded-2xl border p-4"
            style={{
              backgroundColor: "var(--bg-secondary)",
              borderColor: "var(--border-subtle)",
            }}
          >
            {cloudSession ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 shrink-0" style={{ color: "var(--green)" }} />
                      <span
                        className="truncate text-sm font-bold"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {cloudSession.user.display_name || cloudSession.user.email}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                        style={{
                          backgroundColor:
                            cloudQuota?.plan_id === "pro" ? "var(--accent-soft)" : "var(--blue-soft)",
                          color: cloudQuota?.plan_id === "pro" ? "var(--accent)" : "var(--blue)",
                        }}
                      >
                        {cloudQuota?.plan_name || cloudSession.user.plan_name || "Gratuit"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                      {cloudSession.user.email}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold hover:bg-white/10"
                    style={{
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Déconnexion
                  </button>
                </div>

                {/* Barre quota tokens */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold" style={{ color: "var(--text-body)" }}>
                      Quota IA ce mois-ci
                    </span>
                    <span className="font-bold" style={{ color: "var(--text-primary)" }}>
                      {formatNumber(usedTokens)} / {formatNumber(limitTokens)} tokens
                    </span>
                  </div>
                  <div
                    className="h-2 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: "var(--bg-canvas)" }}
                  >
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: pct >= 90 ? "var(--accent)" : "var(--blue)",
                      }}
                    />
                  </div>
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <span>
                      Requêtes aujourd&apos;hui : {cloudQuota?.daily_requests_used ?? 0} /{" "}
                      {cloudQuota?.daily_requests_limit ?? 40}
                    </span>
                    <span>Restants : {formatNumber(cloudQuota?.monthly_tokens_remaining ?? limitTokens)}</span>
                  </div>
                </div>

                {/* Actions Synchro & Offres */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={onSyncNow}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold hover:bg-white/10 disabled:opacity-60"
                    style={{
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  >
                    {syncing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    Synchroniser maintenant
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPlans((s) => !s)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold"
                    style={{
                      backgroundColor: "var(--accent-soft)",
                      color: "var(--accent)",
                    }}
                  >
                    <Crown className="h-3.5 w-3.5" />
                    Voir les offres
                  </button>
                </div>
                {lastSync && (
                  <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Dernière synchro cloud : {new Date(lastSync).toLocaleString("fr-FR")}
                  </p>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2 text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                    <Cloud className="h-4 w-4" style={{ color: "var(--blue)" }} />
                    Non connecté
                  </div>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    Connecte-toi (e-mail + PIN 5 chiffres + OTP) pour utiliser l&apos;IA biblique
                    gratuite et synchroniser tes notes entre tes appareils.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold"
                  style={{
                    backgroundColor: "var(--inverse-bg)",
                    color: "var(--inverse-fg)",
                  }}
                >
                  <LogIn className="h-4 w-4" />
                  Se connecter
                </button>
              </div>
            )}
          </div>

          {/* Offres / Paiement (Stripe + Mobile Money prêts côté serveur) */}
          {showPlans && (
            <div className="space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                Plans disponibles
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {(plans.length > 0
                  ? plans
                  : [
                      {
                        id: "free",
                        name: "Gratuit",
                        description: "Lecture biblique hors-ligne + 150 000 tokens IA/mois.",
                        monthly_tokens: 150000,
                        daily_requests: 40,
                        rpm_limit: 6,
                        allowed_tiers: ["fast", "balanced"],
                        price_eur_cents: 0,
                        price_xaf: 0,
                        is_active: true,
                        sort_order: 0,
                      },
                      {
                        id: "pro",
                        name: "Sela Plus",
                        description: "2 000 000 tokens/mois + modèle Approfondi.",
                        monthly_tokens: 2000000,
                        daily_requests: 500,
                        rpm_limit: 30,
                        allowed_tiers: ["fast", "balanced", "deep"],
                        price_eur_cents: 499,
                        price_xaf: 3000,
                        is_active: true,
                        sort_order: 1,
                      },
                    ]
                ).map((plan) => (
                  <div
                    key={plan.id}
                    className="flex flex-col justify-between rounded-2xl border p-3.5"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor:
                        cloudQuota?.plan_id === plan.id ? "var(--green)" : "var(--border-subtle)",
                    }}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                          {plan.name}
                        </span>
                        <span className="text-xs font-bold" style={{ color: "var(--blue)" }}>
                          {plan.price_eur_cents === 0
                            ? "0 €"
                            : `${(plan.price_eur_cents / 100).toFixed(2)} € / ${formatNumber(plan.price_xaf)} FCFA`}
                        </span>
                      </div>
                      <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                        {plan.description}
                      </p>
                      <p className="mt-2 text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                        {formatNumber(plan.monthly_tokens)} tokens/mois • {plan.daily_requests} req/jour
                      </p>
                    </div>
                    {plan.id !== "free" && cloudQuota?.plan_id !== plan.id && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCheckout(plan.id, "stripe")}
                          className="h-8 flex-1 rounded-lg px-2.5 text-[11px] font-bold"
                          style={{
                            backgroundColor: "var(--inverse-bg)",
                            color: "var(--inverse-fg)",
                          }}
                        >
                          Carte (Stripe)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCheckout(plan.id, "cinetpay")}
                          className="h-8 flex-1 rounded-lg border px-2.5 text-[11px] font-semibold hover:bg-white/10"
                          style={{
                            borderColor: "var(--border-subtle)",
                            color: "var(--text-primary)",
                          }}
                        >
                          Mobile Money
                        </button>
                      </div>
                    )}
                    {cloudQuota?.plan_id === plan.id && (
                      <div
                        className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold"
                        style={{ color: "var(--green)" }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Plan actif
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {checkoutMsg && (
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                  {checkoutMsg}
                </p>
              )}
            </div>
          )}

          {/* Niveau de modèle géré côté serveur */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Modèle IA (géré par le serveur Sela)
            </div>
            <div className="space-y-2">
              {displayTiers.map((tier) => {
                const selected = draft.tier === tier.id;
                const locked = tier.requires_upgrade;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    disabled={locked}
                    onClick={() => setDraft((prev) => ({ ...prev, tier: tier.id as AiTierId }))}
                    className="flex w-full items-start justify-between gap-3 rounded-2xl border p-3.5 text-left transition-colors disabled:opacity-60"
                    style={{
                      backgroundColor: selected ? "var(--blue-soft)" : "var(--bg-secondary)",
                      borderColor: selected ? "var(--blue)" : "var(--border-subtle)",
                    }}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                          {tier.label}
                        </span>
                        {locked && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor: "var(--accent-soft)",
                              color: "var(--accent)",
                            }}
                          >
                            Sela Plus
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                        {tier.description}
                      </p>
                    </div>
                    {selected && (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--blue)" }} />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Langue de réponse */}
          <label className="block space-y-1.5">
            <span className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Langue des réponses IA
            </span>
            <select
              value={draft.responseLanguage}
              onChange={(e) => setDraft((prev) => ({ ...prev, responseLanguage: e.target.value }))}
              className="h-10 w-full rounded-xl border px-3 text-sm outline-none"
              style={{
                backgroundColor: "var(--bg-secondary)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            >
              {AI_RESPONSE_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </label>

          {/* Consignes personnelles */}
          <label className="block space-y-1.5">
            <span className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Préférences d&apos;étude biblique (optionnel)
            </span>
            <textarea
              rows={3}
              value={draft.customInstructions}
              onChange={(e) => setDraft((prev) => ({ ...prev, customInstructions: e.target.value }))}
              placeholder="Ex. Privilégie les renvois vers les Évangiles et termine par une courte prière."
              className="w-full rounded-xl border p-3 text-sm outline-none"
              style={{
                backgroundColor: "var(--bg-secondary)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            />
          </label>

          {/* URL du serveur Sela (développeur / auto-hébergement uniquement — aucune clé API) */}
          <div className="border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
            <button
              type="button"
              onClick={() => setShowServerConfig((s) => !s)}
              className="flex w-full items-center justify-between text-xs font-semibold"
              style={{ color: "var(--text-muted)" }}
            >
              <span className="flex items-center gap-1.5">
                <Server className="h-3.5 w-3.5" />
                Serveur Sela (avancé)
              </span>
              {showServerConfig ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
            {showServerConfig && (
              <div className="mt-2.5 space-y-2">
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder="https://sela.wdmanager.store"
                    className="h-9 flex-1 rounded-xl border px-3 text-xs outline-none"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                  <button
                    type="button"
                    disabled={checkingServer}
                    onClick={handleCheckServer}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold hover:bg-white/10"
                    style={{
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  >
                    {checkingServer && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Tester
                  </button>
                </div>
                {serverMsg && (
                  <p className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
                    {serverMsg}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        <div
          className="flex shrink-0 items-center justify-end gap-2 border-t px-5 py-3.5"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-xl px-4 text-xs font-semibold hover:bg-white/10"
            style={{ color: "var(--text-secondary)" }}
          >
            Annuler
          </button>
          <button
            type="submit"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold"
            style={{
              backgroundColor: "var(--inverse-bg)",
              color: "var(--inverse-fg)",
            }}
          >
            <Save className="h-3.5 w-3.5" />
            Enregistrer
          </button>
        </div>
      </form>
    </div>
  );
};
