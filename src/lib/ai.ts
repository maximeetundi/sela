export type AiProviderId =
  | "ollama"
  | "lmstudio"
  | "gemini"
  | "openai"
  | "anthropic"
  | "mistral"
  | "groq"
  | "openrouter"
  | "custom";

export type AiStudyMode = "explain" | "context" | "meditate" | "interlinear" | "custom";

export interface AiProviderProfile {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
}

export interface AiConfig {
  activeProvider: AiProviderId;
  profiles: Record<AiProviderId, AiProviderProfile>;
  responseLanguage: string;
  customInstructions: string;
}

export interface AiProviderMeta {
  id: AiProviderId;
  label: string;
  kind: "local" | "cloud";
  defaultBaseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  requiresKey: boolean;
  hint: string;
}

export const AI_PROVIDERS: AiProviderMeta[] = [
  {
    id: "ollama",
    label: "Ollama",
    kind: "local",
    defaultBaseUrl: "http://127.0.0.1:11434",
    defaultModel: "llama3.2",
    suggestedModels: ["llama3.2", "mistral", "qwen2.5:7b", "gemma2:9b", "phi3"],
    requiresKey: false,
    hint: "100 % privé et hors-ligne sur ton ordinateur. Lance `ollama serve` puis clique Tester & détecter.",
  },
  {
    id: "lmstudio",
    label: "LM Studio / Local",
    kind: "local",
    defaultBaseUrl: "http://127.0.0.1:1234/v1",
    defaultModel: "",
    suggestedModels: ["local-model"],
    requiresKey: false,
    hint: "Compatible LM Studio, Jan, llama.cpp server ou tout serveur OpenAI local.",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    kind: "cloud",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-2.0-flash",
    suggestedModels: ["gemini-2.0-flash", "gemini-2.5-flash", "gemini-1.5-pro"],
    requiresKey: true,
    hint: "Rapide et très bon en français (clé gratuite possible via Google AI Studio).",
  },
  {
    id: "openai",
    label: "OpenAI",
    kind: "cloud",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    suggestedModels: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
    requiresKey: true,
    hint: "Modèles GPT d'OpenAI (clé API requise, stockée uniquement en local dans SQLite).",
  },
  {
    id: "anthropic",
    label: "Anthropic Claude",
    kind: "cloud",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-20250514",
    suggestedModels: [
      "claude-sonnet-4-20250514",
      "claude-3-5-sonnet-latest",
      "claude-3-5-haiku-latest",
    ],
    requiresKey: true,
    hint: "Excellente nuance littéraire et historique pour l'étude biblique.",
  },
  {
    id: "mistral",
    label: "Mistral AI",
    kind: "cloud",
    defaultBaseUrl: "https://api.mistral.ai/v1",
    defaultModel: "mistral-small-latest",
    suggestedModels: ["mistral-small-latest", "mistral-large-latest", "open-mistral-nemo"],
    requiresKey: true,
    hint: "Fournisseur européen, très naturel en français.",
  },
  {
    id: "groq",
    label: "Groq",
    kind: "cloud",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    suggestedModels: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "mixtral-8x7b-32768"],
    requiresKey: true,
    hint: "Inférence ultra-rapide sur modèles open-source (offre gratuite généreuse).",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    kind: "cloud",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "google/gemini-2.0-flash-exp:free",
    suggestedModels: [
      "google/gemini-2.0-flash-exp:free",
      "meta-llama/llama-3.3-70b-instruct:free",
      "anthropic/claude-3.5-sonnet",
    ],
    requiresKey: true,
    hint: "Passerelle unique donnant accès à des dizaines de modèles (dont plusieurs gratuits).",
  },
  {
    id: "custom",
    label: "Personnalisé",
    kind: "cloud",
    defaultBaseUrl: "http://127.0.0.1:8080/v1",
    defaultModel: "",
    suggestedModels: [],
    requiresKey: false,
    hint: "N'importe quel serveur compatible avec l'API OpenAI `/chat/completions`.",
  },
];

export const AI_RESPONSE_LANGUAGES = [
  "Français",
  "English",
  "Español",
  "Português",
  "Deutsch",
  "العربية",
];

function buildDefaultProfiles(): Record<AiProviderId, AiProviderProfile> {
  const out = {} as Record<AiProviderId, AiProviderProfile>;
  for (const p of AI_PROVIDERS) {
    out[p.id] = {
      baseUrl: p.defaultBaseUrl,
      apiKey: "",
      model: p.defaultModel,
      temperature: 0.4,
    };
  }
  return out;
}

export const DEFAULT_AI_CONFIG: AiConfig = {
  activeProvider: "ollama",
  profiles: buildDefaultProfiles(),
  responseLanguage: "Français",
  customInstructions: "",
};

export function getProviderMeta(id: AiProviderId): AiProviderMeta {
  return AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[0];
}

export function getActiveAiProfile(config: AiConfig): AiProviderProfile {
  return config.profiles[config.activeProvider] ?? buildDefaultProfiles()[config.activeProvider];
}

export function parseAiConfig(raw?: string): AiConfig {
  const defaults: AiConfig = {
    activeProvider: DEFAULT_AI_CONFIG.activeProvider,
    profiles: buildDefaultProfiles(),
    responseLanguage: DEFAULT_AI_CONFIG.responseLanguage,
    customInstructions: DEFAULT_AI_CONFIG.customInstructions,
  };
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<AiConfig>;
    const validIds = new Set<string>(AI_PROVIDERS.map((p) => p.id));
    if (parsed.activeProvider && validIds.has(parsed.activeProvider)) {
      defaults.activeProvider = parsed.activeProvider;
    }
    if (parsed.responseLanguage && typeof parsed.responseLanguage === "string") {
      defaults.responseLanguage = parsed.responseLanguage;
    }
    if (typeof parsed.customInstructions === "string") {
      defaults.customInstructions = parsed.customInstructions;
    }
    if (parsed.profiles && typeof parsed.profiles === "object") {
      for (const meta of AI_PROVIDERS) {
        const inc = (parsed.profiles as Partial<Record<AiProviderId, Partial<AiProviderProfile>>>)[
          meta.id
        ];
        if (inc) {
          defaults.profiles[meta.id] = {
            baseUrl: typeof inc.baseUrl === "string" ? inc.baseUrl : meta.defaultBaseUrl,
            apiKey: typeof inc.apiKey === "string" ? inc.apiKey : "",
            model: typeof inc.model === "string" ? inc.model : meta.defaultModel,
            temperature:
              typeof inc.temperature === "number" && Number.isFinite(inc.temperature)
                ? Math.max(0, Math.min(1.5, inc.temperature))
                : 0.4,
          };
        }
      }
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
