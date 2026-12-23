import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  Cpu,
  Eye,
  EyeOff,
  Loader2,
  RotateCcw,
  Save,
  Sparkles,
  Wifi,
  X,
  XCircle,
} from "lucide-react";
import { api } from "../lib/api";
import {
  AI_PROVIDERS,
  AI_RESPONSE_LANGUAGES,
  AiConfig,
  AiProviderId,
  AiProviderProfile,
  getProviderMeta,
} from "../lib/ai";

interface AiSettingsModalProps {
  open: boolean;
  config: AiConfig;
  onSaveConfig: (next: AiConfig) => void;
  onClose: () => void;
}

export const AiSettingsModal: React.FC<AiSettingsModalProps> = ({
  open,
  config,
  onSaveConfig,
  onClose,
}) => {
  const [draft, setDraft] = useState<AiConfig>(config);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    models: string[];
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(JSON.parse(JSON.stringify(config)) as AiConfig);
    setShowKey(false);
    setTestResult(null);
  }, [open, config]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const meta = getProviderMeta(draft.activeProvider);
  const profile = draft.profiles[draft.activeProvider];
  const localProviders = AI_PROVIDERS.filter((p) => p.kind === "local");
  const cloudProviders = AI_PROVIDERS.filter((p) => p.kind === "cloud");

  const updateProfile = (patch: Partial<AiProviderProfile>) => {
    setDraft((prev) => ({
      ...prev,
      profiles: {
        ...prev.profiles,
        [prev.activeProvider]: {
          ...prev.profiles[prev.activeProvider],
          ...patch,
        },
      },
    }));
  };

  const selectProvider = (id: AiProviderId) => {
    setDraft((prev) => ({ ...prev, activeProvider: id }));
    setTestResult(null);
    setShowKey(false);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.aiTestConnection({
        provider: draft.activeProvider,
        base_url: profile.baseUrl,
        api_key: profile.apiKey,
        model: profile.model,
      });
      setTestResult(res);
      if (res.models.length > 0 && !profile.model.trim()) {
        updateProfile({ model: res.models[0] });
      }
    } catch (e) {
      setTestResult({
        ok: false,
        message: e instanceof Error ? e.message : "Échec du test de connexion.",
        models: [],
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveConfig(draft);
    onClose();
  };

  const modelChips = Array.from(
    new Set([...(testResult?.models ?? []), ...meta.suggestedModels]),
  ).slice(0, 14);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Paramètres IA"
    >
      <form
        onSubmit={handleSave}
        className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl border sm:max-w-[740px] sm:rounded-3xl"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
          boxShadow: "var(--shadow-soft)",
        }}
      >
        {/* Header */}
        <div
          className="flex shrink-0 items-center justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
            >
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold leading-tight">Paramètres IA &amp; Modèles</h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                Modèles locaux (privés, hors-ligne) ou fournisseurs cloud • clés stockées uniquement en local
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

        {/* Contenu scrollable */}
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
          {/* Choix du fournisseur */}
          <div className="space-y-3">
            <div>
              <div
                className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                <Cpu className="h-3.5 w-3.5" />
                <span>Modèles locaux (hors-ligne &amp; gratuits)</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {localProviders.map((p) => {
                  const active = p.id === draft.activeProvider;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectProvider(p.id)}
                      className="flex h-10 items-center justify-between gap-2 rounded-xl border px-3 text-xs font-bold transition-colors"
                      style={{
                        backgroundColor: active ? "var(--blue-soft)" : "var(--bg-canvas)",
                        borderColor: active ? "var(--blue)" : "var(--border-subtle)",
                        color: active ? "var(--text-primary)" : "var(--text-secondary)",
                      }}
                    >
                      <span className="truncate">{p.label}</span>
                      <span
                        className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase"
                        style={{ backgroundColor: "var(--green-soft)", color: "var(--green)" }}
                      >
                        Local
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div
                className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                <Cloud className="h-3.5 w-3.5" />
                <span>Fournisseurs distants (API Cloud)</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {cloudProviders.map((p) => {
                  const active = p.id === draft.activeProvider;
                  const hasKey = Boolean(draft.profiles[p.id]?.apiKey?.trim());
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectProvider(p.id)}
                      className="flex h-10 items-center justify-between gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition-colors"
                      style={{
                        backgroundColor: active ? "var(--blue-soft)" : "var(--bg-canvas)",
                        borderColor: active ? "var(--blue)" : "var(--border-subtle)",
                        color: active ? "var(--text-primary)" : "var(--text-secondary)",
                      }}
                    >
                      <span className="truncate">{p.label}</span>
                      {hasKey && (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: "var(--green)" }}
                          title="Clé API enregistrée"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Configuration du profil actif */}
          <div
            className="space-y-4 rounded-2xl border p-4"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold">{meta.label}</div>
              <span
                className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase"
                style={{
                  backgroundColor: meta.kind === "local" ? "var(--green-soft)" : "var(--blue-soft)",
                  color: meta.kind === "local" ? "var(--green)" : "var(--blue)",
                }}
              >
                {meta.kind === "local" ? "Exécution locale" : "API distante"}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
              {meta.hint}
            </p>

            {/* Modèle */}
            <div className="space-y-1.5">
              <label
                htmlFor="ai-model-input"
                className="block text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-secondary)" }}
              >
                Modèle
              </label>
              <input
                id="ai-model-input"
                type="text"
                value={profile.model}
                onChange={(e) => updateProfile({ model: e.target.value })}
                placeholder={meta.defaultModel || "Nom exact du modèle..."}
                className="h-10 w-full rounded-xl border px-3 text-sm outline-none focus:border-white/40"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
              {modelChips.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {modelChips.map((m) => {
                    const selected = profile.model === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updateProfile({ model: m })}
                        className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors"
                        style={{
                          backgroundColor: selected ? "var(--inverse-bg)" : "var(--bg-elevated)",
                          borderColor: selected ? "var(--inverse-bg)" : "var(--border-subtle)",
                          color: selected ? "var(--inverse-fg)" : "var(--text-secondary)",
                        }}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* URL de base */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="ai-url-input"
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-secondary)" }}
                >
                  URL de l&apos;API
                </label>
                {profile.baseUrl !== meta.defaultBaseUrl && (
                  <button
                    type="button"
                    onClick={() => updateProfile({ baseUrl: meta.defaultBaseUrl })}
                    className="inline-flex items-center gap-1 text-[11px] hover:underline"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <RotateCcw className="h-3 w-3" />
                    Réinitialiser
                  </button>
                )}
              </div>
              <input
                id="ai-url-input"
                type="text"
                value={profile.baseUrl}
                onChange={(e) => updateProfile({ baseUrl: e.target.value })}
                placeholder={meta.defaultBaseUrl}
                className="h-10 w-full rounded-xl border px-3 font-mono text-xs outline-none focus:border-white/40"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>

            {/* Clé API */}
            <div className="space-y-1.5">
              <label
                htmlFor="ai-key-input"
                className="block text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-secondary)" }}
              >
                Clé API {meta.requiresKey ? "(requise)" : "(optionnelle en local)"}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="ai-key-input"
                  type={showKey ? "text" : "password"}
                  value={profile.apiKey}
                  onChange={(e) => updateProfile({ apiKey: e.target.value })}
                  placeholder={meta.requiresKey ? "Colle ta clé API ici..." : "Non requise en local"}
                  autoComplete="off"
                  className="h-10 flex-1 rounded-xl border px-3 font-mono text-xs outline-none focus:border-white/40"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border hover:bg-white/10"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                  aria-label={showKey ? "Masquer la clé" : "Afficher la clé"}
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                Enregistrée uniquement sur ton ordinateur dans SQLite. Jamais partagée ni envoyée ailleurs que vers {meta.label}.
              </p>
            </div>

            {/* Température */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold" style={{ color: "var(--text-secondary)" }}>
                  Créativité (température)
                </span>
                <span className="font-bold tabular-nums">{profile.temperature.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={profile.temperature}
                onChange={(e) => updateProfile({ temperature: Number(e.target.value) })}
                className="audio-range w-full"
                style={{
                  background: `linear-gradient(to right, var(--blue) 0%, var(--blue) ${
                    Math.min(100, profile.temperature * 100)
                  }%, var(--border-subtle) ${
                    Math.min(100, profile.temperature * 100)
                  }%, var(--border-subtle) 100%)`,
                }}
                aria-label="Température du modèle"
              />
              <div className="flex justify-between text-[10px]" style={{ color: "var(--text-muted)" }}>
                <span>Précis / factuel</span>
                <span>Équilibré</span>
                <span>Créatif / méditatif</span>
              </div>
            </div>

            {/* Résultat test */}
            {testResult && (
              <div
                className="flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs"
                style={{
                  backgroundColor: testResult.ok ? "var(--green-soft)" : "var(--accent-soft)",
                  borderColor: testResult.ok ? "var(--green)" : "var(--accent)",
                  color: testResult.ok ? "var(--green)" : "var(--accent)",
                }}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span className="leading-relaxed">{testResult.message}</span>
              </div>
            )}
          </div>

          {/* Préférences générales d'étude */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[180px_1fr]">
            <div className="space-y-1.5">
              <label
                htmlFor="ai-lang-select"
                className="block text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                Langue des réponses
              </label>
              <select
                id="ai-lang-select"
                value={draft.responseLanguage}
                onChange={(e) => setDraft((prev) => ({ ...prev, responseLanguage: e.target.value }))}
                className="h-10 w-full rounded-xl border px-3 text-sm outline-none"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                {AI_RESPONSE_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ai-instructions-input"
                className="block text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                Instructions personnalisées (optionnel)
              </label>
              <textarea
                id="ai-instructions-input"
                rows={2}
                value={draft.customInstructions}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, customInstructions: e.target.value }))
                }
                placeholder="Ex. Réponds de façon concise, mets en avant les mots grecs/hébreux et les applications pratiques..."
                className="w-full resize-none rounded-xl border px-3 py-2 text-xs leading-relaxed outline-none focus:border-white/40"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>
          </div>
        </div>

        {/* Pied de modale */}
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-5 py-3.5"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <button
            type="button"
            disabled={testing}
            onClick={handleTest}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border px-4 text-xs font-bold transition-colors hover:bg-white/10 disabled:opacity-50"
            style={{
              borderColor: "var(--blue)",
              color: "var(--blue)",
            }}
          >
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wifi className="h-3.5 w-3.5" />}
            <span>{testing ? "Test en cours..." : "Tester & détecter"}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-full border px-4 text-xs font-semibold hover:bg-white/10"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
            >
              Annuler
            </button>
            <button
              type="submit"
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-5 text-xs font-bold transition-transform active:scale-95"
              style={{
                backgroundColor: "var(--inverse-bg)",
                color: "var(--inverse-fg)",
              }}
            >
              <Save className="h-3.5 w-3.5" />
              <span>Enregistrer</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
