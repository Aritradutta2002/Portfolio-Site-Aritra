import {
  buildSystemPrompt,
  type ChatMessage,
  type LivePageContext,
  type QuickAction,
} from "./knowledgeBase";
import { synthesizeLocalContextualReply } from "./localContextualResponder";

export const MAX_HISTORY_TURNS = 10;
export const CONNECT_TIMEOUT_MS = 10000;
export const STREAM_IDLE_TIMEOUT_MS = 20000;

function envTrim(val?: string): string {
  return val ? val.trim() : "";
}

export type ProviderKind =
  | "gemini"
  | "groq"
  | "nvidia"
  | "openrouter"
  | "openai"
  | "custom"
  | "local";

export interface ProviderCandidate {
  id: Exclude<ProviderKind, "local">;
  label: string;
  format: "gemini" | "openai";
  url: string;
  apiKey: string;
  model: string;
  extraHeaders?: Record<string, string>;
}

export interface StreamedChatHandle {
  provider: ProviderKind;
  providerLabel: string;
  model: string;
  mode: "live" | "contextual-local";
  stream: AsyncGenerator<string, void, unknown>;
  fallbackFollowups: string[];
  actions: QuickAction[];
}

const FOLLOWUP_TAG_MARKER = "<!--";
const FOLLOWUP_TAG_REGEX = /<!--\s*FOLLOWUPS:\s*(\[[\s\S]*?\])\s*-->/i;

/**
 * Trim conversation history to recent valid turns.
 */
export function trimHistory(
  messages: ChatMessage[],
  max: number = MAX_HISTORY_TURNS
): ChatMessage[] {
  return messages
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim().length > 0
    )
    .slice(-max)
    .map((m) => ({ role: m.role, content: m.content.trim() }));
}

/**
 * Inspect server environment and return configured provider candidates in priority order.
 */
export function getProviderCandidates(
  env: NodeJS.ProcessEnv = process.env
): ProviderCandidate[] {
  const candidates: ProviderCandidate[] = [];

  const geminiKey = envTrim(env.GEMINI_API_KEY);
  if (geminiKey) {
    const model = envTrim(env.GEMINI_CHAT_MODEL) || "gemini-2.5-flash";
    candidates.push({
      id: "gemini",
      label: "Gemini",
      format: "gemini",
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:streamGenerateContent?alt=sse`,
      apiKey: geminiKey,
      model,
    });
  }

  const groqKey = envTrim(env.GROQ_API_KEY);
  if (groqKey) {
    candidates.push({
      id: "groq",
      label: "Groq",
      format: "openai",
      url: "https://api.groq.com/openai/v1/chat/completions",
      apiKey: groqKey,
      model: envTrim(env.GROQ_CHAT_MODEL) || "llama-3.3-70b-versatile",
    });
  }

  const nvidiaKey = envTrim(env.NVIDIA_API_KEY);
  if (nvidiaKey) {
    const nvidiaModels = Array.from(
      new Set(
        [
          envTrim(env.NVIDIA_CHAT_MODEL),
          "meta/llama-3.3-70b-instruct",
          "nvidia/llama-3.1-nemotron-70b-instruct",
        ].filter(Boolean)
      )
    );
    for (const model of nvidiaModels) {
      candidates.push({
        id: "nvidia",
        label: "NVIDIA NIM",
        format: "openai",
        url: "https://integrate.api.nvidia.com/v1/chat/completions",
        apiKey: nvidiaKey,
        model,
      });
    }
  }

  const openrouterKey = envTrim(env.OPENROUTER_API_KEY);
  if (openrouterKey) {
    candidates.push({
      id: "openrouter",
      label: "OpenRouter",
      format: "openai",
      url: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: openrouterKey,
      model:
        envTrim(env.OPENROUTER_CHAT_MODEL) || "meta-llama/llama-3.3-70b-instruct",
      extraHeaders: {
        "HTTP-Referer": "https://www.aritradutta.tech",
        "X-Title": "Aritra Dutta Interactive Resume",
      },
    });
  }

  const openaiKey = envTrim(env.OPENAI_API_KEY);
  if (openaiKey) {
    candidates.push({
      id: "openai",
      label: "OpenAI",
      format: "openai",
      url: "https://api.openai.com/v1/chat/completions",
      apiKey: openaiKey,
      model: envTrim(env.OPENAI_CHAT_MODEL) || "gpt-4o-mini",
    });
  }

  const customKey = envTrim(env.LLM_API_KEY);
  const customBase = envTrim(env.LLM_BASE_URL);
  if (customKey && customBase) {
    const base = customBase.replace(/\/+$/, "");
    candidates.push({
      id: "custom",
      label: "Custom LLM",
      format: "openai",
      url: base.endsWith("/chat/completions")
        ? base
        : `${base}/chat/completions`,
      apiKey: customKey,
      model: envTrim(env.LLM_MODEL) || "gpt-4o-mini",
    });
  }

  return candidates;
}

export function getConfiguredProviderIds(
  env: NodeJS.ProcessEnv = process.env
): string[] {
  return Array.from(new Set(getProviderCandidates(env).map((c) => c.id)));
}

function redactPotentialSecret(msg: string): string {
  return msg
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(/([?&]key=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/\b(nvapi-|AIza|gsk_|sk-)[A-Za-z0-9_-]{8,}\b/g, "$1[REDACTED]");
}

function parseSseDataDelta(
  format: "gemini" | "openai",
  rawData: string
): string {
  if (!rawData || rawData === "[DONE]") return "";
  try {
    const json = JSON.parse(rawData);
    if (format === "gemini") {
      const parts = json?.candidates?.[0]?.content?.parts;
      if (Array.isArray(parts)) {
        return parts
          .map((p: { text?: string }) => (typeof p?.text === "string" ? p.text : ""))
          .join("");
      }
      return "";
    }
    const content = json?.choices?.[0]?.delta?.content;
    return typeof content === "string" ? content : "";
  } catch {
    return "";
  }
}

async function* readSseDeltas(
  body: ReadableStream<Uint8Array>,
  format: "gemini" | "openai",
  onChunkActivity?: () => void
): AsyncGenerator<string, void, unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let lineBuffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      onChunkActivity?.();
      lineBuffer += decoder.decode(value, { stream: true });

      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        const delta = parseSseDataDelta(format, payload);
        if (delta) yield delta;
      }
    }

    const tail = lineBuffer.trim();
    if (tail.startsWith("data:")) {
      const payload = tail.slice(5).trim();
      const delta = parseSseDataDelta(format, payload);
      if (delta) yield delta;
    }
  } finally {
    reader.releaseLock();
  }
}

async function tryOpenCandidateStream(
  candidate: ProviderCandidate,
  systemPrompt: string,
  messages: ChatMessage[],
  fetchImpl: typeof fetch,
  parentSignal?: AbortSignal
): Promise<{
  firstDelta: string;
  rest: AsyncGenerator<string, void, unknown>;
  cleanup: () => void;
}> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined = setTimeout(
    () => controller.abort(),
    CONNECT_TIMEOUT_MS
  );

  const resetIdleTimer = () => {
    if (timeoutId) clearTimeout(timeoutId);
    timeoutId = setTimeout(() => controller.abort(), STREAM_IDLE_TIMEOUT_MS);
  };

  const cleanup = () => {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = undefined;
    }
    parentSignal?.removeEventListener("abort", onParentAbort);
  };

  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      cleanup();
      throw new Error("Client aborted request");
    }
    parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
    ...(candidate.extraHeaders ?? {}),
  };

  let bodyPayload: Record<string, unknown>;
  if (candidate.format === "gemini") {
    headers["x-goog-api-key"] = candidate.apiKey;
    bodyPayload = {
      system_instruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: messages.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
      generationConfig: {
        temperature: 0.35,
        topP: 0.88,
        maxOutputTokens: 450,
      },
    };
  } else {
    headers.Authorization = `Bearer ${candidate.apiKey}`;
    bodyPayload = {
      model: candidate.model,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages,
      ],
      temperature: 0.35,
      top_p: 0.88,
      max_tokens: 450,
      stream: true,
    };
  }

  try {
    const res = await fetchImpl(candidate.url, {
      method: "POST",
      headers,
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    });

    if (!res.ok || !res.body) {
      throw new Error(
        `${candidate.label} (${candidate.model}) returned HTTP ${res.status}`
      );
    }

    const generator = readSseDeltas(
      res.body,
      candidate.format,
      resetIdleTimer
    );
    let firstDelta = "";
    while (true) {
      const next = await generator.next();
      if (next.done) break;
      if (next.value) {
        firstDelta = next.value;
        break;
      }
    }

    if (!firstDelta) {
      throw new Error(
        `${candidate.label} (${candidate.model}) closed stream without tokens`
      );
    }

    resetIdleTimer();
    return { firstDelta, rest: generator, cleanup };
  } catch (err) {
    cleanup();
    throw err;
  }
}

/**
 * Create a streaming responder handle trying configured live LLM providers first,
 * and seamlessly falling back to the multi-turn local contextual engine.
 */
export async function createChatStream(
  messages: ChatMessage[],
  liveContext: LivePageContext = {},
  options: {
    env?: NodeJS.ProcessEnv;
    fetchImpl?: typeof fetch;
    now?: Date;
    paceLocalMs?: number;
    signal?: AbortSignal;
  } = {}
): Promise<StreamedChatHandle> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? new Date();
  const paceLocalMs = options.paceLocalMs ?? 12;

  const trimmed = trimHistory(messages);
  const localContext = synthesizeLocalContextualReply(trimmed, liveContext, now);
  const systemPrompt = buildSystemPrompt(liveContext, now);
  const candidates = getProviderCandidates(env);

  for (const candidate of candidates) {
    if (options.signal?.aborted) break;
    try {
      const { firstDelta, rest, cleanup } = await tryOpenCandidateStream(
        candidate,
        systemPrompt,
        trimmed,
        fetchImpl,
        options.signal
      );

      async function* mergedLiveStream(): AsyncGenerator<string, void, unknown> {
        try {
          yield firstDelta;
          for await (const chunk of rest) {
            yield chunk;
          }
        } finally {
          cleanup();
        }
      }

      return {
        provider: candidate.id,
        providerLabel: candidate.label,
        model: candidate.model,
        mode: "live",
        stream: mergedLiveStream(),
        fallbackFollowups: localContext.followups,
        actions: localContext.actions,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(
        `[Chat/LLM] ${candidate.label} (${candidate.model}) failed, falling back:`,
        redactPotentialSecret(msg)
      );
    }
  }

  async function* localWordStream(): AsyncGenerator<string, void, unknown> {
    const parts = localContext.reply.match(/\S+\s*|\s+/g) ?? [
      localContext.reply,
    ];
    const batchSize = 3;
    for (let i = 0; i < parts.length; i += batchSize) {
      if (paceLocalMs > 0 && i > 0) {
        await new Promise((resolve) => setTimeout(resolve, paceLocalMs));
      }
      yield parts.slice(i, i + batchSize).join("");
    }
  }

  return {
    provider: "local",
    providerLabel: "Resume Twin",
    model: "contextual-local-v1",
    mode: "contextual-local",
    stream: localWordStream(),
    fallbackFollowups: localContext.followups,
    actions: localContext.actions,
  };
}

/**
 * Filter a streamed text generator to strip trailing `<!--FOLLOWUPS:[...]-->` tags
 * cleanly across arbitrary chunk boundaries while capturing any parsed follow-ups.
 */
export async function* streamWithoutFollowupTag(
  source: AsyncGenerator<string, void, unknown>,
  onComplete: (result: { fullText: string; parsedFollowups: string[] | null }) => void
): AsyncGenerator<string, void, unknown> {
  let pending = "";
  let emittedText = "";
  let fullRaw = "";

  const safePrefixLength = (text: string): number => {
    for (let len = Math.min(FOLLOWUP_TAG_MARKER.length - 1, text.length); len >= 1; len--) {
      if (FOLLOWUP_TAG_MARKER.startsWith(text.slice(-len))) {
        return text.length - len;
      }
    }
    return text.length;
  };

  for await (const chunk of source) {
    fullRaw += chunk;
    pending += chunk;

    const markerIdx = pending.indexOf(FOLLOWUP_TAG_MARKER);
    if (markerIdx !== -1) {
      if (markerIdx > 0) {
        const clean = pending.slice(0, markerIdx);
        emittedText += clean;
        yield clean;
        pending = pending.slice(markerIdx);
      }

      const closeIdx = pending.indexOf("-->");
      if (closeIdx !== -1) {
        const tag = pending.slice(0, closeIdx + 3);
        const afterTag = pending.slice(closeIdx + 3);
        if (!FOLLOWUP_TAG_REGEX.test(tag)) {
          emittedText += tag;
          yield tag;
        }
        pending = afterTag;
      }
      continue;
    }

    const flushUntil = safePrefixLength(pending);
    if (flushUntil > 0) {
      const out = pending.slice(0, flushUntil);
      emittedText += out;
      yield out;
      pending = pending.slice(flushUntil);
    }
  }

  let parsedFollowups: string[] | null = null;
  const match = fullRaw.match(FOLLOWUP_TAG_REGEX);
  if (match?.[1]) {
    try {
      const arr = JSON.parse(match[1]);
      if (Array.isArray(arr)) {
        const cleaned = arr
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.trim())
          .slice(0, 3);
        if (cleaned.length > 0) parsedFollowups = cleaned;
      }
    } catch {
      parsedFollowups = null;
    }
  }

  if (pending) {
    const strippedTail = pending.replace(FOLLOWUP_TAG_REGEX, "");
    if (strippedTail && !strippedTail.startsWith(FOLLOWUP_TAG_MARKER)) {
      emittedText += strippedTail;
      yield strippedTail;
    }
  }

  onComplete({
    fullText: emittedText.trim(),
    parsedFollowups,
  });
}
