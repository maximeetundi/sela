import { BookInfo, ReadingGoal } from "./types";

export interface GoalPreset {
  id: string;
  title: string;
  subtitle: string;
  bookNrs: number[];
}

const range = (start: number, end: number): number[] =>
  Array.from({ length: end - start + 1 }, (_, i) => start + i);

export const GOAL_PRESETS: GoalPreset[] = [
  {
    id: "whole-bible",
    title: "Toute la Bible",
    subtitle: "66 livres (AT + NT)",
    bookNrs: range(1, 66),
  },
  {
    id: "nt",
    title: "Nouveau Testament",
    subtitle: "27 livres (Matthieu à Apocalypse)",
    bookNrs: range(40, 66),
  },
  {
    id: "at",
    title: "Ancien Testament",
    subtitle: "39 livres (Genèse à Malachie)",
    bookNrs: range(1, 39),
  },
  {
    id: "psalms",
    title: "Tous les Psaumes",
    subtitle: "150 chapitres de prière et louange",
    bookNrs: [19],
  },
  {
    id: "gospels",
    title: "Les 4 Évangiles",
    subtitle: "Matthieu, Marc, Luc, Jean",
    bookNrs: [40, 41, 42, 43],
  },
  {
    id: "paul",
    title: "Épîtres de Paul",
    subtitle: "13 lettres (Romains à Philémon)",
    bookNrs: range(45, 57),
  },
  {
    id: "wisdom",
    title: "Poétiques & Sagesse",
    subtitle: "Job, Psaumes, Proverbes, Eccl., Cant.",
    bookNrs: [18, 19, 20, 21, 22],
  },
  {
    id: "pentateuch",
    title: "Pentateuque",
    subtitle: "Genèse à Deutéronome",
    bookNrs: [1, 2, 3, 4, 5],
  },
];

export const BOOK_NAMES_FR: readonly string[] = [
  "Genèse", "Exode", "Lévitique", "Nombres", "Deutéronome",
  "Josué", "Juges", "Ruth", "1 Samuel", "2 Samuel",
  "1 Rois", "2 Rois", "1 Chroniques", "2 Chroniques", "Esdras",
  "Néhémie", "Esther", "Job", "Psaumes", "Proverbes",
  "Ecclésiaste", "Cantique des cantiques", "Ésaïe", "Jérémie", "Lamentations",
  "Ézéchiel", "Daniel", "Osée", "Joël", "Amos",
  "Abdias", "Jonas", "Michée", "Nahum", "Habacuc",
  "Sophonie", "Aggée", "Zacharie", "Malachie",
  "Matthieu", "Marc", "Luc", "Jean", "Actes",
  "Romains", "1 Corinthiens", "2 Corinthiens", "Galates", "Éphésiens",
  "Philippiens", "Colossiens", "1 Thessaloniciens", "2 Thessaloniciens", "1 Timothée",
  "2 Timothée", "Tite", "Philémon", "Hébreux", "Jacques",
  "1 Pierre", "2 Pierre", "1 Jean", "2 Jean", "3 Jean",
  "Jude", "Apocalypse",
];

export const BOOK_NAMES_EN: readonly string[] = [
  "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy",
  "Joshua", "Judges", "Ruth", "1 Samuel", "2 Samuel",
  "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra",
  "Nehemiah", "Esther", "Job", "Psalms", "Proverbs",
  "Ecclesiastes", "Song of Solomon", "Isaiah", "Jeremiah", "Lamentations",
  "Ezekiel", "Daniel", "Hosea", "Joel", "Amos",
  "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk",
  "Zephaniah", "Haggai", "Zechariah", "Malachi",
  "Matthew", "Mark", "Luke", "John", "Acts",
  "Romans", "1 Corinthians", "2 Corinthians", "Galatians", "Ephesians",
  "Philippians", "Colossians", "1 Thessalonians", "2 Thessalonians", "1 Timothy",
  "2 Timothy", "Titus", "Philemon", "Hebrews", "James",
  "1 Peter", "2 Peter", "1 John", "2 John", "3 John",
  "Jude", "Revelation",
];

function normalizeSearch(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function matchesBookSearch(book: BookInfo, query: string): boolean {
  const q = normalizeSearch(query);
  if (!q) return true;
  const idx = book.book_nr - 1;
  const candidates = [book.name, BOOK_NAMES_FR[idx] ?? "", BOOK_NAMES_EN[idx] ?? ""];
  return candidates.some((c) => normalizeSearch(c).includes(q));
}

export function goalChapterKey(bookNr: number, chapter: number): string {
  return `${bookNr}:${chapter}`;
}

export function getBookNameFromList(books: BookInfo[], bookNr: number): string {
  return books.find((b) => b.book_nr === bookNr)?.name ?? `Livre ${bookNr}`;
}

export function getGoalTotalChapters(goal: ReadingGoal, books: BookInfo[]): number {
  const map = new Map(books.map((b) => [b.book_nr, b.chapter_count]));
  return goal.bookNrs.reduce((sum, nr) => sum + (map.get(nr) ?? 0), 0);
}

export function getGoalCompletedCount(goal: ReadingGoal, books: BookInfo[]): number {
  const allowed = new Set(goal.bookNrs);
  const map = new Map(books.map((b) => [b.book_nr, b.chapter_count]));
  const seen = new Set<string>();
  for (const key of goal.completedChapters) {
    const [bStr, cStr] = key.split(":");
    const bNr = Number(bStr);
    const chNr = Number(cStr);
    const maxCh = map.get(bNr) ?? 0;
    if (allowed.has(bNr) && chNr >= 1 && (maxCh === 0 || chNr <= maxCh)) {
      seen.add(key);
    }
  }
  return seen.size;
}

export function getGoalNextStep(
  goal: ReadingGoal,
  books: BookInfo[],
  fromBookNr?: number,
  fromChapter?: number,
): { bookNr: number; chapter: number } | null {
  const bNr = fromBookNr ?? goal.currentBookNr;
  const chNr = fromChapter ?? goal.currentChapter;
  const idx = goal.bookNrs.indexOf(bNr);
  if (idx === -1) {
    return goal.bookNrs.length > 0 ? { bookNr: goal.bookNrs[0], chapter: 1 } : null;
  }
  const book = books.find((b) => b.book_nr === bNr);
  const chCount = book?.chapter_count ?? chNr;
  if (chNr < chCount) {
    return { bookNr: bNr, chapter: chNr + 1 };
  }
  if (idx + 1 < goal.bookNrs.length) {
    return { bookNr: goal.bookNrs[idx + 1], chapter: 1 };
  }
  return null;
}

export function createReadingGoal(
  title: string,
  bookNrs: number[],
  versionId?: string,
): ReadingGoal {
  const sorted = Array.from(new Set(bookNrs.filter((n) => n >= 1 && n <= 66))).sort((a, b) => a - b);
  const now = new Date().toISOString();
  const cleanTitle = title.trim() || "Mon objectif de lecture";
  return {
    id: `goal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    versionId,
    bookNrs: sorted,
    currentBookNr: sorted[0] ?? 1,
    currentChapter: 1,
    completedChapters: [],
    createdAt: now,
    updatedAt: now,
  };
}
