export type AiTierId = "fast" | "balanced" | "deep";
export type AiStudyMode = "explain" | "context" | "meditate" | "interlinear" | "custom";

export interface AiTierMeta {
  id: AiTierId;
  label: string;
  description: string;
}

export const AI_TIERS: AiTierMeta[] = [
  {
    id: "fast",
    label: "Rapide",
    description: "Explications claires et réponses rapides pour la lecture quotidienne.",
  },
  {
    id: "balanced",
    label: "Équilibré",
    description: "Idéal pour le contexte historique, la méditation et les résumés de chapitres.",
  },
  {
    id: "deep",
    label: "Approfondi",
    description: "Étude poussée, interlinéaire hébreu/grec et théologie biblique (Sela Plus).",
  },
];

export interface AiConfig {
  tier: AiTierId;
  responseLanguage: string;
  customInstructions: string;
}

export const AI_RESPONSE_LANGUAGES = [
  "Français",
  "English",
  "Español",
  "Português",
  "Deutsch",
  "العربية",
];

export const DEFAULT_AI_CONFIG: AiConfig = {
  tier: "fast",
  responseLanguage: "Français",
  customInstructions: "",
};

export function getTierMeta(id: AiTierId): AiTierMeta {
  return AI_TIERS.find((t) => t.id === id) ?? AI_TIERS[0];
}

export function parseAiConfig(raw?: string): AiConfig {
  const defaults: AiConfig = { ...DEFAULT_AI_CONFIG };
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<AiConfig>;
    if (parsed.tier === "fast" || parsed.tier === "balanced" || parsed.tier === "deep") {
      defaults.tier = parsed.tier;
    }
    if (parsed.responseLanguage && typeof parsed.responseLanguage === "string") {
      defaults.responseLanguage = parsed.responseLanguage;
    }
    if (typeof parsed.customInstructions === "string") {
      defaults.customInstructions = parsed.customInstructions;
    }
  } catch {
    // ignore corrupt JSON
  }
  return defaults;
}

export interface AiChatHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export interface AiStudyPayload {
  provider: string;
  base_url: string;
  api_key: string;
  model: string;
  temperature: number;
  mode: AiStudyMode;
  reference: string;
  version_name: string;
  passage_text: string;
  surrounding_context: string;
  user_question: string;
  language: string;
  custom_instructions: string;
  history?: AiChatHistoryItem[];
}

export interface AiStoredMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  provider?: string;
  model?: string;
  mode?: AiStudyMode;
}

export const AI_PROJECT_COLORS = [
  { id: "#3b82f6", label: "Bleu" },
  { id: "#22c55e", label: "Vert" },
  { id: "#f59e0b", label: "Ambre" },
  { id: "#a855f7", label: "Violet" },
  { id: "#ec4899", label: "Rose" },
  { id: "#06b6d4", label: "Cyan" },
] as const;

export interface AiProjectRecord {
  id: string;
  name: string;
  description: string;
  instructions: string;
  color: string;
  created_at: string;
  updated_at: string;
}

export interface AiProject {
  id: string;
  name: string;
  description: string;
  instructions: string;
  color: string;
  createdAt: string;
  updatedAt: string;
}

export function parseProjectRecord(rec: AiProjectRecord): AiProject {
  return {
    id: rec.id,
    name: rec.name || "Nouveau projet",
    description: rec.description || "",
    instructions: rec.instructions || "",
    color: rec.color || "#3b82f6",
    createdAt: rec.created_at || "",
    updatedAt: rec.updated_at || "",
  };
}

export function serializeProject(proj: AiProject): AiProjectRecord {
  return {
    id: proj.id,
    name: proj.name,
    description: proj.description,
    instructions: proj.instructions,
    color: proj.color,
    created_at: proj.createdAt,
    updated_at: proj.updatedAt,
  };
}

export interface AiConversationRecord {
  id: string;
  title: string;
  project_id: string;
  version_id: string;
  version_short: string;
  version_name: string;
  book_nr: number;
  book_name: string;
  chapter: number;
  verses_json: string;
  scope: string;
  passage_text: string;
  surrounding_context: string;
  chapter_full_text: string;
  chapter_verse_count: number;
  messages_json: string;
  created_at: string;
  updated_at: string;
}

export interface AiConversation {
  id: string;
  title: string;
  projectId: string;
  versionId: string;
  versionShort: string;
  versionName: string;
  bookNr: number;
  bookName: string;
  chapter: number;
  verses: number[];
  scope: "verses" | "chapter";
  passageText: string;
  surroundingContext: string;
  chapterFullText: string;
  chapterVerseCount: number;
  messages: AiStoredMessage[];
  createdAt: string;
  updatedAt: string;
}

export function parseConversationRecord(rec: AiConversationRecord): AiConversation {
  let verses: number[] = [];
  let messages: AiStoredMessage[] = [];
  try {
    const pv = JSON.parse(rec.verses_json || "[]");
    if (Array.isArray(pv)) {
      verses = pv.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
    }
  } catch {
    verses = [];
  }
  try {
    const pm = JSON.parse(rec.messages_json || "[]");
    if (Array.isArray(pm)) {
      messages = pm.filter(
        (m): m is AiStoredMessage =>
          Boolean(m) &&
          typeof m.id === "string" &&
          (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string",
      );
    }
  } catch {
    messages = [];
  }
  return {
    id: rec.id,
    title: rec.title || "Nouvelle conversation",
    projectId: rec.project_id || "",
    versionId: rec.version_id || "",
    versionShort: rec.version_short || "",
    versionName: rec.version_name || "",
    bookNr: rec.book_nr || 0,
    bookName: rec.book_name || "",
    chapter: rec.chapter || 0,
    verses,
    scope: rec.scope === "verses" && verses.length > 0 ? "verses" : "chapter",
    passageText: rec.passage_text || "",
    surroundingContext: rec.surrounding_context || "",
    chapterFullText: rec.chapter_full_text || "",
    chapterVerseCount: rec.chapter_verse_count || 0,
    messages,
    createdAt: rec.created_at || "",
    updatedAt: rec.updated_at || "",
  };
}

export function serializeConversation(conv: AiConversation): AiConversationRecord {
  return {
    id: conv.id,
    title: conv.title,
    project_id: conv.projectId || "",
    version_id: conv.versionId,
    version_short: conv.versionShort,
    version_name: conv.versionName,
    book_nr: conv.bookNr,
    book_name: conv.bookName,
    chapter: conv.chapter,
    verses_json: JSON.stringify(conv.verses),
    scope: conv.scope,
    passage_text: conv.passageText,
    surrounding_context: conv.surroundingContext,
    chapter_full_text: conv.chapterFullText,
    chapter_verse_count: conv.chapterVerseCount,
    messages_json: JSON.stringify(conv.messages),
    created_at: conv.createdAt,
    updated_at: conv.updatedAt,
  };
}

export interface AiStudyResult {
  content: string;
  model: string;
  provider: string;
}

export interface AiTestPayload {
  provider: string;
  base_url: string;
  api_key: string;
  model: string;
}

export interface AiTestResult {
  ok: boolean;
  message: string;
  models: string[];
}
