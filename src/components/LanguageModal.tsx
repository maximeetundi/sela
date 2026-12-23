import React, { useEffect } from "react";
import { BookOpen, Check, ChevronRight, Globe, X } from "lucide-react";
import { pickDefaultVersionForLanguage, UI_LANGUAGES, UiLanguage, useI18n } from "../lib/i18n";
import { VersionInfo } from "../lib/types";

interface LanguageModalProps {
  open: boolean;
  versions: VersionInfo[];
  currentVersionId: string;
  onSelectLanguage: (lang: UiLanguage) => void;
  onOpenVersions: () => void;
  onClose: () => void;
}

export const LanguageModal: React.FC<LanguageModalProps> = ({
  open,
  versions,
  onSelectLanguage,
  onOpenVersions,
  onClose,
}) => {
  const { lang, t } = useI18n();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t("langModal.title")}
    >
      <div
        className="flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-3xl border sm:max-w-[580px] sm:rounded-3xl"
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
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
              style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
            >
              <Globe className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold leading-tight">{t("langModal.title")}</h2>
              <p className="mt-0.5 text-[11px] leading-snug" style={{ color: "var(--text-muted)" }}>
                {t("langModal.subtitle")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-white/10"
            style={{ color: "var(--text-secondary)" }}
            aria-label={t("ai.close")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Grille des langues */}
        <div className="grid flex-1 grid-cols-1 gap-2.5 overflow-y-auto p-4 sm:grid-cols-2 sm:p-5">
          {UI_LANGUAGES.map((item) => {
            const active = lang === item.code;
            const defaultVer = pickDefaultVersionForLanguage(item.code, versions);
            return (
              <button
                key={item.code}
                type="button"
                onClick={() => {
                  onSelectLanguage(item.code);
                  onClose();
                }}
                className="group flex flex-col items-start gap-2.5 rounded-2xl border p-3.5 text-left transition-all hover:bg-white/5 active:scale-[0.99]"
                style={{
                  backgroundColor: active
                    ? "color-mix(in srgb, var(--blue-soft) 55%, var(--bg-canvas))"
                    : "var(--bg-canvas)",
                  borderColor: active ? "var(--blue)" : "var(--border-subtle)",
                }}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[11px] font-extrabold tracking-wide"
                      style={{
                        backgroundColor: active ? "var(--blue)" : "var(--bg-secondary)",
                        color: active ? "#ffffff" : "var(--text-primary)",
                      }}
                    >
                      {item.short}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="truncate text-sm font-bold"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {item.label}
                        </span>
                        {item.dir === "rtl" && (
                          <span
                            className="rounded px-1 py-0.5 text-[9px] font-bold"
                            style={{
                              backgroundColor: "var(--bg-secondary)",
                              color: "var(--text-muted)",
                            }}
                          >
                            RTL
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {active && (
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                      style={{ backgroundColor: "var(--blue)", color: "#ffffff" }}
                      title={t("langModal.active")}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>

                <div
                  className="flex w-full items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px]"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    color: defaultVer ? "var(--text-secondary)" : "var(--text-muted)",
                  }}
                >
                  <BookOpen
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: active ? "var(--blue)" : "var(--text-muted)" }}
                  />
                  <span className="truncate font-medium">
                    {defaultVer
                      ? `${defaultVer.name} (${defaultVer.short_name})`
                      : t("langModal.notInstalled")}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Pied : ouvrir le catalogue complet */}
        <div
          className="flex shrink-0 items-center justify-between border-t px-5 py-3"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenVersions();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold transition-opacity hover:opacity-80"
            style={{ color: "var(--blue)" }}
          >
            <span>{t("langModal.manageVersions")}</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-full border px-3.5 text-xs font-semibold hover:bg-white/10"
            style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
          >
            {t("ai.close")}
          </button>
        </div>
      </div>
    </div>
  );
};
