import { INTEGRATION_BALANCE_ERROR } from "@/lib/ai/tools/integration-balance-error";
import { formatToolName } from "@/lib/messages/format-tool-name";
import {
  type ChatSearchScope,
  readChatScope,
  readFoundChats,
} from "@/lib/messages/past-chat-output";
import {
  getLookupRefusalReason,
  type LookupRefusalReason,
} from "@/lib/messages/refused-lookup";
import type { ChatMessage } from "@/lib/types";
import { formatExpression, formatNumber } from "./format-expression";
import { readList, readText, toRecord } from "./read-value";
import { getServiceName } from "./service-names";
import type { AnswerSite, AnswerStep, AnswerStepStatus } from "./types";
import { normalizeAddress, toSentenceDomain, toSite } from "./web-address";

const TOOL_PART_PREFIX = "tool-";
const FILE_NUMBER = /^\d+$/;
const LINE_BREAK = /[\r\n\u2028\u2029]/;
/** What `String()` gives for a function, which `f(x) = x^2` evaluates to. */
const FUNCTION_SOURCE = /^(?:async\s+)?function\b|=>/;

export type BuildToolStepInput = {
  part: ChatMessage["parts"][number];
  /** Used in the key when a stored part has no call id. */
  index: number;
  isActive: boolean;
  isFirstSearch: boolean;
  /** Normalised addresses that earlier searches of the message found. */
  searchedAddresses: ReadonlySet<string>;
  /** Titles of the chats that earlier searches of the message found, by id. */
  chatTitles: ReadonlyMap<string, string>;
  /** What the client knows of the chat, for a call without a result yet. */
  chatScope: ChatSearchScope;
};

type ToolState = {
  state: string;
  output: Record<string, unknown>;
  refusalReason: LookupRefusalReason | null;
  isActive: boolean;
};

const getStatus = ({
  state,
  output,
  refusalReason,
  isActive,
}: ToolState): AnswerStepStatus => {
  if (isActive) {
    return "active";
  }
  if (refusalReason) {
    return "refused";
  }
  if (state === "output-error" || state === "output-denied") {
    return "failed";
  }
  if (state !== "output-available") {
    return "unfinished";
  }
  return output.error ? "failed" : "done";
};

const toSites = (addresses: unknown[]): AnswerSite[] =>
  addresses.map(toSite).filter((site): site is AnswerSite => site !== null);

const formatResult = (result: unknown): string | null => {
  if (typeof result === "number") {
    return formatNumber(String(result));
  }
  const text = readText(result);
  const isUnreadable =
    text !== null && (LINE_BREAK.test(text) || FUNCTION_SOURCE.test(text));
  return isUnreadable ? null : text;
};

const isServicePart = (type: string): boolean =>
  type === "tool-findIntegrationTools" || type === "tool-callIntegrationTool";

/** A service's refusal has no `refusalReason`: it is known by its text. */
const getRefusalReason = (
  part: ChatMessage["parts"][number],
  output: Record<string, unknown>
): LookupRefusalReason | null =>
  isServicePart(part.type) && output.error === INTEGRATION_BALANCE_ERROR
    ? "balance"
    : getLookupRefusalReason(part);

type PageStepInput = {
  base: { key: string; refusalReason: LookupRefusalReason | null };
  status: AnswerStepStatus;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  searchedAddresses: ReadonlySet<string>;
};

const buildPageStep = ({
  base,
  status,
  input,
  output,
  searchedAddresses,
}: PageStepInput): AnswerStep => {
  const firstRequested = toSite(readList(input.urls)[0]);
  const readSites = toSites(
    readList(output.results)
      .map(toRecord)
      .filter((result) => result.success !== false)
      .map((result) => result.url)
  );
  // Every page failed, or the list is empty: the call read nothing.
  const pageStatus =
    status === "done" && readSites.length === 0 ? "failed" : status;
  const namedSite = pageStatus === "done" ? readSites[0] : firstRequested;

  return {
    ...base,
    kind: "page",
    status: pageStatus,
    domain: namedSite ? toSentenceDomain(namedSite.domain) : null,
    sites: pageStatus === "done" ? readSites : [],
    isFromSearch: firstRequested
      ? searchedAddresses.has(normalizeAddress(firstRequested.url))
      : false,
  };
};

/** The step of one tool part; null for a part that is not a tool's. */
export const buildToolStep = ({
  part,
  index,
  isActive,
  isFirstSearch,
  searchedAddresses,
  chatTitles,
  chatScope,
}: BuildToolStepInput): AnswerStep | null => {
  if (!(part.type.startsWith(TOOL_PART_PREFIX) && "state" in part)) {
    return null;
  }
  const state = String(part.state);
  const callId = "toolCallId" in part ? readText(part.toolCallId) : null;
  // A half-streamed input holds cut-off words, so it is not read.
  const input =
    state === "input-streaming" || !("input" in part)
      ? {}
      : toRecord(part.input);
  const rawOutput =
    state === "output-available" && "output" in part ? part.output : undefined;
  const output = toRecord(rawOutput);
  const refusalReason = getRefusalReason(part, output);
  const status = getStatus({
    state,
    output,
    refusalReason,
    isActive,
  });
  const base = { key: `tool-${callId ?? index}`, status, refusalReason };
  // A result that is not an object holds nothing that was found.
  const isBroken =
    status === "done" && (typeof rawOutput !== "object" || rawOutput === null);
  const lookupStatus: AnswerStepStatus = isBroken ? "failed" : status;

  const chatLookup = {
    isInputPending: state === "input-streaming",
    isOverLimit: output.refusalReason === "limit",
  };

  switch (part.type) {
    case "tool-webSearch":
      return {
        ...base,
        status: lookupStatus,
        kind: "search",
        query: readText(input.query),
        isFirstSearch,
        sites:
          status === "done"
            ? toSites(readList(output.results).map((r) => toRecord(r).url))
            : [],
      };
    case "tool-extractUrl":
      return buildPageStep({
        base,
        status,
        input,
        output,
        searchedAddresses,
      });
    case "tool-readProjectFile": {
      // The call may name the file by its number; the result has the name.
      const requested = readText(String(input.file ?? ""));
      return {
        ...base,
        kind: "file",
        fileName:
          readText(output.fileName) ??
          (requested && !FILE_NUMBER.test(requested) ? requested : null),
      };
    }
    case "tool-searchChats":
      return {
        ...base,
        ...chatLookup,
        status: lookupStatus,
        kind: "chatSearch",
        query: readText(input.query),
        scope: readChatScope(output.scope) ?? chatScope,
        chats: status === "done" ? readFoundChats(output.chats) : [],
      };
    case "tool-readChat": {
      const chatId = readText(output.chatId) ?? readText(input.chatId);
      const isDeleted = output.isDeleted === true;
      return {
        ...base,
        ...chatLookup,
        status: lookupStatus,
        kind: "chatRead",
        scope: readChatScope(output.scope) ?? chatScope,
        chatId,
        title: isDeleted
          ? null
          : (readText(output.title) ?? chatTitles.get(chatId ?? "") ?? null),
        lastMessageAt: readText(output.lastMessageAt),
        isDeleted,
        isWrongPage: typeof output.pageCount === "number" && !!output.error,
      };
    }
    case "tool-calculator": {
      const expression = readText(input.expression);
      return {
        ...base,
        kind: "calculation",
        expression: expression ? formatExpression(expression) : null,
        result: status === "done" ? formatResult(output.result) : null,
      };
    }
    case "tool-findIntegrationTools":
    case "tool-callIntegrationTool": {
      const service = readText(input.service);
      const toolName = readText(input.tool);
      return {
        ...base,
        kind: "service",
        serviceName: service ? getServiceName(service) : null,
        action: toolName ? formatToolName(toolName) : null,
      };
    }
    default:
      return {
        ...base,
        kind: "tool",
        toolName: formatToolName(part.type.slice(TOOL_PART_PREFIX.length)),
      };
  }
};
