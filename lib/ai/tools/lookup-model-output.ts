import type { Tool, ToolSet } from "ai";
import { z } from "zod";

/**
 * What the model reads of a web search or a page read. The stored result, which
 * the UI draws its source cards from, holds the same text twice: structured
 * (`results`) and formatted. Only the formatted copy goes to the model.
 */
export const readLookupModelText = (output: unknown): string | null => {
  if (typeof output !== "object" || output === null) {
    return null;
  }
  const { formattedResults, formattedContent } = output as {
    formattedResults?: unknown;
    formattedContent?: unknown;
  };
  const text = formattedResults ?? formattedContent;

  return typeof text === "string" ? text : null;
};

/**
 * `toModelOutput` of both lookup tools. It must depend on the output alone: a
 * live step and the replay of a stored message have to send the same bytes, or
 * the provider's prompt cache is lost.
 */
export const toLookupModelOutput = ({ output }: { output: unknown }) => {
  const text = readLookupModelText(output);
  if (text !== null) {
    return { type: "text" as const, value: text };
  }

  // A refusal or a failure: what the SDK sends without `toModelOutput`.
  return {
    type: "json" as const,
    value: JSON.parse(JSON.stringify(output ?? null)),
  };
};

// Not built with `tool()`: the chat's tests replace the `ai` module.
const replayLookup: Tool = {
  inputSchema: z.unknown(),
  toModelOutput: toLookupModelOutput,
};

/**
 * For `convertToModelMessages`, which applies `toModelOutput` to stored results
 * only when it is given the tools.
 */
export const LOOKUP_REPLAY_TOOLS: ToolSet = {
  webSearch: replayLookup,
  extractUrl: replayLookup,
};
