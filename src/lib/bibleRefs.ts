import { BOOK_NAMES_EN, BOOK_NAMES_FR } from "./goals";

export type ParsedBibleSegment =
  | { type: "text"; value: string }
  | {
      type: "ref";
      label: string;
      bookNr: number;
      chapter: number;
      verse?: number;
      verseEnd?: number;
    };

// Nombre maximal de chapitres pour chacun des 66 livres canoniques (1..=66)
const BOOK_MAX_CHAPTERS: readonly number[] = [
  50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31, 12, 8, 66, 52, 5,
  48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4, 28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3,
  6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22,
];

const EXTRA_ALIASES: Record<number, string[]> = {
  1: ["gn", "gen", "gene", "genesis"],
  2: ["ex", "exo", "exod"],
  3: ["lv", "lev"],
  4: ["nb", "num", "nbr"],
  5: ["dt", "deu", "deut"],
  6: ["jos", "josh"],
  7: ["jg", "jug", "judg", "jdg"],
  8: ["rt", "ru", "ruth"],
  9: ["1 sam", "1sam", "1 sa", "1sa", "1 s", "1s", "1er samuel", "1re samuel"],
  10: ["2 sam", "2sam", "2 sa", "2sa", "2 s", "2s", "2e samuel", "2eme samuel"],
  11: ["1 r", "1r", "1 ro", "1ro", "1 kg", "1kgs", "1 kgs", "1 ki", "1ki", "1er rois"],
  12: ["2 r", "2r", "2 ro", "2ro", "2 kg", "2kgs", "2 kgs", "2 ki", "2ki", "2e rois"],
  13: ["1 chr", "1chr", "1 ch", "1ch", "1 chron", "1chron"],
  14: ["2 chr", "2chr", "2 ch", "2ch", "2 chron", "2chron"],
  15: ["esd", "ezr"],
  16: ["neh", "ne"],
  17: ["est", "esth"],
  18: ["jb", "job"],
  19: ["ps", "psa", "psalm", "psaume", "psaumes"],
  20: ["pr", "prov", "prv", "pro"],
  21: ["eccl", "ecc", "ec", "qo", "qohelet", "qoh"],
  22: ["ct", "cant", "cantique", "cantique des cantiques", "song", "song of songs", "sos"],
  23: ["es", "is", "isa", "isaie", "esaie"],
  24: ["jer", "jr"],
  25: ["lam", "lm", "lamentations de jeremie"],
  26: ["ez", "eze", "ezek"],
  27: ["dan", "dn"],
  28: ["os", "hos", "ho"],
  29: ["jl", "joe", "joel"],
  30: ["am", "amo", "amos"],
  31: ["abd", "ob", "obad"],
  32: ["jon", "jnh", "jonah"],
  33: ["mi", "mic", "michee"],
  34: ["nah", "na"],
  35: ["hab", "hb", "habakuk", "habacuc"],
  36: ["soph", "zep", "zeph"],
  37: ["agg", "hag", "hg"],
  38: ["zach", "zec", "zech"],
  39: ["mal", "ml"],
  40: ["mt", "mat", "matt", "matth"],
  41: ["mc", "mr", "mk", "mar", "marc"],
  42: ["lc", "lk", "luc", "luke"],
  43: ["jn", "jhn", "john", "jean"],
  44: ["ac", "act", "acte", "actes", "actes des apotres", "acts of the apostles"],
  45: ["rm", "rom", "ro"],
  46: ["1 co", "1co", "1 cor", "1cor", "1 corinthien", "1ere corinthiens", "1re corinthiens"],
  47: ["2 co", "2co", "2 cor", "2cor", "2 corinthien", "2e corinthiens", "2eme corinthiens"],
  48: ["ga", "gal"],
  49: ["ep", "eph"],
  50: ["ph", "php", "phil", "phlp", "philip"],
  51: ["col", "co"],
  52: ["1 th", "1th", "1 thes", "1thess", "1 thess"],
  53: ["2 th", "2th", "2 thes", "2thess", "2 thess"],
  54: ["1 ti", "1ti", "1 tim", "1tim"],
  55: ["2 ti", "2ti", "2 tim", "2tim"],
  56: ["tt", "tit", "titus", "tite"],
  57: ["phm", "phlm", "philemon"],
  58: ["he", "heb", "hebr"],
  59: ["jc", "ja", "jac", "jas", "jam", "jacques"],
  60: ["1 p", "1p", "1 pi", "1pi", "1 pe", "1pe", "1 pet", "1pet"],
  61: ["2 p", "2p", "2 pi", "2pi", "2 pe", "2pe", "2 pet", "2pet"],
  62: ["1 jn", "1jn", "1 jhn", "1 john", "1 jean"],
  63: ["2 jn", "2jn", "2 jhn", "2 john", "2 jean"],
  64: ["3 jn", "3jn", "3 jhn", "3 john", "3 jean"],
  65: ["jd", "jud", "jude"],
  66: ["ap", "apo", "apoc", "rev", "revelations", "apocalypse"],
};

function normalizeBookToken(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[.']/g, "")
    .replace(/\biii\s+/g, "3 ")
    .replace(/\bii\s+/g, "2 ")
    .replace(/\bi\s+/g, "1 ")
    .replace(/\b1(?:er|re|ere)\s+/g, "1 ")
    .replace(/\b2(?:e|eme)\s+/g, "2 ")
    .replace(/\b3(?:e|eme)\s+/g, "3 ")
    .replace(/\s+/g, " ")
    .trim();
}

interface AliasEntry {
  key: string;
  bookNr: number;
  allowChapterOnly: boolean;
}

const BOOK_ALIAS_MAP = new Map<string, AliasEntry>();
const RAW_ALTERNATIVES: string[] = [];

function registerAlias(alias: string, bookNr: number, allowChapterOnly: boolean) {
  const norm = normalizeBookToken(alias);
  if (!norm) return;
  const existing = BOOK_ALIAS_MAP.get(norm);
  if (!existing || (!existing.allowChapterOnly && allowChapterOnly)) {
    BOOK_ALIAS_MAP.set(norm, { key: norm, bookNr, allowChapterOnly });
  }
}

for (let i = 0; i < 66; i++) {
  const bookNr = i + 1;
  const fr = BOOK_NAMES_FR[i];
  const en = BOOK_NAMES_EN[i];
  registerAlias(fr, bookNr, fr.length >= 4);
  registerAlias(en, bookNr, en.length >= 4);
  const extras = EXTRA_ALIASES[bookNr] ?? [];
  for (const ex of extras) {
    registerAlias(ex, bookNr, ex.length >= 4 && !/^\d\s/.test(ex));
  }
}

// Autoriser les noms complets avec chiffres (ex: "1 Corinthiens 13", "2 Rois 5", "1 Jean 4")
for (let i = 0; i < 66; i++) {
  const bookNr = i + 1;
  const fr = BOOK_NAMES_FR[i];
  const en = BOOK_NAMES_EN[i];
  if (/^\d/.test(fr)) registerAlias(fr, bookNr, true);
  if (/^\d/.test(en)) registerAlias(en, bookNr, true);
}

// Construire la liste triée du plus long au plus court pour la regex (avec variantes accentuées/romaines)
const aliasRegexSet = new Set<string>();
const addRegexVariant = (s: string) => {
  const trimmed = s.trim();
  if (!trimmed) return;
  aliasRegexSet.add(trimmed);
  const noAccent = trimmed.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  aliasRegexSet.add(noAccent);
  // Variantes I / II / III pour les livres numérotés
  if (/^1\s+/.test(trimmed)) {
    aliasRegexSet.add(trimmed.replace(/^1\s+/, "I "));
    aliasRegexSet.add(noAccent.replace(/^1\s+/, "I "));
  } else if (/^2\s+/.test(trimmed)) {
    aliasRegexSet.add(trimmed.replace(/^2\s+/, "II "));
    aliasRegexSet.add(noAccent.replace(/^2\s+/, "II "));
  } else if (/^3\s+/.test(trimmed)) {
    aliasRegexSet.add(trimmed.replace(/^3\s+/, "III "));
    aliasRegexSet.add(noAccent.replace(/^3\s+/, "III "));
  }
};

for (let i = 0; i < 66; i++) {
  const bookNr = i + 1;
  addRegexVariant(BOOK_NAMES_FR[i]);
  addRegexVariant(BOOK_NAMES_EN[i]);
  for (const ex of EXTRA_ALIASES[bookNr] ?? []) {
    addRegexVariant(ex);
  }
}

for (const v of aliasRegexSet) RAW_ALTERNATIVES.push(v);
RAW_ALTERNATIVES.sort((a, b) => b.length - a.length);

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
}

const BOOK_PATTERN = RAW_ALTERNATIVES.map(escapeRegex).join("|");

// Capture : (Livre)(optionnel .)(\s+)(chapitre)(optionnel :V ou ,V ou .V et plage -V2)
// Note: lookbehind évite de couper un mot comme "aJean" ; lookahead évite "Jean 300" collé à une lettre
const BIBLE_REF_REGEX = new RegExp(
  `(?<![\\p{L}\\p{N}])(${BOOK_PATTERN})\\.?\\s+(\\d{1,3})(?:\\s*([:,.])\\s*(\\d{1,3})(?:\\s*[-–—]\\s*(\\d{1,3}))?)?(?![\\p{L}\\p{N}])`,
  "giu",
);

export function parseBibleReferences(text: string): ParsedBibleSegment[] {
  if (!text) return [];
  const segments: ParsedBibleSegment[] = [];
  let lastIndex = 0;

  BIBLE_REF_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = BIBLE_REF_REGEX.exec(text)) !== null) {
    const fullMatch = match[0];
    const start = match.index;
    const rawBook = match[1];
    const chapterNum = Number.parseInt(match[2], 10);
    const hasSep = Boolean(match[3]);
    const verseNum = match[4] ? Number.parseInt(match[4], 10) : undefined;
    const verseEndNum = match[5] ? Number.parseInt(match[5], 10) : undefined;

    const entry = BOOK_ALIAS_MAP.get(normalizeBookToken(rawBook));
    if (!entry) continue;

    const maxChapters = BOOK_MAX_CHAPTERS[entry.bookNr - 1] ?? 150;
    if (!Number.isFinite(chapterNum) || chapterNum < 1 || chapterNum > maxChapters) {
      continue;
    }

    if (!hasSep && !entry.allowChapterOnly) {
      continue;
    }

    if (verseNum !== undefined && (verseNum < 1 || verseNum > 176)) {
      continue;
    }

    // Éviter de matcher un nom très court suivi d'un chapitre sans séparateur ambigu (ex. "Job 2" OK, "La" jamais)
    // Et éviter de matcher une heure ou un nombre suivi de "h"/"min"
    const afterChar = text[start + fullMatch.length] ?? "";
    if (!hasSep && afterChar && /^[:h%€$]/.test(afterChar)) {
      continue;
    }

    if (start > lastIndex) {
      segments.push({ type: "text", value: text.slice(lastIndex, start) });
    }

    segments.push({
      type: "ref",
      label: fullMatch,
      bookNr: entry.bookNr,
      chapter: chapterNum,
      verse: verseNum,
      verseEnd: verseEndNum,
    });
    lastIndex = start + fullMatch.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: "text", value: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: "text", value: text }];
}
