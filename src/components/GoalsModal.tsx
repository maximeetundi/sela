import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Target,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import {
  getBookNameFromList,
  getGoalCompletedCount,
  getGoalTotalChapters,
  GOAL_PRESETS,
  matchesBookSearch,
} from "../lib/goals";
import { BookInfo, ReadingGoal, VersionInfo } from "../lib/types";

interface GoalsModalProps {
  open: boolean;
  versions: VersionInfo[];
  currentVersionId: string;
  books: BookInfo[];
  goals: ReadingGoal[];
  activeGoalId: string | null;
  onSelectGoal: (goalId: string) => void;
  onCreateGoal: (title: string, bookNrs: number[], versionId: string) => void;
  onUpdateGoal: (goalId: string, title: string, bookNrs: number[], versionId: string) => void;
  onResetGoal: (goalId: string) => void;
  onDeleteGoal: (goalId: string) => void;
  onClose: () => void;
}

export const GoalsModal: React.FC<GoalsModalProps> = ({
  open,
  versions,
  currentVersionId,
  books,
  goals,
  activeGoalId,
  onSelectGoal,
  onCreateGoal,
  onUpdateGoal,
  onResetGoal,
  onDeleteGoal,
  onClose,
}) => {
  const [view, setView] = useState<"list" | "create">("list");
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [selectedVersionId, setSelectedVersionId] = useState<string>(currentVersionId);
  const [modalBooks, setModalBooks] = useState<BookInfo[]>(books);
  const [selectedBookNrs, setSelectedBookNrs] = useState<number[]>([]);
  const [bookFilter, setBookFilter] = useState("");
  const [confirmResetId, setConfirmResetId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setView("list");
    setEditingGoalId(null);
    setSelectedVersionId(currentVersionId);
    setBookFilter("");
    setConfirmResetId(null);
    setConfirmDeleteId(null);
  }, [open, currentVersionId]);

  useEffect(() => {
    setModalBooks((prev) => (books.length > 0 && prev.length === 0 ? books : prev));
  }, [books]);

  useEffect(() => {
    if (!open || !selectedVersionId) return;
    let cancelled = false;
    api
      .getBooks(selectedVersionId)
      .then((list) => {
        if (!cancelled && list.length > 0) setModalBooks(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, selectedVersionId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const effectiveBooks = modalBooks.length > 0 ? modalBooks : books;
  const atBooks = useMemo(() => effectiveBooks.filter((b) => b.testament === "AT"), [effectiveBooks]);
  const ntBooks = useMemo(() => effectiveBooks.filter((b) => b.testament === "NT"), [effectiveBooks]);

  const filteredAtBooks = useMemo(
    () => atBooks.filter((b) => matchesBookSearch(b, bookFilter)),
    [atBooks, bookFilter],
  );
  const filteredNtBooks = useMemo(
    () => ntBooks.filter((b) => matchesBookSearch(b, bookFilter)),
    [ntBooks, bookFilter],
  );

  const selectedSet = useMemo(() => new Set(selectedBookNrs), [selectedBookNrs]);

  const selectedChaptersCount = useMemo(() => {
    const map = new Map(effectiveBooks.map((b) => [b.book_nr, b.chapter_count]));
    return selectedBookNrs.reduce((sum, nr) => sum + (map.get(nr) ?? 0), 0);
  }, [effectiveBooks, selectedBookNrs]);

  if (!open) return null;

  const openCreateForm = (presetTitle = "", presetBooks: number[] = []) => {
    setEditingGoalId(null);
    setTitle(presetTitle);
    setSelectedVersionId(currentVersionId);
    setSelectedBookNrs(Array.from(new Set(presetBooks)).sort((a, b) => a - b));
    setBookFilter("");
    setView("create");
  };

  const openEditForm = (goal: ReadingGoal) => {
    setEditingGoalId(goal.id);
    setTitle(goal.title);
    setSelectedVersionId(goal.versionId ?? currentVersionId);
    setSelectedBookNrs([...goal.bookNrs]);
    setBookFilter("");
    setView("create");
  };

  const toggleBook = (bookNr: number) => {
    setSelectedBookNrs((prev) =>
      prev.includes(bookNr) ? prev.filter((x) => x !== bookNr) : [...prev, bookNr].sort((a, b) => a - b),
    );
  };

  const handleSubmitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedBookNrs.length === 0) return;
    const chosenVersion = selectedVersionId || currentVersionId;
    if (editingGoalId) {
      onUpdateGoal(
        editingGoalId,
        title.trim() || "Mon objectif de lecture",
        selectedBookNrs,
        chosenVersion,
      );
    } else {
      onCreateGoal(title.trim() || "Mon objectif de lecture", selectedBookNrs, chosenVersion);
    }
    setEditingGoalId(null);
    setTitle("");
    setSelectedBookNrs([]);
    setBookFilter("");
    setView("list");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Objectifs de lecture"
    >
      <div
        className="flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-3xl border sm:max-w-2xl sm:rounded-3xl"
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
            {view === "create" ? (
              <button
                type="button"
                onClick={() => setView("list")}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"
                style={{ backgroundColor: "var(--bg-secondary)" }}
                aria-label="Retour"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            ) : (
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{ backgroundColor: "var(--green-soft)", color: "var(--green)" }}
              >
                <Target className="h-4 w-4" />
              </span>
            )}
            <div>
              <h2 className="text-base font-bold leading-tight">
                {view === "create"
                  ? editingGoalId
                    ? "Modifier l'objectif"
                    : "Créer un objectif de lecture"
                  : "Objectifs de lecture"}
              </h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                Reprise exacte même si tu vas lire d&apos;autres versets ailleurs • 100 % local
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

        {/* Vue Liste */}
        {view === "list" && (
          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            <button
              type="button"
              onClick={() => openCreateForm("", [])}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-bold transition-transform hover:opacity-90 active:scale-[0.99]"
              style={{
                backgroundColor: "var(--inverse-bg)",
                color: "var(--inverse-fg)",
              }}
            >
              <Plus className="h-4 w-4" />
              <span>Nouvel objectif personnalisé</span>
            </button>

            {goals.length === 0 ? (
              <div
                className="space-y-4 rounded-2xl border p-5 text-center"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <div>
                  <p className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                    Aucun objectif créé pour l&apos;instant
                  </p>
                  <p
                    className="mx-auto mt-1 max-w-md text-xs leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Choisis ce que tu veux lire (toute la Bible, Nouveau Testament, Psaumes ou une
                    sélection libre). Ton point d&apos;arrêt reste mémorisé indépendamment de tes
                    autres lectures !
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {GOAL_PRESETS.slice(0, 4).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => openCreateForm(preset.title, preset.bookNrs)}
                      className="rounded-xl border p-3 text-left transition-colors hover:border-white/30"
                      style={{
                        backgroundColor: "var(--bg-elevated)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <div className="text-xs font-bold" style={{ color: "var(--text-primary)" }}>
                        {preset.title}
                      </div>
                      <div className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                        {preset.subtitle}
                      </div>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => openCreateForm("", [])}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border px-4 text-xs font-bold transition-colors hover:bg-white/10"
                  style={{
                    borderColor: "var(--green)",
                    color: "var(--green)",
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Choisir mes propres livres (sélection libre)</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {goals.map((goal) => {
                  const total = getGoalTotalChapters(goal, books);
                  const done = getGoalCompletedCount(goal, books);
                  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
                  const isActive = goal.id === activeGoalId;
                  const isCompleted = total > 0 && done >= total;
                  const savedBookName = getBookNameFromList(books, goal.currentBookNr);

                  return (
                    <div
                      key={goal.id}
                      className="rounded-2xl border p-4 transition-colors"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: isActive ? "var(--green)" : "var(--border-subtle)",
                      }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate text-sm font-bold">{goal.title}</h3>
                            {goal.versionId && (
                              <span
                                className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase"
                                style={{
                                  backgroundColor: "var(--bg-secondary)",
                                  color: "var(--text-secondary)",
                                }}
                              >
                                {versions.find((v) => v.id === goal.versionId)?.short_name ??
                                  goal.versionId.toUpperCase()}
                              </span>
                            )}
                            {isCompleted ? (
                              <span
                                className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                style={{
                                  backgroundColor: "var(--green-soft)",
                                  color: "var(--green)",
                                }}
                              >
                                Terminé ✓
                              </span>
                            ) : (
                              isActive && (
                                <span
                                  className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                  style={{
                                    backgroundColor: "var(--green-soft)",
                                    color: "var(--green)",
                                  }}
                                >
                                  En cours
                                </span>
                              )
                            )}
                          </div>
                          <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                            {goal.bookNrs.length} livre{goal.bookNrs.length > 1 ? "s" : ""} •
                            Arrêté à :{" "}
                            <strong style={{ color: "var(--text-primary)" }}>
                              {savedBookName} {goal.currentChapter}
                            </strong>
                          </p>
                        </div>

                        <span
                          className="shrink-0 text-xs font-bold tabular-nums"
                          style={{ color: "var(--green)" }}
                        >
                          {done}/{total} ({pct}%)
                        </span>
                      </div>

                      <div
                        className="mt-2.5 h-2 w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: "var(--bg-secondary)" }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${pct}%`, backgroundColor: "var(--green)" }}
                        />
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectGoal(goal.id);
                            onClose();
                          }}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-bold transition-transform hover:opacity-90 active:scale-95"
                          style={{
                            backgroundColor: isActive ? "var(--green)" : "var(--inverse-bg)",
                            color: isActive ? "#ffffff" : "var(--inverse-fg)",
                          }}
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span>
                            Reprendre {savedBookName} {goal.currentChapter}
                          </span>
                        </button>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditForm(goal)}
                            className="inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold hover:bg-white/10"
                            style={{
                              borderColor: "var(--border-subtle)",
                              color: "var(--text-primary)",
                            }}
                            title="Modifier le nom ou les livres de cet objectif"
                          >
                            <Pencil className="h-3 w-3" />
                            <span className="hidden sm:inline">Modifier</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (confirmResetId === goal.id) {
                                onResetGoal(goal.id);
                                setConfirmResetId(null);
                              } else {
                                setConfirmResetId(goal.id);
                                setConfirmDeleteId(null);
                              }
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold hover:bg-white/10"
                            style={{
                              borderColor:
                                confirmResetId === goal.id
                                  ? "var(--accent)"
                                  : "var(--border-subtle)",
                              color:
                                confirmResetId === goal.id
                                  ? "var(--accent)"
                                  : "var(--text-secondary)",
                            }}
                            title="Recommencer cet objectif à zéro"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>{confirmResetId === goal.id ? "Confirmer ?" : "Réinit."}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (confirmDeleteId === goal.id) {
                                onDeleteGoal(goal.id);
                                setConfirmDeleteId(null);
                              } else {
                                setConfirmDeleteId(goal.id);
                                setConfirmResetId(null);
                              }
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold hover:bg-white/10"
                            style={{
                              borderColor:
                                confirmDeleteId === goal.id
                                  ? "var(--accent)"
                                  : "var(--border-subtle)",
                              color:
                                confirmDeleteId === goal.id
                                  ? "var(--accent)"
                                  : "var(--text-secondary)",
                            }}
                            title="Supprimer cet objectif"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>{confirmDeleteId === goal.id ? "Supprimer ?" : ""}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Vue Création */}
        {view === "create" && (
          <form onSubmit={handleSubmitCreate} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {/* Choix de la version de la Bible pour cet objectif */}
              <div>
                <div
                  className="mb-2 text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  Version de la Bible pour cet objectif
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {versions.map((v) => {
                    const active = v.id === selectedVersionId;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setSelectedVersionId(v.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors"
                        style={{
                          backgroundColor: active ? "var(--green-soft)" : "var(--bg-canvas)",
                          borderColor: active ? "var(--green)" : "var(--border-subtle)",
                          color: active ? "var(--text-primary)" : "var(--text-secondary)",
                        }}
                        title={v.name}
                      >
                        {active && <Check className="h-3 w-3" style={{ color: "var(--green)" }} />}
                        <span>{v.short_name}</span>
                        <span className="text-[10px] font-semibold uppercase opacity-60">
                          {v.language}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Modèles rapides */}
              <div>
                <div
                  className="mb-2 text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  Modèles rapides
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {GOAL_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setTitle(preset.title);
                        setSelectedBookNrs([...preset.bookNrs]);
                      }}
                      className="rounded-xl border px-2.5 py-2 text-left transition-colors hover:border-white/30"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <div className="truncate text-[11px] font-bold">{preset.title}</div>
                      <div className="truncate text-[10px]" style={{ color: "var(--text-muted)" }}>
                        {preset.bookNrs.length} livre{preset.bookNrs.length > 1 ? "s" : ""}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Nom libre */}
              <div>
                <label
                  htmlFor="goal-title-input"
                  className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  Nom de l&apos;objectif
                </label>
                <input
                  id="goal-title-input"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex. Tous les Psaumes, Nouveau Testament 2026..."
                  className="h-10 w-full rounded-xl border px-3.5 text-sm outline-none focus:border-white/40"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>

              {/* Sélection des livres */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Choisir les livres ({selectedBookNrs.length}/66)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: "Tout (66)", nrs: effectiveBooks.map((b) => b.book_nr) },
                      { label: "AT (39)", nrs: atBooks.map((b) => b.book_nr) },
                      { label: "NT (27)", nrs: ntBooks.map((b) => b.book_nr) },
                      { label: "Vider", nrs: [] },
                    ].map((btn) => (
                      <button
                        key={btn.label}
                        type="button"
                        onClick={() => setSelectedBookNrs(btn.nrs)}
                        className="rounded-full px-2.5 py-1 text-[11px] font-semibold hover:opacity-85"
                        style={{
                          backgroundColor: "var(--bg-secondary)",
                          color: "var(--text-primary)",
                        }}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Recherche rapide de livre */}
                <div
                  className="flex h-9 items-center gap-2 rounded-xl border px-3"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <Search className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
                  <input
                    type="text"
                    value={bookFilter}
                    onChange={(e) => setBookFilter(e.target.value)}
                    placeholder="Filtrer les livres (ex. Psaumes, Jean, Romains)..."
                    className="w-full bg-transparent text-xs outline-none"
                    style={{ color: "var(--text-primary)" }}
                  />
                  {bookFilter && (
                    <button
                      type="button"
                      onClick={() => setBookFilter("")}
                      style={{ color: "var(--text-muted)" }}
                      aria-label="Effacer le filtre"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Résumé visuel des livres choisis (1 à 8) */}
                {selectedBookNrs.length > 0 && selectedBookNrs.length <= 8 && (
                  <p className="text-[11px]" style={{ color: "var(--green)" }}>
                    Sélection :{" "}
                    <strong>
                      {selectedBookNrs.map((nr) => getBookNameFromList(effectiveBooks, nr)).join(", ")}
                    </strong>
                  </p>
                )}

                {/* Ancien Testament */}
                {filteredAtBooks.length > 0 && (
                  <div>
                    <div
                      className="mb-1.5 text-[11px] font-bold"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Ancien Testament
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {filteredAtBooks.map((b) => {
                        const active = selectedSet.has(b.book_nr);
                        return (
                          <button
                            key={b.book_nr}
                            type="button"
                            onClick={() => toggleBook(b.book_nr)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors"
                            style={{
                              backgroundColor: active ? "var(--green-soft)" : "var(--bg-canvas)",
                              borderColor: active ? "var(--green)" : "var(--border-subtle)",
                              color: active ? "var(--text-primary)" : "var(--text-secondary)",
                            }}
                          >
                            {active && <Check className="h-3 w-3" style={{ color: "var(--green)" }} />}
                            <span>{b.name}</span>
                            <span className="text-[10px] opacity-60">{b.chapter_count}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Nouveau Testament */}
                {filteredNtBooks.length > 0 && (
                  <div>
                    <div
                      className="mb-1.5 text-[11px] font-bold"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Nouveau Testament
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {filteredNtBooks.map((b) => {
                        const active = selectedSet.has(b.book_nr);
                        return (
                          <button
                            key={b.book_nr}
                            type="button"
                            onClick={() => toggleBook(b.book_nr)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors"
                            style={{
                              backgroundColor: active ? "var(--green-soft)" : "var(--bg-canvas)",
                              borderColor: active ? "var(--green)" : "var(--border-subtle)",
                              color: active ? "var(--text-primary)" : "var(--text-secondary)",
                            }}
                          >
                            {active && <Check className="h-3 w-3" style={{ color: "var(--green)" }} />}
                            <span>{b.name}</span>
                            <span className="text-[10px] opacity-60">{b.chapter_count}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {filteredAtBooks.length === 0 && filteredNtBooks.length === 0 && (
                  <p className="py-4 text-center text-xs" style={{ color: "var(--text-muted)" }}>
                    Aucun livre ne correspond à « {bookFilter} ».
                  </p>
                )}
              </div>
            </div>

            {/* Pied création */}
            <div
              className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <span className="text-xs font-semibold tabular-nums" style={{ color: "var(--text-secondary)" }}>
                {selectedBookNrs.length} livre{selectedBookNrs.length > 1 ? "s" : ""} •{" "}
                {selectedChaptersCount} chapitre{selectedChaptersCount > 1 ? "s" : ""}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setView("list")}
                  className="h-9 rounded-full border px-4 text-xs font-semibold hover:bg-white/10"
                  style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={selectedBookNrs.length === 0}
                  className="h-9 rounded-full px-5 text-xs font-bold transition-transform active:scale-95 disabled:opacity-40"
                  style={{
                    backgroundColor: "var(--green)",
                    color: "#ffffff",
                  }}
                >
                  {editingGoalId ? "Enregistrer les modifications" : "Créer et commencer"}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
