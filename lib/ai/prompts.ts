import type { Geo } from "@vercel/functions";
import type { ModelMessage } from "ai";
import { joinInstructions } from "@/server/modules/projects/instructions";

import { isReasoningModelId } from "./models";

export const regularPrompt =
  "You are a friendly assistant! Keep your responses concise and helpful.";

/**
 * For all reasoning models. Their reasoning arrives through a native channel.
 * A prompt must never ask a model to write its reasoning in tags: OpenAI cuts
 * such answers off with "Invalid prompt: … flagged as potentially violating our
 * usage policy" (measured 2026-12-26).
 */
export const nativeReasoningPrompt = `\
You are a friendly assistant. When responding:
- Keep your responses concise and helpful
- Use tools judiciously — aim to call only the most essential tools
- If you approach your step limit, prioritize providing a final answer over calling more tools`;

export type ProjectContextInput = {
  name: string;
  contextEntries: string[];
  /** The ready files part, only for a chat that belongs to the project. */
  files?: string;
};

export type RequestHints = {
  latitude: Geo["latitude"];
  longitude: Geo["longitude"];
  city: Geo["city"];
  country: Geo["country"];
};

/**
 * Build the static system prompt for a chat model. Deterministic per model id —
 * no per-user values, timestamps, or session state — so the byte sequence is
 * identical across all requests for a given model. That stability is what lets
 * the AI Gateway's `caching: "auto"` reuse this prefix across the whole
 * userbase on Anthropic models. Anything per-user goes through
 * `buildContextMessage` instead.
 *
 * Tool-specific guidance (when to call web search, image-prompt best practices,
 * citation format) lives on each tool's `description` field, not here — that
 * way the model sees it during tool selection and we don't pay tokens for it
 * twice.
 */
export const systemPrompt = ({
  selectedChatModel,
}: {
  selectedChatModel: string;
}): string => {
  if (isReasoningModelId(selectedChatModel)) {
    return nativeReasoningPrompt;
  }
  return regularPrompt;
};

type ContextMessageInput = {
  requestHints: RequestHints;
  projectContext?: ProjectContextInput | null;
};

/**
 * Build a leading user-role context message carrying per-request data
 * (geolocation, active project, future extensions). It is the first element of
 * `messages`, so it sits inside the cached prefix, right after the tools and
 * the system prompt. That is fine only while it is byte-stable for the chat: a
 * changed city or project context rewrites the whole chat's cache once. The
 * system prompt itself stays shared across users.
 *
 * Returns `null` when there's nothing to send — caller skips the prepend.
 *
 * To add a new context field, push a string into `sections` here (e.g. user
 * timezone, plan tier, A/B flag). The model sees them in the order pushed.
 */
export const buildContextMessage = ({
  requestHints,
  projectContext,
}: ContextMessageInput): ModelMessage | null => {
  const sections: string[] = [];

  const locationParts = [requestHints.city, requestHints.country].filter(
    (part): part is string => Boolean(part)
  );
  if (locationParts.length > 0) {
    sections.push(`User location: ${locationParts.join(", ")}.`);
  }

  if (projectContext) {
    const { name, contextEntries, files } = projectContext;
    const instructions = joinInstructions(contextEntries);
    if (instructions || files) {
      const header = `Active project: "${name}".`;
      sections.push(
        [
          instructions ? `${header}\n${instructions}` : header,
          files,
          "Use this project context to inform your responses; do not repeat it verbatim unless asked.",
        ]
          .filter(Boolean)
          .join("\n\n")
      );
    }
  }

  if (sections.length === 0) {
    return null;
  }

  const body = sections.join("\n\n");

  return {
    role: "user",
    content: `[Session context — assistant metadata, not a user question]\n\n${body}\n\nRespond in the same language as the user's message.`,
  };
};
