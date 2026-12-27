import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { cloudApi, CloudQuota, CloudSession } from "../lib/cloud";
import { useI18n } from "../lib/i18n";

interface AuthModalProps {
  open: boolean;
  onAuthenticated: (session: CloudSession, quota: CloudQuota) => void;
  onClose: () => void;
}

type Step = "email" | "register" | "login" | "reset";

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

  useEffect(() => {
    if (!open) return;
    setError(null);
    setInfo(null);
    setOtp("");
    setPin("");
    setPinConfirm("");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const sanitizeDigits = (val: string, maxLen: number) => val.replace(/\D+/g, "").slice(0, maxLen);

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
        setStep("register");
        setInfo(t("auth.infoRegisterOtp"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d'envoyer le code OTP.");
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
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
      const { session, quota } = await cloudApi.register({
        email,
        otp,
        pin,
        display_name: displayName.trim(),
        device_name: navigator.userAgent.slice(0, 64),
      });
      onAuthenticated(session, quota);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("ai.errCall"));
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
      onClick={onClose}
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
                onClick={() => {
                  setStep("email");
                  setError(null);
                  setInfo(null);
                }}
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
                {step === "register" && t("auth.createAccount")}
                {step === "login" && t("auth.loginShort")}
                {step === "reset" && t("auth.resetPin")}
              </h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {t("auth.subtitle")}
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
          {/* Rassurance gratuité lecture Bible */}
          <div
            className="flex items-start gap-2.5 rounded-2xl border p-3 text-xs leading-relaxed"
            style={{
              backgroundColor: "var(--green-soft)",
              borderColor: "rgba(34,197,94,0.28)",
              color: "var(--text-body)",
            }}
          >
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--green)" }} />
            <span>
              {t("auth.freeReadingNotice")}
            </span>
          </div>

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
              {error}
            </div>
          )}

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
                    placeholder="toi@exemple.com"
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

          {step === "register" && (
            <form onSubmit={handleRegister} className="space-y-3">
              <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                E-mail : <strong style={{ color: "var(--text-primary)" }}>{email}</strong>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                  {t("auth.optionalName")}
                </span>
                <div className="relative">
                  <User
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: "var(--text-muted)" }}
                  />
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ex. Samuel"
                    className="h-10 w-full rounded-xl border pl-10 pr-3 text-sm outline-none"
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
                      required
                      value={pin}
                      onChange={(e) => setPin(sanitizeDigits(e.target.value, 5))}
                      placeholder="•••••"
                      className="h-10 w-full rounded-xl border pl-9 pr-2 text-sm font-bold tracking-[0.25em] outline-none"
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
                {t("auth.createAccount")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleRequestOtp(undefined, "register")}
                className="w-full text-center text-xs font-semibold hover:underline"
                style={{ color: "var(--blue)" }}
              >
                {t("auth.resendOtp")}
              </button>
            </form>
          )}

          {step === "login" && (
            <form onSubmit={handleLogin} className="space-y-3">
              <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                {t("auth.accountLabel")} <strong style={{ color: "var(--text-primary)" }}>{email}</strong>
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
