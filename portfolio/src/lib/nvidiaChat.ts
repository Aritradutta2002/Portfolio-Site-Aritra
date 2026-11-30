/**
 * NVIDIA chat-completions client (OpenAI-compatible).
 * Preserved as a dedicated helper while sharing the 1st-person system prompt
 * and model configuration with llmProviders.ts.
 */

import { buildSystemPrompt, type ChatMessage } from "./knowledgeBase";
import { MAX_HISTORY_TURNS, trimHistory } from "./llmProviders";

export const NVIDIA_CHAT_URL =
  "https://integrate.api.nvidia.com/v1/chat/completions";

/** Default model. Override with NVIDIA_CHAT_MODEL for your key's entitlements. */
export const DEFAULT_NVIDIA_MODEL = "meta/llama-3.3-70b-instruct";

export { MAX_HISTORY_TURNS, trimHistory };
export type { ChatMessage };

export class NvidiaChatError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "NvidiaChatError";
    this.status = status;
  }
}

/**
 * Call NVIDIA with the 1st-person portfolio system prompt prepended to history.
 */
export async function callNvidiaChat(
  messages: ChatMessage[],
  apiKey: string,
  model: string = process.env.NVIDIA_CHAT_MODEL || DEFAULT_NVIDIA_MODEL
): Promise<string> {
  if (!apiKey) {
    throw new NvidiaChatError("Missing NVIDIA API key");
  }

  const payload = {
    model,
    messages: [
      { role: "system", content: buildSystemPrompt() },
      ...trimHistory(messages),
    ],
    temperature: 0.35,
    top_p: 0.88,
    max_tokens: 450,
    stream: false,
  };

  let res: Response;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    res = await fetch(NVIDIA_CHAT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (networkErr) {
    throw new NvidiaChatError(
      `Network error calling NVIDIA: ${(networkErr as Error).message}`
    );
  } finally {
    clearTimeout(timeoutId);
  }

  if (!res.ok) {
    throw new NvidiaChatError(`NVIDIA API returned HTTP ${res.status}`, res.status);
  }

  const data = await res.json();
  const reply: string | undefined = data?.choices?.[0]?.message?.content;

  if (!reply || !reply.trim()) {
    throw new NvidiaChatError("NVIDIA API returned an empty reply");
  }

  return reply
    .replace(/<!--\s*FOLLOWUPS:\s*\[[\s\S]*?\]\s*-->/gi, "")
    .trim();
}
