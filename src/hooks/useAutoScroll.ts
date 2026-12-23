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
    if (bottomTimerRef.current !== null) {
      window.clearTimeout(bottomTimerRef.current);
      bottomTimerRef.current = null;
    }
  }, [chapterKey]);

  // Détection respectueuse du scroll manuel
  useEffect(() => {
    if (!enabled) {
      setManualPaused(false);
      manualPausedRef.current = false;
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

    window.addEventListener("wheel", triggerManualScroll, { passive: true });
    window.addEventListener("touchmove", triggerManualScroll, { passive: true });
    window.addEventListener("keydown", onKey, { passive: true });

    return () => {
      window.removeEventListener("wheel", triggerManualScroll);
      window.removeEventListener("touchmove", triggerManualScroll);
      window.removeEventListener("keydown", onKey);
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
    };
  }, [enabled]);

  // Suivi exact par verset quand le chapitre possède des horodatages `verse_timestamps`
  useEffect(() => {
    if (
      !enabled ||
      mode !== "sync_audio" ||
      !audioPlaying ||
      !hasExactTimestamps ||
      !activeAudioVerse ||
      manualPausedRef.current
    ) {
      return;
    }
    const el = document.getElementById(`verse-${activeAudioVerse}`);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < 110 || rect.bottom > window.innerHeight - 160) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [enabled, mode, audioPlaying, hasExactTimestamps, activeAudioVerse]);

  // Boucle requestAnimationFrame sub-pixel ultra fluide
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
      const dt = Math.min(0.1, (now - lastFrameRef.current) / 1000);
      lastFrameRef.current = now;

      const o = optsRef.current;

      // En mode synchronisé exact avec horodatages versets, le suivi par verset gère le scroll
      if (
        o.mode === "sync_audio" &&
        o.audioPlaying &&
        o.hasExactTimestamps &&
        o.activeAudioVerse
      ) {
        accumRef.current = 0;
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      const maxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );

      // Calcule la vitesse effective : l'accélération audio (`playbackRate`) accélère aussi le défilement dans tous les modes
      let speed = o.speedPxPerSec;
      const rate = Math.max(0.5, o.playbackRate);
      if (o.mode === "sync_audio" && o.audioPlaying && o.audioDuration > 5 && maxScroll > 0) {
        const baseSyncSpeed = (maxScroll / o.audioDuration) * rate;
        const fineFactor = Math.max(0.5, Math.min(2.5, o.speedPxPerSec / 32));
        speed = Math.max(6, Math.min(600, baseSyncSpeed * fineFactor));
      } else if (o.audioPlaying) {
        speed = Math.max(6, Math.min(600, o.speedPxPerSec * rate));
      }

      if (Math.abs(speed - lastReportedSpeed) >= 1) {
        lastReportedSpeed = speed;
        setEffectiveSpeed(Math.round(speed));
      }

      if (!manualPausedRef.current && maxScroll > 0) {
        const atBottom = window.scrollY >= maxScroll - 3;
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
            window.scrollBy(0, whole);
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
