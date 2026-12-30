import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from "./Icons";
import { cloudApi, CloudApiError, CloudQuota, CloudSession } from "../lib/cloud";
import { useI18n } from "../lib/i18n";

interface AuthModalProps {
  open: boolean;
  onAuthenticated: (session: CloudSession, quota: CloudQuota) => void;
  onClose: () => void;
}

type Step =
  | "email"
  | "register_otp"
  | "register_name"
  | "register_pin"
  | "login"
  | "reset";

export const AuthModal: React.FC<AuthModalProps> = ({ open, onAuthenticated, onClose }) => {
  const { t } = useI18n();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [otp, setOtp] = useState("");
  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [cooldownActive, setCooldownActive] = useState(false);
  const prevOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;
    setStep("email");
    setError(null);
    setInfo(null);
    setCooldownActive(false);
    setOtp("");
    setPin("");
    setPinConfirm("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  const sanitizeDigits = (val: string, maxLen: number) => val.replace(/\D+/g, "").slice(0, maxLen);

  const isRegisterStep =
    step === "register_otp" || step === "register_name" || step === "register_pin";
  const registerStepIndex =
    step === "register_otp" ? 2 : step === "register_name" ? 3 : step === "register_pin" ? 4 : 1;

  const handleBack = () => {
    setError(null);
    setInfo(null);
    if (step === "register_pin") {
      setStep("register_name");
    } else if (step === "register_name") {
      setStep("register_otp");
    } else {
      setStep("email");
    }
  };

  const handleRequestOtp = async (e?: React.FormEvent, targetStep?: Step) => {
    e?.preventDefault();
    const clean = email.trim().toLowerCase();
    if (!clean || !clean.includes("@") || !clean.includes(".")) {
      setError(t("auth.errEmail"));
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    setCooldownActive(false);
    try {
      const res = await cloudApi.startAuth(clean);
      setEmail(res.email);
      setOtp("");
      if (targetStep === "reset") {
        setStep("reset");
        setInfo(t("auth.infoResetOtp"));
      } else if (res.exists) {
        setStep("login");
        setInfo(t("auth.infoLoginOtp"));
      } else {
        setStep("register_otp");
        setInfo(t("auth.infoRegisterOtp"));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("ai.errCall");
      setError(msg);
      const isCooldown =
        (err instanceof CloudApiError && err.code === "OTP_COOLDOWN") ||
        /attends\s+\d+\s+secondes|wait\s+\d+\s+seconds|cooldown/i.test(msg);
      if (isCooldown) {
        setEmail(clean);
        setCooldownActive(true);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterOtpNext = (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.length !== 6) {
      setError(t("auth.errOtpLen"));
      return;
    }
    setError(null);
    setInfo(null);
    setStep("register_name");
  };

  const handleRegisterNameNext = (e: React.FormEvent) => {
    e.preventDefault();
    if (displayName.trim().length < 2) {
      setError(t("auth.errNameRequired"));
      return;
    }
    setError(null);
    setInfo(null);
    setStep("register_pin");
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = displayName.trim();
    if (cleanName.length < 2) {
      setError(t("auth.errNameRequired"));
      setStep("register_name");
      return;
    }
    if (otp.length !== 6) {
      setError(t("auth.errOtpLen"));
      setStep("register_otp");
      return;
    }
    if (pin.length !== 5) {
      setError(t("auth.errPinLen"));
      return;
    }
    if (pin !== pinConfirm) {
      setError(t("auth.errPinMatch"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { session, quota } = await cloudApi.register({
        email,
        otp,
        pin,
        display_name: cleanName,
        device_name: navigator.userAgent.slice(0, 64),
      });
      onAuthenticated(session, quota);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("ai.errCall");
      setError(msg);
      if (/otp|code|expir/i.test(msg)) {
        setStep("register_otp");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length !== 5) {
      setError(t("auth.errPinLen"));
      return;
    }
    if (otp.length !== 6) {
      setError(t("auth.errOtpLen"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { session, quota } = await cloudApi.login({
        email,
        pin,
        otp,
        device_name: navigator.userAgent.slice(0, 64),
      });
      onAuthenticated(session, quota);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.errLoginFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleResetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.length !== 6) {
      setError(t("auth.errOtpLen"));
      return;
    }
    if (pin.length !== 5) {
      setError(t("auth.errPinLen"));
      return;
    }
    if (pin !== pinConfirm) {
      setError(t("auth.errPinMatch"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await cloudApi.resetPin({ email, otp, new_pin: pin });
      setInfo(res.message);
      setPin("");
      setPinConfirm("");
      setOtp("");
      setStep("login");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("ai.errCall"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            {step !== "email" && (
              <button
                type="button"
                onClick={handleBack}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"
                style={{ color: "var(--text-secondary)" }}
                aria-label={t("common.back")}
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <span
              className="flex h-8 w-8 items-center justify-center rounded-xl"
              style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
            >
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                {step === "email" && t("auth.loginShort")}
                {isRegisterStep && t("auth.createAccount")}
                {step === "login" && t("auth.loginShort")}
                {step === "reset" && t("auth.resetPin")}
              </h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {isRegisterStep
                  ? t("auth.stepProgress", { current: registerStepIndex, total: 4 })
                  : t("auth.subtitle")}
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

        <div className="space-y-4 p-5">
          {/* Barre de progression 4 étapes lors de l'inscription */}
          {isRegisterStep && (
            <div className="space-y-1.5">
              <div className="grid grid-cols-4 gap-1.5">
                {[1, 2, 3, 4].map((idx) => (
                  <div
                    key={idx}
                    className="h-1.5 rounded-full transition-colors"
                    style={{
                      backgroundColor:
                        idx <= registerStepIndex ? "var(--blue)" : "var(--bg-secondary)",
                    }}
                  />
                ))}
              </div>
              <div
                className="flex items-center justify-between text-[11px]"
                style={{ color: "var(--text-muted)" }}
              >
                <span className="truncate">
                  {t("auth.accountLabel")}{" "}
                  <strong style={{ color: "var(--text-primary)" }}>{email}</strong>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">
                  {registerStepIndex}/4
                </span>
              </div>
            </div>
          )}

          {/* Rassurance gratuité lecture Bible (étape email uniquement) */}
          {step === "email" && (
            <div
              className="flex items-start gap-2.5 rounded-2xl border p-3 text-xs leading-relaxed"
              style={{
                backgroundColor: "var(--green-soft)",
                borderColor: "rgba(34,197,94,0.28)",
                color: "var(--text-body)",
              }}
            >
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--green)" }} />
              <span>{t("auth.freeReadingNotice")}</span>
            </div>
          )}

          {info && (
            <div
              className="flex items-start gap-2 rounded-xl border p-3 text-xs"
              style={{
                backgroundColor: "var(--blue-soft)",
                borderColor: "rgba(91,151,223,0.35)",
                color: "var(--text-primary)",
              }}
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--blue)" }} />
              <span>{info}</span>
            </div>
          )}

          {error && (
            <div
              className="rounded-xl border p-3 text-xs font-medium"
              style={{
                backgroundColor: "var(--accent-soft)",
                borderColor: "var(--accent)",
                color: "var(--accent)",
              }}
            >
              <div>{error}</div>
              {step === "email" && cooldownActive && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setCooldownActive(false);
                    setStep("login");
                  }}
                  className="mt-2 inline-flex items-center gap-1 font-bold underline"
                  style={{ color: "var(--text-primary)" }}
                >
                  <span>J'ai déjà reçu mon code</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Étape 1 : E-mail */}
          {step === "email" && (
            <form onSubmit={handleRequestOtp} className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                  {t("auth.emailAddress")}
                </span>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: "var(--text-muted)" }}
                  />
                  <input
                    type="email"
                    required
                    autoFocus
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="h-11 w-full rounded-xl border pl-10 pr-3 text-sm outline-none focus:ring-2"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                </div>
              </label>

              <button
                type="submit"
                disabled={busy}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold transition-opacity hover:opacity-90 disabled:opacity-60"
                style={{
                  backgroundColor: "var(--inverse-bg)",
                  color: "var(--inverse-fg)",
                }}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                {t("auth.continueOtp")}
              </button>
            </form>
          )}

          {/* Étape 2/4 : Vérification du code OTP */}
          {step === "register_otp" && (
            <form onSubmit={handleRegisterOtpNext} className="space-y-3.5">
              <div>
                <h3 className="text-base font-bold" style={{ color: "var(--text-primary)" }}>
                  {t("auth.stepOtpTitle")}
                </h3>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                  {t("auth.otpLabel")}
                </span>
                <div className="relative">
                  <KeyRound
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: "var(--text-muted)" }}
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    required
                    value={otp}
                    onChange={(e) => setOtp(sanitizeDigits(e.target.value, 6))}
                    placeholder="000000"
                    className="h-11 w-full rounded-xl border pl-10 pr-3 text-base font-bold tracking-[0.35em] outline-none"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                </div>
              </label>

              <button
                type="submit"
                disabled={busy || otp.length !== 6}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold hover:opacity-90 disabled:opacity-50"
                style={{
                  backgroundColor: "var(--inverse-bg)",
                  color: "var(--inverse-fg)",
                }}
              >
                <span>{t("auth.continue")}</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => handleRequestOtp(undefined, "register_otp")}
                className="w-full text-center text-xs font-semibold hover:underline"
                style={{ color: "var(--blue)" }}
              >
                {t("auth.resendOtp")}
              </button>
            </form>
          )}

          {/* Étape 3/4 : Nom obligatoire */}
          {step === "register_name" && (
            <form onSubmit={handleRegisterNameNext} className="space-y-3.5">
              <div>
                <h3 className="text-base font-bold" style={{ color: "var(--text-primary)" }}>
                  {t("auth.stepNameTitle")}
                </h3>
                <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                  {t("auth.nameHint")}
                </p>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                  {t("auth.nameRequiredLabel")} <span style={{ color: "var(--accent)" }}>*</span>
                </span>
                <div className="relative">
                  <User
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: "var(--text-muted)" }}
                  />
                  <input
                    type="text"
                    required
                    autoFocus
                    minLength={2}
                    maxLength={80}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t("auth.namePlaceholder")}
                    className="h-11 w-full rounded-xl border pl-10 pr-3 text-sm outline-none"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                </div>
              </label>

              <button
                type="submit"
                disabled={displayName.trim().length < 2}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold hover:opacity-90 disabled:opacity-50"
                style={{
                  backgroundColor: "var(--inverse-bg)",
                  color: "var(--inverse-fg)",
                }}
              >
                <span>{t("auth.continue")}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}

          {/* Étape 4/4 : Code PIN */}
          {step === "register_pin" && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <h3 className="text-base font-bold" style={{ color: "var(--text-primary)" }}>
                  {t("auth.stepPinTitle")}
                </h3>
                <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                  {t("auth.pinStepHint")}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                    {t("auth.pinLabel")}
                  </span>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                      style={{ color: "var(--text-muted)" }}
                    />
                    <input
                      type="password"
                      inputMode="numeric"
                      autoFocus
                      required
                      value={pin}
                      onChange={(e) => setPin(sanitizeDigits(e.target.value, 5))}
                      placeholder="•••••"
                      className="h-11 w-full rounded-xl border pl-9 pr-2 text-sm font-bold tracking-[0.25em] outline-none"
                      style={{
                        backgroundColor: "var(--bg-secondary)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                      }}
                    />
                  </div>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                    {t("common.confirm")}
                  </span>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    value={pinConfirm}
                    onChange={(e) => setPinConfirm(sanitizeDigits(e.target.value, 5))}
                    placeholder="•••••"
                    className="h-11 w-full rounded-xl border px-3 text-sm font-bold tracking-[0.25em] outline-none"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold hover:opacity-90 disabled:opacity-60"
                style={{
                  backgroundColor: "var(--inverse-bg)",
                  color: "var(--inverse-fg)",
                }}
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("auth.createAccount")}
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setStep("register_otp");
                }}
                className="w-full text-center text-xs font-semibold hover:underline"
                style={{ color: "var(--blue)" }}
              >
                {t("auth.editOtp")}
              </button>
            </form>
          )}

          {/* Connexion compte existant */}
          {step === "login" && (
            <form onSubmit={handleLogin} className="space-y-3">
              <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                {t("auth.accountLabel")}{" "}
                <strong style={{ color: "var(--text-primary)" }}>{email}</strong>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                  {t("auth.pinLabel")}
                </span>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: "var(--text-muted)" }}
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    autoFocus
                    value={pin}
                    onChange={(e) => setPin(sanitizeDigits(e.target.value, 5))}
                    placeholder="•••••"
                    className="h-10 w-full rounded-xl border pl-10 pr-3 text-sm font-bold tracking-[0.3em] outline-none"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                </div>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                  {t("auth.otpLabel")}
                </span>
                <div className="relative">
                  <KeyRound
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: "var(--text-muted)" }}
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    value={otp}
                    onChange={(e) => setOtp(sanitizeDigits(e.target.value, 6))}
                    placeholder="000000"
                    className="h-10 w-full rounded-xl border pl-10 pr-3 text-sm font-bold tracking-[0.3em] outline-none"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                </div>
              </label>

              <button
                type="submit"
                disabled={busy}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold hover:opacity-90 disabled:opacity-60"
                style={{
                  backgroundColor: "var(--inverse-bg)",
                  color: "var(--inverse-fg)",
                }}
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("auth.signIn")}
              </button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRequestOtp(undefined, "login")}
                  className="font-semibold hover:underline"
                  style={{ color: "var(--blue)" }}
                >
                  {t("auth.resendOtp")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRequestOtp(undefined, "reset")}
                  className="font-semibold hover:underline"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {t("auth.forgotPin")}
                </button>
              </div>
            </form>
          )}

          {/* Réinitialisation PIN */}
          {step === "reset" && (
            <form onSubmit={handleResetPin} className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                  {t("auth.otpLabel")}
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={otp}
                  onChange={(e) => setOtp(sanitizeDigits(e.target.value, 6))}
                  placeholder="000000"
                  className="h-10 w-full rounded-xl border px-3 text-sm font-bold tracking-[0.3em] outline-none"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                    {t("auth.newPinLabel")}
                  </span>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    value={pin}
                    onChange={(e) => setPin(sanitizeDigits(e.target.value, 5))}
                    placeholder="•••••"
                    className="h-10 w-full rounded-xl border px-3 text-sm font-bold tracking-[0.25em] outline-none"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                    {t("common.confirm")}
                  </span>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    value={pinConfirm}
                    onChange={(e) => setPinConfirm(sanitizeDigits(e.target.value, 5))}
                    placeholder="•••••"
                    className="h-10 w-full rounded-xl border px-3 text-sm font-bold tracking-[0.25em] outline-none"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold hover:opacity-90 disabled:opacity-60"
                style={{
                  backgroundColor: "var(--inverse-bg)",
                  color: "var(--inverse-fg)",
                }}
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("auth.updatePin")}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
