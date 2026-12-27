import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Crown,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from "lucide-react";
import {
  AI_RESPONSE_LANGUAGES,
  AI_TIERS,
  AiConfig,
  AiTierId,
} from "../lib/ai";
import {
  BillingDurationSpec,
  BillingPlan,
  cloudApi,
  CloudQuota,
  CloudSession,
  CloudUser,
  getCloudServerUrl,
  getLastSyncAt,
  SebPayCountry,
  ServerAiModelTier,
  setCloudServerUrl,
} from "../lib/cloud";
import { useI18n } from "../lib/i18n";
import { PaymentModal } from "./PaymentModal";

const AVATAR_COLORS = [
  "#3b82f6",
  "#22c55e",
  "#f04c59",
  "#a855f7",
  "#f59e0b",
  "#06b6d4",
  "#ec4899",
  "#64748b",
];

function getUserInitials(displayName: string, email: string): string {
  const source = (displayName || email || "U").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  const clean = source.replace(/[^a-zA-Z0-9À-ÿ]/g, "");
  return (clean.slice(0, 2) || "U").toUpperCase();
}

interface AiSettingsModalProps {
  open: boolean;
  config: AiConfig;
  cloudSession: CloudSession | null;
  cloudQuota: CloudQuota | null;
  syncing: boolean;
  onSyncNow: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
  onUserUpdated?: (user: CloudUser) => void;
  onQuotaUpdated?: (quota: CloudQuota) => void;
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
  onUserUpdated,
  onQuotaUpdated,
  onSaveConfig,
  onClose,
}) => {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<"account" | "ai">("account");
  const [draft, setDraft] = useState<AiConfig>(config);
  const [models, setModels] = useState<ServerAiModelTier[]>([]);
  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [showPlans, setShowPlans] = useState(false);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrl, setServerUrl] = useState(getCloudServerUrl());
  const [serverMsg, setServerMsg] = useState<string | null>(null);
  const [checkingServer, setCheckingServer] = useState(false);
  const [momoCountries, setMomoCountries] = useState<SebPayCountry[]>([]);
  const [momoDurations, setMomoDurations] = useState<BillingDurationSpec[]>([]);
  const [momoConfigured, setMomoConfigured] = useState(false);
  const [selectedPlanForPay, setSelectedPlanForPay] = useState<BillingPlan | null>(null);

  // Personnalisation profil
  const [displayName, setDisplayName] = useState("");
  const [avatarColor, setAvatarColor] = useState("#3b82f6");
  const [bio, setBio] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Modification PIN
  const [showPinForm, setShowPinForm] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [savingPin, setSavingPin] = useState(false);
  const [pinFeedback, setPinFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft({ ...config });
    setServerUrl(getCloudServerUrl());
    setServerMsg(null);
    setSelectedPlanForPay(null);
    setProfileFeedback(null);
    setPinFeedback(null);
    setShowPinForm(false);
    setCurrentPin("");
    setNewPin("");
    setConfirmPin("");

    if (cloudSession?.user) {
      setDisplayName(cloudSession.user.display_name || "");
      setAvatarColor(cloudSession.user.avatar_color || "#3b82f6");
      setBio(cloudSession.user.bio || "");
    }

    cloudApi
      .getAiModels()
      .then((list) => setModels(list))
      .catch(() => setModels([]));

    cloudApi
      .getPlans()
      .then((list) => setPlans(list))
      .catch(() => setPlans([]));

    cloudApi
      .getPaymentCountries()
      .then((res) => {
        setMomoConfigured(res.configured);
        setMomoCountries(res.countries);
        if (res.durations) setMomoDurations(res.durations);
      })
      .catch(() => {});
  }, [open, config, cloudSession]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !selectedPlanForPay) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, selectedPlanForPay, onClose]);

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

  const handleSaveProfile = async () => {
    if (!cloudSession) return;
    setSavingProfile(true);
    setProfileFeedback(null);
    try {
      const updated = await cloudApi.updateProfile({
        display_name: displayName.trim(),
        avatar_color: avatarColor,
        bio: bio.trim(),
      });
      onUserUpdated?.(updated);
      setProfileFeedback({ ok: true, msg: t("auth.profileSaved") });
    } catch (e) {
      setProfileFeedback({
        ok: false,
        msg: e instanceof Error ? e.message : t("aiSettings.profileErr"),
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePin = async () => {
    setPinFeedback(null);
    if (!/^\d{5}$/.test(currentPin)) {
      setPinFeedback({ ok: false, msg: t("auth.errPinLen") });
      return;
    }
    if (!/^\d{5}$/.test(newPin)) {
      setPinFeedback({ ok: false, msg: t("auth.errPinLen") });
      return;
    }
    if (newPin !== confirmPin) {
      setPinFeedback({ ok: false, msg: t("auth.errPinMatch") });
      return;
    }
    setSavingPin(true);
    try {
      const res = await cloudApi.changePin({ current_pin: currentPin, new_pin: newPin });
      setPinFeedback({ ok: true, msg: res.message || t("aiSettings.pinUpdated") });
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
    } catch (e) {
      setPinFeedback({
        ok: false,
        msg: e instanceof Error ? e.message : "Impossible de modifier le code PIN.",
      });
    } finally {
      setSavingPin(false);
    }
  };

  const handleCheckServer = async () => {
    setCheckingServer(true);
    setServerMsg(null);
    try {
      const clean = setCloudServerUrl(serverUrl);
      setServerUrl(clean);
      const h = await cloudApi.health();
      setServerMsg(h.ok ? t("aiSettings.serverConnected", { url: clean }) : t("aiSettings.serverUnexpected"));
      const list = await cloudApi.getAiModels().catch(() => []);
      setModels(list);
    } catch (e) {
      setServerMsg(e instanceof Error ? e.message : "Serveur injoignable.");
    } finally {
      setCheckingServer(false);
    }
  };

  const handleOpenSebPayForm = (plan: BillingPlan) => {
    if (!cloudSession) {
      onOpenAuth();
      return;
    }
    setSelectedPlanForPay(plan);
  };

  const handleSaveAi = () => {
    onSaveConfig(draft);
    onClose();
  };

  return (
    <>
      <div
        className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        onClick={onClose}
      >
      <div
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* En-tête */}
        <div
          className="flex shrink-0 items-center justify-between border-b px-5 py-4"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
            >
              {tab === "account" ? (
                <User className="h-[18px] w-[18px]" />
              ) : (
                <Sparkles className="h-[18px] w-[18px]" />
              )}
            </span>
            <div>
              <h2 className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                {tab === "account" ? t("auth.accountProfile") : t("nav.aiAssistant")}
              </h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {tab === "account"
                  ? t("aiSettings.accountSub")
                  : t("aiSettings.serverModelsSub")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"
            style={{ color: "var(--text-secondary)" }}
            aria-label={t("ai.close")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Onglets segmentés */}
        <div
          className="shrink-0 border-b px-5 py-2.5"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div
            className="grid grid-cols-2 gap-1 rounded-full p-1"
            style={{ backgroundColor: "var(--bg-secondary)" }}
          >
            <button
              type="button"
              onClick={() => setTab("account")}
              className="flex h-8 items-center justify-center gap-2 rounded-full text-xs font-bold transition-all"
              style={{
                backgroundColor: tab === "account" ? "var(--inverse-bg-pure)" : "transparent",
                color: tab === "account" ? "var(--inverse-fg)" : "var(--text-secondary)",
              }}
            >
              <User className="h-3.5 w-3.5 shrink-0" />
              <span>{t("auth.myAccount")}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("ai")}
              className="flex h-8 items-center justify-center gap-2 rounded-full text-xs font-bold transition-all"
              style={{
                backgroundColor: tab === "ai" ? "var(--inverse-bg-pure)" : "transparent",
                color: tab === "ai" ? "var(--inverse-fg)" : "var(--text-secondary)",
              }}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>{t("nav.aiAssistant")}</span>
            </button>
          </div>
        </div>

        {/* Contenu */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {tab === "account" ? (
            <>
              {cloudSession ? (
                <>
                  {/* Carte Personnalisation du Profil */}
                  <div
                    className="space-y-4 rounded-2xl border p-4"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-lg font-extrabold text-white shadow-md"
                          style={{ backgroundColor: avatarColor || "#3b82f6" }}
                        >
                          {getUserInitials(displayName, cloudSession.user.email)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="truncate text-sm font-bold"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {displayName.trim() || cloudSession.user.email}
                            </span>
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                              style={{
                                backgroundColor:
                                  cloudQuota?.plan_id === "pro"
                                    ? "var(--accent-soft)"
                                    : "var(--blue-soft)",
                                color:
                                  cloudQuota?.plan_id === "pro" ? "var(--accent)" : "var(--blue)",
                              }}
                            >
                              {cloudQuota?.plan_name || cloudSession.user.plan_name || "Gratuit"}
                            </span>
                          </div>
                          <p
                            className="mt-0.5 truncate text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {cloudSession.user.email}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onLogout}
                        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold hover:bg-white/10"
                        style={{
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-secondary)",
                        }}
                      >
                        <LogOut className="h-3.5 w-3.5 shrink-0" />
                        <span>{t("auth.signOut")}</span>
                      </button>
                    </div>

                    {/* Choix couleur avatar */}
                    <div className="space-y-1.5">
                      <span
                        className="block text-[11px] font-bold uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {t("auth.avatarColor")}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {AVATAR_COLORS.map((hex) => {
                          const active = avatarColor.toLowerCase() === hex.toLowerCase();
                          return (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => setAvatarColor(hex)}
                              aria-label={`Choisir la couleur ${hex}`}
                              className="h-7 w-7 rounded-full transition-transform hover:scale-110"
                              style={{
                                backgroundColor: hex,
                                boxShadow: active
                                  ? "0 0 0 2px var(--bg-secondary), 0 0 0 4px var(--text-primary)"
                                  : "none",
                              }}
                            />
                          );
                        })}
                      </div>
                    </div>

                    {/* Nom d'affichage */}
                    <label className="block space-y-1">
                      <span
                        className="text-[11px] font-bold uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {t("auth.displayName")}
                      </span>
                      <input
                        type="text"
                        maxLength={80}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Ex. Jean Dupont"
                        className="h-10 w-full rounded-xl border px-3 text-sm outline-none"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-primary)",
                        }}
                      />
                    </label>

                    {/* Bio / Verset favori */}
                    <label className="block space-y-1">
                      <span
                        className="text-[11px] font-bold uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {t("auth.bio")}
                      </span>
                      <textarea
                        rows={2}
                        maxLength={180}
                        value={bio}
                        onChange={(e) => setBio(e.target.value)}
                        placeholder={t("aiSettings.bioPlaceholder")}
                        className="w-full rounded-xl border p-2.5 text-sm outline-none"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-primary)",
                        }}
                      />
                    </label>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={savingProfile}
                        onClick={handleSaveProfile}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
                        style={{
                          backgroundColor: "var(--inverse-bg)",
                          color: "var(--inverse-fg)",
                        }}
                      >
                        {savingProfile ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <Save className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{t("auth.saveProfile")}</span>
                      </button>
                      {profileFeedback && (
                        <span
                          className="text-xs font-semibold"
                          style={{
                            color: profileFeedback.ok ? "var(--green)" : "var(--accent)",
                          }}
                        >
                          {profileFeedback.msg}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Carte Quota de tokens & Synchro */}
                  <div
                    className="space-y-3 rounded-2xl border p-4"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                      <ShieldCheck className="h-4 w-4 shrink-0" style={{ color: "var(--green)" }} />
                      <span>{t("auth.monthlyQuota")}</span>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold" style={{ color: "var(--text-body)" }}>
                          {t("auth.tokensUsed")}
                        </span>
                        <span className="font-bold" style={{ color: "var(--text-primary)" }}>
                          {formatNumber(usedTokens)} / {formatNumber(limitTokens)}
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
                          {t("aiSettings.dailyReqs", {
                            used: cloudQuota?.daily_requests_used ?? 0,
                            limit: cloudQuota?.daily_requests_limit ?? 40,
                          })}
                        </span>
                        <span>
                          {t("aiSettings.remaining", {
                            count: formatNumber(cloudQuota?.monthly_tokens_remaining ?? limitTokens),
                          })}
                        </span>
                      </div>
                    </div>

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
                          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{t("auth.syncNow")}</span>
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
                        <Crown className="h-3.5 w-3.5 shrink-0" />
                        <span>{t("auth.viewPlans")}</span>
                      </button>
                    </div>
                    {lastSync && (
                      <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                        {t("aiSettings.lastSync", { date: new Date(lastSync).toLocaleString(lang || undefined) })}
                      </p>
                    )}
                  </div>

                  {/* Offres / Paiement */}
                  {showPlans && (
                    <div className="space-y-2.5">
                      <div
                        className="text-xs font-bold uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {t("aiSettings.plansTitle")}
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
                                cloudQuota?.plan_id === plan.id
                                  ? "var(--green)"
                                  : "var(--border-subtle)",
                            }}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="text-sm font-bold"
                                  style={{ color: "var(--text-primary)" }}
                                >
                                  {plan.name}
                                </span>
                                <span
                                  className="text-xs font-bold"
                                  style={{ color: "var(--blue)" }}
                                >
                                  {plan.price_eur_cents === 0
                                    ? "0 €"
                                    : `${(plan.price_eur_cents / 100).toFixed(2)} € / ${formatNumber(plan.price_xaf)} FCFA`}
                                </span>
                              </div>
                              <p
                                className="mt-1 text-xs"
                                style={{ color: "var(--text-secondary)" }}
                              >
                                {plan.description}
                              </p>
                              <p
                                className="mt-2 text-[11px] font-semibold"
                                style={{ color: "var(--text-muted)" }}
                              >
                                {formatNumber(plan.monthly_tokens)} tokens/mois •{" "}
                                {plan.daily_requests} req/jour
                              </p>
                            </div>
                            {plan.id !== "free" && cloudQuota?.plan_id !== plan.id && (
                              <div className="mt-3">
                                <button
                                  type="button"
                                  onClick={() => handleOpenSebPayForm(plan)}
                                  className="h-9 w-full rounded-xl px-3 text-xs font-bold transition-opacity hover:opacity-90"
                                  style={{
                                    backgroundColor: "var(--inverse-bg)",
                                    color: "var(--inverse-fg)",
                                  }}
                                >
                                  {t("billing.subscribeMomo")}
                                </button>
                              </div>
                            )}
                            {cloudQuota?.plan_id === plan.id && (
                              <div className="mt-3 space-y-2">
                                <div
                                  className="inline-flex items-center gap-1 text-[11px] font-bold"
                                  style={{ color: "var(--green)" }}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                  <span>{t("aiSettings.activePlan")}</span>
                                </div>
                                {plan.id !== "free" && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenSebPayForm(plan)}
                                    className="h-9 w-full rounded-xl border px-3 text-xs font-bold transition-colors hover:bg-white/10"
                                    style={{
                                      borderColor: "var(--blue)",
                                      color: "var(--blue)",
                                    }}
                                  >
                                    {t("billing.renewExtend")}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Changer le code PIN (repliable) */}
                  <div
                    className="rounded-2xl border p-4"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setShowPinForm((s) => !s);
                        setPinFeedback(null);
                      }}
                      className="flex w-full items-center justify-between text-xs font-bold"
                      style={{ color: "var(--text-primary)" }}
                    >
                      <span className="flex items-center gap-2">
                        <KeyRound className="h-4 w-4 shrink-0" style={{ color: "var(--blue)" }} />
                        <span>{t("auth.changePin")}</span>
                      </span>
                      {showPinForm ? (
                        <ChevronUp className="h-4 w-4 shrink-0" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0" />
                      )}
                    </button>
                    {showPinForm && (
                      <div className="mt-3 space-y-2.5">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={5}
                            value={currentPin}
                            onChange={(e) =>
                              setCurrentPin(e.target.value.replace(/\D/g, "").slice(0, 5))
                            }
                            placeholder={t("aiSettings.currentPin")}
                            className="h-9 rounded-xl border px-3 text-center text-sm tracking-widest outline-none"
                            style={{
                              backgroundColor: "var(--bg-canvas)",
                              borderColor: "var(--border-subtle)",
                              color: "var(--text-primary)",
                            }}
                          />
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={5}
                            value={newPin}
                            onChange={(e) =>
                              setNewPin(e.target.value.replace(/\D/g, "").slice(0, 5))
                            }
                            placeholder={t("aiSettings.newPin")}
                            className="h-9 rounded-xl border px-3 text-center text-sm tracking-widest outline-none"
                            style={{
                              backgroundColor: "var(--bg-canvas)",
                              borderColor: "var(--border-subtle)",
                              color: "var(--text-primary)",
                            }}
                          />
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={5}
                            value={confirmPin}
                            onChange={(e) =>
                              setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 5))
                            }
                            placeholder={t("aiSettings.confirmPin")}
                            className="h-9 rounded-xl border px-3 text-center text-sm tracking-widest outline-none"
                            style={{
                              backgroundColor: "var(--bg-canvas)",
                              borderColor: "var(--border-subtle)",
                              color: "var(--text-primary)",
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={savingPin}
                            onClick={handleChangePin}
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold hover:bg-white/10 disabled:opacity-60"
                            style={{
                              borderColor: "var(--border-subtle)",
                              color: "var(--text-primary)",
                            }}
                          >
                            {savingPin && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />}
                            <span>{t("auth.updatePin")}</span>
                          </button>
                          {pinFeedback && (
                            <span
                              className="text-xs font-semibold"
                              style={{
                                color: pinFeedback.ok ? "var(--green)" : "var(--accent)",
                              }}
                            >
                              {pinFeedback.msg}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div
                  className="flex flex-col gap-3 rounded-2xl border p-5 sm:flex-row sm:items-center sm:justify-between"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div>
                    <div
                      className="flex items-center gap-2 text-sm font-bold"
                      style={{ color: "var(--text-primary)" }}
                    >
                      <Cloud className="h-4 w-4 shrink-0" style={{ color: "var(--blue)" }} />
                      <span>{t("auth.notSignedIn")}</span>
                    </div>
                    <p
                      className="mt-1 text-xs leading-relaxed"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {t("auth.notSignedInDesc")}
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
                    <LogIn className="h-4 w-4 shrink-0" />
                    <span>{t("auth.signIn")}</span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Niveau de modèle géré côté serveur */}
              <div className="space-y-2">
                <div
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  {t("aiSettings.modelTier")}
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
                            <span
                              className="text-sm font-bold"
                              style={{ color: "var(--text-primary)" }}
                            >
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
                          <p
                            className="mt-0.5 text-xs"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            {tier.description}
                          </p>
                        </div>
                        {selected && (
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0"
                            style={{ color: "var(--blue)" }}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Langue de réponse */}
              <label className="block space-y-1.5">
                <span
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  {t("aiSettings.responseLangLabel")}
                </span>
                <select
                  value={draft.responseLanguage}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, responseLanguage: e.target.value }))
                  }
                  className="h-10 w-full rounded-xl border px-3 text-sm outline-none"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                >
                  {AI_RESPONSE_LANGUAGES.map((rl) => (
                    <option key={rl} value={rl}>
                      {rl}
                    </option>
                  ))}
                </select>
              </label>

              {/* Consignes personnelles */}
              <label className="block space-y-1.5">
                <span
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  {t("aiSettings.studyPrefs")}
                </span>
                <textarea
                  rows={3}
                  value={draft.customInstructions}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, customInstructions: e.target.value }))
                  }
                  placeholder={t("aiSettings.studyPrefsPlaceholder")}
                  className="w-full rounded-xl border p-3 text-sm outline-none"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                />
              </label>

              {/* URL du serveur Sela */}
              <div className="border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
                <button
                  type="button"
                  onClick={() => setShowServerConfig((s) => !s)}
                  className="flex w-full items-center justify-between text-xs font-semibold"
                  style={{ color: "var(--text-muted)" }}
                >
                  <span className="flex items-center gap-1.5">
                    <Server className="h-3.5 w-3.5 shrink-0" />
                    <span>{t("aiSettings.serverAdvanced")}</span>
                  </span>
                  {showServerConfig ? (
                    <ChevronUp className="h-4 w-4 shrink-0" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0" />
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
                        {checkingServer && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />}
                        <span>{t("common.test")}</span>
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
            </>
          )}
        </div>

        {/* Pied de modale */}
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
            {t("ai.close")}
          </button>
          {tab === "ai" && (
            <button
              type="button"
              onClick={handleSaveAi}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold"
              style={{
                backgroundColor: "var(--inverse-bg)",
                color: "var(--inverse-fg)",
              }}
            >
              <Save className="h-3.5 w-3.5 shrink-0" />
              <span>{t("ai.save")}</span>
            </button>
          )}
        </div>
      </div>
      </div>

      {cloudSession && (
        <PaymentModal
          open={Boolean(selectedPlanForPay)}
          plan={selectedPlanForPay}
          user={cloudSession.user}
          countries={momoCountries}
          durations={momoDurations}
          configured={momoConfigured}
          onUserUpdated={onUserUpdated}
          onQuotaUpdated={onQuotaUpdated}
          onClose={() => setSelectedPlanForPay(null)}
        />
      )}
    </>
  );
};
