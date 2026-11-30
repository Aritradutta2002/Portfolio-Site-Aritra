/**
 * Knowledge base facade for Aritra Dutta's interactive résumé assistant.
 * Delegates to the unified knowledge graph (knowledgeBase.ts) and the
 * first-person contextual responder (localContextualResponder.ts).
 */

import { buildSystemPrompt, type LivePageContext } from "./knowledgeBase";
import { synthesizeLocalContextualReply } from "./localContextualResponder";

export { buildSystemPrompt };
export type { ChatMessage, LivePageContext, QuickAction } from "./knowledgeBase";

export const SYSTEM_PROMPT = buildSystemPrompt();

export function getLocalFallbackAnswer(
  query: string,
  liveContext: LivePageContext = {}
): string {
  return synthesizeLocalContextualReply(
    query ? [{ role: "user", content: query }] : [],
    liveContext
  ).reply;
}
