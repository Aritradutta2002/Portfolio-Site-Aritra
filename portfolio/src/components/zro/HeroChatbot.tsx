'use client';

import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  type CSSProperties,
} from "react";
import {
  Briefcase,
  Layers,
  Zap,
  Sparkles,
  Send,
  ArrowUp,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Mail,
  RotateCcw,
  Square,
  User,
} from "lucide-react";
import type { QuickAction } from "@/lib/knowledgeBase";
import { scrollToTarget } from "@/lib/scrollBridge";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  isStreaming?: boolean;
  followups?: string[];
  actions?: QuickAction[];
  providerLabel?: string;
  mode?: "live" | "contextual-local";
}

interface CategoryCard {
  id: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  query: string;
}

const CATEGORIES: CategoryCard[] = [
  {
    id: "me",
    label: "Experience",
    hint: "TCS",
    icon: Briefcase,
    accent: "#d4af37",
    query:
      "Tell me about your experience at TCS, Element Fleet, Ultimatix, and your 20×–30× API speedups.",
  },
  {
    id: "projects",
    label: "Projects",
    hint: "AlgoGuru",
    icon: Sparkles,
    accent: "#2dd4bf",
    query:
      "Tell me about AlgoGuru, Guru Bot, and the other engineering systems you've built.",
  },
  {
    id: "skills",
    label: "Stack",
    hint: "Java 21",
    icon: Layers,
    accent: "#a78bfa",
    query:
      "What is your core tech stack across Java 21, Spring Boot, Azure, React, and LangChain?",
  },
  {
    id: "dsa",
    label: "LeetCode",
    hint: "700+",
    icon: Zap,
    accent: "#f59e0b",
    query:
      "Tell me about your competitive programming track, LeetCode 1672 rating, and DSA practice.",
  },
  {
    id: "contact",
    label: "Contact",
    hint: "Hire Me",
    icon: Send,
    accent: "#38bdf8",
    query:
      "How can I contact you, download your résumé, or schedule an interview?",
  },
];

const ROTATING_PROMPTS = [
  "Ask me about my 20×–30× API optimizations at TCS…",
  "Ask me about migrating Java 8 to Java 21 & Azure PaaS…",
  "Ask me about AlgoGuru, my live full-stack RAG platform…",
  "Ask me about my 700+ LeetCode & CodeChef DSA track…",
  "Ask me how to schedule an interview or download my résumé…",
];

const MAX_HISTORY = 10;
const DEFAULT_DAILY_LIMIT = 20;
const SESSION_STORAGE_KEY = "zro_chat_thread_v1";
const TRACKED_SECTIONS = [
  "about",
  "experience",
  "projects",
  "skills",
  "education",
  "contact",
];

/* ─── safe markdown rendering ───────────────────────────────────────────── */

function safeHref(href: string): string | undefined {
  return /^(https?:|mailto:|tel:|\/|#)/i.test(href.trim()) ? href : undefined;
}

function toPlainText(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*`]/g, "")
    .trim();
}

function FormattedMessage({
  text,
  onNavigateHash,
}: {
  text: string;
  onNavigateHash?: (hash: string) => void;
}) {
  const lines = text.split("\n");

  const renderInline = (str: string) => {
    const parts: React.ReactNode[] = [];
    let lastIdx = 0;
    const tokenRegex = /(\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`)/g;
    let match;

    while ((match = tokenRegex.exec(str)) !== null) {
      if (match.index > lastIdx) {
        parts.push(str.substring(lastIdx, match.index));
      }

      if (match[2] && match[3]) {
        const href = safeHref(match[3]);
        const isHash = Boolean(href?.startsWith("#"));
        const isHttp = Boolean(href?.startsWith("http"));
        parts.push(
          href ? (
            <a
              key={match.index}
              href={href}
              target={isHttp ? "_blank" : undefined}
              rel={isHttp ? "noopener noreferrer" : undefined}
              onClick={(e) => {
                if (href && isHash && onNavigateHash) {
                  e.preventDefault();
                  onNavigateHash(href);
                }
              }}
              className="font-medium text-amber-500 dark:text-amber-400 underline decoration-amber-500/50 underline-offset-2 transition-colors hover:decoration-amber-400"
            >
              {match[2]}
            </a>
          ) : (
            match[2]
          )
        );
      } else if (match[4]) {
        parts.push(
          <strong key={match.index} className="font-semibold text-zro-ink">
            {match[4]}
          </strong>
        );
      } else if (match[5]) {
        parts.push(
          <code
            key={match.index}
            className="rounded border border-amber-500/20 bg-amber-500/10 px-1 py-0.5 font-mono text-[0.8em] text-amber-600 dark:text-amber-300"
          >
            {match[5]}
          </code>
        );
      }
      lastIdx = tokenRegex.lastIndex;
    }

    if (lastIdx < str.length) {
      parts.push(str.substring(lastIdx));
    }

    return parts;
  };

  return (
    <div className="space-y-2 text-[0.875rem] leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={i} className="h-1.5" />;
        }
        if (trimmed === "---") {
          return <hr key={i} className="my-2.5 border-zro-line" />;
        }
        if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
          return (
            <div key={i} className="flex items-start gap-2.5 pl-1">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400/80 shadow-[0_0_6px_rgba(251,191,36,0.6)]" />
              <span>{renderInline(trimmed.substring(2))}</span>
            </div>
          );
        }
        if (/^\d+\.\s/.test(trimmed)) {
          const numMatch = trimmed.match(/^(\d+)\.\s(.*)$/);
          if (numMatch) {
            return (
              <div key={i} className="flex items-start gap-2.5 pl-1">
                <span className="font-mono text-[0.8rem] font-semibold text-amber-500 dark:text-amber-400">
                  {numMatch[1]}.
                </span>
                <span>{renderInline(numMatch[2])}</span>
              </div>
            );
          }
        }
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

/* ─── message bubble ────────────────────────────────────────────────────── */

function ActionIcon({ kind }: { kind: QuickAction["kind"] }) {
  switch (kind) {
    case "download":
      return <Download className="h-2.5 w-2.5" aria-hidden="true" />;
    case "mailto":
      return <Mail className="h-2.5 w-2.5" aria-hidden="true" />;
    default:
      return <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />;
  }
}

function MessageBubble({
  message,
  onCopy,
  isCopied,
  onFollowup,
  onNavigateHash,
  isLastAssistant,
}: {
  message: Message;
  onCopy?: (text: string) => void;
  isCopied?: boolean;
  onFollowup?: (q: string) => void;
  onNavigateHash?: (hash: string) => void;
  isLastAssistant?: boolean;
}) {
  const isUser = message.role === "user";

  return (
    <div className="zro-ask-row" data-role={message.role} role="listitem">
      <span
        className="zro-ask-avatar"
        data-role={message.role}
        aria-hidden="true"
      >
        {isUser ? (
          <User className="h-3.5 w-3.5" />
        ) : (
          <Sparkles className="h-3.5 w-3.5" />
        )}
      </span>
      <div className="zro-ask-bubble" data-role={message.role}>
        {isUser ? (
          <p className="text-[0.875rem] leading-relaxed text-zro-ink">
            {message.content}
          </p>
        ) : (
          <>
            {message.content ? (
              <FormattedMessage
                text={message.content}
                onNavigateHash={onNavigateHash}
              />
            ) : (
              <div
                className="flex items-center gap-1.5 py-0.5"
                aria-label="Thinking"
              >
                <span className="zro-ask-dot" />
                <span className="zro-ask-dot [animation-delay:-0.15s]" />
                <span className="zro-ask-dot [animation-delay:-0.3s]" />
              </div>
            )}

            {message.isStreaming && message.content && (
              <span className="zro-ask-caret" aria-hidden="true" />
            )}

            {!message.isStreaming && message.content && (
              <div className="zro-ask-msg-footer">
                <span className="font-mono text-[0.625rem] uppercase tracking-wider text-zro-faint">
                  On Aritra&apos;s Behalf ·{" "}
                  {message.providerLabel || "Live Context"}
                </span>
                {onCopy && (
                  <button
                    type="button"
                    onClick={() => onCopy(message.content)}
                    className="zro-ask-action-btn"
                    title="Copy response to clipboard"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
                        <span className="text-emerald-400">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            )}

            {!message.isStreaming &&
              isLastAssistant &&
              message.actions &&
              message.actions.length > 0 && (
                <div
                  className="zro-ask-actions"
                  role="group"
                  aria-label="Related portfolio links"
                >
                  {message.actions.map((action) => {
                    const isHash = action.kind === "scroll";
                    const isExternal = action.kind === "external";
                    return (
                      <a
                        key={`${action.label}-${action.href}`}
                        href={action.href}
                        target={isExternal || action.kind === "download" ? "_blank" : undefined}
                        rel={isExternal || action.kind === "download" ? "noopener noreferrer" : undefined}
                        onClick={(e) => {
                          if (isHash && onNavigateHash) {
                            e.preventDefault();
                            onNavigateHash(action.href);
                          }
                        }}
                        className="zro-ask-action-chip"
                      >
                        <ActionIcon kind={action.kind} />
                        <span>{action.label}</span>
                      </a>
                    );
                  })}
                </div>
              )}

            {!message.isStreaming &&
              isLastAssistant &&
              message.followups &&
              message.followups.length > 0 && (
                <div
                  className="zro-ask-followups"
                  role="group"
                  aria-label="Suggested follow-up questions"
                >
                  {message.followups.map((pill, idx) => (
                    <button
                      key={`${idx}-${pill}`}
                      type="button"
                      onClick={() => onFollowup?.(pill)}
                      className="zro-ask-followup-pill"
                    >
                      <Sparkles className="h-2.5 w-2.5 shrink-0 text-amber-400" />
                      <span>{pill}</span>
                    </button>
                  ))}
                </div>
              )}
          </>
        )}
      </div>
    </div>
  );
}

/* ─── SSE parser helper ─────────────────────────────────────────────────── */

async function readSseStream(
  body: ReadableStream<Uint8Array>,
  handlers: {
    onMeta?: (data: {
      provider?: string;
      providerLabel?: string;
      mode?: "live" | "contextual-local";
      remaining?: number;
      limit?: number;
    }) => void;
    onDelta?: (text: string) => void;
    onFollowups?: (data: {
      followups?: string[];
      actions?: QuickAction[];
    }) => void;
    onDone?: (fullText: string) => void;
    onError?: (message: string) => void;
  }
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const dispatchBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = "message";
    const dataParts: string[] = [];

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataParts.push(line.slice(5).trim());
      }
    }

    if (!dataParts.length) return;
    const rawJson = dataParts.join("\n");
    try {
      const parsed = JSON.parse(rawJson);
      if (eventName === "meta") handlers.onMeta?.(parsed);
      else if (eventName === "delta" && typeof parsed?.text === "string") {
        handlers.onDelta?.(parsed.text);
      } else if (eventName === "followups") {
        handlers.onFollowups?.(parsed);
      } else if (eventName === "done") {
        handlers.onDone?.(typeof parsed?.fullText === "string" ? parsed.fullText : "");
      } else if (eventName === "error") {
        handlers.onError?.(
          typeof parsed?.message === "string" ? parsed.message : "Stream error"
        );
      }
    } catch {
      /* ignore malformed SSE frames */
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        if (frame.trim()) dispatchBlock(frame);
      }
    }

    if (buffer.trim()) {
      dispatchBlock(buffer);
    }
  } finally {
    reader.releaseLock();
  }
}

/* ─── main component ────────────────────────────────────────────────────── */

export function HeroChatbot() {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [remainingQueries, setRemainingQueries] = useState<number>(
    DEFAULT_DAILY_LIMIT
  );
  const [dailyLimit, setDailyLimit] = useState<number>(DEFAULT_DAILY_LIMIT);
  const [liveProviderLabel, setLiveProviderLabel] =
    useState<string>("Real-Time Context");
  const [activeSection, setActiveSection] = useState<string>("hero");

  const [promptIndex, setPromptIndex] = useState(0);
  const [isFading, setIsFading] = useState(false);

  const threadRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<Message[]>([]);

  messagesRef.current = messages;

  // Hydrate conversation thread from sessionStorage and live quota from GET /api/chat
  useEffect(() => {
    try {
      const savedThread = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (savedThread) {
        const parsed = JSON.parse(savedThread) as Message[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed.map((m) => ({ ...m, isStreaming: false })));
        }
      }
    } catch {
      /* ignore storage errors */
    }

    let cancelled = false;
    fetch("/api/chat", { method: "GET" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (typeof data.limit === "number") setDailyLimit(data.limit);
        if (typeof data.remaining === "number") {
          setRemainingQueries(data.remaining);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  // Persist completed messages in sessionStorage
  useEffect(() => {
    try {
      const completed = messages.filter((m) => !m.isStreaming);
      if (completed.length > 0) {
        sessionStorage.setItem(
          SESSION_STORAGE_KEY,
          JSON.stringify(completed.slice(-MAX_HISTORY))
        );
      } else {
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
      }
    } catch {
      /* ignore storage errors */
    }
  }, [messages]);

  // Track visible page section for real-time page context
  useEffect(() => {
    const els = TRACKED_SECTIONS.map((id) =>
      document.getElementById(id)
    ).filter((el): el is HTMLElement => el !== null);
    if (!els.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id);
          }
        }
      },
      { rootMargin: "-35% 0px -50% 0px", threshold: 0 }
    );

    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  // Abort active stream on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const hasConversation = messages.length > 0;

  // Rotate prompt index every 3.8s when idle
  useEffect(() => {
    if (hasConversation || input.trim()) return;

    const interval = window.setInterval(() => {
      setIsFading(true);
      window.setTimeout(() => {
        setPromptIndex((prev) => (prev + 1) % ROTATING_PROMPTS.length);
        setIsFading(false);
      }, 200);
    }, 3800);

    return () => window.clearInterval(interval);
  }, [hasConversation, input]);

  // Auto-scroll thread during streaming
  useEffect(() => {
    if (threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
  }, [messages, streaming]);

  const handleNavigateHash = useCallback((href: string) => {
    if (!href.startsWith("#")) return;
    const id = decodeURIComponent(href.slice(1));
    const target = document.getElementById(id);
    if (target) {
      scrollToTarget(target);
      history.pushState(null, "", href);
    }
  }, []);

  const handleStop = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setStreaming(false);
    setMessages((prev) =>
      prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
    );
  }, []);

  const handleQuery = useCallback(
    async (queryText: string) => {
      const textToSend = queryText.trim();
      if (!textToSend || streaming) return;

      if (remainingQueries === 0) {
        const quotaMsg: Message = {
          id: `quota-${Date.now()}`,
          role: "assistant",
          content:
            `You've hit the daily limit of **${dailyLimit} questions** for today! 🎯\n\n` +
            `- Browse my enterprise experience and live projects in the sections below.\n` +
            `- Grab my verified [Résumé PDF](/resume.pdf).\n` +
            `- Email me directly at [aritradutta049@gmail.com](mailto:aritradutta049@gmail.com).\n\n` +
            `⚡ Daily quota resets at midnight UTC.`,
        };
        setMessages((prev) => [...prev, quotaMsg]);
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setInput("");
      setStreaming(true);

      const userMsg: Message = {
        id: `user-${Date.now()}`,
        role: "user",
        content: textToSend,
      };
      const assistantId = `assistant-${Date.now() + 1}`;
      const assistantShell: Message = {
        id: assistantId,
        role: "assistant",
        content: "",
        isStreaming: true,
      };

      const history = [...messagesRef.current, userMsg]
        .filter((m) => m.content.trim().length > 0)
        .slice(-MAX_HISTORY)
        .map((m) => ({ role: m.role, content: m.content }));

      setMessages((prev) => [...prev, userMsg, assistantShell]);

      const visitorTimezone =
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : undefined;

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify({
            messages: history,
            pageContext: {
              activeSection,
              visitorTimezone,
            },
          }),
          signal: controller.signal,
        });

        if (response.status === 429) {
          const data = await response.json();
          setRemainingQueries(0);
          if (typeof data?.limit === "number") setDailyLimit(data.limit);
          const reply =
            data?.reply ||
            "Daily question limit reached. Feel free to explore my work below or grab my [Résumé PDF](/resume.pdf).";
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: reply,
                    isStreaming: false,
                    providerLabel: "Daily Limit",
                  }
                : m
            )
          );
          setAnnouncement(toPlainText(reply));
          setStreaming(false);
          return;
        }

        if (!response.ok) {
          throw new Error(`Server returned ${response.status}`);
        }

        const contentType = response.headers.get("content-type") ?? "";
        if (contentType.includes("text/event-stream") && response.body) {
          let streamedText = "";

          await readSseStream(response.body, {
            onMeta: (meta) => {
              if (typeof meta.remaining === "number") {
                setRemainingQueries(meta.remaining);
              }
              if (typeof meta.limit === "number") {
                setDailyLimit(meta.limit);
              }
              if (meta.providerLabel) {
                setLiveProviderLabel(
                  meta.mode === "live"
                    ? `${meta.providerLabel} · Live`
                    : "Real-Time Context"
                );
              }
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        providerLabel: meta.providerLabel,
                        mode: meta.mode,
                      }
                    : m
                )
              );
            },
            onDelta: (delta) => {
              streamedText += delta;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: streamedText, isStreaming: true }
                    : m
                )
              );
            },
            onFollowups: (payload) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        followups: payload.followups,
                        actions: payload.actions,
                      }
                    : m
                )
              );
            },
            onDone: (fullText) => {
              const resolved = fullText || streamedText;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: resolved, isStreaming: false }
                    : m
                )
              );
              setAnnouncement(toPlainText(resolved));
            },
            onError: (errMessage) => {
              throw new Error(errMessage);
            },
          });

          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, isStreaming: false } : m
            )
          );
          setStreaming(false);
        } else {
          const data = await response.json();
          if (typeof data.remaining === "number") {
            setRemainingQueries(data.remaining);
          }
          if (typeof data.limit === "number") {
            setDailyLimit(data.limit);
          }
          const rawReply: string =
            data.reply ||
            "Try asking me about my TCS Java microservices work, AlgoGuru, or my core stack.";
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: rawReply,
                    isStreaming: false,
                    followups: data.followups,
                    actions: data.actions,
                    providerLabel: data.providerLabel,
                    mode: data.mode,
                  }
                : m
            )
          );
          setAnnouncement(toPlainText(rawReply));
          setStreaming(false);
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") {
          setStreaming(false);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, isStreaming: false } : m
            )
          );
          return;
        }
        console.error("Chat error:", err);
        setStreaming(false);
        const errorCopy =
          "I hit a momentary connection hiccup. You can still browse my work below, grab my [Résumé PDF](/resume.pdf), or email me at [aritradutta049@gmail.com](mailto:aritradutta049@gmail.com).";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: m.content || errorCopy,
                  isStreaming: false,
                }
              : m
          )
        );
        setAnnouncement(toPlainText(errorCopy));
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    [activeSection, dailyLimit, remainingQueries, streaming]
  );

  const handleClear = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setMessages([]);
    setAnnouncement("");
    setStreaming(false);
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  const handleCopy = useCallback((id: string, text: string) => {
    navigator.clipboard.writeText(toPlainText(text));
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 2000);
  }, []);

  const contextTopic =
    messages.find((m) => m.role === "user")?.content ?? "";

  return (
    <div className="zro-ask relative mx-auto w-full max-w-4xl">
      {/* Topline status row */}
      <div className="zro-ask-topline">
        <div className="flex flex-wrap items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)] shrink-0" />
          <span className="zro-eyebrow flex items-center gap-2 font-semibold tracking-[0.14em] text-zro-ink text-[0.7rem]">
            ASK MY RÉSUMÉ
          </span>
          <span className="hidden sm:inline-flex items-center rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 font-mono text-[0.6rem] font-medium uppercase tracking-wider text-amber-500 dark:text-amber-400">
            Speaking as Aritra
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[0.6rem] font-medium transition-colors ${
              remainingQueries === 0
                ? "border border-red-500/30 bg-red-500/10 text-red-400"
                : remainingQueries <= 3
                ? "border border-amber-500/30 bg-amber-500/10 text-amber-500 dark:text-amber-300"
                : "border border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
            }`}
            title="Daily questions quota (resets at midnight UTC)"
          >
            <span className="h-1 w-1 rounded-full bg-current" />
            <span>
              {remainingQueries}/{dailyLimit} Daily
            </span>
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="zro-ask-live zro-metric flex items-center gap-1.5 font-mono text-[0.625rem] text-zro-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
            <span>{liveProviderLabel.toUpperCase()}</span>
          </span>
          {hasConversation && (
            <button
              type="button"
              onClick={handleClear}
              className="zro-ask-clear-mini inline-flex items-center gap-1 px-2 py-1 text-[0.6875rem] font-mono text-zro-muted hover:text-red-400 transition-colors"
              title="Reset conversation"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Conversation thread */}
      {hasConversation && (
        <div
          ref={threadRef}
          className="zro-ask-thread"
          role="list"
          aria-label="Real-time conversation with Aritra"
        >
          {messages.map((m, idx) => {
            const isLastAssistant =
              m.role === "assistant" &&
              idx === messages.map((msg) => msg.role).lastIndexOf("assistant");

            return (
              <MessageBubble
                key={m.id}
                message={m}
                onCopy={
                  m.role === "assistant"
                    ? (txt) => handleCopy(m.id, txt)
                    : undefined
                }
                isCopied={copiedId === m.id}
                onFollowup={handleQuery}
                onNavigateHash={handleNavigateHash}
                isLastAssistant={isLastAssistant}
              />
            );
          })}
        </div>
      )}

      {/* Thread topic — anchors the follow-up exchange */}
      {hasConversation && contextTopic && (
        <p className="zro-ask-context">
          <span className="zro-ask-context-label">Topic</span>
          <span className="zro-ask-context-text">{contextTopic}</span>
        </p>
      )}

      {/* Input bar — floating obsidian glass console with champagne specular rim */}
      <div className="zro-ask-shell">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (streaming) {
              handleStop();
            } else {
              handleQuery(input);
            }
          }}
          className="zro-ask-bar"
        >
          <span aria-hidden="true" className="zro-ask-prompt">
            <Sparkles className="h-4 w-4 text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.6)]" />
          </span>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={remainingQueries === 0}
            placeholder={
              remainingQueries === 0
                ? `Daily ${dailyLimit}-query limit reached · View résumé or sections below`
                : hasConversation
                ? "Ask me a follow-up question…"
                : ROTATING_PROMPTS[promptIndex]
            }
            aria-label="Ask me a question about my résumé"
            autoComplete="off"
            className={`zro-ask-input ${isFading ? "is-fading" : ""}`}
          />
          <kbd aria-hidden="true" className="zro-ask-kbd">
            Enter ↵
          </kbd>
          {streaming ? (
            <button
              type="button"
              onClick={handleStop}
              aria-label="Stop response"
              title="Stop streaming"
              className="zro-ask-submit zro-ask-stop"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim() || remainingQueries === 0}
              aria-label="Send question"
              className="zro-ask-submit"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
        </form>
      </div>

      {/* Smart Query Pills */}
      <div className="zro-ask-chips-wrap">
        <div
          className="zro-ask-chips"
          role="group"
          aria-label="Suggested questions"
        >
          {CATEGORIES.map((cat, i) => {
            const Icon = cat.icon;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleQuery(cat.query)}
                disabled={streaming}
                style={
                  { "--ask-accent": cat.accent, "--i": i } as CSSProperties
                }
                className="zro-ask-chip group"
              >
                <span
                  className="zro-ask-chip-icon-box"
                  style={{ color: cat.accent }}
                >
                  <Icon
                    className="h-3.5 w-3.5 transition-transform duration-200 group-hover:scale-110"
                    aria-hidden="true"
                  />
                </span>
                <span className="zro-ask-chip-text flex items-center gap-1.5 whitespace-nowrap">
                  <span className="zro-ask-chip-label font-semibold text-zro-ink">
                    {cat.label}
                  </span>
                  <span className="text-zro-faint/40 select-none">·</span>
                  <span className="zro-ask-chip-hint font-mono text-zro-faint text-[0.6875rem]">
                    {cat.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Persistent live region for screen-reader announcements */}
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-busy={streaming}
        className="sr-only"
      >
        {announcement}
      </p>
    </div>
  );
}
