import React, { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  Compass,
  Headphones,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { VerseLookupItem } from "../lib/types";
import { useI18n } from "../lib/i18n";

interface ExploreModalProps {
  open: boolean;
  versionId: string;
  versionShortName: string;
  planProgress: Record<string, string[]>;
  onTogglePlanStep: (planId: string, stepKey: string) => void;
  onJump: (bookNr: number, chapter: number, verse?: number, autoPlay?: boolean) => void;
  onClose: () => void;
}

const DAILY_VERSES: [number, number, number, number][] = [
  [43, 3, 16, 16], // Jean 3:16
  [19, 23, 1, 3], // Psaume 23:1-3
  [50, 4, 6, 7], // Philippiens 4:6-7
  [45, 8, 28, 28], // Romains 8:28
  [23, 41, 10, 10], // Ésaïe 41:10
  [20, 3, 5, 6], // Proverbes 3:5-6
  [40, 11, 28, 29], // Matthieu 11:28-29
  [6, 1, 9, 9], // Josué 1:9
  [19, 46, 2, 2], // Psaume 46:2
  [43, 14, 27, 27], // Jean 14:27
  [45, 15, 13, 13], // Romains 15:13
  [46, 13, 4, 7], // 1 Corinthiens 13:4-7
  [24, 29, 11, 11], // Jérémie 29:11
  [19, 119, 105, 105], // Psaume 119:105
  [47, 12, 9, 9], // 2 Corinthiens 12:9
  [48, 5, 22, 23], // Galates 5:22-23
  [58, 11, 1, 1], // Hébreux 11:1
  [43, 1, 1, 5], // Jean 1:1-5
  [19, 121, 1, 2], // Psaume 121:1-2
  [40, 6, 33, 33], // Matthieu 6:33
  [59, 1, 5, 5], // Jacques 1:5
  [60, 5, 7, 7], // 1 Pierre 5:7
  [43, 8, 12, 12], // Jean 8:12
  [19, 27, 1, 1], // Psaume 27:1
  [50, 4, 13, 13], // Philippiens 4:13
  [23, 40, 31, 31], // Ésaïe 40:31
  [45, 8, 38, 39], // Romains 8:38-39
  [19, 34, 9, 9], // Psaume 34:9
  [49, 2, 8, 9], // Éphésiens 2:8-9
  [66, 21, 4, 4], // Apocalypse 21:4
];

const QUICK_CHAPTERS: { label: string; subtitle: string; book: number; ch: number }[] = [
  { label: "Psaume 23", subtitle: "L'Éternel est mon berger", book: 19, ch: 23 },
  { label: "Jean 3", subtitle: "Dieu a tant aimé le monde", book: 43, ch: 3 },
  { label: "1 Corinthiens 13", subtitle: "L'hymne à l'amour", book: 46, ch: 13 },
  { label: "Romains 8", subtitle: "Aucune condamnation", book: 45, ch: 8 },
  { label: "Matthieu 5", subtitle: "Les Béatitudes", book: 40, ch: 5 },
  { label: "Genèse 1", subtitle: "La Création", book: 1, ch: 1 },
];

const TOPICS: {
  id: string;
  label: string;
  refs: [number, number, number, number][];
}[] = [
  {
    id: "paix",
    label: "Paix",
    refs: [
      [43, 14, 27, 27],
      [50, 4, 6, 7],
      [23, 26, 3, 3],
      [19, 4, 9, 9],
      [45, 5, 1, 1],
    ],
  },
  {
    id: "foi",
    label: "Foi",
    refs: [
      [58, 11, 1, 1],
      [45, 10, 17, 17],
      [47, 5, 7, 7],
      [49, 2, 8, 9],
      [41, 11, 24, 24],
    ],
  },
  {
    id: "amour",
    label: "Amour",
    refs: [
      [43, 3, 16, 16],
      [46, 13, 4, 7],
      [62, 4, 8, 8],
      [45, 8, 38, 39],
      [43, 13, 34, 35],
    ],
  },
  {
    id: "esperance",
    label: "Espérance",
    refs: [
      [24, 29, 11, 11],
      [45, 15, 13, 13],
      [23, 40, 31, 31],
      [25, 3, 22, 23],
      [66, 21, 4, 4],
    ],
  },
  {
    id: "courage",
    label: "Courage",
    refs: [
      [6, 1, 9, 9],
      [23, 41, 10, 10],
      [19, 27, 1, 1],
      [55, 1, 7, 7],
      [50, 4, 13, 13],
    ],
  },
  {
    id: "sagesse",
    label: "Sagesse",
    refs: [
      [59, 1, 5, 5],
      [20, 3, 5, 6],
      [20, 9, 10, 10],
      [19, 119, 105, 105],
      [51, 3, 16, 16],
    ],
  },
  {
    id: "priere",
    label: "Prière",
    refs: [
      [40, 6, 9, 13],
      [52, 5, 16, 18],
      [40, 7, 7, 8],
      [24, 33, 3, 3],
      [59, 5, 16, 16],
    ],
  },
  {
    id: "pardon",
    label: "Pardon",
    refs: [
      [62, 1, 9, 9],
      [49, 4, 32, 32],
      [19, 103, 12, 12],
      [40, 6, 14, 15],
      [51, 3, 13, 13],
    ],
  },
  {
    id: "reconfort",
    label: "Réconfort",
    refs: [
      [40, 11, 28, 29],
      [19, 23, 1, 4],
      [19, 34, 19, 19],
      [47, 1, 3, 4],
      [60, 5, 7, 7],
    ],
  },
  {
    id: "louange",
    label: "Louange",
    refs: [
      [19, 100, 1, 5],
      [19, 118, 24, 24],
      [19, 150, 1, 6],
      [19, 96, 1, 3],
      [49, 5, 19, 20],
    ],
  },
];

interface ReadingPlan {
  id: string;
  title: string;
  description: string;
  steps: { key: string; label: string; book: number; ch: number }[];
}

const PLANS: ReadingPlan[] = [
  {
    id: "jean-21",
    title: "Évangile de Jean",
    description: "21 chapitres pour découvrir la vie et les paroles de Jésus.",
    steps: Array.from({ length: 21 }, (_, i) => ({
      key: `jhn-${i + 1}`,
      label: `Jour ${i + 1} — Jean ${i + 1}`,
      book: 43,
      ch: i + 1,
    })),
  },
  {
    id: "psaumes-reconfort",
    title: "Psaumes de paix et de réconfort",
    description: "10 psaumes essentiels à lire ou écouter chaque jour.",
    steps: [23, 27, 34, 42, 46, 91, 103, 121, 139, 145].map((ps, i) => ({
      key: `psa-${ps}`,
      label: `Jour ${i + 1} — Psaume ${ps}`,
      book: 19,
      ch: ps,
    })),
  },
  {
    id: "proverbes-sagesse",
    title: "10 jours de Proverbes",
    description: "Sagesse pratique pour les décisions du quotidien.",
    steps: [1, 2, 3, 4, 8, 10, 15, 16, 18, 31].map((pr, i) => ({
      key: `pro-${pr}`,
      label: `Jour ${i + 1} — Proverbes ${pr}`,
      book: 20,
      ch: pr,
    })),
  },
  {
    id: "fondamentaux",
    title: "Fondamentaux de la foi",
    description: "12 chapitres clés de l'Ancien et du Nouveau Testament.",
    steps: [
      { key: "f-1", label: "Jour 1 — Genèse 1", book: 1, ch: 1 },
      { key: "f-2", label: "Jour 2 — Exode 20", book: 2, ch: 20 },
      { key: "f-3", label: "Jour 3 — Psaume 23", book: 19, ch: 23 },
      { key: "f-4", label: "Jour 4 — Ésaïe 53", book: 23, ch: 53 },
      { key: "f-5", label: "Jour 5 — Matthieu 5", book: 40, ch: 5 },
      { key: "f-6", label: "Jour 6 — Luc 15", book: 42, ch: 15 },
      { key: "f-7", label: "Jour 7 — Jean 3", book: 43, ch: 3 },
      { key: "f-8", label: "Jour 8 — Actes 2", book: 44, ch: 2 },
      { key: "f-9", label: "Jour 9 — Romains 8", book: 45, ch: 8 },
      { key: "f-10", label: "Jour 10 — 1 Corinthiens 13", book: 46, ch: 13 },
      { key: "f-11", label: "Jour 11 — Éphésiens 6", book: 49, ch: 6 },
      { key: "f-12", label: "Jour 12 — Apocalypse 21", book: 66, ch: 21 },
    ],
  },
];

export const ExploreModal: React.FC<ExploreModalProps> = ({
  open,
  versionId,
  versionShortName,
  planProgress,
  onTogglePlanStep,
  onJump,
  onClose,
}) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<"today" | "topics" | "plans">("today");
  const [dailyVerse, setDailyVerse] = useState<VerseLookupItem | null>(null);
  const [selectedTopic, setSelectedTopic] = useState<string>(TOPICS[0].id);
  const [topicVerses, setTopicVerses] = useState<VerseLookupItem[]>([]);
  const [loadingTopic, setLoadingTopic] = useState(false);
  const [openPlanId, setOpenPlanId] = useState<string | null>(PLANS[0].id);

  const dayIndex = useMemo(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    const dayOfYear = Math.floor((now.getTime() - start.getTime()) / 86_400_000);
    return dayOfYear % DAILY_VERSES.length;
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    api
      .getVersesBatch(versionId, [DAILY_VERSES[dayIndex]])
      .then((res) => setDailyVerse(res[0] ?? null))
      .catch(() => setDailyVerse(null));
  }, [open, versionId, dayIndex]);

  useEffect(() => {
    if (!open || tab !== "topics") return;
    const topic = TOPICS.find((t) => t.id === selectedTopic) ?? TOPICS[0];
    setLoadingTopic(true);
    api
      .getVersesBatch(versionId, topic.refs)
      .then(setTopicVerses)
      .catch(() => setTopicVerses([]))
      .finally(() => setLoadingTopic(false));
  }, [open, tab, selectedTopic, versionId]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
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
          className="flex items-center justify-between border-b px-4 py-3.5"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2">
            <Compass className="h-5 w-5" style={{ color: "var(--accent)" }} />
            <div>
              <h2 className="text-base font-bold leading-tight">{t("explore.title")}</h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {t("explore.sub", { version: versionShortName })}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full"
            style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-secondary)" }}
            aria-label={t("ai.close")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Onglets */}
        <div className="px-4 pt-3">
          <div
            className="grid grid-cols-3 rounded-xl p-1"
            style={{ backgroundColor: "var(--bg-surface)" }}
          >
            {(
              [
                ["today", t("explore.tabToday")],
                ["topics", t("explore.tabTopics")],
                ["plans", t("explore.tabPlans")],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="rounded-lg py-1.5 text-xs font-semibold transition-all sm:text-sm"
                style={{
                  backgroundColor: tab === id ? "var(--bg-elevated)" : "transparent",
                  color: tab === id ? "var(--text-primary)" : "var(--text-secondary)",
                  boxShadow: tab === id ? "0 1px 4px rgba(0,0,0,0.08)" : "none",
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Contenu */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {tab === "today" && (
            <>
              {/* Verset du jour */}
              <div
                className="rounded-2xl border p-5"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                  <Sparkles className="h-3.5 w-3.5" />
                  {t("nav.dailyVerse")}
                </div>
                {dailyVerse ? (
                  <>
                    <p
                      className="font-serif-reader text-lg leading-relaxed sm:text-xl"
                      style={{ color: "var(--text-primary)" }}
                    >
                      « {dailyVerse.text} »
                    </p>
                    <p className="mt-2 text-sm font-semibold" style={{ color: "var(--blue)" }}>
                      {dailyVerse.book_name} {dailyVerse.chapter}:
                      {dailyVerse.verse_end > dailyVerse.verse_start
                        ? `${dailyVerse.verse_start}-${dailyVerse.verse_end}`
                        : dailyVerse.verse_start}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onJump(
                            dailyVerse.book_nr,
                            dailyVerse.chapter,
                            dailyVerse.verse_start,
                            false,
                          );
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: "var(--blue)" }}
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        {t("explore.readChapter")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onJump(
                            dailyVerse.book_nr,
                            dailyVerse.chapter,
                            dailyVerse.verse_start,
                            true,
                          );
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: "var(--accent)" }}
                      >
                        <Headphones className="h-3.5 w-3.5" />
                        {t("reader.listen")}
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                    {t("explore.loadingDaily")}
                  </p>
                )}
              </div>

              {/* Chapitres incontournables */}
              <div>
                <h3
                  className="mb-2.5 text-xs font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  {t("explore.keyPassages")}
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {QUICK_CHAPTERS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        onJump(item.book, item.ch);
                        onClose();
                      }}
                      className="rounded-2xl border p-3 text-left transition-colors"
                      style={{
                        backgroundColor: "var(--bg-surface)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <div className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                        {item.label}
                      </div>
                      <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        {item.subtitle}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === "topics" && (
            <>
              <div className="flex flex-wrap gap-1.5">
                {TOPICS.map((topicItem) => {
                  const active = topicItem.id === selectedTopic;
                  return (
                    <button
                      key={topicItem.id}
                      type="button"
                      onClick={() => setSelectedTopic(topicItem.id)}
                      className="rounded-full px-3 py-1.5 text-xs font-semibold transition-colors"
                      style={{
                        backgroundColor: active ? "var(--accent)" : "var(--bg-surface)",
                        color: active ? "#fff" : "var(--text-secondary)",
                      }}
                    >
                      {topicItem.label}
                    </button>
                  );
                })}
              </div>

              {loadingTopic ? (
                <div className="flex justify-center py-12">
                  <Loader2 className="h-5 w-5 animate-spin" style={{ color: "var(--accent)" }} />
                </div>
              ) : (
                <div className="space-y-2.5">
                  {topicVerses.map((v, i) => {
                    const refLabel =
                      v.verse_end > v.verse_start
                        ? `${v.book_name} ${v.chapter}:${v.verse_start}-${v.verse_end}`
                        : `${v.book_name} ${v.chapter}:${v.verse_start}`;
                    return (
                      <button
                        key={`${v.book_nr}-${v.chapter}-${v.verse_start}-${i}`}
                        type="button"
                        onClick={() => {
                          onJump(v.book_nr, v.chapter, v.verse_start);
                          onClose();
                        }}
                        className="w-full rounded-2xl border p-3.5 text-left transition-colors"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          borderColor: "var(--border-subtle)",
                        }}
                      >
                        <div className="mb-1 text-xs font-bold" style={{ color: "var(--blue)" }}>
                          {refLabel}
                        </div>
                        <p
                          className="font-serif-reader text-sm leading-relaxed sm:text-base"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {v.text}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === "plans" && (
            <div className="space-y-3">
              {PLANS.map((plan) => {
                const doneSet = new Set(planProgress[plan.id] ?? []);
                const doneCount = plan.steps.filter((s) => doneSet.has(s.key)).length;
                const pct = Math.round((doneCount / plan.steps.length) * 100);
                const isOpen = openPlanId === plan.id;

                return (
                  <div
                    key={plan.id}
                    className="overflow-hidden rounded-2xl border"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenPlanId(isOpen ? null : plan.id)}
                      className="w-full p-3.5 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold">{plan.title}</span>
                        <span className="text-xs font-semibold" style={{ color: "var(--green)" }}>
                          {doneCount}/{plan.steps.length} ({pct}%)
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                        {plan.description}
                      </p>
                      <div
                        className="mt-2 h-1.5 w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: "var(--border-subtle)" }}
                      >
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${pct}%`, backgroundColor: "var(--green)" }}
                        />
                      </div>
                    </button>

                    {isOpen && (
                      <div
                        className="border-t p-2 space-y-1 max-h-64 overflow-y-auto"
                        style={{
                          borderColor: "var(--border-subtle)",
                          backgroundColor: "var(--bg-elevated)",
                        }}
                      >
                        {plan.steps.map((step) => {
                          const checked = doneSet.has(step.key);
                          return (
                            <div
                              key={step.key}
                              className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2"
                              style={{ backgroundColor: "var(--bg-surface)" }}
                            >
                              <button
                                type="button"
                                onClick={() => onTogglePlanStep(plan.id, step.key)}
                                className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                              >
                                <span
                                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border"
                                  style={{
                                    backgroundColor: checked ? "var(--green)" : "transparent",
                                    borderColor: checked ? "var(--green)" : "var(--border-strong)",
                                    color: "#fff",
                                  }}
                                >
                                  {checked && <Check className="h-3.5 w-3.5" />}
                                </span>
                                <span
                                  className={`truncate text-xs font-medium sm:text-sm ${
                                    checked ? "line-through opacity-60" : ""
                                  }`}
                                >
                                  {step.label}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onJump(step.book, step.ch);
                                  onClose();
                                }}
                                className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                                style={{
                                  backgroundColor: "var(--blue-soft)",
                                  color: "var(--blue)",
                                }}
                              >
                                {t("explore.read")}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
