import { formatToolName } from "@/lib/messages/format-tool-name";
import {
  getLookupRefusalReason,
  type LookupRefusalReason,
} from "@/lib/messages/refused-lookup";
import type { ChatMessage } from "@/lib/types";
import { formatExpression, formatNumber } from "./format-expression";
import { readList, readText, toRecord } from "./read-value";
import { getServiceName } from "./service-names";
import type { AnswerSite, AnswerStep, AnswerStepStatus } from "./types";
import { normalizeAddress, toShortDomain, toSite } from "./web-address";

const TOOL_PART_PREFIX = "tool-";
const FILE_NUMBER = /^\d+$/;

export type BuildToolStepInput = {
  part: ChatMessage["parts"][number];
  /** Used in the key when a stored part has no call id. */
  index: number;
  isActive: boolean;
  isFirstSearch: boolean;
  /** Normalised addresses that earlier searches of the message found. */
  searchedAddresses: ReadonlySet<string>;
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
  return readText(result);
};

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
  const results = readList(output.results).map(toRecord);
  const readResults = results.filter((result) => result.success !== false);
  // Every page of the call failed: the call read nothing.
  const hasReadNothing = results.length > 0 && readResults.length === 0;
  const pageStatus = status === "done" && hasReadNothing ? "failed" : status;

  return {
    ...base,
    kind: "page",
    status: pageStatus,
    domain: firstRequested ? toShortDomain(firstRequested.domain) : null,
    sites:
      pageStatus === "done"
        ? toSites(readResults.map((result) => result.url))
        : [],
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
  const output =
    state === "output-available" && "output" in part
      ? toRecord(part.output)
      : {};
  const refusalReason = getLookupRefusalReason(part);
  const status = getStatus({
    state,
    output,
    refusalReason,
    isActive,
  });
  const base = { key: `tool-${callId ?? index}`, status, refusalReason };

  switch (part.type) {
    case "tool-webSearch":
      return {
        ...base,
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
