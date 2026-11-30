import assert from "node:assert/strict";
import test from "node:test";
import {
  buildKnowledgeChunks,
  buildSystemPrompt,
  computeTcsTenure,
} from "../src/lib/knowledgeBase";
import {
  createChatStream,
  getProviderCandidates,
  streamWithoutFollowupTag,
} from "../src/lib/llmProviders";
import { synthesizeLocalContextualReply } from "../src/lib/localContextualResponder";
import {
  _resetRateLimitsForTesting,
  checkDailyRateLimit,
  getDailyLimit,
  peekDailyRateLimit,
} from "../src/lib/rateLimit";

function makeSseResponse(lines: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) {
        controller.enqueue(encoder.encode(line));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { "Content-Type": "text/event-stream" },
  });
}

test("knowledgeBase unifies all sources, computes live TCS tenure, and excludes phone by default", () => {
  const prevExpose = process.env.CHAT_EXPOSE_PHONE;
  delete process.env.CHAT_EXPOSE_PHONE;

  try {
    const fixedNow = new Date("2026-11-30T12:00:00Z");
    const tenure = computeTcsTenure(fixedNow);
    assert.equal(tenure.months, 26);
    assert.equal(tenure.label, "2 yrs 2 mos");

    const chunks = buildKnowledgeChunks(fixedNow);
    const ids = chunks.map((c) => c.id);
    assert.ok(ids.includes("tcs-element-fleet"));
    assert.ok(ids.includes("tcs-ultimatix"));
    assert.ok(ids.includes("project-algoguru"));
    assert.ok(ids.includes("project-other-builds"));
    assert.ok(ids.includes("education"));

    const prompt = buildSystemPrompt(
      { activeSection: "projects", projectCategory: "GENAI & FULL-STACK" },
      fixedNow
    );
    assert.match(prompt, /FIRST PERSON \("I", "my", "me"\)/);
    assert.match(prompt, /2 yrs 2 mos/);
    assert.match(prompt, /#projects/);
    assert.match(prompt, /Oracle → PostgreSQL/);
    assert.match(prompt, /iDeclare/);
    assert.doesNotMatch(prompt, /6295699190/);
  } finally {
    if (prevExpose !== undefined) process.env.CHAT_EXPOSE_PHONE = prevExpose;
  }
});

test("localContextualResponder answers in 1st person with multi-turn & detail grounding", () => {
  const fixedNow = new Date("2026-11-30T12:00:00Z");

  // Specific detail probe: Ultimatix Oracle -> PostgreSQL
  const oracleRes = synthesizeLocalContextualReply(
    [{ role: "user", content: "Tell me about your Oracle to PostgreSQL migration" }],
    {},
    fixedNow
  );
  assert.match(oracleRes.reply, /\bI\b|\bmy\b/i);
  assert.match(oracleRes.reply, /Oracle|PostgreSQL/i);
  assert.match(oracleRes.reply, /30×/);
  assert.doesNotMatch(oracleRes.reply, /snapshot of Aritra/i);

  // Multi-turn follow-up resolution on AlgoGuru
  const turn1Res = synthesizeLocalContextualReply(
    [{ role: "user", content: "Tell me about AlgoGuru" }],
    {},
    fixedNow
  );
  const followupRes = synthesizeLocalContextualReply(
    [
      { role: "user", content: "Tell me about AlgoGuru" },
      {
        role: "assistant",
        content: turn1Res.reply,
      },
      { role: "user", content: "What stack did you use there?" },
    ],
    {},
    fixedNow
  );
  assert.ok(
    followupRes.matchedChunkIds.includes("project-algoguru"),
    `Expected project-algoguru in matchedChunkIds, got ${followupRes.matchedChunkIds.join(",")}`
  );
  assert.match(followupRes.reply, /LangChain|Supabase|React/i);
  assert.notDeepEqual(followupRes.followups, turn1Res.followups);

  // Private logistics honesty check
  const salaryRes = synthesizeLocalContextualReply(
    [{ role: "user", content: "What is your expected CTC and notice period?" }],
    {},
    fixedNow
  );
  assert.match(salaryRes.reply, /aritradutta049@gmail\.com/);
  assert.match(salaryRes.reply, /compensation|notice-period/i);
});

test("streamWithoutFollowupTag strips trailing FOLLOWUPS tag across arbitrary 1-char splits", async () => {
  const fullPayload =
    "At TCS, I upgraded **Java 8** services to **Java 21**.\n<!--FOLLOWUPS:[\"How did you achieve 20x speedup?\",\"Tell me about AlgoGuru\"]-->";

  async function* charByChar(): AsyncGenerator<string, void, unknown> {
    for (const ch of fullPayload) {
      yield ch;
    }
  }

  let captured: { fullText: string; parsedFollowups: string[] | null } = {
    fullText: "",
    parsedFollowups: null,
  };

  let streamedOut = "";
  for await (const delta of streamWithoutFollowupTag(charByChar(), (res) => {
    captured = res;
  })) {
    streamedOut += delta;
  }

  assert.equal(
    streamedOut.trim(),
    "At TCS, I upgraded **Java 8** services to **Java 21**."
  );
  assert.equal(
    captured.fullText,
    "At TCS, I upgraded **Java 8** services to **Java 21**."
  );
  assert.deepEqual(captured.parsedFollowups, [
    "How did you achieve 20x speedup?",
    "Tell me about AlgoGuru",
  ]);
});

test("createChatStream cascades across providers on error and streams Gemini/OpenAI SSE", async () => {
  const calls: string[] = [];
  const fakeEnv: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    GEMINI_API_KEY: "gem-test",
    GROQ_API_KEY: "groq-test",
  };

  const candidates = getProviderCandidates(fakeEnv);
  assert.deepEqual(
    candidates.map((c) => c.id),
    ["gemini", "groq"]
  );

  // Case 1: Gemini returns 429, Groq succeeds with OpenAI SSE
  const mockFetchFailover: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("generativelanguage.googleapis.com")) {
      return new Response("rate limited", { status: 429 });
    }
    return makeSseResponse([
      'data: {"choices":[{"delta":{"content":"I built "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"**AlgoGuru** end-to-end."}}]}\n\n',
      "data: [DONE]\n\n",
    ]);
  };

  const handle = await createChatStream(
    [{ role: "user", content: "Tell me about AlgoGuru" }],
    { activeSection: "projects" },
    { env: fakeEnv, fetchImpl: mockFetchFailover, paceLocalMs: 0 }
  );

  assert.equal(calls.length, 2);
  assert.equal(handle.provider, "groq");
  assert.equal(handle.mode, "live");

  let text = "";
  for await (const chunk of handle.stream) {
    text += chunk;
  }
  assert.equal(text, "I built **AlgoGuru** end-to-end.");

  // Case 2: Gemini SSE succeeds directly using x-goog-api-key header (never URL query param)
  // Also verifies leading/trailing whitespace & newlines in env keys are safely trimmed.
  const geminiOnlyEnv: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    GEMINI_API_KEY: "  gem-test-secret \n",
  };
  let seenGeminiUrl = "";
  let seenGeminiHeader = "";
  const mockGeminiFetch: typeof fetch = async (input, init) => {
    seenGeminiUrl = String(input);
    const hdrs = (init?.headers ?? {}) as Record<string, string>;
    seenGeminiHeader = hdrs["x-goog-api-key"] ?? "";
    return makeSseResponse([
      'data: {"candidates":[{"content":{"parts":[{"text":"I migrated services to **Java 21**."}]}}]}\n\n',
    ]);
  };

  const geminiHandle = await createChatStream(
    [{ role: "user", content: "What did you do at TCS?" }],
    {},
    { env: geminiOnlyEnv, fetchImpl: mockGeminiFetch, paceLocalMs: 0 }
  );
  assert.equal(geminiHandle.provider, "gemini");
  assert.doesNotMatch(seenGeminiUrl, /gem-test-secret/);
  assert.equal(seenGeminiHeader, "gem-test-secret");
  let gemOut = "";
  for await (const chunk of geminiHandle.stream) gemOut += chunk;
  assert.equal(gemOut, "I migrated services to **Java 21**.");

  // Case 3: No keys -> contextual local fallback
  const localHandle = await createChatStream(
    [{ role: "user", content: "What is your CGPA?" }],
    {},
    { env: { NODE_ENV: "test" }, paceLocalMs: 0 }
  );
  assert.equal(localHandle.provider, "local");
  assert.equal(localHandle.mode, "contextual-local");
  let localOut = "";
  for await (const chunk of localHandle.stream) localOut += chunk;
  assert.match(localOut, /8\.79/);
});

test("rateLimit supports non-incrementing peek and CHAT_DAILY_LIMIT env override", () => {
  _resetRateLimitsForTesting();
  const prevLimit = process.env.CHAT_DAILY_LIMIT;
  process.env.CHAT_DAILY_LIMIT = "3";

  try {
    assert.equal(getDailyLimit(), 3);
    const req = new Request("http://localhost:3000/api/chat", {
      headers: {
        "x-vercel-forwarded-for": "198.51.100.77, 10.0.0.1",
        "x-forwarded-for": "203.0.113.42",
      },
    });

    const p0 = peekDailyRateLimit(req);
    assert.equal(p0.clientIp, "198.51.100.77");
    assert.equal(p0.remaining, 3);
    assert.equal(p0.allowed, true);

    const r1 = checkDailyRateLimit(req);
    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 2);

    const p1 = peekDailyRateLimit(req);
    assert.equal(p1.remaining, 2);

    assert.equal(checkDailyRateLimit(req).remaining, 1);
    assert.equal(checkDailyRateLimit(req).remaining, 0);

    const blocked = checkDailyRateLimit(req);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
  } finally {
    _resetRateLimitsForTesting();
    if (prevLimit === undefined) delete process.env.CHAT_DAILY_LIMIT;
    else process.env.CHAT_DAILY_LIMIT = prevLimit;
  }
});
