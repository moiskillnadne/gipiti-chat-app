import type { RunGroupPart } from "@/lib/messages/group-tool-runs";
import { buildAnswerSteps } from "../build-answer-steps";
import type { AnswerStep } from "../types";

type Part = RunGroupPart["parts"][number];

/** Stored parts are not type-checked, so the fixtures are built loosely. */
const toPart = (value: Record<string, unknown>): Part => value as Part;

let callCount = 0;

export const thought = (text: string, state = "done"): Part =>
  toPart({ type: "reasoning", text, state });

export const tool = (
  name: string,
  input: unknown,
  output?: unknown,
  state = output === undefined ? "input-available" : "output-available"
): Part => {
  callCount += 1;
  return toPart({
    type: `tool-${name}`,
    toolCallId: `call-${callCount}`,
    state,
    input,
    output,
  });
};

export const search = (query: string, domains: string[]): Part =>
  tool(
    "webSearch",
    { query },
    { results: domains.map((domain) => ({ url: `https://${domain}/page` })) }
  );

export const pageRead = (url: string): Part =>
  tool("extractUrl", { urls: [url] }, { results: [{ url, success: true }] });

export const refusedSearch = (reason: "balance" | "disabled"): Part =>
  tool("webSearch", { query: "курс" }, { error: "x", refusalReason: reason });

export const calculation = (expression: string, result: number): Part =>
  tool("calculator", { expression }, { expression, result });

export const build = (
  parts: Part[],
  { isStreaming = false, areThoughtTitles = false } = {}
): AnswerStep[] => buildAnswerSteps(parts, { isStreaming, areThoughtTitles });
