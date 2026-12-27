import { useEffect, useRef, useState } from "react";
import { AutoScrollMode } from "../lib/types";

interface UseAutoScrollOptions {
  enabled: boolean;
  onStop: () => void;
  mode: AutoScrollMode;
  speedPxPerSec: number;
  stopOnManual: boolean;
  nextChapterAtBottom: boolean;
  audioPlaying: boolean;
  audioDuration: number;
  playbackRate: number;
  activeAudioVerse?: number | null;
  hasExactTimestamps?: boolean;
  chapterKey: string;
  onReachBottomNext: () => void;
}

function getScrollMetrics() {
  const scroller = (document.scrollingElement || document.documentElement) as HTMLElement;
  const scrollHeight = Math.max(
    scroller?.scrollHeight ?? 0,
    document.documentElement.scrollHeight,
    document.body.scrollHeight,
  );
  const currentY = Math.max(window.scrollY || 0, scroller?.scrollTop ?? 0);
  const maxScroll = Math.max(0, scrollHeight - window.innerHeight);
  return { scroller, currentY, maxScroll };
}

function isIgnoredControlTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'button, input, select, textarea, [data-autoscroll-trigger], [data-audio-bar], [role="dialog"]',
    ),
  );
}

export function useAutoScroll({
  enabled,
  onStop,
  mode,
  speedPxPerSec,
  stopOnManual,
  nextChapterAtBottom,
  audioPlaying,
  audioDuration,
  playbackRate,
  activeAudioVerse,
  hasExactTimestamps,
  chapterKey,
  onReachBottomNext,
}: UseAutoScrollOptions) {
  const [manualPaused, setManualPaused] = useState(false);
  const [effectiveSpeed, setEffectiveSpeed] = useState(speedPxPerSec);

  const manualPausedRef = useRef(false);
  const resumeTimerRef = useRef<number | null>(null);
  const bottomTimerRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const accumRef = useRef(0);
  const lastFrameRef = useRef<number | null>(null);

  // Refs pour éviter de relancer la boucle rAF à chaque changement mineur
  const optsRef = useRef({
    onStop,
    mode,
    speedPxPerSec,
    stopOnManual,
    nextChapterAtBottom,
    audioPlaying,
    audioDuration,
    playbackRate,
    activeAudioVerse,
    hasExactTimestamps,
    onReachBottomNext,
  });
  optsRef.current = {
    onStop,
    mode,
    speedPxPerSec,
    stopOnManual,
    nextChapterAtBottom,
    audioPlaying,
    audioDuration,
    playbackRate,
    activeAudioVerse,
    hasExactTimestamps,
    onReachBottomNext,
  };

  // Réinitialise le timer de fin de chapitre quand on change de chapitre
  useEffect(() => {
    accumRef.current = 0;
    lastFrameRef.current = null;
    if (bottomTimerRef.current !== null) {
      window.clearTimeout(bottomTimerRef.current);
      bottomTimerRef.current = null;
    }
  }, [chapterKey]);

  // Détection respectueuse du scroll manuel (sans faux déclenchement tactile sur les contrôles)
  useEffect(() => {
    if (!enabled) {
      setManualPaused(false);
      manualPausedRef.current = false;
      touchStartYRef.current = null;
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
      if (bottomTimerRef.current !== null) {
        window.clearTimeout(bottomTimerRef.current);
        bottomTimerRef.current = null;
      }
      return;
    }

    const triggerManualScroll = () => {
      if (optsRef.current.stopOnManual) {
        optsRef.current.onStop();
        return;
      }
      if (bottomTimerRef.current !== null) {
        window.clearTimeout(bottomTimerRef.current);
        bottomTimerRef.current = null;
      }
      if (!manualPausedRef.current) {
        manualPausedRef.current = true;
        setManualPaused(true);
      }
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
      }
      resumeTimerRef.current = window.setTimeout(() => {
        manualPausedRef.current = false;
        setManualPaused(false);
        lastFrameRef.current = null;
        resumeTimerRef.current = null;
      }, 2500);
    };

    const onWheel = (e: WheelEvent) => {
      if (isIgnoredControlTarget(e.target)) return;
      if (Math.abs(e.deltaY) < 4) return;
      triggerManualScroll();
    };

    const onTouchStart = (e: TouchEvent) => {
      if (isIgnoredControlTarget(e.target)) {
        touchStartYRef.current = null;
        return;
      }
      touchStartYRef.current = e.touches[0]?.clientY ?? null;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (touchStartYRef.current === null || isIgnoredControlTarget(e.target)) return;
      const y = e.touches[0]?.clientY;
      if (typeof y !== "number") return;
      if (Math.abs(y - touchStartYRef.current) < 12) return;
      triggerManualScroll();
    };

    const onTouchEnd = () => {
      touchStartYRef.current = null;
    };

    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (
        e.key === "PageDown" ||
        e.key === "PageUp" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "Home" ||
        e.key === "End"
      ) {
        triggerManualScroll();
      }
    };

    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    window.addEventListener("keydown", onKey, { passive: true });

    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("keydown", onKey);
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
    };
  }, [enabled]);

  // Saut doux uniquement lors d'un grand déplacement (ex. clic/seek sur un verset éloigné)
  useEffect(() => {
    if (
      !enabled ||
      mode !== "sync_audio" ||
      !audioPlaying ||
      !activeAudioVerse ||
      manualPausedRef.current
    ) {
      return;
    }
    const el = document.getElementById(`verse-${activeAudioVerse}`);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const targetY = window.innerHeight * 0.35;
    if (Math.abs(rect.top - targetY) > window.innerHeight * 0.75) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [enabled, mode, audioPlaying, activeAudioVerse]);

  // Boucle requestAnimationFrame sub-pixel continue sur Web, Mobile et Desktop
  useEffect(() => {
    if (!enabled) {
      lastFrameRef.current = null;
      accumRef.current = 0;
      setEffectiveSpeed(speedPxPerSec);
      return;
    }

    let rafId = 0;
    let lastReportedSpeed = -1;

    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const dt = Math.min(0.1, Math.max(0, (now - lastFrameRef.current) / 1000));
      lastFrameRef.current = now;

      const o = optsRef.current;
      const { scroller, currentY, maxScroll } = getScrollMetrics();

      // Vitesse continue : suit l'audio + ajustement fin + vitesse de lecture (`playbackRate`)
      const rate = Math.max(0.5, o.playbackRate);
      let speed = o.speedPxPerSec;

      if (o.mode === "sync_audio" && o.audioPlaying) {
        const baseSyncSpeed =
          o.audioDuration > 5 && maxScroll > 0
            ? (maxScroll / o.audioDuration) * rate
            : o.speedPxPerSec * rate;
        const fineFactor = Math.max(0.4, Math.min(3.0, o.speedPxPerSec / 32));
        speed = Math.max(8, Math.min(600, baseSyncSpeed * fineFactor));

        // Ajustement fluide pour rester aligné sur le verset actif sans jamais figer le défilement
        if (o.activeAudioVerse) {
          const el = document.getElementById(`verse-${o.activeAudioVerse}`);
          if (el) {
            const rect = el.getBoundingClientRect();
            if (rect.bottom < 110) {
              speed = Math.max(4, speed * 0.2);
            } else if (rect.top > window.innerHeight * 0.58) {
              speed = Math.min(
                600,
                Math.max(speed, (rect.top - window.innerHeight * 0.35) * 1.4),
              );
            }
          }
        }
      } else if (o.audioPlaying) {
        speed = Math.max(6, Math.min(600, o.speedPxPerSec * rate));
      } else {
        speed = Math.max(6, Math.min(600, o.speedPxPerSec));
      }

      if (Math.abs(speed - lastReportedSpeed) >= 1) {
        lastReportedSpeed = speed;
        setEffectiveSpeed(Math.round(speed));
      }

      if (!manualPausedRef.current && maxScroll > 0) {
        const atBottom = currentY >= maxScroll - 3;
        if (atBottom) {
          accumRef.current = 0;
          if (!o.audioPlaying && o.nextChapterAtBottom && bottomTimerRef.current === null) {
            bottomTimerRef.current = window.setTimeout(() => {
              bottomTimerRef.current = null;
              optsRef.current.onReachBottomNext();
            }, 2000);
          }
        } else {
          if (bottomTimerRef.current !== null) {
            window.clearTimeout(bottomTimerRef.current);
            bottomTimerRef.current = null;
          }
          accumRef.current += speed * dt;
          if (accumRef.current >= 1) {
            const whole = Math.floor(accumRef.current);
            accumRef.current -= whole;
            const nextY = Math.min(maxScroll, currentY + whole);
            window.scrollTo(0, nextY);
            if (Math.abs((window.scrollY || scroller.scrollTop) - currentY) < 0.5) {
              scroller.scrollTop = nextY;
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (bottomTimerRef.current !== null) {
        window.clearTimeout(bottomTimerRef.current);
        bottomTimerRef.current = null;
      }
    };
  }, [enabled, speedPxPerSec]);

  return { manualPaused, effectiveSpeed };
}
