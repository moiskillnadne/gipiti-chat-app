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
