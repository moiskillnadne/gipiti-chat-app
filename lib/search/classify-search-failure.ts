import { OutboundTimeoutError } from "@/server/http/fetch-with-deadline";

import {
  SearchKeyMissingError,
  SearchProviderError,
  SearchTransportError,
} from "./search-types";

export type SearchFailure =
  /** Our key or plan is refused: nobody can search. */
  | { kind: "refused"; code: number | "no_key" }
  /** Probably on the provider's side; matters when it repeats. */
  | {
      kind: "unavailable";
      code: number | "timeout" | "network" | "unusable_answer";
    };

/** 401: the key; 432: the key or plan limit; 433: the pay-as-you-go limit. */
const REFUSED_STATUSES: ReadonlySet<number> = new Set([401, 432, 433]);

/**
 * What a failed search or page reading says about the search service. An allow
 * list: `null` (a bad request, our own refusal of the input, anything else) is
 * never reported.
 */
export const classifySearchFailure = (error: unknown): SearchFailure | null => {
  if (error instanceof SearchKeyMissingError) {
    return { kind: "refused", code: "no_key" };
  }
  if (error instanceof OutboundTimeoutError) {
    return { kind: "unavailable", code: "timeout" };
  }
  if (error instanceof SearchTransportError) {
    return { kind: "unavailable", code: error.kind };
  }
  if (!(error instanceof SearchProviderError)) {
    return null;
  }
  const { statusCode } = error;
  if (REFUSED_STATUSES.has(statusCode)) {
    return { kind: "refused", code: statusCode };
  }
  // Tavily does not document 403, and it may be about one page only: it says
  // something about the service only when it repeats.
  if (statusCode === 403 || statusCode === 429 || statusCode >= 500) {
    return { kind: "unavailable", code: statusCode };
  }
  return null;
};
