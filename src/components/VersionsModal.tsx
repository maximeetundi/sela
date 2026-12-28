import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Columns2,
  Download,
  Globe,
  Headphones,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
} from "./Icons";
import { api, formatBytes, hasServerAudio, isWebRuntime } from "../lib/api";
import { CatalogVersion, VersionInstallProgress } from "../lib/types";
import { useI18n } from "../lib/i18n";

interface VersionsModalProps {
  open: boolean;
  mode?: "select" | "add_parallel";
  currentVersion: string;
  parallelVersionIds?: string[];
  installedCount: number;
  onSelectVersion: (id: string) => void;
  onCompareVersion: (id: string) => void;
  onVersionsChanged: () => Promise<void>;
  onClose: () => void;
}

const CATEGORIES = [
  { id: "installed", key: "versions.installed" as const },
  { id: "fr", key: "versions.langFr" as const },
  { id: "en", key: "versions.langEn" as const },
  { id: "es", key: "versions.langEs" as const },
  { id: "pt", key: "versions.langPt" as const },
  { id: "de", key: "versions.langDe" as const },
  { id: "ar", key: "versions.langAr" as const },
  { id: "all", key: "versions.allLangs" as const },
];

export const VersionsModal: React.FC<VersionsModalProps> = ({
  open,
  mode = "select",
  currentVersion,
  parallelVersionIds = [],
  installedCount,
  onSelectVersion,
  onCompareVersion,
  onVersionsChanged,
  onClose,
}) => {
  const { t } = useI18n();
  const isAddParallel = mode === "add_parallel";
  const [catalog, setCatalog] = useState<CatalogVersion[]>([]);
  const [loading, setLoading] = useState(false);
  const [fullLoaded, setFullLoaded] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("installed");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"install" | "delete" | null>(null);
  const [installProgress, setInstallProgress] = useState<VersionInstallProgress | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadCatalog = async (full: boolean) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await api.getCatalog(full);
      setCatalog(list);
      if (full) setFullLoaded(true);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t("versions.loadCatalogErr"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setStatusMsg(null);
    setErrorMsg(null);
    setCategory("installed");
    loadCatalog(fullLoaded);
    if (!isWebRuntime()) {
      api
        .getVersionInstallProgress()
        .then((p) => {
          if (p.active) {
            setInstallProgress(p);
            setBusyId(p.version_id || null);
            setBusyAction("install");
          }
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Polling temps réel (250 ms) pendant le téléchargement / l'indexation d'une Bible
  useEffect(() => {
    if (!open || isWebRuntime()) return;
    const isInstalling = busyAction === "install" || Boolean(installProgress?.active);
    if (!isInstalling) return;

    let cancelled = false;
    const poll = () => {
      api
        .getVersionInstallProgress()
        .then((p) => {
          if (cancelled) return;
          setInstallProgress(p);
          if (!p.active && busyAction === "install" && p.stage === "done") {
            setCatalog((prev) =>
              prev.map((c) => (c.id === p.version_id ? { ...c, installed: true } : c)),
            );
          }
        })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 250);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, busyAction, installProgress?.active]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const counts = useMemo(() => {
    const map: Record<string, number> = {
      installed: catalog.filter((c) => c.installed).length,
      all: catalog.length,
    };
    for (const c of catalog) {
      map[c.language_code] = (map[c.language_code] ?? 0) + 1;
    }
    return map;
  }, [catalog]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((v) => {
      if (!q) {
        if (category === "installed" && !v.installed) return false;
        if (category !== "installed" && category !== "all" && v.language_code !== category) {
          return false;
        }
        return true;
      }
      return (
        v.name.toLowerCase().includes(q) ||
        v.short_name.toLowerCase().includes(q) ||
        v.language_name.toLowerCase().includes(q) ||
        v.id.toLowerCase().includes(q)
      );
    });
  }, [catalog, category, search]);

  if (!open) return null;

  const handleInstall = async (item: CatalogVersion) => {
    setBusyId(item.id);
    setBusyAction("install");
    setInstallProgress({
      active: true,
      version_id: item.id,
      label: item.name,
      stage: "downloading",
      bytes_downloaded: 0,
      total_bytes: 0,
      books_done: 0,
      books_total: 0,
      percent: 3,
      error: null,
    });
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (!isWebRuntime()) {
        const check = await api.checkDownloadStorage("version", item.id).catch(() => null);
        if (check && check.supported && !check.enough_space) {
          setErrorMsg(
            `${t("storage.insufficientTitle")} — ${t("storage.insufficientBody", {
              needed: formatBytes(check.estimated_download_bytes),
              reserve: formatBytes(check.reserve_bytes),
              free: formatBytes(check.available_bytes),
              shortfall: formatBytes(check.shortfall_bytes),
            })}`,
          );
          setInstallProgress(null);
          return;
        }
      }
      await api.installVersion(item.id, item.short_name);
      setCatalog((prev) =>
        prev.map((c) => (c.id === item.id ? { ...c, installed: true } : c)),
      );
      await onVersionsChanged();
      setInstallProgress(null);
      setStatusMsg(
        isAddParallel
          ? t("versions.installedParallel", { name: item.short_name })
          : t("versions.installedOk", { name: item.short_name, lang: item.language_name }),
      );
    } catch (e) {
      setInstallProgress(null);
      setErrorMsg(e instanceof Error ? e.message : t("versions.installFail"));
    } finally {
      setBusyId(null);
      setBusyAction(null);
    }
  };

  const handleDelete = async (item: CatalogVersion) => {
    setBusyId(item.id);
    setBusyAction("delete");
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.deleteVersion(item.id);
      setCatalog((prev) =>
        prev.map((c) => (c.id === item.id ? { ...c, installed: false } : c)),
      );
      await onVersionsChanged();
      setStatusMsg(t("versions.deletedOk", { name: item.short_name }));
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : t("versions.deleteFail"));
    } finally {
      setBusyId(null);
      setBusyAction(null);
    }
  };

  const activeInstall =
    installProgress && (installProgress.active || busyAction === "install")
      ? installProgress
      : null;

  const formatInstallStage = (prog: VersionInstallProgress): string => {
    if (prog.stage === "indexing") {
      return t("versions.stageIndexing", {
        done: prog.books_done,
        total: prog.books_total || 66,
      });
    }
    if (prog.stage === "parsing") {
      return t("versions.stageParsing");
    }
    const base = t("versions.stageDownloading");
    if (prog.bytes_downloaded > 0 && prog.total_bytes > 0) {
      return `${base} ${formatBytes(prog.bytes_downloaded)} / ${formatBytes(prog.total_bytes)}`;
    }
    if (prog.bytes_downloaded > 0) {
      return `${base} ${formatBytes(prog.bytes_downloaded)}`;
    }
    return base;
  };

  const activeCat = CATEGORIES.find((c) => c.id === category);
  const activeCategoryLabel = activeCat ? t(activeCat.key) : t("versions.installed");

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 md:items-center md:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex h-[90vh] w-full flex-col overflow-hidden rounded-t-3xl md:grid md:h-[672px] md:max-w-[820px] md:grid-cols-[260px_1fr] md:rounded-2xl"
        style={{
          backgroundColor: "var(--bg-elevated)",
          border: "1px solid var(--border-subtle)",
          boxShadow: "var(--shadow-soft)",
        }}
      >
        {/* Colonne gauche (#353333 exact bible.com) */}
        <div
          className="flex flex-col p-3.5 md:h-full md:overflow-y-auto"
          style={{ backgroundColor: "var(--bg-secondary)" }}
        >
          <div className="mb-3 flex items-center gap-2">
            <div
              className="flex h-10 flex-1 items-center gap-2 rounded-full px-3.5"
              style={{
                backgroundColor: "var(--bg-elevated)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("common.search")}
                className="w-full bg-transparent text-sm outline-none"
                style={{ color: "var(--text-primary)" }}
              />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full md:hidden"
              style={{ backgroundColor: "var(--bg-elevated)" }}
              aria-label={t("ai.close")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1 md:flex-col md:overflow-visible md:space-y-0.5">
            {CATEGORIES.map((cat) => {
              const active = !search && category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setCategory(cat.id);
                  }}
                  className="flex shrink-0 items-center justify-between gap-2 rounded-full px-3.5 py-2 text-xs font-medium transition-colors md:w-full md:text-sm"
                  style={{
                    backgroundColor: active ? "var(--bg-tile)" : "transparent",
                    color: active ? "var(--text-primary)" : "var(--text-nav)",
                    fontWeight: active ? 700 : 500,
                  }}
                >
                  <span className="truncate">{t(cat.key)}</span>
                  <span
                    className="text-[11px] tabular-nums"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {counts[cat.id] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>

          {!fullLoaded && (
            <button
              type="button"
              disabled={loading}
              onClick={() => loadCatalog(true)}
              className="mt-3 hidden h-10 w-full items-center justify-center gap-2 rounded-full border text-xs font-semibold transition-colors hover:bg-white/10 disabled:opacity-50 md:flex"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Globe className="h-3.5 w-3.5" />
              )}
              <span>{t("versions.loadCatalog")}</span>
            </button>
          )}
        </div>

        {/* Colonne droite (#232121 exact bible.com) */}
        <div
          className="flex flex-1 flex-col overflow-hidden"
          style={{ backgroundColor: "var(--bg-elevated)" }}
        >
          <div
            className="flex items-center justify-between border-b px-6 py-4"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div>
              <h2 className="text-lg font-bold">
                {search
                  ? t("versions.resultsFor", { q: search })
                  : isAddParallel
                    ? t("versions.addParallelTitle")
                    : activeCategoryLabel}
              </h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {isAddParallel
                  ? t("versions.addParallelSub")
                  : t("versions.sub")}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="hidden h-9 w-9 items-center justify-center rounded-full hover:bg-white/10 md:flex"
              style={{ color: "var(--text-secondary)" }}
              aria-label={t("ai.close")}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {activeInstall && (
            <div
              className="border-b px-4 py-3 sm:px-6"
              style={{
                backgroundColor: "var(--bg-secondary)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex min-w-0 items-center gap-2 font-bold" style={{ color: "var(--text-primary)" }}>
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: "var(--accent)" }} />
                  <span className="truncate">
                    {t("versions.installingBanner", { name: activeInstall.label || activeInstall.version_id })}
                  </span>
                </div>
                <span className="shrink-0 font-black tabular-nums" style={{ color: "var(--accent)" }}>
                  {Math.max(1, Math.min(100, activeInstall.percent))}%
                </span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: "var(--bg-tile)" }}
              >
                <div
                  className="h-full rounded-full transition-all duration-200 ease-out"
                  style={{
                    width: `${Math.max(3, Math.min(100, activeInstall.percent))}%`,
                    backgroundColor: "var(--accent)",
                  }}
                />
              </div>
              <div className="mt-1 truncate text-[11px]" style={{ color: "var(--text-secondary)" }}>
                {formatInstallStage(activeInstall)}
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-4 space-y-2">
            {statusMsg && (
              <div
                className="rounded-xl px-3 py-2 text-xs font-medium"
                style={{ backgroundColor: "var(--green-soft)", color: "var(--green)" }}
              >
                {statusMsg}
              </div>
            )}
            {errorMsg && (
              <div
                className="rounded-xl px-3 py-2 text-xs font-medium"
                style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
              >
                {errorMsg}
              </div>
            )}

            {loading && catalog.length === 0 ? (
              <div className="flex justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin" style={{ color: "var(--accent)" }} />
              </div>
            ) : filtered.length === 0 ? (
              <p className="py-12 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                {t("versions.emptyCat")}
              </p>
            ) : (
              filtered.map((item) => {
                const isBusy = busyId === item.id;
                const isItemInstalling = Boolean(activeInstall && activeInstall.version_id === item.id);
                const anyInstalling = Boolean(activeInstall);
                const isActive = item.id === currentVersion;
                const alreadyInParallel = parallelVersionIds.includes(item.id);
                const badgeText = item.short_name.replace(/\s+\d{4}$/, "").slice(0, 6);
                const handleItemClick = () => {
                  if (!item.installed) return;
                  if (isAddParallel) {
                    if (!alreadyInParallel) {
                      onCompareVersion(item.id);
                      onClose();
                    }
                  } else {
                    onSelectVersion(item.id);
                    onClose();
                  }
                };
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center gap-3 rounded-2xl p-3 transition-colors"
                    style={{
                      backgroundColor:
                        (isAddParallel ? alreadyInParallel : isActive) || isItemInstalling
                          ? "var(--bg-tile)"
                          : "transparent",
                    }}
                  >
                    {/* Badge carré acronyme exact bible.com */}
                    <button
                      type="button"
                      onClick={handleItemClick}
                      className="flex h-12 w-14 shrink-0 flex-col items-center justify-center rounded-xl text-[10px] font-black uppercase tracking-tight"
                      style={{
                        backgroundColor:
                          (isAddParallel ? alreadyInParallel : isActive)
                            ? "var(--bg-elevated)"
                            : "var(--bg-secondary)",
                        color: "var(--text-primary)",
                      }}
                    >
                      <span>{badgeText}</span>
                      <span
                        className="text-[8px] font-semibold opacity-65"
                      >
                        {item.language_code}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleItemClick}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div
                        className="text-[11px] font-medium"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {item.language_name}
                        {item.direction === "RTL" ? " • RTL" : ""}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className="truncate text-sm font-bold"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {item.name}
                        </span>
                        {item.installed && (
                          <CheckCircle2
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: "var(--green)" }}
                          />
                        )}
                        {hasServerAudio(item.id) && (
                          <span
                            className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor: "var(--blue-soft)",
                              color: "var(--blue)",
                            }}
                            title={t("versions.audioAvailTip")}
                          >
                            <Headphones className="h-2.5 w-2.5" />
                            Audio
                          </span>
                        )}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.installed ? (
                        isAddParallel ? (
                          alreadyInParallel ? (
                            <span
                              className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-bold"
                              style={{
                                backgroundColor: "var(--green-soft)",
                                color: "var(--green)",
                              }}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {t("versions.shown")}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                onCompareVersion(item.id);
                                onClose();
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-full px-3.5 text-xs font-bold transition-transform hover:opacity-90 active:scale-95"
                              style={{
                                backgroundColor: "var(--inverse-bg)",
                                color: "var(--inverse-fg)",
                              }}
                              title={t("versions.addBtnTip")}
                            >
                              <Plus className="h-3.5 w-3.5" />
                              {t("reader.add")}
                            </button>
                          )
                        ) : (
                          <>
                            {!isActive && (
                              <button
                                type="button"
                                onClick={() => {
                                  onCompareVersion(item.id);
                                  onClose();
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold hover:opacity-90"
                                style={{
                                  backgroundColor: "var(--bg-secondary)",
                                  color: "var(--text-primary)",
                                }}
                                title={t("versions.compareBtnTip")}
                              >
                                <Columns2 className="h-3.5 w-3.5" />
                                {t("reader.compare")}
                              </button>
                            )}
                            {installedCount > 1 && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDelete(item)}
                                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-40"
                                style={{ color: "var(--text-secondary)" }}
                                title={t("versions.deleteLocalTip")}
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                          </>
                        )
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy || anyInstalling}
                          onClick={() => handleInstall(item)}
                          className="inline-flex h-8 min-w-[68px] items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-bold tabular-nums disabled:opacity-50"
                          style={{
                            backgroundColor: "var(--inverse-bg)",
                            color: "var(--inverse-fg)",
                          }}
                        >
                          {isItemInstalling || isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {isItemInstalling && activeInstall
                              ? `${Math.max(1, Math.min(100, activeInstall.percent))}%`
                              : isBusy
                                ? "..."
                                : t("versions.download")}
                          </span>
                        </button>
                      )}
                    </div>
                    {isItemInstalling && activeInstall && (
                      <div className="w-full pt-1">
                        <div
                          className="h-1.5 w-full overflow-hidden rounded-full"
                          style={{ backgroundColor: "var(--bg-secondary)" }}
                        >
                          <div
                            className="h-full rounded-full transition-all duration-200 ease-out"
                            style={{
                              width: `${Math.max(3, Math.min(100, activeInstall.percent))}%`,
                              backgroundColor: "var(--accent)",
                            }}
                          />
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10px]" style={{ color: "var(--text-secondary)" }}>
                          <span className="truncate">{formatInstallStage(activeInstall)}</span>
                          <span className="shrink-0 font-bold tabular-nums" style={{ color: "var(--accent)" }}>
                            {Math.max(1, Math.min(100, activeInstall.percent))}%
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
