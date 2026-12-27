import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  Heart,
  Languages,
  ListTree,
  Loader2,
  Maximize2,
  Menu,
  MessageSquare,
  Minimize2,
  Minus,
  PanelLeft,
  PanelRight,
  Pencil,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  SquarePen,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import {
  AI_PROJECT_COLORS,
  AiConfig,
  AiConversation,
  AiProject,
  AiStoredMessage,
  AiStudyMode,
  getTierMeta,
  parseConversationRecord,
  parseProjectRecord,
  serializeConversation,
  serializeProject,
} from "../lib/ai";
import { api } from "../lib/api";
import { cloudApi, CloudApiError, CloudQuota, CloudSession } from "../lib/cloud";
import { parseBibleReferences } from "../lib/bibleRefs";
import { useI18n } from "../lib/i18n";

export type AiDisplayMode = "modal" | "page" | "docked" | "minimized";

interface RefClickPayload {
  bookNr: number;
  chapter: number;
  verse?: number;
  label: string;
}

export interface AiStudyTarget {
  versionId: string;
  versionShort: string;
  versionName: string;
  bookNr: number;
  bookName: string;
  chapter: number;
  verses: number[];
  passageText: string;
  surroundingContext: string;
  chapterFullText?: string;
  chapterVerseCount?: number;
}

interface AiStudyModalProps {
  target: AiStudyTarget | null;
  aiConfig: AiConfig;
  cloudSession?: CloudSession | null;
  cloudQuota?: CloudQuota | null;
  onOpenAuth?: () => void;
  onQuotaUpdated?: (quota: CloudQuota) => void;
  displayMode?: AiDisplayMode;
  activeProjectId?: string | null;
  onChangeActiveProject?: (projectId: string | null) => void;
  onChangeDisplayMode?: (mode: AiDisplayMode) => void;
  onOpenMobileMenu?: () => void;
  audioBarExpanded?: boolean;
  onOpenSettings: () => void;
  onSaveAsNote?: (target: AiStudyTarget, aiText: string) => void;
  onJumpToPassage?: (bookNr: number, chapter: number, verse?: number) => void;
  onClose: () => void;
}

function formatVerseSelection(nums: number[]): string {
  if (nums.length === 0) return "";
  const sorted = [...nums].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) end = sorted[i];
    else {
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  ranges.push(start === end ? `${start}` : `${start}-${end}`);
  return ranges.join(",");
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function buildConversationTitle(refLabel: string, prompt: string, mode: AiStudyMode): string {
  if (mode === "explain" && prompt.startsWith("Explique")) return `${refLabel} — Explication`;
  if (mode === "context" && prompt.startsWith("Présente")) return `${refLabel} — Contexte`;
  if (mode === "meditate" && prompt.startsWith("Accompagne")) return `${refLabel} — Méditation`;
  if (mode === "interlinear") {
    if (prompt.toLowerCase().includes("anglais") || prompt.toLowerCase().includes("english")) {
      return `${refLabel} — Mot à mot (EN)`;
    }
    return `${refLabel} — Original & mot à mot`;
  }
  const clean = prompt.replace(/\s+/g, " ").trim();
  if (!clean) return refLabel;
  const snippet = clean.length > 42 ? `${clean.slice(0, 42).trim()}…` : clean;
  return `${refLabel} — ${snippet}`;
}

function formatConvRef(conv: AiConversation): string {
  if (!conv.bookName) return "Conversation";
  if (conv.scope === "verses" && conv.verses.length > 0) {
    return `${conv.bookName} ${conv.chapter}:${formatVerseSelection(conv.verses)}`;
  }
  return `${conv.bookName} ${conv.chapter}`;
}

function dateGroupLabel(iso: string): "Aujourd'hui" | "Hier" | "7 derniers jours" | "Plus ancien" {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Plus ancien";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDay) / 86_400_000);
  if (diffDays <= 0) return "Aujourd'hui";
  if (diffDays === 1) return "Hier";
  if (diffDays <= 7) return "7 derniers jours";
  return "Plus ancien";
}

function renderTextWithBibleRefs(
  text: string,
  keyPrefix: string,
  onRefClick?: (ref: RefClickPayload) => void,
): React.ReactNode {
  if (!onRefClick) return text;
  const segments = parseBibleReferences(text);
  if (segments.length === 1 && segments[0].type === "text") return text;
  return segments.map((seg, idx) => {
    if (seg.type === "text") {
      return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{seg.value}</React.Fragment>;
    }
    return (
      <button
        key={`${keyPrefix}-r-${idx}`}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRefClick({
            bookNr: seg.bookNr,
            chapter: seg.chapter,
            verse: seg.verse,
            label: seg.label,
          });
        }}
        className="mx-0.5 inline-flex items-baseline gap-0.5 rounded-md px-1.5 py-0.5 text-[0.92em] font-semibold underline decoration-dotted underline-offset-2 transition-opacity hover:opacity-85"
        style={{
          backgroundColor: "var(--blue-soft)",
          color: "var(--blue)",
        }}
        title={`Ouvrir ${seg.label} dans la Bible (le chat reste accessible)`}
      >
        {seg.label}
      </button>
    );
  });
}

function renderInlineFormatting(
  text: string,
  onRefClick?: (ref: RefClickPayload) => void,
): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-semibold" style={{ color: "var(--text-primary)" }}>
          {renderTextWithBibleRefs(part.slice(2, -2), `b-${i}`, onRefClick)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={i}
          className="rounded px-1.5 py-0.5 font-mono text-[0.85em]"
          style={{
            backgroundColor: "var(--bg-secondary)",
            color: "var(--text-primary)",
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return (
      <React.Fragment key={i}>
        {renderTextWithBibleRefs(part, `p-${i}`, onRefClick)}
      </React.Fragment>
    );
  });
}

function renderRichMarkdown(
  md: string,
  onRefClick?: (ref: RefClickPayload) => void,
): React.ReactNode {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let listOrdered = false;
  let quoteLines: string[] = [];
  let tableLines: string[] = [];

  const flushTable = (keyPrefix: number) => {
    if (tableLines.length === 0) return;
    const rows = tableLines
      .map((l) =>
        l
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((c) => c.trim()),
      )
      .filter((cells) => cells.length > 0 && !cells.every((c) => /^:?-{2,}:?$/.test(c)));
    if (rows.length > 0) {
      const [header, ...body] = rows;
      blocks.push(
        <div
          key={`tbl-${keyPrefix}`}
          className="my-2.5 overflow-x-auto rounded-xl border"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead style={{ backgroundColor: "var(--bg-secondary)" }}>
              <tr>
                {header.map((cell, ci) => (
                  <th
                    key={ci}
                    className="whitespace-nowrap border-b px-3 py-2 font-bold"
                    style={{
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  >
                    {renderInlineFormatting(cell, onRefClick)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((row, ri) => (
                <tr
                  key={ri}
                  className="border-b last:border-b-0"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor:
                      ri % 2 === 1
                        ? "color-mix(in srgb, var(--bg-secondary) 35%, transparent)"
                        : "transparent",
                  }}
                >
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className="px-3 py-1.5 align-top leading-relaxed"
                      style={{ color: "var(--text-body)" }}
                    >
                      {renderInlineFormatting(cell, onRefClick)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    }
    tableLines = [];
  };

  const flushList = (keyPrefix: number) => {
    if (listItems.length === 0) return;
    if (listOrdered) {
      blocks.push(
        <ol
          key={`ol-${keyPrefix}`}
          className="my-2 list-decimal space-y-1.5 pl-5 text-[14px] leading-relaxed"
        >
          {listItems.map((it, idx) => (
            <li key={idx}>{renderInlineFormatting(it, onRefClick)}</li>
          ))}
        </ol>,
      );
    } else {
      blocks.push(
        <ul
          key={`ul-${keyPrefix}`}
          className="my-2 list-disc space-y-1.5 pl-5 text-[14px] leading-relaxed"
        >
          {listItems.map((it, idx) => (
            <li key={idx}>{renderInlineFormatting(it, onRefClick)}</li>
          ))}
        </ul>,
      );
    }
    listItems = [];
  };

  const flushQuote = (keyPrefix: number) => {
    if (quoteLines.length === 0) return;
    blocks.push(
      <blockquote
        key={`bq-${keyPrefix}`}
        className="my-2.5 rounded-r-xl border-l-2 py-1.5 pl-3 pr-2 font-serif-reader text-[14px] italic leading-relaxed"
        style={{
          borderColor: "var(--blue)",
          backgroundColor: "color-mix(in srgb, var(--blue-soft) 45%, transparent)",
          color: "var(--text-body)",
        }}
      >
        {quoteLines.map((ql, idx) => (
          <p key={idx} className={idx > 0 ? "mt-1" : ""}>
            {renderInlineFormatting(ql, onRefClick)}
          </p>
        ))}
      </blockquote>,
    );
    quoteLines = [];
  };

  lines.forEach((rawLine, i) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(i);
      flushQuote(i);
      flushTable(i);
      return;
    }
    if (line.startsWith("|") && line.includes("|", 1)) {
      flushList(i);
      flushQuote(i);
      tableLines.push(line);
      return;
    }
    if (tableLines.length > 0) flushTable(i);
    if (line.startsWith("> ") || line === ">") {
      flushList(i);
      quoteLines.push(line.replace(/^>\s?/, ""));
      return;
    }
    if (quoteLines.length > 0) flushQuote(i);

    if (line.startsWith("### ")) {
      flushList(i);
      blocks.push(
        <h3
          key={`h3-${i}`}
          className="mt-4 mb-1.5 text-[14px] font-bold"
          style={{ color: "var(--text-primary)" }}
        >
          {renderInlineFormatting(line.slice(4), onRefClick)}
        </h3>,
      );
      return;
    }
    if (line.startsWith("## ") || line.startsWith("# ")) {
      flushList(i);
      const clean = line.replace(/^#{1,3}\s+/, "");
      blocks.push(
        <h3
          key={`h2-${i}`}
          className="mt-4 mb-1.5 text-[15px] font-bold"
          style={{ color: "var(--text-primary)" }}
        >
          {renderInlineFormatting(clean, onRefClick)}
        </h3>,
      );
      return;
    }
    if (/^[-*•]\s+/.test(line)) {
      if (listItems.length > 0 && listOrdered) flushList(i);
      listOrdered = false;
      listItems.push(line.replace(/^[-*•]\s+/, ""));
      return;
    }
    if (/^\d+[.)]\s+/.test(line)) {
      if (listItems.length > 0 && !listOrdered) flushList(i);
      listOrdered = true;
      listItems.push(line.replace(/^\d+[.)]\s+/, ""));
      return;
    }
    flushList(i);
    blocks.push(
      <p key={`p-${i}`} className="my-1.5 text-[14px] leading-relaxed">
        {renderInlineFormatting(line, onRefClick)}
      </p>,
    );
  });
  flushList(lines.length);
  flushQuote(lines.length);
  flushTable(lines.length);

  return <div style={{ color: "var(--text-body)" }}>{blocks}</div>;
}

export const AiStudyModal: React.FC<AiStudyModalProps> = ({
  target,
  aiConfig,
  cloudSession = null,
  cloudQuota = null,
  onOpenAuth,
  onQuotaUpdated,
  displayMode = "modal",
  activeProjectId = null,
  onChangeActiveProject,
  onChangeDisplayMode,
  onOpenMobileMenu,
  audioBarExpanded = false,
  onOpenSettings,
  onSaveAsNote,
  onJumpToPassage,
  onClose,
}) => {
  const { lang, meta: uiLangMeta, t } = useI18n();
  const isPageMode = displayMode === "page";
  const isDockedMode = displayMode === "docked";
  const isMinimizedMode = displayMode === "minimized";
  const isModalMode = displayMode === "modal";
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [projects, setProjects] = useState<AiProject[]>([]);
  const [chatProjectId, setChatProjectId] = useState<string>(activeProjectId ?? "");
  const [projectFormOpen, setProjectFormOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<AiProject | null>(null);
  const [projName, setProjName] = useState("");
  const [projDesc, setProjDesc] = useState("");
  const [projInstructions, setProjInstructions] = useState("");
  const [projColor, setProjColor] = useState<string>(AI_PROJECT_COLORS[0].id);
  const [savingProject, setSavingProject] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [activePassage, setActivePassage] = useState<AiStudyTarget | null>(null);
  const [scope, setScope] = useState<"verses" | "chapter">("chapter");
  const [messages, setMessages] = useState<AiStoredMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedSend, setLastFailedSend] = useState<{
    prompt: string;
    mode: AiStudyMode;
    baseHistory: AiStoredMessage[];
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showPassage, setShowPassage] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingAuthSendRef = useRef<{
    prompt: string;
    mode: AiStudyMode;
    baseHistory: AiStoredMessage[];
  } | null>(null);

  const loadConversations = useCallback(async () => {
    setLoadingList(true);
    try {
      const [convRows, projRows] = await Promise.all([
        api.listAiConversations(),
        api.listAiProjects().catch(() => []),
      ]);
      setConversations(convRows.map(parseConversationRecord));
      setProjects(projRows.map(parseProjectRecord));
    } catch {
      // ignore offline load issues
    } finally {
      setLoadingList(false);
    }
  }, []);

  // Initialisation à l'ouverture sur un nouveau passage cible
  useEffect(() => {
    if (!target) {
      pendingAuthSendRef.current = null;
      return;
    }
    const initialScope = target.verses.length > 0 ? "verses" : "chapter";
    setActiveConvId(null);
    setActivePassage(target);
    setChatProjectId(activeProjectId ?? "");
    setScope(initialScope);
    setMessages([]);
    setInput("");
    setError(null);
    setLastFailedSend(null);
    pendingAuthSendRef.current = null;
    setCopiedId(null);
    setShowPassage(false);
    setMobileDrawerOpen(false);
    setEditingId(null);
    void loadConversations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, loadConversations]);

  // Raccourci Escape
  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (projectFormOpen) setProjectFormOpen(false);
        else if (editingId) setEditingId(null);
        else if (mobileDrawerOpen) setMobileDrawerOpen(false);
        else if (isModalMode) onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target, projectFormOpen, editingId, mobileDrawerOpen, isModalMode, onClose]);

  // Auto-scroll vers le dernier message
  useEffect(() => {
    if (!target) return;
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading, target]);

  // Auto-resize du textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input]);

  const projectsById = useMemo(() => {
    const map = new Map<string, AiProject>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const projectCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of conversations) {
      if (c.projectId) {
        map.set(c.projectId, (map.get(c.projectId) ?? 0) + 1);
      }
    }
    return map;
  }, [conversations]);

  const activeFilterProject = activeProjectId ? projectsById.get(activeProjectId) ?? null : null;
  const currentChatProject = chatProjectId ? projectsById.get(chatProjectId) ?? null : null;

  const filteredConversations = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return conversations.filter((c) => {
      if (activeFilterProject && c.projectId !== activeFilterProject.id) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.bookName.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
      );
    });
  }, [conversations, historySearch, activeFilterProject]);

  const groupedConversations = useMemo(() => {
    const groups: Record<
      "Aujourd'hui" | "Hier" | "7 derniers jours" | "Plus ancien",
      AiConversation[]
    > = {
      "Aujourd'hui": [],
      Hier: [],
      "7 derniers jours": [],
      "Plus ancien": [],
    };
    for (const c of filteredConversations) {
      groups[dateGroupLabel(c.updatedAt || c.createdAt)].push(c);
    }
    return (["Aujourd'hui", "Hier", "7 derniers jours", "Plus ancien"] as const)
      .map((label) => ({ label, items: groups[label] }))
      .filter((g) => g.items.length > 0);
  }, [filteredConversations]);

  // Conversation précédente matching le passage courant (pour reprise rapide)
  const matchingPreviousConv = useMemo(() => {
    if (!target || activeConvId || messages.length > 0) return null;
    const isVerseTarget = target.verses.length > 0;
    return (
      conversations.find((c) => {
        if (c.bookNr !== target.bookNr || c.chapter !== target.chapter) return false;
        if (!isVerseTarget) return true;
        return (
          c.scope === "verses" &&
          c.verses.length === target.verses.length &&
          c.verses.every((v, idx) => v === target.verses[idx])
        );
      }) ??
      conversations.find((c) => c.bookNr === target.bookNr && c.chapter === target.chapter) ??
      null
    );
  }, [target, conversations, activeConvId, messages.length]);

  if (!target || !activePassage) return null;

  const tierMeta = getTierMeta(aiConfig.tier);
  const tokensRemainingLabel = cloudQuota
    ? `${Math.round(cloudQuota.monthly_tokens_remaining / 1000)}k tok.`
    : null;
  const canSwitchScope =
    activePassage.verses.length > 0 && Boolean(activePassage.chapterFullText);
  const isChapterScope = scope === "chapter" || activePassage.verses.length === 0;
  const activePassageText = isChapterScope
    ? activePassage.chapterFullText || activePassage.passageText
    : activePassage.passageText;
  const activeContext = isChapterScope ? "" : activePassage.surroundingContext;
  const refLabel = isChapterScope
    ? `${activePassage.bookName} ${activePassage.chapter}`
    : `${activePassage.bookName} ${activePassage.chapter}:${formatVerseSelection(activePassage.verses)}`;
  const apiReference = isChapterScope
    ? `${activePassage.bookName} ${activePassage.chapter} (chapitre entier${
        activePassage.chapterVerseCount ? `, ${activePassage.chapterVerseCount} versets` : ""
      })`
    : refLabel;

  const isDifferentFromCurrentReader =
    activePassage.bookNr !== target.bookNr || activePassage.chapter !== target.chapter;

  const startNewConversation = () => {
    const initialScope = target.verses.length > 0 ? "verses" : "chapter";
    setActiveConvId(null);
    setActivePassage(target);
    setChatProjectId(activeFilterProject?.id ?? "");
    setScope(initialScope);
    setMessages([]);
    setInput("");
    setError(null);
    setLastFailedSend(null);
    pendingAuthSendRef.current = null;
    setShowPassage(false);
    setMobileDrawerOpen(false);
    setTimeout(() => textareaRef.current?.focus(), 40);
  };

  const selectConversation = (conv: AiConversation) => {
    if (loading) return;
    pendingAuthSendRef.current = null;
    setActiveConvId(conv.id);
    setChatProjectId(conv.projectId || "");
    setActivePassage({
      versionId: conv.versionId || target.versionId,
      versionShort: conv.versionShort || target.versionShort,
      versionName: conv.versionName || target.versionName,
      bookNr: conv.bookNr || target.bookNr,
      bookName: conv.bookName || target.bookName,
      chapter: conv.chapter || target.chapter,
      verses: conv.verses,
      passageText: conv.passageText,
      surroundingContext: conv.surroundingContext,
      chapterFullText: conv.chapterFullText || undefined,
      chapterVerseCount: conv.chapterVerseCount || undefined,
    });
    setScope(conv.scope);
    setMessages(conv.messages);
    setError(null);
    setLastFailedSend(null);
    setShowPassage(false);
    setMobileDrawerOpen(false);
  };

  const handleSelectSidebarProject = (projectId: string | null) => {
    onChangeActiveProject?.(projectId);
    if (!activeConvId && messages.length === 0) {
      setChatProjectId(projectId ?? "");
    }
  };

  const openCreateProjectForm = () => {
    setEditingProject(null);
    setProjName("");
    setProjDesc("");
    setProjInstructions("");
    setProjColor(AI_PROJECT_COLORS[0].id);
    setProjectFormOpen(true);
  };

  const openEditProjectForm = (proj: AiProject) => {
    setEditingProject(proj);
    setProjName(proj.name);
    setProjDesc(proj.description);
    setProjInstructions(proj.instructions);
    setProjColor(proj.color || AI_PROJECT_COLORS[0].id);
    setProjectFormOpen(true);
  };

  const handleSaveProjectForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = projName.trim();
    if (!cleanName || savingProject) return;
    setSavingProject(true);
    const now = new Date().toISOString();
    const proj: AiProject = {
      id: editingProject?.id ?? makeId("proj"),
      name: cleanName,
      description: projDesc.trim(),
      instructions: projInstructions.trim(),
      color: projColor,
      createdAt: editingProject?.createdAt || now,
      updatedAt: now,
    };
    try {
      const savedRec = await api.saveAiProject(serializeProject(proj));
      const saved = parseProjectRecord(savedRec);
      setProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      onChangeActiveProject?.(saved.id);
      if (!activeConvId && messages.length === 0) {
        setChatProjectId(saved.id);
      }
      setProjectFormOpen(false);
    } catch {
      // ignore
    } finally {
      setSavingProject(false);
    }
  };

  const handleDeleteProject = async (projId: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== projId));
    setConversations((prev) =>
      prev.map((c) => (c.projectId === projId ? { ...c, projectId: "" } : c)),
    );
    if (chatProjectId === projId) setChatProjectId("");
    if (activeProjectId === projId) onChangeActiveProject?.(null);
    try {
      await api.deleteAiProject(projId);
    } catch {
      // ignore
    }
  };

  const handleChangeChatProject = async (nextProjectId: string) => {
    setChatProjectId(nextProjectId);
    if (!activeConvId) return;
    const existing = conversations.find((c) => c.id === activeConvId);
    if (!existing) return;
    const updated: AiConversation = {
      ...existing,
      projectId: nextProjectId,
      updatedAt: new Date().toISOString(),
    };
    setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    try {
      await api.saveAiConversation(serializeConversation(updated));
    } catch {
      // ignore
    }
  };

  const handleScopeChange = (nextScope: "verses" | "chapter") => {
    if (nextScope === scope || loading) return;
    setScope(nextScope);
    setError(null);
  };

  const persistConversationState = async (
    convId: string,
    title: string,
    nextMessages: AiStoredMessage[],
    existingCreatedAt?: string,
    projectIdOverride?: string,
  ) => {
    const now = new Date().toISOString();
    const conv: AiConversation = {
      id: convId,
      title,
      projectId: projectIdOverride ?? chatProjectId,
      versionId: activePassage.versionId,
      versionShort: activePassage.versionShort,
      versionName: activePassage.versionName,
      bookNr: activePassage.bookNr,
      bookName: activePassage.bookName,
      chapter: activePassage.chapter,
      verses: activePassage.verses,
      scope: isChapterScope ? "chapter" : "verses",
      passageText: activePassage.passageText,
      surroundingContext: activePassage.surroundingContext,
      chapterFullText: activePassage.chapterFullText || "",
      chapterVerseCount: activePassage.chapterVerseCount || 0,
      messages: nextMessages,
      createdAt: existingCreatedAt || now,
      updatedAt: now,
    };
    try {
      const savedRec = await api.saveAiConversation(serializeConversation(conv));
      const saved = parseConversationRecord(savedRec);
      setConversations((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)]);
    } catch {
      // keep in-memory state even if persistence fails
      setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
    }
  };

  const sendMessage = async (
    promptText: string,
    selectedMode: AiStudyMode = "custom",
    overrideHistory?: AiStoredMessage[],
  ) => {
    const cleanPrompt = promptText.trim();
    if (!cleanPrompt || loading) return;

    const baseHistory = overrideHistory ?? messages;
    const convId = activeConvId ?? makeId("conv");
    const existingConv = conversations.find((c) => c.id === convId);
    const title =
      existingConv?.title ||
      (baseHistory.length === 0
        ? buildConversationTitle(refLabel, cleanPrompt, selectedMode)
        : refLabel);

    const userMsg: AiStoredMessage = {
      id: makeId("u"),
      role: "user",
      content: cleanPrompt,
      createdAt: new Date().toISOString(),
      mode: selectedMode,
    };

    const optimisticMessages = [...baseHistory, userMsg];
    setActiveConvId(convId);
    setMessages(optimisticMessages);
    setShowPassage(false);
    setLoading(true);
    setError(null);
    setLastFailedSend(null);

    try {
      const historyPayload = baseHistory.slice(-24).map((m) => ({
        role: m.role,
        content: m.content,
      }));
      const effectiveProjectId = existingConv?.projectId ?? chatProjectId;
      const effectiveProject = effectiveProjectId ? projectsById.get(effectiveProjectId) : null;
      const instructionParts: string[] = [];
      if (aiConfig.customInstructions.trim()) {
        instructionParts.push(aiConfig.customInstructions.trim());
      }
      if (effectiveProject) {
        instructionParts.push(`Projet d'étude actif : « ${effectiveProject.name} ».`);
        if (effectiveProject.description.trim()) {
          instructionParts.push(`Thème du projet : ${effectiveProject.description.trim()}`);
        }
        if (effectiveProject.instructions.trim()) {
          instructionParts.push(`Consignes du projet : ${effectiveProject.instructions.trim()}`);
        }
      }
      if (!cloudSession) {
        pendingAuthSendRef.current = {
          prompt: cleanPrompt,
          mode: selectedMode,
          baseHistory,
        };
        setLastFailedSend({
          prompt: cleanPrompt,
          mode: selectedMode,
          baseHistory,
        });
        setLoading(false);
        setError(t("ai.authRequiredError"));
        onOpenAuth?.();
        return;
      }
      const res = await cloudApi.aiStudy({
        tier: aiConfig.tier,
        mode: selectedMode,
        reference: apiReference,
        version_name: activePassage.versionName,
        passage_text: activePassageText.slice(0, 24000),
        surrounding_context: activeContext.slice(0, 2000),
        user_question: cleanPrompt,
        language: aiConfig.responseLanguage,
        custom_instructions: instructionParts.join("\n\n"),
        history: historyPayload,
      });
      if (res.quota) {
        onQuotaUpdated?.(res.quota);
      }

      const assistantMsg: AiStoredMessage = {
        id: makeId("a"),
        role: "assistant",
        content: res.content,
        createdAt: new Date().toISOString(),
        provider: res.provider_label,
        model: res.model,
        mode: selectedMode,
      };
      const finalMessages = [...optimisticMessages, assistantMsg];
      setMessages(finalMessages);
      await persistConversationState(
        convId,
        title,
        finalMessages,
        existingConv?.createdAt,
        effectiveProjectId,
      );
    } catch (e) {
      if (e instanceof CloudApiError && e.quota) {
        onQuotaUpdated?.(e.quota);
      }
      setError(e instanceof Error ? e.message : t("ai.errCall"));
      setLastFailedSend({
        prompt: cleanPrompt,
        mode: selectedMode,
        baseHistory,
      });
    } finally {
      setLoading(false);
    }
  };

  // Garde la dernière référence de sendMessage pour reprendre automatiquement après connexion
  const sendMessageRef = useRef(sendMessage);
  sendMessageRef.current = sendMessage;

  useEffect(() => {
    if (!cloudSession) return;
    setError(null);
    const pending = pendingAuthSendRef.current;
    if (pending) {
      pendingAuthSendRef.current = null;
      setLastFailedSend(null);
      void sendMessageRef.current(pending.prompt, pending.mode, pending.baseHistory);
    }
  }, [cloudSession]);

  const handleRegenerateLast = () => {
    if (loading || messages.length === 0) return;
    let lastUserIdx = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") {
        lastUserIdx = i;
        break;
      }
    }
    if (lastUserIdx < 0) return;
    const lastUser = messages[lastUserIdx];
    const priorHistory = messages.slice(0, lastUserIdx);
    void sendMessage(lastUser.content, lastUser.mode ?? "custom", priorHistory);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      // ignore
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = input.trim();
    if (!q || loading) return;
    setInput("");
    void sendMessage(q, "custom");
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const commitRename = async (conv: AiConversation) => {
    const clean = editingTitle.trim();
    setEditingId(null);
    if (!clean || clean === conv.title) return;
    const updated: AiConversation = { ...conv, title: clean, updatedAt: new Date().toISOString() };
    setConversations((prev) => prev.map((c) => (c.id === conv.id ? updated : c)));
    try {
      await api.saveAiConversation(serializeConversation(updated));
    } catch {
      // ignore
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    setConversations((prev) => prev.filter((c) => c.id !== convId));
    if (activeConvId === convId) {
      startNewConversation();
    }
    try {
      await api.deleteAiConversation(convId);
    } catch {
      // ignore
    }
  };

  const isOldTestament = activePassage.bookNr >= 1 && activePassage.bookNr <= 39;
  const origLangShort = isOldTestament ? t("ai.hebrewShort") : t("ai.greekShort");
  const origLangFull = isOldTestament ? t("ai.hebrewFull") : t("ai.greekFull");
  const targetLangName = aiConfig.responseLanguage || uiLangMeta.aiLanguage;

  const followUpChips: { label: string; mode: AiStudyMode; prompt: string }[] = [
    {
      label: t("ai.chipDeepen"),
      mode: "custom",
      prompt: `Approfondis les nuances du texte et les mots clés importants de ta réponse précédente (réponds en ${targetLangName}).`,
    },
    {
      label: t("ai.chipContext"),
      mode: "context",
      prompt: `Explique le contexte historique et littéraire qui éclaire ce passage (réponds en ${targetLangName}).`,
    },
    {
      label: t("ai.chipApply"),
      mode: "custom",
      prompt: `Donne-moi 3 applications concrètes et simples pour ma vie quotidienne (réponds en ${targetLangName}).`,
    },
    {
      label: t("ai.chipPrayer"),
      mode: "meditate",
      prompt: `Propose une courte prière personnelle inspirée de notre échange et de ce passage (réponds en ${targetLangName}).`,
    },
    {
      label: `${origLangShort} → ${lang.toUpperCase()}`,
      mode: "interlinear",
      prompt: `Présente le texte original de ${refLabel} en ${origLangFull} avec translittération phonétique, puis un tableau mot à mot en ${targetLangName} (Original | Translittération | Mot à mot (${targetLangName}) | Nuance) et les mots clés importants. Réponds en ${targetLangName}.`,
    },
    {
      label: t("ai.chipOriginal", { orig: origLangShort }),
      mode: "interlinear",
      prompt: `Affiche ${refLabel} dans sa langue originale (${origLangFull}) avec translittération phonétique lisible et une explication courte des 2 à 3 termes originaux majeurs en ${targetLangName}.`,
    },
  ];

  const quickStartCards: {
    title: string;
    subtitle: string;
    mode: AiStudyMode;
    prompt: string;
    icon: React.FC<{ className?: string }>;
  }[] = [
    {
      title: t("ai.cardExplain"),
      subtitle: t("ai.cardExplainSub"),
      mode: "explain",
      prompt: `Explique clairement ${refLabel} (résumé simple, mots clés et message principal). Réponds en ${targetLangName}.`,
      icon: BookOpen,
    },
    {
      title: t("ai.cardContext"),
      subtitle: t("ai.cardContextSub"),
      mode: "context",
      prompt: `Présente le contexte historique, culturel et littéraire de ${refLabel}. Réponds en ${targetLangName}.`,
      icon: Compass,
    },
    {
      title: `${origLangShort} • ${t("ai.wordForWord")}`,
      subtitle: t("ai.cardInterlinearSub", { orig: origLangShort, lang: targetLangName }),
      mode: "interlinear",
      prompt: `Présente ${refLabel} en ${origLangFull} avec translittération phonétique, puis une traduction mot à mot (interlinéaire) en ${targetLangName} dans un tableau Markdown (Original | Translittération | Mot à mot (${targetLangName}) | Nuance), suivie des mots clés essentiels. Réponds en ${targetLangName}.`,
      icon: Languages,
    },
    {
      title: t("ai.cardOriginal", { orig: origLangShort }),
      subtitle: t("ai.cardOriginalSub", { orig: origLangShort }),
      mode: "interlinear",
      prompt: `Affiche ${refLabel} dans sa langue originale (${origLangFull}) avec translittération phonétique lisible et une courte analyse en ${targetLangName} des 2 à 4 termes originaux les plus importants.`,
      icon: Globe,
    },
    {
      title: t("ai.cardMeditate"),
      subtitle: t("ai.cardMeditateSub"),
      mode: "meditate",
      prompt: `Accompagne ma méditation personnelle sur ${refLabel} avec des questions et une courte prière. Réponds en ${targetLangName}.`,
      icon: Heart,
    },
    {
      title: t("ai.cardOutline"),
      subtitle: t("ai.cardOutlineSub"),
      mode: "custom",
      prompt: `Fais un plan structuré et les 3 points essentiels à retenir de ${refLabel}. Réponds en ${targetLangName}.`,
      icon: ListTree,
    },
  ];

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div
        className="flex shrink-0 items-center gap-2 border-b p-3"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <button
          type="button"
          onClick={startNewConversation}
          className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border px-2 text-xs font-bold transition-colors hover:bg-white/10"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: activeFilterProject ? activeFilterProject.color : "var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        >
          {activeFilterProject ? (
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: activeFilterProject.color }}
            />
          ) : (
            <SquarePen className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="truncate">
            {activeFilterProject
              ? `${t("ai.newShort")} • ${activeFilterProject.name}`
              : t("ai.newConversation")}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(false)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl hover:bg-white/10 md:hidden"
          style={{ color: "var(--text-secondary)" }}
          aria-label={t("ai.closeHistory")}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Recherche dans l'historique */}
      <div className="shrink-0 px-3 pt-2.5 pb-2">
        <div
          className="flex h-9 items-center gap-2 rounded-xl border px-2.5"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
          <input
            type="text"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder={t("ai.searchPlaceholder")}
            className="w-full bg-transparent text-xs outline-none"
            style={{ color: "var(--text-primary)" }}
          />
          {historySearch && (
            <button
              type="button"
              onClick={() => setHistorySearch("")}
              className="text-xs opacity-60 hover:opacity-100"
              aria-label="Effacer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Projets / Groupes de méditation */}
      <div
        className="shrink-0 border-b px-2 pb-2"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center justify-between px-2 pb-1">
          <span
            className="text-[10px] font-bold uppercase tracking-wider"
            style={{ color: "var(--text-muted)" }}
          >
            {t("ai.projects")}
          </span>
          <button
            type="button"
            onClick={openCreateProjectForm}
            className="flex h-6 w-6 items-center justify-center rounded-lg hover:bg-white/10"
            style={{ color: "var(--text-secondary)" }}
            title={t("ai.newProjTip")}
            aria-label={t("ai.newProject")}
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="max-h-[148px] space-y-0.5 overflow-y-auto">
          <button
            type="button"
            onClick={() => handleSelectSidebarProject(null)}
            className="flex h-8 w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-xs transition-colors hover:bg-white/5"
            style={{
              backgroundColor: !activeFilterProject ? "var(--bg-secondary)" : "transparent",
              color: !activeFilterProject ? "var(--text-primary)" : "var(--text-secondary)",
            }}
          >
            <span className="flex min-w-0 items-center gap-2">
              <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
              <span className="truncate font-medium">{t("ai.allConversations")}</span>
            </span>
            <span className="shrink-0 text-[10px]" style={{ color: "var(--text-muted)" }}>
              {conversations.length}
            </span>
          </button>

          {projects.map((proj) => {
            const selected = activeFilterProject?.id === proj.id;
            const count = projectCounts.get(proj.id) ?? 0;
            return (
              <div
                key={proj.id}
                className="group flex h-8 items-center gap-1 rounded-lg px-2 transition-colors hover:bg-white/5"
                style={{
                  backgroundColor: selected ? "var(--bg-secondary)" : "transparent",
                  color: selected ? "var(--text-primary)" : "var(--text-secondary)",
                }}
              >
                <button
                  type="button"
                  onClick={() => handleSelectSidebarProject(proj.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs"
                  title={proj.description || proj.name}
                >
                  {selected ? (
                    <FolderOpen
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: proj.color }}
                    />
                  ) : (
                    <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: proj.color }} />
                  )}
                  <span className="truncate font-medium">{proj.name}</span>
                </button>
                <span
                  className="shrink-0 text-[10px] group-hover:hidden"
                  style={{ color: "var(--text-muted)" }}
                >
                  {count}
                </span>
                <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditProjectForm(proj);
                    }}
                    className="flex h-5 w-5 items-center justify-center rounded hover:bg-white/10"
                    title={t("ai.editProject")}
                    aria-label={t("ai.editProject")}
                  >
                    <Pencil className="h-2.5 w-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteProject(proj.id);
                    }}
                    className="flex h-5 w-5 items-center justify-center rounded hover:bg-white/10"
                    style={{ color: "var(--accent)" }}
                    title={t("ai.deleteProjTip")}
                    aria-label={t("ai.delete")}
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Liste groupée par date */}
      <div className="flex-1 overflow-y-auto px-2 pb-3 pt-1">
        {loadingList && conversations.length === 0 ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-4 w-4 animate-spin" style={{ color: "var(--text-muted)" }} />
          </div>
        ) : groupedConversations.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <MessageSquare
              className="mx-auto mb-2 h-5 w-5 opacity-40"
              style={{ color: "var(--text-muted)" }}
            />
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              {historySearch
                ? t("ai.noConvFound")
                : t("ai.emptyHistory")}
            </p>
          </div>
        ) : (
          <div className="space-y-4 pt-1">
            {groupedConversations.map((group) => (
              <div key={group.label}>
                <div
                  className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  {group.label}
                </div>
                <div className="space-y-0.5">
                  {group.items.map((conv) => {
                    const isActive = conv.id === activeConvId;
                    const isEditing = conv.id === editingId;
                    return (
                      <div
                        key={conv.id}
                        className="group relative flex items-center gap-1 rounded-xl px-2.5 py-2 transition-colors"
                        style={{
                          backgroundColor: isActive ? "var(--bg-secondary)" : "transparent",
                          color: isActive ? "var(--text-primary)" : "var(--text-secondary)",
                        }}
                      >
                        {isEditing ? (
                          <input
                            type="text"
                            autoFocus
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onBlur={() => void commitRename(conv)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void commitRename(conv);
                              } else if (e.key === "Escape") {
                                setEditingId(null);
                              }
                            }}
                            className="w-full rounded-lg border px-2 py-1 text-xs outline-none"
                            style={{
                              backgroundColor: "var(--bg-canvas)",
                              borderColor: "var(--blue)",
                              color: "var(--text-primary)",
                            }}
                          />
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => selectConversation(conv)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="truncate text-xs font-medium">{conv.title}</div>
                              <div
                                className="mt-0.5 flex items-center gap-1.5 truncate text-[10px]"
                                style={{ color: "var(--text-muted)" }}
                              >
                                {!activeFilterProject && conv.projectId && projectsById.has(conv.projectId) && (
                                  <span
                                    className="inline-flex max-w-[96px] shrink-0 items-center gap-1 rounded px-1 py-0.2 font-semibold"
                                    style={{
                                      backgroundColor: "var(--bg-canvas)",
                                      color: projectsById.get(conv.projectId)!.color,
                                    }}
                                  >
                                    <span className="truncate">
                                      {projectsById.get(conv.projectId)!.name}
                                    </span>
                                  </span>
                                )}
                                <span className="truncate">
                                  {formatConvRef(conv)} • {conv.messages.length} msg
                                </span>
                              </div>
                            </button>
                            <div
                              className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
                                isActive ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingId(conv.id);
                                  setEditingTitle(conv.title);
                                }}
                                className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-white/10"
                                title="Renommer"
                                aria-label="Renommer"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleDeleteConversation(conv.id);
                                }}
                                className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-white/10"
                                style={{ color: "var(--accent)" }}
                                title={t("ai.delete")}
                                aria-label={t("ai.delete")}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div
        className="shrink-0 border-t px-3 py-2 text-[10px]"
        style={{
          borderColor: "var(--border-subtle)",
          color: "var(--text-muted)",
        }}
      >
        {t("ai.localHistory")}
      </div>
    </div>
  );

  let lastAssistantId: string | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant") {
      lastAssistantId = messages[i].id;
      break;
    }
  }

  const handleInlineRefClick = onJumpToPassage
    ? (ref: RefClickPayload) => onJumpToPassage(ref.bookNr, ref.chapter, ref.verse)
    : undefined;

  if (isMinimizedMode) {
    return (
      <div
        className={`fixed right-4 z-40 flex items-center gap-1 rounded-full border p-1 shadow-2xl transition-transform hover:scale-[1.02] ${
          audioBarExpanded ? "bottom-[104px] lg:bottom-[92px]" : "bottom-5"
        }`}
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--blue)",
          boxShadow: "0 12px 32px rgba(0,0,0,0.38)",
        }}
      >
        <button
          type="button"
          onClick={() => {
            if (onChangeDisplayMode) {
              const isDesktop =
                typeof window !== "undefined" ? window.innerWidth >= 1024 : true;
              onChangeDisplayMode(isDesktop ? "docked" : "modal");
            }
          }}
          className="flex items-center gap-2 rounded-full pl-2.5 pr-3 py-1.5 text-left"
          title={t("ai.backToConv")}
        >
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
            style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
          </span>
          <span className="min-w-0 leading-tight">
            <span
              className="block max-w-[160px] truncate text-xs font-bold"
              style={{ color: "var(--text-primary)" }}
            >
              Chat IA • {refLabel}
            </span>
            <span className="block text-[10px]" style={{ color: "var(--text-muted)" }}>
              {loading
                ? t("ai.thinkingSimple")
                : `${messages.length} msg • Cliquer pour reprendre`}
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={onClose}
          className="mr-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:bg-white/10"
          style={{ color: "var(--text-secondary)" }}
          title={t("ai.closeConv")}
          aria-label={t("ai.closeConv")}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      className={
        isPageMode
          ? `flex h-screen w-full flex-col overflow-hidden ${audioBarExpanded ? "pb-[76px]" : ""}`
          : isDockedMode
            ? `fixed right-3 top-[64px] z-40 flex w-[calc(100vw-24px)] max-w-[430px] flex-col overflow-hidden rounded-2xl border shadow-2xl lg:right-4 lg:top-[76px] lg:w-[410px] xl:w-[440px] ${
                audioBarExpanded ? "bottom-[96px]" : "bottom-4"
              }`
            : "fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      }
      style={
        isPageMode || isDockedMode
          ? {
              backgroundColor: "var(--bg-elevated)",
              borderColor: isDockedMode ? "var(--border-subtle)" : undefined,
              boxShadow: isDockedMode ? "0 18px 48px rgba(0,0,0,0.42)" : undefined,
            }
          : undefined
      }
      onMouseDown={
        isModalMode
          ? (e) => {
              if (e.target === e.currentTarget) onClose();
            }
          : undefined
      }
      role={isModalMode ? "dialog" : undefined}
      aria-modal={isModalMode ? true : undefined}
      aria-label={`Chat IA sur ${refLabel}`}
    >
      <div
        className={
          isPageMode || isDockedMode
            ? "relative flex h-full w-full overflow-hidden"
            : "relative flex h-[96vh] w-full overflow-hidden rounded-t-3xl border sm:h-[88vh] sm:max-h-[860px] sm:max-w-[1060px] sm:rounded-3xl"
        }
        style={
          isPageMode || isDockedMode
            ? { backgroundColor: "var(--bg-elevated)" }
            : {
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
                boxShadow: "var(--shadow-soft)",
              }
        }
      >
        {/* Sidebar desktop (repliable — en tiroir seulement en mode docked) */}
        {sidebarOpen && !isDockedMode && (
          <aside
            className="hidden w-[270px] shrink-0 flex-col border-r md:flex"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-subtle)",
            }}
          >
            {renderSidebarContent()}
          </aside>
        )}

        {/* Drawer mobile / mode docked */}
        {mobileDrawerOpen && (
          <div className={`absolute inset-0 z-30 flex ${isDockedMode ? "" : "md:hidden"}`}>
            <aside
              className="flex h-full w-[280px] max-w-[85%] flex-col border-r shadow-2xl"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-subtle)",
              }}
            >
              {renderSidebarContent()}
            </aside>
            <button
              type="button"
              className="flex-1 bg-black/55"
              onClick={() => setMobileDrawerOpen(false)}
              aria-label={t("ai.closeHistory")}
            />
          </div>
        )}

        {/* Panneau principal Chat */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Header épuré style ChatGPT */}
          <div
            className="flex h-[56px] shrink-0 items-center justify-between gap-2 border-b px-3 sm:px-4"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {/* Menu principal Sela sur mobile en mode pleine page */}
              {isPageMode && onOpenMobileMenu && (
                <button
                  type="button"
                  onClick={onOpenMobileMenu}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl hover:bg-white/10 lg:hidden"
                  style={{ color: "var(--text-primary)" }}
                  title="Menu Sela"
                  aria-label={t("nav.openMenu")}
                >
                  <Menu className="h-[18px] w-[18px]" />
                </button>
              )}

              {/* Retour à la Bible en mode pleine page */}
              {isPageMode && (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-colors hover:bg-white/10"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                  title={t("ai.backToBible")}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Bible</span>
                </button>
              )}

              {/* Toggle historique desktop */}
              {!isDockedMode && (
                <button
                  type="button"
                  onClick={() => setSidebarOpen((o) => !o)}
                  className="relative hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl hover:bg-white/10 md:flex"
                  style={{ color: "var(--text-secondary)" }}
                  title={sidebarOpen ? "Masquer l'historique" : "Afficher l'historique"}
                  aria-label="Historique des conversations"
                >
                  <PanelLeft className="h-4 w-4" />
                  {!sidebarOpen && conversations.length > 0 && (
                    <span
                      className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full"
                      style={{ backgroundColor: "var(--blue)" }}
                    />
                  )}
                </button>
              )}

              {/* Toggle historique mobile / mode docked */}
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl hover:bg-white/10 ${
                  isDockedMode ? "" : "md:hidden"
                }`}
                style={{ color: "var(--text-secondary)" }}
                title={t("ai.openHistory")}
                aria-label={t("ai.openHistory")}
              >
                <PanelLeft className="h-4 w-4" />
                {conversations.length > 0 && (
                  <span
                    className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full"
                    style={{ backgroundColor: "var(--blue)" }}
                  />
                )}
              </button>

              {/* Pilule modèle serveur + quota (ouvre paramètres) */}
              <button
                type="button"
                onClick={cloudSession ? onOpenSettings : (onOpenAuth ?? onOpenSettings)}
                className="flex h-9 min-w-0 items-center gap-2 rounded-xl px-2.5 text-left transition-colors hover:bg-white/10"
                title={cloudSession ? t("ai.modelQuotaTip") : t("ai.signInToUseAi")}
              >
                <span
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
                  style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                </span>
                <span className="truncate text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                  {cloudSession ? `Sela • ${tierMeta.label}` : t("auth.loginShort")}
                </span>
                {tokensRemainingLabel && (
                  <span
                    className="hidden shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold sm:inline"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {tokensRemainingLabel}
                  </span>
                )}
                <Settings
                  className="h-3.5 w-3.5 shrink-0 opacity-60"
                  style={{ color: "var(--text-secondary)" }}
                />
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {onChangeDisplayMode && !isDockedMode && (
                <button
                  type="button"
                  onClick={() => onChangeDisplayMode("docked")}
                  className="hidden h-8 items-center gap-1 rounded-xl border px-2 text-xs font-semibold transition-colors hover:bg-white/10 lg:inline-flex"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                  title={t("ai.dockTip")}
                  aria-label={t("ai.dockRight")}
                >
                  <PanelRight className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">{t("ai.dockRight")}</span>
                </button>
              )}
              {onChangeDisplayMode && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeDisplayMode(
                      isPageMode ? "modal" : isDockedMode ? "modal" : "page",
                    )
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl border px-2 text-xs font-semibold transition-colors hover:bg-white/10"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                  title={
                    isPageMode
                      ? t("ai.toFloatingTip")
                      : isDockedMode
                        ? t("ai.expandWindowTip")
                        : t("ai.openPageTip")
                  }
                  aria-label={isPageMode ? t("ai.floating") : isDockedMode ? t("ai.expandWindowTip") : t("ai.fullPage")}
                >
                  {isPageMode ? (
                    <>
                      <Minimize2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{t("ai.floating")}</span>
                    </>
                  ) : isDockedMode ? (
                    <Maximize2 className="h-3.5 w-3.5" />
                  ) : (
                    <>
                      <Maximize2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{t("ai.fullPage")}</span>
                    </>
                  )}
                </button>
              )}
              {onChangeDisplayMode && (
                <button
                  type="button"
                  onClick={() => onChangeDisplayMode("minimized")}
                  className="flex h-8 w-8 items-center justify-center rounded-xl hover:bg-white/10"
                  style={{ color: "var(--text-secondary)" }}
                  title={t("ai.minimizeBubbleTip")}
                  aria-label={t("ai.minimizeBubbleTip")}
                >
                  <Minus className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={startNewConversation}
                className="flex h-8 w-8 items-center justify-center rounded-xl hover:bg-white/10"
                style={{ color: "var(--text-secondary)" }}
                title={t("ai.newConversation")}
                aria-label={t("ai.newConversation")}
              >
                <SquarePen className="h-4 w-4" />
              </button>
              {!isPageMode && (
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-8 w-8 items-center justify-center rounded-xl hover:bg-white/10"
                  style={{ color: "var(--text-secondary)" }}
                  aria-label={t("ai.close")}
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Bandeau contexte passage (fin et repliable) */}
          <div
            className="shrink-0 border-b px-3 py-2 sm:px-4"
            style={{
              backgroundColor: "color-mix(in srgb, var(--bg-canvas) 65%, transparent)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowPassage((s) => !s)}
                  className="inline-flex min-w-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors hover:opacity-90"
                  style={{
                    backgroundColor: "var(--bg-secondary)",
                    color: "var(--text-primary)",
                  }}
                >
                  <BookOpen className="h-3 w-3 shrink-0" style={{ color: "var(--blue)" }} />
                  <span className="truncate">
                    {refLabel} ({activePassage.versionShort})
                  </span>
                  {isChapterScope && (
                    <span className="text-[10px] font-bold" style={{ color: "var(--blue)" }}>
                      • {t("ai.wholeChapterBadge")}
                    </span>
                  )}
                  {showPassage ? (
                    <ChevronUp className="h-3 w-3 shrink-0 opacity-70" />
                  ) : (
                    <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
                  )}
                </button>

                {isDifferentFromCurrentReader && onJumpToPassage && (
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToPassage(
                        activePassage.bookNr,
                        activePassage.chapter,
                        activePassage.verses[0],
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold hover:bg-white/10"
                    style={{ color: "var(--blue)" }}
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{t("ai.open")}</span>
                  </button>
                )}

                {/* Sélecteur de projet / groupe */}
                <label
                  className="inline-flex max-w-[190px] items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors hover:bg-white/5"
                  style={{
                    backgroundColor: currentChatProject ? "var(--bg-canvas)" : "transparent",
                    borderColor: currentChatProject
                      ? currentChatProject.color
                      : "var(--border-subtle)",
                    color: currentChatProject
                      ? currentChatProject.color
                      : "var(--text-secondary)",
                  }}
                  title={t("ai.attachProjectTip")}
                >
                  <Folder className="h-3 w-3 shrink-0" />
                  <select
                    value={chatProjectId}
                    onChange={(e) => {
                      if (e.target.value === "__NEW__") {
                        openCreateProjectForm();
                        return;
                      }
                      void handleChangeChatProject(e.target.value);
                    }}
                    className="min-w-0 max-w-[140px] cursor-pointer truncate bg-transparent outline-none"
                    style={{ color: "var(--text-primary)" }}
                    aria-label={t("ai.projects")}
                  >
                    <option value="">{t("ai.noProject")}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    <option value="__NEW__">{t("ai.newProjectOpt")}</option>
                  </select>
                </label>
              </div>

              {canSwitchScope && (
                <div
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-lg p-0.5"
                  style={{ backgroundColor: "var(--bg-secondary)" }}
                >
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleScopeChange("verses")}
                    className="rounded-md px-2 py-1 text-[11px] font-bold transition-all disabled:opacity-50"
                    style={{
                      backgroundColor: !isChapterScope ? "var(--inverse-bg-pure)" : "transparent",
                      color: !isChapterScope ? "var(--inverse-fg)" : "var(--text-secondary)",
                    }}
                  >
                    v. {formatVerseSelection(activePassage.verses)}
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleScopeChange("chapter")}
                    className="rounded-md px-2 py-1 text-[11px] font-bold transition-all disabled:opacity-50"
                    style={{
                      backgroundColor: isChapterScope ? "var(--inverse-bg-pure)" : "transparent",
                      color: isChapterScope ? "var(--inverse-fg)" : "var(--text-secondary)",
                    }}
                  >
                    {t("ai.wholeChapterBadge")}
                  </button>
                </div>
              )}
            </div>

            {showPassage && (
              <div
                className="mt-2 max-h-[120px] overflow-y-auto rounded-xl border px-3 py-2 font-serif-reader text-xs leading-relaxed sm:text-sm"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-body)",
                }}
              >
                « {activePassageText} »
              </div>
            )}
          </div>

          {/* Fil de discussion scrollable */}
          <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-6">
            <div
              className={`mx-auto flex w-full flex-col gap-5 ${
                isPageMode ? "max-w-[820px]" : "max-w-[740px]"
              }`}
            >
              {messages.length === 0 ? (
                <div className="flex flex-col items-center py-6 text-center sm:py-10">
                  <span
                    className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
                  >
                    <Sparkles className="h-6 w-6" />
                  </span>
                  <h2
                    className="text-lg font-bold tracking-tight sm:text-xl"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {t("ai.studyTitle", { ref: refLabel })}
                  </h2>
                  {currentChatProject && (
                    <div
                      className="mt-2 inline-flex max-w-md items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold"
                      style={{
                        borderColor: currentChatProject.color,
                        backgroundColor: "var(--bg-canvas)",
                        color: currentChatProject.color,
                      }}
                    >
                      <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{currentChatProject.name}</span>
                    </div>
                  )}
                  <p className="mt-1 max-w-md text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
                    {currentChatProject?.description
                      ? currentChatProject.description
                      : t("ai.studySubtitle")}
                  </p>

                  {matchingPreviousConv && (
                    <button
                      type="button"
                      onClick={() => selectConversation(matchingPreviousConv)}
                      className="mt-4 inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors hover:bg-white/10"
                      style={{
                        borderColor: "var(--blue)",
                        backgroundColor: "var(--blue-soft)",
                        color: "var(--blue)",
                      }}
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span className="max-w-[260px] truncate">
                        {t("ai.resumeConv", { title: matchingPreviousConv.title })}
                      </span>
                    </button>
                  )}

                  {/* Grille 2x2 de prompts rapides */}
                  <div className="mt-6 grid w-full max-w-[600px] grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {quickStartCards.map((card) => {
                      const Icon = card.icon;
                      return (
                        <button
                          key={card.title}
                          type="button"
                          disabled={loading}
                          onClick={() => void sendMessage(card.prompt, card.mode)}
                          className="flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-all hover:bg-white/5 active:scale-[0.99] disabled:opacity-50"
                          style={{
                            backgroundColor: "var(--bg-canvas)",
                            borderColor: "var(--border-subtle)",
                          }}
                        >
                          <span
                            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                            style={{ backgroundColor: "var(--bg-secondary)", color: "var(--blue)" }}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                          <span className="min-w-0">
                            <span
                              className="block text-xs font-bold sm:text-[13px]"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {card.title}
                            </span>
                            <span
                              className="mt-0.5 block text-[11px]"
                              style={{ color: "var(--text-muted)" }}
                            >
                              {card.subtitle}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Raccourcis récents sur mobile quand le tiroir est fermé */}
                  {conversations.length > 0 && (
                    <div className="mt-6 w-full max-w-[600px] text-left md:hidden">
                      <div
                        className="mb-2 text-[10px] font-bold uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {t("ai.recentConvs")}
                      </div>
                      <div className="space-y-1.5">
                        {conversations.slice(0, 3).map((conv) => (
                          <button
                            key={conv.id}
                            type="button"
                            onClick={() => selectConversation(conv)}
                            className="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs hover:bg-white/5"
                            style={{
                              backgroundColor: "var(--bg-canvas)",
                              borderColor: "var(--border-subtle)",
                              color: "var(--text-primary)",
                            }}
                          >
                            <span className="truncate font-medium">{conv.title}</span>
                            <span className="shrink-0 text-[10px]" style={{ color: "var(--text-muted)" }}>
                              {conv.messages.length} msg
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                messages.map((msg) => {
                  if (msg.role === "user") {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div
                          className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm px-4 py-2.5 text-[14px] leading-relaxed"
                          style={{
                            backgroundColor: "var(--bg-secondary)",
                            color: "var(--text-primary)",
                          }}
                        >
                          {msg.content}
                        </div>
                      </div>
                    );
                  }

                  const isLastAssistant = msg.id === lastAssistantId;
                  return (
                    <div key={msg.id} className="flex items-start gap-3">
                      <span
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                        style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        {renderRichMarkdown(msg.content, handleInlineRefClick)}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.id, msg.content)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium hover:bg-white/10"
                            style={{
                              color:
                                copiedId === msg.id ? "var(--green)" : "var(--text-muted)",
                            }}
                          >
                            {copiedId === msg.id ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{copiedId === msg.id ? t("reader.copied") : t("reader.copy")}</span>
                          </button>

                          {onSaveAsNote && (
                            <button
                              type="button"
                              onClick={() =>
                                onSaveAsNote(
                                  {
                                    ...activePassage,
                                    verses: isChapterScope ? [] : activePassage.verses,
                                    passageText: activePassageText,
                                  },
                                  msg.content,
                                )
                              }
                              className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium hover:bg-white/10"
                              style={{ color: "var(--text-muted)" }}
                            >
                              <StickyNote className="h-3 w-3" />
                              <span>{t("ai.saveAsNote")}</span>
                            </button>
                          )}

                          {isLastAssistant && !loading && (
                            <button
                              type="button"
                              onClick={handleRegenerateLast}
                              className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium hover:bg-white/10"
                              style={{ color: "var(--text-muted)" }}
                            >
                              <RefreshCw className="h-3 w-3" />
                              <span>{t("ai.regenerate")}</span>
                            </button>
                          )}

                          {(msg.provider || msg.model) && (
                            <span
                              className="ml-auto text-[10px]"
                              style={{ color: "var(--text-muted)" }}
                            >
                              {[msg.provider, msg.model].filter(Boolean).join(" • ")}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}

              {/* Indicateur de réflexion */}
              {loading && (
                <div className="flex items-start gap-3">
                  <span
                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                    style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <div
                    className="flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-xs"
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: "var(--blue)" }} />
                    <span>{t("ai.thinking", { provider: tierMeta.label })}</span>
                  </div>
                </div>
              )}

              {/* Erreur inline avec reprise sans perdre l'historique */}
              {error && (
                <div
                  className="rounded-2xl border p-3.5"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    borderColor: "var(--accent)",
                  }}
                >
                  <p className="text-xs font-semibold sm:text-sm" style={{ color: "var(--accent)" }}>
                    {error}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={cloudSession ? onOpenSettings : (onOpenAuth ?? onOpenSettings)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-bold"
                      style={{
                        backgroundColor: "var(--inverse-bg)",
                        color: "var(--inverse-fg)",
                      }}
                    >
                      <Settings className="h-3 w-3" />
                      {cloudSession ? t("auth.viewPlans") : t("auth.loginShort")}
                    </button>
                    {lastFailedSend && (
                      <button
                        type="button"
                        onClick={() =>
                          void sendMessage(
                            lastFailedSend.prompt,
                            lastFailedSend.mode,
                            lastFailedSend.baseHistory,
                          )
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold hover:bg-white/10"
                        style={{
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-primary)",
                        }}
                      >
                        <RefreshCw className="h-3 w-3" />
                        {t("ai.retry")}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          </div>

          {/* Composer style ChatGPT en bas */}
          <div className="shrink-0 px-3 pb-3 pt-1 sm:px-6 sm:pb-4">
            <div className={`mx-auto w-full ${isPageMode ? "max-w-[820px]" : "max-w-[740px]"}`}>
              {/* Chips de suivi rapide quand la conversation a commencé */}
              {messages.length > 0 && (
                <div className="no-scrollbar mb-2 flex items-center gap-1.5 overflow-x-auto">
                  {followUpChips.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      disabled={loading}
                      onClick={() => void sendMessage(chip.prompt, chip.mode)}
                      className="shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors hover:bg-white/10 disabled:opacity-50"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}

              <form
                onSubmit={handleSubmit}
                className="flex items-end gap-2 rounded-2xl border p-2 pl-3.5 transition-colors focus-within:border-white/35"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleTextareaKeyDown}
                  placeholder={t("ai.inputPlaceholder", { ref: refLabel })}
                  className="max-h-[140px] flex-1 resize-none bg-transparent py-1.5 text-sm leading-relaxed outline-none"
                  style={{ color: "var(--text-primary)" }}
                />
                <button
                  type="submit"
                  disabled={!input.trim() || loading}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white transition-transform active:scale-95 disabled:opacity-35"
                  style={{ backgroundColor: "var(--blue)" }}
                  title={t("ai.sendTip")}
                  aria-label={t("ai.send")}
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              </form>
              <div
                className="mt-1.5 flex items-center justify-between px-1 text-[10px]"
                style={{ color: "var(--text-muted)" }}
              >
                <span>{t("ai.composerHint")}</span>
                <span className="hidden sm:inline">
                  {activeConvId ? t("ai.autoSaved") : t("ai.newSession")}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Mini-modale interne Créer / Modifier un projet */}
        {projectFormOpen && (
          <div
            className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setProjectFormOpen(false);
            }}
          >
            <form
              onSubmit={(e) => void handleSaveProjectForm(e)}
              className="w-full max-w-md space-y-3.5 rounded-2xl border p-5 shadow-2xl"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                  <FolderPlus className="h-4 w-4" style={{ color: projColor }} />
                  <span>{editingProject ? t("ai.editProject") : t("ai.newProject")}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setProjectFormOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10"
                  style={{ color: "var(--text-secondary)" }}
                  aria-label={t("ai.close")}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>
                  Nom du projet
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  placeholder={t("ai.projNamePlaceholder")}
                  className="h-10 w-full rounded-xl border px-3 text-sm outline-none focus:border-white/40"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>
                  Couleur
                </label>
                <div className="flex items-center gap-2">
                  {AI_PROJECT_COLORS.map((c) => {
                    const active = projColor === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setProjColor(c.id)}
                        className="h-7 w-7 rounded-full transition-transform hover:scale-110"
                        style={{
                          backgroundColor: c.id,
                          boxShadow: active
                            ? "0 0 0 2px var(--bg-elevated), 0 0 0 4px var(--inverse-bg-pure)"
                            : "none",
                        }}
                        title={c.label}
                        aria-label={c.label}
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>
                  {t("ai.projDescLabel")}
                </label>
                <input
                  type="text"
                  value={projDesc}
                  onChange={(e) => setProjDesc(e.target.value)}
                  placeholder={t("ai.projDescPlaceholder")}
                  className="h-9 w-full rounded-xl border px-3 text-xs outline-none focus:border-white/40"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>
                  Instructions IA du projet (optionnel)
                </label>
                <textarea
                  rows={3}
                  value={projInstructions}
                  onChange={(e) => setProjInstructions(e.target.value)}
                  placeholder={t("ai.projInstPlaceholder")}
                  className="w-full resize-none rounded-xl border px-3 py-2 text-xs leading-relaxed outline-none focus:border-white/40"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                />
                <p className="mt-1 text-[10px]" style={{ color: "var(--text-muted)" }}>
                  {t("ai.projInstHint")}
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setProjectFormOpen(false)}
                  className="h-9 rounded-full border px-4 text-xs font-semibold hover:bg-white/10"
                  style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                >
                  {t("ai.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={!projName.trim() || savingProject}
                  className="h-9 rounded-full px-4 text-xs font-bold text-white disabled:opacity-50"
                  style={{ backgroundColor: projColor }}
                >
                  {savingProject ? t("ai.saving") : editingProject ? t("ai.save") : t("ai.createProject")}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
