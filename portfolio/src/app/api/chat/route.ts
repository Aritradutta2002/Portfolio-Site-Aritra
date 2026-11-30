import { NextResponse } from "next/server";
import type { ChatMessage, LivePageContext } from "@/lib/knowledgeBase";
import {
  createChatStream,
  getConfiguredProviderIds,
  streamWithoutFollowupTag,
  trimHistory,
} from "@/lib/llmProviders";
import {
  checkDailyRateLimit,
  getRateLimitHeaders,
  peekDailyRateLimit,
} from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

function sanitizeContext(raw: unknown): LivePageContext {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  const str = (v: unknown, max = 64) =>
    typeof v === "string" ? v.trim().slice(0, max) : undefined;

  return {
    activeSection: str(obj.activeSection, 32),
    projectCategory: str(obj.projectCategory, 40),
    visitorTimezone: str(obj.visitorTimezone, 64),
  };
}

function formatSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function GET(req: Request) {
  const rateLimit = peekDailyRateLimit(req);
  const headers = {
    "Cache-Control": "no-store",
    ...getRateLimitHeaders(rateLimit),
  };

  return NextResponse.json(
    {
      ok: true,
      remaining: rateLimit.remaining,
      limit: rateLimit.limit,
      resetAt: rateLimit.resetAt,
      liveAiEnabled: getConfiguredProviderIds().length > 0,
    },
    { headers }
  );
}

export async function POST(req: Request) {
  try {
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const rawMessages = Array.isArray(body?.messages)
      ? (body.messages as ChatMessage[])
      : [];
    const messages = trimHistory(rawMessages);

    if (!messages.length) {
      return NextResponse.json(
        { error: "No messages provided." },
        { status: 400 }
      );
    }

    const rateLimit = checkDailyRateLimit(req);
    const rateLimitHeaders = getRateLimitHeaders(rateLimit);

    if (!rateLimit.allowed) {
      const quotaExhaustedReply =
        `You've hit the daily limit of **${rateLimit.limit} questions** for today! 🎯\n\n` +
        `- Browse my enterprise experience and live projects in the sections below.\n` +
        `- Grab my verified [Résumé PDF](/resume.pdf).\n` +
        `- Reach me directly at [aritradutta049@gmail.com](mailto:aritradutta049@gmail.com).\n\n` +
        `⚡ Daily quota resets at midnight UTC — thank you for stopping by!`;

      return NextResponse.json(
        {
          reply: quotaExhaustedReply,
          provider: "rate-limited",
          rateLimited: true,
          remaining: 0,
          limit: rateLimit.limit,
          resetAt: rateLimit.resetAt,
        },
        {
          status: 429,
          headers: rateLimitHeaders,
        }
      );
    }

    const pageContext = sanitizeContext(body?.pageContext);
    const wantsSse =
      req.headers.get("accept")?.includes("text/event-stream") &&
      body?.stream !== false;

    const handle = await createChatStream(messages, pageContext, {
      signal: req.signal,
    });

    if (!wantsSse) {
      let fullText = "";
      let parsedFollowups: string[] | null = null;
      for await (const delta of streamWithoutFollowupTag(
        handle.stream,
        (result) => {
          fullText = result.fullText;
          parsedFollowups = result.parsedFollowups;
        }
      )) {
        void delta;
      }

      return NextResponse.json(
        {
          reply: fullText,
          provider: handle.provider,
          providerLabel: handle.providerLabel,
          model: handle.model,
          mode: handle.mode,
          followups: parsedFollowups ?? handle.fallbackFollowups,
          actions: handle.actions,
          remaining: rateLimit.remaining,
          limit: rateLimit.limit,
          resetAt: rateLimit.resetAt,
        },
        { headers: rateLimitHeaders }
      );
    }

    const encoder = new TextEncoder();

    const readable = new ReadableStream<Uint8Array>({
      async start(controller) {
        const safeEnqueue = (chunk: string) => {
          if (req.signal.aborted) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            /* stream already closed */
          }
        };

        try {
          safeEnqueue(
            formatSseEvent("meta", {
              provider: handle.provider,
              providerLabel: handle.providerLabel,
              model: handle.model,
              mode: handle.mode,
              remaining: rateLimit.remaining,
              limit: rateLimit.limit,
              resetAt: rateLimit.resetAt,
            })
          );

          let finalText = "";
          let parsedFollowups: string[] | null = null;

          for await (const delta of streamWithoutFollowupTag(
            handle.stream,
            (result) => {
              finalText = result.fullText;
              parsedFollowups = result.parsedFollowups;
            }
          )) {
            if (req.signal.aborted) break;
            safeEnqueue(formatSseEvent("delta", { text: delta }));
          }

          if (!req.signal.aborted) {
            safeEnqueue(
              formatSseEvent("followups", {
                followups: parsedFollowups ?? handle.fallbackFollowups,
                actions: handle.actions,
              })
            );
            safeEnqueue(formatSseEvent("done", { fullText: finalText }));
          }
        } catch (streamErr) {
          if (!req.signal.aborted) {
            console.error("[API/Chat] Stream error:", streamErr);
            safeEnqueue(
              formatSseEvent("error", {
                message: "Stream interrupted while generating response.",
              })
            );
          }
        } finally {
          try {
            controller.close();
          } catch {
            /* controller already closed */
          }
        }
      },
    });

    return new Response(readable, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        Connection: "keep-alive",
        ...rateLimitHeaders,
      },
    });
  } catch (error) {
    console.error("[API/Chat] Error in chat handler:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
