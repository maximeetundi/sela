import { VerseItem, VerseTimestamp } from "./types";

export interface ResolvedVerseTiming {
  verse: number;
  startSec: number;
  endSec: number;
  exact: boolean;
}

/**
 * Estime la durée relative parlée d'un verset (longueur + pauses de ponctuation)
 * afin d'offrir un saut rapide et fiable même sans horodatages pré-calculés.
 */
function spokenWeight(text: string): number {
  const clean = text.trim();
  if (!clean) return 16;
  const strongPauses = (clean.match(/[.!?;:]/g) ?? []).length;
  const lightPauses = (clean.match(/[,—–]/g) ?? []).length;
  return clean.length + strongPauses * 8 + lightPauses * 4 + 16;
}

/**
 * Résout les horodatages d'un chapitre en mode hybride :
 * 1) Utilise en priorité les horodatages exacts stockés dans SQLite (`verse_timestamps`).
 * 2) Sinon, calcule une estimation proportionnelle à partir de la durée réelle du MP3.
 */
export function resolveChapterVerseTimings(
  verses: VerseItem[],
  duration: number,
  exactTimestamps?: VerseTimestamp[],
): ResolvedVerseTiming[] {
  if (verses.length === 0) return [];

  if (exactTimestamps && exactTimestamps.length > 0) {
    const sorted = [...exactTimestamps].sort((a, b) => a.verse - b.verse);
    return sorted.map((ts, idx) => {
      const startSec = Math.max(0, ts.start_ms / 1000);
      const nextStart =
        idx + 1 < sorted.length ? Math.max(startSec, sorted[idx + 1].start_ms / 1000) : duration;
      const endSec = ts.end_ms > ts.start_ms ? ts.end_ms / 1000 : Math.max(startSec, nextStart);
      return { verse: ts.verse, startSec, endSec, exact: true };
    });
  }

  if (!Number.isFinite(duration) || duration <= 0) return [];

  const introSec = Math.min(3.0, duration * 0.04);
  const outroSec = Math.min(1.0, duration * 0.015);
  const usable = Math.max(1, duration - introSec - outroSec);
  const weights = verses.map((v) => spokenWeight(v.text));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;

  let accWeight = 0;
  return verses.map((v, idx) => {
    const startSec = idx === 0 ? 0 : introSec + (accWeight / totalWeight) * usable;
    accWeight += weights[idx];
    const endSec =
      idx === verses.length - 1
        ? duration
        : introSec + (accWeight / totalWeight) * usable;
    return {
      verse: v.verse,
      startSec,
      endSec: Math.max(startSec, endSec),
      exact: false,
    };
  });
}

/**
 * Calcule le temps (en secondes) auquel démarrer l'audio pour écouter à partir de `targetVerse`.
 * Ajoute une légère marge de sécurité (1,2 s) uniquement quand la position est estimée.
 */
export function getVerseSeekTime(
  verses: VerseItem[],
  duration: number,
  targetVerse: number,
  exactTimestamps?: VerseTimestamp[],
): { timeSec: number; exact: boolean } {
  const hasExact = Boolean(exactTimestamps && exactTimestamps.length > 0);
  if (targetVerse <= 1 || duration <= 0) {
    return { timeSec: 0, exact: hasExact };
  }
  const timings = resolveChapterVerseTimings(verses, duration, exactTimestamps);
  const hit =
    timings.find((t) => t.verse === targetVerse) ??
    timings.find((t) => t.verse >= targetVerse) ??
    timings[timings.length - 1];
  if (!hit) {
    return { timeSec: 0, exact: false };
  }
  const timeSec = hit.exact ? Math.max(0, hit.startSec - 0.1) : Math.max(0, hit.startSec - 1.2);
  return {
    timeSec: Math.min(Math.max(0, duration - 0.5), timeSec),
    exact: hit.exact,
  };
}

/**
 * Retourne le verset en cours de lecture pour un `currentTime` donné.
 */
export function getActiveVerseAtTime(
  timings: ResolvedVerseTiming[],
  currentTime: number,
): { verse: number; exact: boolean } | null {
  if (timings.length === 0 || currentTime < 0) return null;
  let chosen = timings[0];
  for (const t of timings) {
    if (currentTime + 0.15 >= t.startSec) {
      chosen = t;
    } else {
      break;
    }
  }
  return { verse: chosen.verse, exact: chosen.exact };
}
