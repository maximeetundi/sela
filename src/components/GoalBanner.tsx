import React from "react";
import { Check, CornerUpLeft, MapPin, Target, X } from "lucide-react";
import {
  getBookNameFromList,
  getGoalCompletedCount,
  getGoalNextStep,
  getGoalTotalChapters,
  goalChapterKey,
} from "../lib/goals";
import { BookInfo, ReadingGoal } from "../lib/types";
import { useI18n } from "../lib/i18n";

interface GoalBannerProps {
  goal: ReadingGoal;
  versionShort?: string;
  books: BookInfo[];
  currentBookNr: number;
  currentChapter: number;
  onResumeGoal: () => void;
  onCompleteAndNext: () => void;
  onToggleChapterDone: () => void;
  onSetGoalPositionHere: () => void;
  onOpenGoalsModal: () => void;
  onDismissActive: () => void;
}

export const GoalBanner: React.FC<GoalBannerProps> = ({
  goal,
  versionShort,
  books,
  currentBookNr,
  currentChapter,
  onResumeGoal,
  onCompleteAndNext,
  onToggleChapterDone,
  onSetGoalPositionHere,
  onOpenGoalsModal,
  onDismissActive,
}) => {
  const { t } = useI18n();
  const total = getGoalTotalChapters(goal, books);
  const done = getGoalCompletedCount(goal, books);
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;

  const isOnGoalChapter =
    currentBookNr === goal.currentBookNr && currentChapter === goal.currentChapter;
  const savedBookName = getBookNameFromList(books, goal.currentBookNr);
  const isCurrentDone = goal.completedChapters.includes(
    goalChapterKey(goal.currentBookNr, goal.currentChapter),
  );
  const nextStep = getGoalNextStep(goal, books);
  const isCurrentBookInGoal = goal.bookNrs.includes(currentBookNr);

  return (
    <div
      className="border-b px-3 py-2 sm:px-6 lg:px-10"
      style={{
        backgroundColor: isOnGoalChapter ? "var(--bg-elevated)" : "var(--green-soft)",
        borderColor: isOnGoalChapter ? "var(--border-subtle)" : "var(--green)",
      }}
    >
      <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-2">
        {/* Gauche : Titre + Progression ou info de détour */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <Target className="h-4 w-4 shrink-0" style={{ color: "var(--green)" }} />

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="truncate font-bold" style={{ color: "var(--text-primary)" }}>
                {goal.title}
              </span>
              {versionShort && (
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {versionShort}
                </span>
              )}
              <span
                className="font-semibold tabular-nums"
                style={{ color: "var(--green)" }}
              >
                {done}/{total} ({pct}%)
              </span>
              {!isOnGoalChapter && (
                <span style={{ color: "var(--text-secondary)" }}>
                  — {t("goals.stoppedAt")} <strong>{savedBookName} {goal.currentChapter}</strong>
                </span>
              )}
            </div>

            {isOnGoalChapter && (
              <div
                className="mt-1 h-1 w-32 max-w-full overflow-hidden rounded-full sm:w-44"
                style={{ backgroundColor: "var(--bg-secondary)" }}
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${pct}%`, backgroundColor: "var(--green)" }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Droite : Actions */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {isOnGoalChapter ? (
            <>
              <button
                type="button"
                onClick={onToggleChapterDone}
                className="inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold transition-colors hover:bg-white/10"
                style={{
                  borderColor: isCurrentDone ? "var(--green)" : "var(--border-subtle)",
                  color: isCurrentDone ? "var(--green)" : "var(--text-secondary)",
                }}
                title={isCurrentDone ? t("goals.uncheckTip") : t("goals.markDone")}
              >
                <Check className="h-3 w-3" />
                <span className="hidden sm:inline">{isCurrentDone ? t("goals.done") : t("goals.markDone")}</span>
              </button>
              <button
                type="button"
                onClick={onCompleteAndNext}
                className="inline-flex h-7 items-center gap-1 rounded-full px-3 text-[11px] font-bold text-white transition-transform hover:opacity-90 active:scale-95"
                style={{ backgroundColor: "var(--green)" }}
              >
                <span>
                  {nextStep ? (isCurrentDone ? t("goals.next") : t("goals.doneNext")) : t("goals.finish")}
                </span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onResumeGoal}
                className="inline-flex h-7 items-center gap-1 rounded-full px-3 text-[11px] font-bold text-white transition-transform hover:opacity-90 active:scale-95"
                style={{ backgroundColor: "var(--green)" }}
              >
                <CornerUpLeft className="h-3 w-3" />
                <span>
                  {t("goals.resume", { ref: `${savedBookName} ${goal.currentChapter}` })}
                </span>
              </button>
              {isCurrentBookInGoal && (
                <button
                  type="button"
                  onClick={onSetGoalPositionHere}
                  className="inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold hover:bg-white/10"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--bg-elevated)",
                    color: "var(--text-primary)",
                  }}
                  title={t("goals.moveHereTip")}
                >
                  <MapPin className="h-3 w-3" />
                  <span className="hidden sm:inline">{t("goals.moveHere")}</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={onOpenGoalsModal}
            className="h-7 rounded-full border px-2.5 text-[11px] font-semibold hover:bg-white/10"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "var(--bg-canvas)",
              color: "var(--text-primary)",
            }}
          >
            {t("nav.goals")}
          </button>

          <button
            type="button"
            onClick={onDismissActive}
            className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10"
            style={{ color: "var(--text-secondary)" }}
            title={t("goals.hideBannerTip")}
            aria-label={t("goals.hideBannerTip")}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
