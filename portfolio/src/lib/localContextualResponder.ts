import { CONTACT_LINKS, PORTFOLIO_HEADER } from "../data/portfolioCatalog";
import {
  buildKnowledgeChunks,
  getRealtimeClockContext,
  type ChatMessage,
  type KnowledgeChunk,
  type LivePageContext,
  type QuickAction,
} from "./knowledgeBase";

export interface LocalContextualResult {
  reply: string;
  followups: string[];
  actions: QuickAction[];
  matchedChunkIds: string[];
}

const SYNONYMS: Record<string, string[]> = {
  cv: ["resume", "résumé", "pdf"],
  resume: ["cv", "résumé", "pdf"],
  "résumé": ["resume", "cv", "pdf"],
  springboot: ["spring boot", "spring"],
  postgres: ["postgresql", "database"],
  postgresql: ["postgres", "database"],
  genai: ["ai", "rag", "langchain", "llm"],
  llm: ["ai", "rag", "langchain", "gpt-4"],
  cp: ["competitive", "leetcode", "dsa"],
  dsa: ["competitive", "leetcode", "algorithms", "data structures"],
  frontend: ["react", "typescript", "next", "tailwind"],
  backend: ["java", "spring boot", "microservices", "sql", "postgresql"],
  cloud: ["azure", "aws", "docker", "paas"],
  devops: ["jenkins", "docker", "ci/cd", "sonarqube"],
  hire: ["contact", "available", "interview", "role"],
  salary: ["compensation", "ctc", "pay"],
  ctc: ["salary", "compensation"],
  notice: ["availability", "joining", "available"],
};

const FOLLOWUP_TRIGGERS =
  /\b(more|elaborate|details|detail|that|this|it|there|second|above|walk me through|explain|deeper|how did you|what stack)\b/i;

const GREETING_ONLY =
  /^(hi|hello|hey|hii+|yo|greetings|good\s*(morning|afternoon|evening))\b[!.\s?]*$/i;

const TENURE_OR_CLOCK_QUERY =
  /\b(how long|years of experience|how many years|when did you join|current time|what time|today'?s date|how many months)\b/i;

const ROLE_FIT_QUERY =
  /\b(why (should we |)hire|fit for|suitable|strengths|stand out|pitch|value)\b/i;

const PRIVATE_LOGISTICS_QUERY =
  /\b(salary|ctc|compensation|expected pay|package|notice period|phone|mobile|whatsapp|home address)\b/i;

const SECTION_TO_CHUNK: Record<string, string> = {
  about: "identity",
  experience: "tcs-overview",
  projects: "project-algoguru",
  skills: "skills",
  education: "education",
  contact: "contact",
};

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+.#/\s-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

function expandTokens(tokens: string[]): string[] {
  const expanded = new Set<string>(tokens);
  for (const token of tokens) {
    const mapped = SYNONYMS[token];
    if (mapped) {
      for (const m of mapped) {
        for (const sub of tokenize(m)) expanded.add(sub);
      }
    }
  }
  return Array.from(expanded);
}

function scoreChunk(
  queryLower: string,
  expandedTokens: string[],
  chunk: KnowledgeChunk
): number {
  let score = 0;

  for (const alias of chunk.aliases) {
    if (queryLower.includes(alias)) score += 10;
  }

  for (const kw of chunk.keywords) {
    if (kw.includes(" ")) {
      if (queryLower.includes(kw)) score += 7;
    } else if (expandedTokens.includes(kw)) {
      score += 4;
    } else if (queryLower.includes(kw) && kw.length >= 4) {
      score += 2.5;
    }
  }

  const bodyText = `${chunk.title} ${chunk.summary} ${chunk.bullets.join(" ")}`.toLowerCase();
  for (const token of expandedTokens) {
    if (token.length >= 3 && bodyText.includes(token)) {
      score += 1.25;
    }
  }

  return score;
}

function rankBulletsForQuery(
  bullets: string[],
  expandedTokens: string[],
  limit: number = 3
): string[] {
  const scored = bullets.map((bullet, idx) => {
    const lower = bullet.toLowerCase();
    let hits = 0;
    for (const token of expandedTokens) {
      if (token.length >= 2 && lower.includes(token)) {
        hits += token.length >= 5 ? 2 : 1;
      }
    }
    // Preserve natural order slightly when scores tie
    return { bullet, score: hits, idx };
  });

  return scored
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, limit)
    .map((s) => s.bullet);
}

function inferConversationChunkId(
  messages: ChatMessage[],
  chunks: KnowledgeChunk[],
  liveContext: LivePageContext
): string | null {
  const priorTurns = messages.slice(0, -1).reverse();
  for (const turn of priorTurns) {
    const tokens = expandTokens(tokenize(turn.content));
    const lower = turn.content.toLowerCase();
    let bestId: string | null = null;
    let bestScore = 0;
    for (const chunk of chunks) {
      const s = scoreChunk(lower, tokens, chunk);
      if (s > bestScore) {
        bestScore = s;
        bestId = chunk.id;
      }
    }
    if (bestId && bestScore >= 4) {
      return bestId;
    }
  }

  if (liveContext.activeSection) {
    return SECTION_TO_CHUNK[liveContext.activeSection] ?? null;
  }
  return null;
}

function pickFollowups(
  primary: KnowledgeChunk,
  secondary: KnowledgeChunk | undefined,
  messages: ChatMessage[],
  chunks: KnowledgeChunk[],
  prioritizeAdjacent: boolean = false
): string[] {
  const askedLower = messages
    .filter((m) => m.role === "user")
    .map((m) => m.content.toLowerCase());

  const adjacentFollowups = chunks
    .filter((c) => c.id !== primary.id && c.id !== secondary?.id)
    .flatMap((c) => c.defaultFollowups.slice(0, 1));

  const candidates = prioritizeAdjacent
    ? [
        ...(secondary?.defaultFollowups ?? []),
        ...adjacentFollowups,
        ...primary.defaultFollowups,
      ]
    : [
        ...primary.defaultFollowups,
        ...(secondary?.defaultFollowups ?? []),
        ...adjacentFollowups,
      ];

  const unique: string[] = [];
  for (const candidate of candidates) {
    const cTokens = tokenize(candidate).filter((t) => t.length >= 4);
    const alreadyAsked = askedLower.some((q) => {
      if (q === candidate.toLowerCase()) return true;
      const overlap = cTokens.filter((t) => q.includes(t)).length;
      return cTokens.length > 0 && overlap / cTokens.length >= 0.75;
    });
    if (!alreadyAsked && !unique.includes(candidate)) {
      unique.push(candidate);
    }
    if (unique.length === 3) break;
  }

  return unique;
}

function dedupeActions(chunks: KnowledgeChunk[]): QuickAction[] {
  const seen = new Set<string>();
  const actions: QuickAction[] = [];
  for (const chunk of chunks) {
    for (const action of chunk.actions) {
      if (!seen.has(action.href)) {
        seen.add(action.href);
        actions.push(action);
      }
      if (actions.length >= 3) return actions;
    }
  }
  return actions;
}

/**
 * Synthesize a context-aware, strictly first-person response grounded in the
 * unified knowledge graph and conversation history (used when external LLMs
 * are unconfigured or unavailable).
 */
export function synthesizeLocalContextualReply(
  messages: ChatMessage[],
  liveContext: LivePageContext = {},
  now: Date = new Date()
): LocalContextualResult {
  const chunks = buildKnowledgeChunks(now);
  const { dateIst, timeIst, tenureLabel } = getRealtimeClockContext(now);
  const latestUser =
    [...messages].reverse().find((m) => m.role === "user")?.content.trim() ??
    "";
  const queryLower = latestUser.toLowerCase();
  const tokens = tokenize(latestUser);
  const expandedTokens = expandTokens(tokens);

  const identityChunk = chunks.find((c) => c.id === "identity")!;
  const tcsChunk = chunks.find((c) => c.id === "tcs-overview")!;
  const algoChunk = chunks.find((c) => c.id === "project-algoguru")!;
  const contactChunk = chunks.find((c) => c.id === "contact")!;

  if (!latestUser || GREETING_ONLY.test(latestUser)) {
    const reply =
      `Hey — I'm **${PORTFOLIO_HEADER.name}**, a **${PORTFOLIO_HEADER.role}** at **TCS** (${tenureLabel} in production).\n\n` +
      `- **Enterprise Backend**: Upgraded legacy Java 8 apps to **Java 21 & Spring Boot 4**, delivering **20×–30× faster APIs** on Azure PaaS.\n` +
      `- **GenAI & Product**: Built **[AlgoGuru](${CONTACT_LINKS.algoguru})** end-to-end with an autonomous RAG AI tutor (**Guru Bot**).\n` +
      `- **DSA Track**: Solved **700+ problems** (**LeetCode 1672**, **CodeChef 1708 / 3★**) with an **8.79 CGPA**.\n\n` +
      `What part of my background would you like to explore first?`;

    return {
      reply,
      followups: pickFollowups(identityChunk, tcsChunk, messages, chunks),
      actions: dedupeActions([identityChunk, contactChunk]),
      matchedChunkIds: ["identity"],
    };
  }

  if (PRIVATE_LOGISTICS_QUERY.test(queryLower)) {
    const exposePhone = process.env.CHAT_EXPOSE_PHONE === "true";
    const wantsPhone = /\b(phone|mobile|whatsapp)\b/i.test(queryLower);
    const wantsSalaryOrNotice = /\b(salary|ctc|compensation|package|notice)\b/i.test(
      queryLower
    );

    let reply = "";
    if (wantsPhone && exposePhone) {
      reply =
        `You can call or reach me directly using my verified contact channels:\n\n` +
        `- **Phone**: +91 62956 99190\n` +
        `- **Email**: [${CONTACT_LINKS.email}](mailto:${CONTACT_LINKS.email})\n` +
        `- **LinkedIn**: [linkedin.com/in/aritra-dutta-rick20](${CONTACT_LINKS.linkedin})`;
    } else if (wantsSalaryOrNotice) {
      reply =
        `I keep compensation expectations and notice-period specifics out of my public portfolio data, and I'm actively **${PORTFOLIO_HEADER.availability.toLowerCase()}**.\n\n` +
        `- **Current Status**: Full-time **System Engineer at TCS** (${tenureLabel}, Sep 2024 – Present) in Bhubaneswar.\n` +
        `- **Direct Discussion**: Reach me at [${CONTACT_LINKS.email}](mailto:${CONTACT_LINKS.email}) or on [LinkedIn](${CONTACT_LINKS.linkedin}) for role & timeline specifics.`;
    } else {
      reply =
        `I keep my personal phone and home address private in this public chat, so the fastest way to reach me is directly by email or LinkedIn:\n\n` +
        `- **Email**: [${CONTACT_LINKS.email}](mailto:${CONTACT_LINKS.email})\n` +
        `- **LinkedIn**: [linkedin.com/in/aritra-dutta-rick20](${CONTACT_LINKS.linkedin})\n` +
        `- **Résumé**: [Download Résumé PDF](${CONTACT_LINKS.resumePdf})`;
    }

    return {
      reply,
      followups: pickFollowups(contactChunk, tcsChunk, messages, chunks),
      actions: dedupeActions([contactChunk]),
      matchedChunkIds: ["contact"],
    };
  }

  if (TENURE_OR_CLOCK_QUERY.test(queryLower)) {
    const reply =
      `As of **${dateIst}** (${timeIst} IST), I have **${tenureLabel}** of full-time production engineering experience at **TCS** (joined **Sep 2024**).\n\n` +
      `- **Apr 2026 – Present (Element Fleet via TCS)**: Modernizing Java 8 services to **Java 21 / Spring Boot**, migrating JBoss to **Azure Tomcat PaaS**, and cutting latency up to **20×**.\n` +
      `- **Sep 2024 – Mar 2026 (Ultimatix Internal)**: Led **Oracle → PostgreSQL** migration and optimized 7+ critical APIs up to **30×**.\n` +
      `- **Education**: Graduated with a **B.Tech (CGPA 8.79/10)** from MAKAUT in **June 2024**.`;

    return {
      reply,
      followups: pickFollowups(tcsChunk, identityChunk, messages, chunks),
      actions: dedupeActions([tcsChunk, contactChunk]),
      matchedChunkIds: ["tcs-overview", "tcs-ultimatix"],
    };
  }

  if (ROLE_FIT_QUERY.test(queryLower)) {
    const reply =
      `I bring production backend rigor paired with full-stack & AI product ownership (**${tenureLabel}** at TCS):\n\n` +
      `- **Measurable Scale**: Upgraded enterprise microservices from **Java 8 → Java 21**, carved out legacy monoliths with **JWT Spring Security**, and delivered **20×–30× API speedups** with **2,000+ JUnit tests**.\n` +
      `- **0-to-1 AI Delivery**: Designed, built, and shipped **[AlgoGuru](${CONTACT_LINKS.algoguru})** solo — React, TypeScript, Java sandbox, Supabase RLS, and **Guru Bot** (Python + LangChain RAG).\n` +
      `- **CS Fundamentals**: **700+ DSA problems solved** (**LeetCode 1672**, **CodeChef 1708 / 3★**) — I diagnose complexity before optimizing code.`;

    return {
      reply,
      followups: pickFollowups(tcsChunk, algoChunk, messages, chunks),
      actions: dedupeActions([tcsChunk, algoChunk, contactChunk]),
      matchedChunkIds: ["identity", "tcs-overview", "project-algoguru"],
    };
  }

  const activePriorId = inferConversationChunkId(messages, chunks, liveContext);
  const isFollowup =
    FOLLOWUP_TRIGGERS.test(queryLower) ||
    (tokens.length <= 4 && activePriorId !== null);

  const ranked = chunks
    .map((chunk) => {
      let score = scoreChunk(queryLower, expandedTokens, chunk);
      if (isFollowup && chunk.id === activePriorId) {
        score += 5.5;
      }
      if (
        liveContext.activeSection &&
        SECTION_TO_CHUNK[liveContext.activeSection] === chunk.id
      ) {
        score += 0.8;
      }
      return { chunk, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (ranked.length === 0) {
    const reply =
      `I'm **${PORTFOLIO_HEADER.name}**, a **Full Stack Application Engineer** at **TCS** (${tenureLabel}) focused on Java microservices, cloud migrations, and GenAI.\n\n` +
      `- **Enterprise Systems**: Migrated **Java 8 → 21**, **JBoss → Azure Tomcat PaaS**, and **Oracle → PostgreSQL** with **20×–30× faster APIs**.\n` +
      `- **AI Product**: Shipped **[AlgoGuru](${CONTACT_LINKS.algoguru})** with an in-browser Java sandbox and **Guru Bot** (LangChain + RAG).\n` +
      `- **Problem Solving**: **700+ DSA problems solved** (**LeetCode 1672**, **CGPA 8.79**).`;

    return {
      reply,
      followups: pickFollowups(tcsChunk, algoChunk, messages, chunks),
      actions: dedupeActions([tcsChunk, algoChunk, contactChunk]),
      matchedChunkIds: ["identity"],
    };
  }

  const primary = ranked[0].chunk;
  const secondary =
    ranked[1] && ranked[1].score >= ranked[0].score * 0.55
      ? ranked[1].chunk
      : undefined;

  const isMultiTurnSameTopic =
    isFollowup && activePriorId === primary.id && primary.bullets.length > 3;

  const candidateBullets = isMultiTurnSameTopic
    ? primary.bullets.slice(3)
    : primary.bullets;

  const chosenBullets = rankBulletsForQuery(
    candidateBullets.length ? candidateBullets : primary.bullets,
    expandedTokens,
    secondary ? 2 : 3
  );

  if (secondary) {
    const extraBullets = rankBulletsForQuery(
      secondary.bullets,
      expandedTokens,
      1
    );
    for (const extra of extraBullets) {
      if (!chosenBullets.includes(extra)) chosenBullets.push(extra);
    }
  }

  const intro = isMultiTurnSameTopic
    ? `Diving deeper into **${primary.title}**:`
    : primary.summary;

  const reply = `${intro}\n\n${chosenBullets.map((b) => `- ${b}`).join("\n")}`;

  return {
    reply,
    followups: pickFollowups(
      primary,
      secondary,
      messages,
      chunks,
      isMultiTurnSameTopic
    ),
    actions: dedupeActions(
      secondary ? [primary, secondary] : [primary, contactChunk]
    ),
    matchedChunkIds: secondary ? [primary.id, secondary.id] : [primary.id],
  };
}
