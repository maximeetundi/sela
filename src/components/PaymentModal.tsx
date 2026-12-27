import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Lock, ShieldCheck, User, X } from "lucide-react";
import {
  BillingDurationSpec,
  BillingPlan,
  cloudApi,
  CloudQuota,
  CloudUser,
  SebPayCountry,
  SebPayOperator,
} from "../lib/cloud";
import { useI18n } from "../lib/i18n";

const OP_LOGO_MAP: Record<string, string> = {
  mtn: "mtn",
  orange: "orange",
  moov: "moov",
  airtel: "airtel",
  wave: "wave",
  mpesa: "mpesa",
  vodacom: "mpesa",
  tmoney: "tmoney",
  togocom: "tmoney",
  free: "free",
};

const MAX_POLL_TICKS = 46;
const POLL_INTERVAL_MS = 4000;
const RING_CIRCUMFERENCE = 339.3;

function getLogoSrc(name: string): string {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return `${normalizedBase}img/pay/${name}.svg`;
}

function getOperatorLogoName(code: string): string | null {
  return OP_LOGO_MAP[code.trim().toLowerCase()] ?? null;
}

function maskPhone(raw: string): string {
  const d = raw.replace(/\D/g, "");
  return d.length > 6 ? `${d.slice(0, 3)} ••• ${d.slice(-3)}` : raw.trim();
}

function formatNumber(n: number, lang?: string): string {
  try {
    return new Intl.NumberFormat(lang || "fr-FR").format(Math.max(0, Math.round(n)));
  } catch {
    return String(Math.max(0, Math.round(n)));
  }
}

function formatCurrencyLabel(cur: string): string {
  const upper = cur.toUpperCase();
  return upper === "XAF" || upper === "XOF" ? "FCFA" : upper;
}

interface OperatorMismatch {
  shouldBe: string;
  name: string;
}

// Même détection préfixe opérateur Cameroun que dans /opt/wdm/public/account.js & billing.rs
function checkOperatorMismatch(
  countryCode: string,
  opCode: string,
  phone: string,
): OperatorMismatch | null {
  if (countryCode.toUpperCase() !== "CM") return null;
  const clean = phone.replace(/\D/g, "").replace(/^237/, "");
  if (clean.length < 2) return null;

  const isOrange =
    clean.startsWith("69") ||
    clean.startsWith("655") ||
    clean.startsWith("656") ||
    clean.startsWith("657") ||
    clean.startsWith("658") ||
    clean.startsWith("659") ||
    clean.startsWith("685") ||
    clean.startsWith("686") ||
    clean.startsWith("687") ||
    clean.startsWith("688") ||
    clean.startsWith("689");
  const isMtn =
    clean.startsWith("67") ||
    clean.startsWith("680") ||
    clean.startsWith("681") ||
    clean.startsWith("682") ||
    clean.startsWith("683") ||
    clean.startsWith("684") ||
    clean.startsWith("650") ||
    clean.startsWith("651") ||
    clean.startsWith("652") ||
    clean.startsWith("653") ||
    clean.startsWith("654");

  const normOp = opCode.trim().toLowerCase();
  if (normOp === "mtn" && isOrange) {
    return { shouldBe: "orange", name: "Orange Money" };
  }
  if (normOp === "orange" && isMtn) {
    return { shouldBe: "mtn", name: "MTN MoMo" };
  }
  return null;
}

const OperatorLogo: React.FC<{ code: string; name: string; size?: "sm" | "md" | "lg" }> = ({
  code,
  name,
  size = "md",
}) => {
  const logoName = getOperatorLogoName(code);
  const dims =
    size === "sm"
      ? "h-[24px] w-[38px] rounded-[5px]"
      : size === "lg"
        ? "h-[48px] w-[76px] rounded-[11px] shadow-md"
        : "h-[30px] w-[48px] rounded-[7px]";

  if (logoName) {
    return (
      <img
        src={getLogoSrc(logoName)}
        alt={name}
        className={`${dims} shrink-0 bg-white object-contain ring-1 ring-black/10`}
      />
    );
  }
  return (
    <span
      className={`${dims} inline-grid shrink-0 place-items-center font-extrabold`}
      style={{
        backgroundColor: "var(--blue-soft)",
        color: "var(--blue)",
        fontSize: size === "lg" ? 24 : 13,
      }}
    >
      {(name || code || "M").charAt(0).toUpperCase()}
    </span>
  );
};

const DEFAULT_DURATIONS: BillingDurationSpec[] = [
  { months: 1, days: 30, discount_percent: 0 },
  { months: 3, days: 90, discount_percent: 10 },
  { months: 6, days: 180, discount_percent: 15 },
  { months: 12, days: 365, discount_percent: 20 },
  { months: 24, days: 730, discount_percent: 30 },
];

function computeDurationAmountXaf(monthlyPriceXaf: number, spec: BillingDurationSpec): number {
  const raw = Math.floor((Math.max(0, monthlyPriceXaf) * spec.months * (100 - spec.discount_percent)) / 100);
  if (raw <= 0) return 0;
  return Math.ceil(raw / 5) * 5;
}

function getDurationLabel(
  t: (
    key:
      | "billing.dur1m"
      | "billing.dur3m"
      | "billing.dur6m"
      | "billing.dur1y"
      | "billing.dur2y",
  ) => string,
  months: number,
): string {
  if (months === 3) return t("billing.dur3m");
  if (months === 6) return t("billing.dur6m");
  if (months === 12) return t("billing.dur1y");
  if (months === 24) return t("billing.dur2y");
  return t("billing.dur1m");
}

interface PaymentModalProps {
  open: boolean;
  plan: BillingPlan | null;
  user: CloudUser;
  countries: SebPayCountry[];
  durations?: BillingDurationSpec[];
  configured: boolean;
  onUserUpdated?: (user: CloudUser) => void;
  onQuotaUpdated?: (quota: CloudQuota) => void;
  onClose: () => void;
}

type CheckoutStep = "form" | "waiting" | "success" | "failed";

export const PaymentModal: React.FC<PaymentModalProps> = ({
  open,
  plan,
  user,
  countries,
  durations,
  configured,
  onUserUpdated,
  onQuotaUpdated,
  onClose,
}) => {
  const { t, lang } = useI18n();
  const [step, setStep] = useState<CheckoutStep>("form");
  const [selectedMonths, setSelectedMonths] = useState<number>(1);
  const [countryCode, setCountryCode] = useState("CM");
  const [operatorCode, setOperatorCode] = useState("mtn");
  const [phone, setPhone] = useState("");
  const [displayName, setDisplayName] = useState(user.display_name || "");
  const [editingName, setEditingName] = useState(!user.display_name || user.display_name.trim().length < 2);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failReason, setFailReason] = useState<string | null>(null);

  const [subscriptionId, setSubscriptionId] = useState<string | null>(null);
  const [pollTick, setPollTick] = useState(0);
  const [checkingManual, setCheckingManual] = useState(false);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [lastAttempt, setLastAttempt] = useState<{
    country: SebPayCountry;
    operator: SebPayOperator;
    phone: string;
    amountStr: string;
    durationLabel: string;
  } | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const aliveRef = useRef(true);

  const clearPolling = () => {
    if (pollTimerRef.current != null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      clearPolling();
    };
  }, []);

  useEffect(() => {
    if (!open || !plan) return;
    clearPolling();
    setStep("form");
    setSelectedMonths(1);
    setErrorMsg(null);
    setFailReason(null);
    setSubscriptionId(null);
    setPollTick(0);
    setCheckingManual(false);
    setStatusLabel(null);
    setSubmitting(false);
    setDisplayName(user.display_name || "");
    setEditingName(!user.display_name || user.display_name.trim().length < 2);

    if (countries.length > 0) {
      const preferred = countries.find((c) => c.code === "CM") ?? countries[0];
      setCountryCode(preferred.code);
      if (preferred.operators.length > 0) {
        setOperatorCode(preferred.operators[0].code);
      }
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      clearPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, plan?.id, countries.length]);

  const currentCountry = useMemo<SebPayCountry | null>(() => {
    if (countries.length === 0) return null;
    return countries.find((c) => c.code === countryCode) ?? countries[0];
  }, [countries, countryCode]);

  const currentOperator = useMemo<SebPayOperator | null>(() => {
    if (!currentCountry || currentCountry.operators.length === 0) return null;
    return (
      currentCountry.operators.find((o) => o.code.toLowerCase() === operatorCode.toLowerCase()) ??
      currentCountry.operators[0]
    );
  }, [currentCountry, operatorCode]);

  const availableDurations = useMemo<BillingDurationSpec[]>(() => {
    return durations && durations.length > 0 ? durations : DEFAULT_DURATIONS;
  }, [durations]);

  const currentDuration = useMemo<BillingDurationSpec>(() => {
    return (
      availableDurations.find((d) => d.months === selectedMonths) ?? availableDurations[0]
    );
  }, [availableDurations, selectedMonths]);

  const durationLabel = getDurationLabel(t, currentDuration.months);
  const baseTotalMinor = plan ? Math.max(0, plan.price_xaf) * currentDuration.months : 0;
  const amountMinor = plan ? computeDurationAmountXaf(plan.price_xaf, currentDuration) : 0;
  const currencyCode = currentCountry?.currency ?? "XAF";
  const curLabel = formatCurrencyLabel(currencyCode);
  const amountStr = `${formatNumber(amountMinor, lang)} ${curLabel}`;
  const baseTotalStr = `${formatNumber(baseTotalMinor, lang)} ${curLabel}`;

  const mismatch = useMemo(() => {
    if (!currentCountry || !currentOperator) return null;
    return checkOperatorMismatch(currentCountry.code, currentOperator.code, phone);
  }, [currentCountry, currentOperator, phone]);

  if (!open || !plan) return null;

  const checkStatusOnce = async (subId: string, tick: number, force: boolean) => {
    if (!aliveRef.current) return;
    if (force) {
      setCheckingManual(true);
      setStatusLabel(t("billing.pollNow"));
    } else {
      setStatusLabel(t("billing.listening", { s: tick * 4 }));
    }

    try {
      const res = await cloudApi.getSubscriptionStatus(subId, force);
      if (!aliveRef.current) return;

      if (res.user) onUserUpdated?.(res.user);
      if (res.quota) onQuotaUpdated?.(res.quota);

      if (res.status === "paid") {
        clearPolling();
        setCheckingManual(false);
        setStep("success");
        return;
      }

      if (res.status === "failed" || tick >= MAX_POLL_TICKS) {
        clearPolling();
        setCheckingManual(false);
        setFailReason(
          res.status === "failed" ? t("billing.paymentFailed") : t("billing.failExpired"),
        );
        setStep("failed");
        return;
      }

      setCheckingManual(false);
      setPollTick(tick + 1);
      pollTimerRef.current = window.setTimeout(() => {
        void checkStatusOnce(subId, tick + 1, false);
      }, POLL_INTERVAL_MS);
    } catch {
      if (!aliveRef.current) return;
      setCheckingManual(false);
      if (tick >= MAX_POLL_TICKS) {
        clearPolling();
        setFailReason(t("billing.failExpired"));
        setStep("failed");
        return;
      }
      setPollTick(tick + 1);
      pollTimerRef.current = window.setTimeout(() => {
        void checkStatusOnce(subId, tick + 1, false);
      }, POLL_INTERVAL_MS);
    }
  };

  const handleSubmit = async (overrideOpCode?: string) => {
    if (submitting || !configured || !currentCountry) return;
    setErrorMsg(null);

    const trimmedName = displayName.trim();
    if (trimmedName.length < 2) {
      setEditingName(true);
      setErrorMsg(t("billing.nameRequiredHint"));
      return;
    }

    const activeOp =
      (overrideOpCode &&
        currentCountry.operators.find(
          (o) => o.code.toLowerCase() === overrideOpCode.toLowerCase(),
        )) ||
      currentOperator;
    if (!activeOp) return;

    const cleanDigits = phone.replace(/\D/g, "");
    if (cleanDigits.length < 6) {
      setErrorMsg(t("billing.errPhone"));
      return;
    }

    const mis = checkOperatorMismatch(currentCountry.code, activeOp.code, phone);
    if (mis) {
      setOperatorCode(mis.shouldBe);
      setErrorMsg(t("billing.opWarn", { name: mis.name }));
      return;
    }

    setSubmitting(true);
    try {
      // S'assure que le nom complet est bien enregistré sur le serveur avant la facturation
      if (trimmedName !== (user.display_name || "").trim()) {
        const updatedUser = await cloudApi.updateProfile({
          display_name: trimmedName,
          avatar_color: user.avatar_color || "#3b82f6",
          bio: user.bio || "",
        });
        onUserUpdated?.(updatedUser);
        setEditingName(false);
      }

      const res = await cloudApi.startCheckout({
        plan_id: plan.id,
        provider: "sebpay",
        country: currentCountry.code,
        operator: activeOp.code,
        phone: phone.trim(),
        currency: currentCountry.currency,
        duration_months: currentDuration.months,
      });

      const attempt = {
        country: currentCountry,
        operator: activeOp,
        phone: phone.trim(),
        amountStr,
        durationLabel,
      };
      setLastAttempt(attempt);
      setSubscriptionId(res.subscription_id);
      setPollTick(0);
      setFailReason(null);
      setStep("waiting");
      clearPolling();
      setStatusLabel(t("billing.listening", { s: 0 }));
      pollTimerRef.current = window.setTimeout(() => {
        void checkStatusOnce(res.subscription_id, 1, false);
      }, POLL_INTERVAL_MS);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t("billing.paymentFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBackToForm = () => {
    clearPolling();
    setStep("form");
    setSelectedMonths(1);
    setErrorMsg(null);
    setCheckingManual(false);
  };

  const ringOffset = Math.max(
    0,
    RING_CIRCUMFERENCE * (1 - Math.min(1, pollTick / MAX_POLL_TICKS)),
  );
  const showCmOrangeTip =
    lastAttempt?.country.code.toUpperCase() === "CM" &&
    lastAttempt.operator.code.toLowerCase() === "orange";
  const showCmMtnTip =
    lastAttempt?.country.code.toUpperCase() === "CM" &&
    lastAttempt.operator.code.toLowerCase() === "mtn";

  return (
    <div
      className="fixed inset-0 z-[75] flex items-end justify-center bg-black/75 p-0 backdrop-blur-md sm:items-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sela-co-title"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="sela-checkout-pop flex max-h-[94vh] w-full max-w-[960px] flex-col overflow-hidden rounded-t-3xl border shadow-2xl sm:max-h-[90vh] sm:rounded-[28px]"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "color-mix(in srgb, var(--blue) 38%, var(--border-subtle))",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* En-tête (WDM .co-head) */}
        <div
          className="flex shrink-0 items-center justify-between border-b px-5 py-4 sm:px-7 sm:py-5"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <h2
            id="sela-co-title"
            className="text-lg font-extrabold tracking-tight sm:text-xl"
            style={{ color: "var(--text-primary)" }}
          >
            {t("billing.checkoutTitle")}
          </h2>
          <button
            type="button"
            onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
            aria-label={t("ai.close")}
            className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-white/10"
            style={{
              backgroundColor: "var(--bg-secondary)",
              color: "var(--text-secondary)",
            }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Corps 2 colonnes (WDM .co-body) */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[310px_1fr]">
          {/* Colonne gauche : Résumé de commande (WDM .co-sum) */}
          <aside
            className="flex flex-col gap-4 border-b px-5 py-3.5 md:border-b-0 md:border-r md:px-6 md:py-7"
            style={{
              background:
                "linear-gradient(165deg, color-mix(in srgb, var(--blue) 10%, var(--bg-secondary)), var(--bg-secondary) 62%)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <div className="hidden items-center justify-between gap-2 md:flex">
              <span className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
                {t("billing.sumItemDur", { plan: plan.name, duration: durationLabel })}
              </span>
              <div className="text-right">
                {currentDuration.discount_percent > 0 && (
                  <div
                    className="text-xs line-through opacity-70"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {baseTotalStr}
                  </div>
                )}
                <b className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                  {amountStr}
                </b>
              </div>
            </div>

            <ul className="hidden list-none space-y-2.5 p-0 text-[13.5px] md:block">
              <li className="flex items-start gap-2" style={{ color: "var(--text-body)" }}>
                <Check className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--green)" }} />
                <span>
                  {t("billing.featTokens", { tokens: formatNumber(plan.monthly_tokens, lang) })}
                </span>
              </li>
              <li className="flex items-start gap-2" style={{ color: "var(--text-body)" }}>
                <Check className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--green)" }} />
                <span>{t("billing.featDeep")}</span>
              </li>
              <li className="flex items-start gap-2" style={{ color: "var(--text-body)" }}>
                <Check className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--green)" }} />
                <span>{t("billing.featNoAuto")}</span>
              </li>
            </ul>

            <div
              className="flex items-baseline justify-between gap-2 md:border-t md:border-dashed md:pt-4"
              style={{ borderColor: "var(--border-strong)" }}
            >
              <span
                className="text-base font-extrabold md:text-lg"
                style={{ color: "var(--text-primary)" }}
              >
                {t("billing.total")}
              </span>
              <b
                className="text-2xl font-extrabold tracking-tight md:text-[28px]"
                style={{ color: "var(--blue)" }}
              >
                {amountStr}
              </b>
            </div>

            <div
              className="mt-auto hidden items-start gap-2.5 border-t pt-4 text-xs leading-relaxed md:flex"
              style={{
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <ShieldCheck className="h-5 w-5 shrink-0" style={{ color: "var(--green)" }} />
              <span>{t("billing.secureNote")}</span>
            </div>
          </aside>

          {/* Colonne droite : Flux WDM (form | waiting | success | failed) */}
          <div
            className="flex min-w-0 flex-col gap-4 p-5 sm:p-7"
            style={{
              backgroundColor: "var(--bg-elevated)",
              justifyContent: step === "form" ? "flex-start" : "center",
            }}
          >
            {step === "form" && (
              <>
                {/* 1. Facturé à (WDM .billto) */}
                {!editingName ? (
                  <div
                    className="flex items-center gap-3 rounded-2xl border px-3.5 py-2.5"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                      style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
                    >
                      <User className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1 leading-tight">
                      <span
                        className="block text-[10px] font-bold uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {t("billing.billedTo")}
                      </span>
                      <div
                        className="truncate text-sm font-bold"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {displayName.trim()}
                      </div>
                      <div
                        className="truncate text-xs"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {user.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingName(true)}
                      className="shrink-0 rounded-full border px-3 py-1 text-xs font-semibold hover:bg-white/10"
                      style={{
                        borderColor: "var(--border-subtle)",
                        color: "var(--blue)",
                      }}
                    >
                      {t("billing.edit")}
                    </button>
                  </div>
                ) : (
                  <div
                    className="space-y-2 rounded-2xl border p-3.5"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[11px] font-extrabold uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {t("billing.billedTo")}
                      </span>
                      {user.display_name && user.display_name.trim().length >= 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            setDisplayName(user.display_name);
                            setEditingName(false);
                          }}
                          className="text-xs font-semibold hover:underline"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {t("ai.close")}
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      maxLength={80}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={t("auth.displayName")}
                      className="h-11 w-full rounded-xl border px-3.5 text-sm font-semibold outline-none"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                      }}
                    />
                    <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                      {t("billing.nameRequiredHint")}
                    </p>
                  </div>
                )}

                {/* 2. Carte méthode sélectionnée (WDM .chosen) */}
                <div
                  className="grid grid-cols-[auto_1fr] items-center gap-3 rounded-2xl border-[1.5px] px-4 py-3 sm:grid-cols-[auto_1fr_auto]"
                  style={{
                    borderColor: "var(--blue)",
                    backgroundColor: "color-mix(in srgb, var(--blue) 8%, var(--bg-elevated))",
                  }}
                >
                  <span
                    className="flex h-5 w-5 items-center justify-center rounded-full border-2"
                    style={{ borderColor: "var(--blue)" }}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: "var(--blue)" }}
                    />
                  </span>
                  <div className="min-w-0">
                    <div
                      className="text-sm font-bold"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {t("billing.methodTitle")}
                    </div>
                    <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                      {t("billing.methodDesc")}
                    </div>
                  </div>
                  <div className="col-span-2 flex items-center gap-1.5 sm:col-span-1 sm:justify-end">
                    <img
                      src={getLogoSrc("orange")}
                      alt="Orange Money"
                      className="h-[24px] w-[38px] rounded-[5px] bg-white object-contain ring-1 ring-black/10"
                    />
                    <img
                      src={getLogoSrc("mtn")}
                      alt="MTN MoMo"
                      className="h-[24px] w-[38px] rounded-[5px] bg-white object-contain ring-1 ring-black/10"
                    />
                    <img
                      src={getLogoSrc("moov")}
                      alt="Moov Money"
                      className="h-[24px] w-[38px] rounded-[5px] bg-white object-contain ring-1 ring-black/10"
                    />
                  </div>
                </div>

                {/* 2b. Sélecteur de durée (1 mois, 3 mois, 6 mois, 1 an, 2 ans) */}
                <div className="space-y-1.5">
                  <span
                    className="block text-xs font-bold uppercase tracking-wider"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {t("billing.durationLabel")}
                  </span>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
                    {availableDurations.map((dur) => {
                      const active = currentDuration.months === dur.months;
                      const durPrice = computeDurationAmountXaf(plan.price_xaf, dur);
                      const monthlyEq = Math.round(durPrice / dur.months);
                      return (
                        <button
                          key={dur.months}
                          type="button"
                          onClick={() => {
                            setSelectedMonths(dur.months);
                            setErrorMsg(null);
                          }}
                          className="relative flex flex-col items-start justify-between rounded-xl border-[1.5px] px-2.5 py-2 text-left transition-all"
                          style={{
                            borderColor: active ? "var(--blue)" : "var(--border-subtle)",
                            backgroundColor: active
                              ? "color-mix(in srgb, var(--blue) 12%, var(--bg-canvas))"
                              : "var(--bg-canvas)",
                            boxShadow: active ? "0 0 0 1px var(--blue)" : "none",
                          }}
                        >
                          <div className="flex w-full items-center justify-between gap-1">
                            <span
                              className="text-xs font-extrabold leading-tight"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {getDurationLabel(t, dur.months)}
                            </span>
                            {dur.discount_percent > 0 && (
                              <span
                                className="rounded-full px-1.5 py-0.5 text-[9.5px] font-extrabold leading-none"
                                style={{
                                  backgroundColor: "var(--green-soft)",
                                  color: "var(--green)",
                                }}
                              >
                                {t("billing.savePct", { pct: dur.discount_percent })}
                              </span>
                            )}
                          </div>
                          <div
                            className="mt-1 text-[11px] font-bold leading-tight"
                            style={{ color: active ? "var(--blue)" : "var(--text-body)" }}
                          >
                            {formatNumber(durPrice, lang)} {curLabel}
                          </div>
                          <div
                            className="text-[10px] leading-tight"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {t("billing.perMonth", { amount: `${formatNumber(monthlyEq, lang)}` })}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {!configured && (
                  <div
                    className="rounded-xl border px-3.5 py-2.5 text-xs font-semibold"
                    style={{
                      backgroundColor: "var(--accent-soft)",
                      borderColor: "color-mix(in srgb, var(--accent) 40%, transparent)",
                      color: "var(--accent)",
                    }}
                  >
                    {t("billing.notConfigured")}
                  </div>
                )}

                {/* 3. Sélecteur de pays */}
                {countries.length > 0 && currentCountry && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="sela-momo-country"
                      className="block text-xs font-bold uppercase tracking-wider"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {t("billing.country")}
                    </label>
                    <select
                      id="sela-momo-country"
                      value={currentCountry.code}
                      onChange={(e) => {
                        const code = e.target.value;
                        setCountryCode(code);
                        const found = countries.find((c) => c.code === code);
                        if (found?.operators[0]) setOperatorCode(found.operators[0].code);
                        setErrorMsg(null);
                      }}
                      className="h-12 w-full rounded-xl border px-3.5 text-[15px] font-semibold outline-none"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                      }}
                    >
                      {countries.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} (+{c.prefix})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* 4. Tuiles visuelles opérateurs (WDM .ops / .op) */}
                {currentCountry && (
                  <div className="space-y-1.5">
                    <span
                      className="block text-xs font-bold uppercase tracking-wider"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {t("billing.operator")}
                    </span>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {currentCountry.operators.map((op) => {
                        const active = currentOperator?.code === op.code;
                        return (
                          <button
                            key={op.code}
                            type="button"
                            onClick={() => {
                              setOperatorCode(op.code);
                              setErrorMsg(null);
                            }}
                            className="flex items-center gap-3 rounded-[14px] border-[1.5px] px-3 py-2.5 text-left transition-all"
                            style={{
                              borderColor: active ? "var(--blue)" : "var(--border-subtle)",
                              backgroundColor: active
                                ? "color-mix(in srgb, var(--blue) 10%, var(--bg-canvas))"
                                : "var(--bg-canvas)",
                              boxShadow: active ? "0 0 0 1px var(--blue)" : "none",
                            }}
                          >
                            <OperatorLogo code={op.code} name={op.name} />
                            <span
                              className="min-w-0 flex-1 text-sm font-semibold leading-tight"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {op.name}
                            </span>
                            <span
                              className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 transition-colors"
                              style={{
                                borderColor: active ? "var(--blue)" : "var(--border-strong)",
                                backgroundColor: active ? "var(--blue)" : "transparent",
                              }}
                            >
                              {active && <Check className="h-3 w-3 text-white" strokeWidth={3.5} />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 5. Numéro téléphone + préfixe + alerte préfixe Cameroun (WDM .phone) */}
                {currentCountry && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="sela-momo-phone"
                      className="block text-xs font-bold uppercase tracking-wider"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {t("billing.phone")}
                    </label>
                    <div className="flex items-stretch" dir="ltr">
                      <span
                        className="flex shrink-0 items-center rounded-l-[13px] border-[1.5px] border-r-0 px-4 text-base font-bold"
                        style={{
                          backgroundColor: "var(--bg-secondary)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--blue)",
                        }}
                      >
                        +{currentCountry.prefix}
                      </span>
                      <input
                        id="sela-momo-phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel-national"
                        maxLength={20}
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          setErrorMsg(null);
                        }}
                        placeholder="6XX XX XX XX"
                        className="h-[50px] min-w-0 flex-1 rounded-r-[13px] border-[1.5px] px-3.5 text-[17px] font-semibold tracking-wide outline-none"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-primary)",
                        }}
                      />
                    </div>
                    {mismatch && (
                      <div
                        className="mt-1.5 rounded-xl border px-3 py-2 text-xs font-medium"
                        style={{
                          backgroundColor: "rgba(245, 181, 68, 0.14)",
                          borderColor: "rgba(245, 181, 68, 0.4)",
                          color: "#f5b544",
                        }}
                      >
                        ⚠️ {t("billing.opWarn", { name: mismatch.name })}{" "}
                        <button
                          type="button"
                          onClick={() => setOperatorCode(mismatch.shouldBe)}
                          className="font-bold underline"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {t("billing.opSwitch", { name: mismatch.name })}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 6. Encart montant (WDM .amount-callout) */}
                <div
                  className="flex items-center justify-between gap-3 rounded-[14px] border-[1.5px] px-4 py-3.5"
                  style={{
                    backgroundColor: "color-mix(in srgb, var(--green) 8%, var(--bg-canvas))",
                    borderColor: "color-mix(in srgb, var(--green) 32%, var(--border-subtle))",
                  }}
                >
                  <div className="min-w-0">
                    <div
                      className="text-sm font-semibold"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {t("billing.amountDueDur", { duration: durationLabel })}
                    </div>
                    <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                      {t("billing.noAutoRenew")}
                    </div>
                  </div>
                  <div
                    className="shrink-0 whitespace-nowrap text-xl font-extrabold"
                    style={{ color: "var(--green)" }}
                  >
                    {amountStr}
                  </div>
                </div>

                {errorMsg && (
                  <p className="text-xs font-semibold" style={{ color: "var(--accent)" }}>
                    {errorMsg}
                  </p>
                )}

                {/* 7. Bouton principal (WDM #momoGo) */}
                <button
                  type="button"
                  disabled={submitting || !configured || !currentCountry}
                  onClick={() => void handleSubmit()}
                  className="flex h-12 w-full items-center justify-center gap-2.5 rounded-2xl px-4 text-sm font-extrabold text-white shadow-lg transition-opacity hover:opacity-95 disabled:opacity-50 sm:text-[15px]"
                  style={{ backgroundColor: "var(--blue)" }}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin shrink-0" />
                      <span>
                        {t("billing.connecting", { op: currentOperator?.name || "Mobile Money" })}
                      </span>
                    </>
                  ) : (
                    <>
                      <Lock className="h-[18px] w-[18px] shrink-0" />
                      <span>{t("billing.payAmount", { amount: formatNumber(amountMinor, lang), currency: formatCurrencyLabel(currencyCode) })}</span>
                    </>
                  )}
                </button>
              </>
            )}

            {/* Écran d'attente animé (WDM .pw) */}
            {step === "waiting" && lastAttempt && (
              <div className="sela-checkout-pop flex flex-col items-center gap-5 py-2 text-center">
                <div className="sela-pw-ring-pulse relative grid h-[124px] w-[124px] place-items-center sm:h-[132px] sm:w-[132px]">
                  <svg
                    viewBox="0 0 120 120"
                    className="absolute inset-0 h-full w-full -rotate-90"
                    aria-hidden="true"
                  >
                    <circle
                      cx="60"
                      cy="60"
                      r="54"
                      fill="none"
                      stroke="var(--border-subtle)"
                      strokeWidth="5"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r="54"
                      fill="none"
                      stroke="var(--blue)"
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={ringOffset.toFixed(1)}
                      style={{ transition: "stroke-dashoffset 4s linear" }}
                    />
                  </svg>
                  <OperatorLogo
                    code={lastAttempt.operator.code}
                    name={lastAttempt.operator.name}
                    size="lg"
                  />
                </div>

                <div className="space-y-2">
                  <h3
                    className="text-xl font-extrabold tracking-tight"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {t("billing.flowTitle")}
                  </h3>
                  <p
                    className="mx-auto max-w-[420px] text-sm leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {t("billing.flowSent", {
                      amount: lastAttempt.amountStr,
                      phone: `+${lastAttempt.country.prefix} ${maskPhone(lastAttempt.phone)}`,
                      op: lastAttempt.operator.name,
                    })}
                  </p>
                </div>

                <ol className="m-0 grid w-full max-w-[420px] list-none gap-1.5 p-0 text-left">
                  <li
                    className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium"
                    style={{ color: "var(--text-primary)" }}
                  >
                    <span
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-extrabold text-white"
                      style={{ backgroundColor: "var(--green)" }}
                    >
                      ✓
                    </span>
                    <span>{t("billing.step1")}</span>
                  </li>
                  <li
                    className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold"
                    style={{
                      backgroundColor: "var(--blue-soft)",
                      color: "var(--text-primary)",
                    }}
                  >
                    <span
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-white"
                      style={{ backgroundColor: "var(--blue)" }}
                    >
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    </span>
                    <span>{t("billing.step2")}</span>
                  </li>
                  <li
                    className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <span
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-extrabold"
                      style={{
                        backgroundColor: "var(--bg-secondary)",
                        borderColor: "var(--border-strong)",
                      }}
                    >
                      3
                    </span>
                    <span>{t("billing.step3")}</span>
                  </li>
                </ol>

                {(showCmOrangeTip || showCmMtnTip) && (
                  <div
                    className="w-full max-w-[420px] rounded-xl border px-4 py-3 text-left text-xs leading-relaxed"
                    style={{
                      backgroundColor: "rgba(91, 151, 223, 0.09)",
                      borderColor: "rgba(91, 151, 223, 0.28)",
                      color: "var(--text-body)",
                    }}
                  >
                    💡 {showCmOrangeTip ? t("billing.tipOrange") : t("billing.tipMtn")}
                  </div>
                )}

                <div className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                  {statusLabel || t("billing.listening", { s: pollTick * 4 })}
                </div>

                <div className="grid w-full max-w-[420px] gap-2">
                  <button
                    type="button"
                    disabled={checkingManual || !subscriptionId}
                    onClick={() => {
                      if (subscriptionId) void checkStatusOnce(subscriptionId, pollTick, true);
                    }}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                    style={{ backgroundColor: "var(--blue)" }}
                  >
                    {checkingManual && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>
                      {checkingManual ? t("billing.checking") : t("billing.validatedBtn")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleBackToForm}
                    className="h-10 w-full rounded-xl text-xs font-semibold hover:bg-white/10"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {t("billing.cancelBack")}
                  </button>
                </div>
              </div>
            )}

            {/* Écran de succès animé (WDM .pw-ok) */}
            {step === "success" && (
              <div className="sela-checkout-pop flex flex-col items-center gap-5 py-4 text-center">
                <svg
                  viewBox="0 0 80 80"
                  className="h-24 w-24"
                  fill="none"
                  stroke="var(--green)"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="40" cy="40" r="36" className="sela-pw-mark-circle" />
                  <path d="m24 41 11 11 22-24" className="sela-pw-mark-path" />
                </svg>
                <div className="space-y-2">
                  <h3
                    className="text-2xl font-extrabold tracking-tight"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {t("billing.okTitle")}
                  </h3>
                  <p
                    className="mx-auto max-w-[400px] text-sm leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {t("billing.okDescDur", {
                      plan: plan.name,
                      duration: lastAttempt?.durationLabel || durationLabel,
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
                  className="h-12 min-w-[240px] rounded-2xl px-6 text-sm font-extrabold text-white shadow-lg transition-opacity hover:opacity-95"
                  style={{ backgroundColor: "var(--green)" }}
                >
                  {t("billing.okGo")}
                </button>
              </div>
            )}

            {/* Écran d'échec animé (WDM .pw-ko) */}
            {step === "failed" && lastAttempt && (
              <div className="sela-checkout-pop flex flex-col items-center gap-5 py-3 text-center">
                <svg
                  viewBox="0 0 80 80"
                  className="h-24 w-24"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="40" cy="40" r="36" className="sela-pw-mark-circle" />
                  <path d="m29 29 22 22M51 29 29 51" className="sela-pw-mark-path" />
                </svg>
                <div className="space-y-1.5">
                  <h3
                    className="text-xl font-extrabold tracking-tight"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {t("billing.failTitle")}
                  </h3>
                  <p
                    className="mx-auto max-w-[400px] text-sm leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {failReason || t("billing.failExpired")}
                  </p>
                </div>

                <div
                  className="grid w-full max-w-[440px] grid-cols-1 gap-3 rounded-2xl border px-5 py-3.5 text-left sm:grid-cols-3"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div>
                    <small
                      className="block text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {t("billing.failAmount")}
                    </small>
                    <b className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                      {lastAttempt.amountStr}
                    </b>
                  </div>
                  <div>
                    <small
                      className="block text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {t("billing.failOperator")}
                    </small>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <OperatorLogo
                        code={lastAttempt.operator.code}
                        name={lastAttempt.operator.name}
                        size="sm"
                      />
                      <b className="text-xs font-bold" style={{ color: "var(--text-primary)" }}>
                        {lastAttempt.operator.name}
                      </b>
                    </div>
                  </div>
                  <div>
                    <small
                      className="block text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {t("billing.failPhone")}
                    </small>
                    <b
                      className="text-sm font-bold"
                      dir="ltr"
                      style={{ color: "var(--text-primary)" }}
                    >
                      +{lastAttempt.country.prefix} {lastAttempt.phone}
                    </b>
                  </div>
                </div>

                <div className="grid w-full max-w-[420px] gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSubmit(lastAttempt.operator.code)}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    style={{ backgroundColor: "var(--blue)" }}
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{t("billing.failRetry", { op: lastAttempt.operator.name })}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleBackToForm}
                    className="h-10 w-full rounded-xl text-xs font-semibold hover:bg-white/10"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {t("billing.failEdit")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
