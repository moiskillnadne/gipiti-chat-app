/**
 * Leave to run one web lookup. `settle` is called once it is over: charged, or
 * failed, in which case there are no results to read.
 */
export type SearchReservation =
  | { isAllowed: true; settle: (isSuccessful: boolean) => void }
  | { isAllowed: false };

/** Decides whether the turn may search or read pages again. Never throws. */
export type SearchGate = {
  reserveSearch: (input: {
    /** The provider's fee for the call. */
    feeUsd: number;
    /** What the model is expected to read from its results. */
    resultTokens: number;
  }) => Promise<SearchReservation>;
};

/** The tool output of a refused lookup: nothing was requested or charged. */
export const SEARCH_REFUSAL = {
  error:
    "The search was not run: the user's balance does not cover more searches or page reads. Nothing was charged for it. Answer with what you already have and tell the user, in the language of their request, that the balance can be topped up at /subscription.",
  refusalReason: "balance",
} as const;

/**
 * The tool output of a search while the user has web search off. The tool stays
 * in the set, because the set is part of the cached prompt prefix. "For this
 * message": the output stays in the history, and search may be on again later.
 */
export const SEARCH_DISABLED = {
  error:
    "The search was not run: the user turned web search off for this message. Nothing was requested or charged. Do not call this tool again in this answer. Do not use extractUrl to look it up instead: read only links the user gave. Answer from what you know and say when the information may be out of date. If the user asked you to search, tell them, in the language of their request, that search can be turned on in the message field.",
  refusalReason: "disabled",
} as const;

/** Ask the gate; without one there is no limit. */
export const reserveLookup = async (
  gate: SearchGate | undefined,
  input: Parameters<SearchGate["reserveSearch"]>[0]
): Promise<SearchReservation> =>
  gate
    ? await gate.reserveSearch(input)
    : {
        isAllowed: true,
        settle: () => {
          // Nothing was reserved.
        },
      };
