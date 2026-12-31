import { tool } from "ai";
import type { Session } from "next-auth";
import { z } from "zod";
import {
  LOOKUP_COST_ESTIMATE_USD,
  SEARCH_RESULT_ESTIMATE_RESULTS,
  SEARCH_RESULT_ESTIMATE_TOKENS,
} from "@/lib/billing/constants";
import { formatSearchResultsForLLM } from "@/lib/search/format-lookup-results";
import { watchSearchFailure } from "@/lib/search/watch-search-health";
import { describeLookupError } from "@/server/integrations/web-search/describe-lookup-error";
import { lookupChargeUsd } from "@/server/integrations/web-search/lookup-charge-usd";
import { searchWeb } from "@/server/integrations/web-search/search-web";
import { chargeUsageSafe } from "@/server/modules/billing/charge-usage-safe";
import { toLookupModelOutput } from "./lookup-model-output";
import {
  reserveLookup,
  SEARCH_DISABLED,
  SEARCH_REFUSAL,
  type SearchGate,
} from "./search-gate";

const SEARCH_FAILED = "The search failed. Nothing was charged for it.";

export const webSearch = ({
  session,
  chatId,
  gate,
  isEnabled,
}: {
  session: Session;
  chatId: string;
  /** Absent: no limit. */
  gate?: SearchGate;
  /** The user's search toggle. It changes only what a call does. */
  isEnabled: boolean;
}) =>
  tool({
    description: `Search the web for current information, recent events, or facts that may not be in your training data. Use this tool when:
- User asks about current events, news, or recent developments
- User asks for up-to-date information (prices, weather, stock prices, sports scores)
- User asks about specific products, services, or companies that may have changed
- User needs to verify or fact-check information
- User asks questions with time-sensitive answers (e.g., "what happened yesterday")
- User explicitly requests to search the internet
- You are uncertain about factual claims that could be easily verified

Do NOT use this tool for:
- General knowledge questions you can confidently answer
- Creative tasks (writing, brainstorming)
- Mathematical calculations
- Coding questions
- Historical events with well-established facts

Querying tips:
- Formulate clear, specific search queries (terms, not full questions)
- Synthesize information from multiple results when appropriate
- If search results conflict, note the discrepancy

Formatting results in your reply:
- Integrate findings naturally into the response
- Cite sources inline with [Source](URL) markdown format
- Note if information might be time-sensitive`,
    inputSchema: z.object({
      query: z
        .string()
        .min(3)
        .max(400)
        .describe("The search query to find relevant information on the web"),
      maxResults: z
        .number()
        .int()
        .min(1)
        .max(10)
        .optional()
        .default(5)
        .describe("Maximum number of results to return"),
    }),
    // The result holds the text twice; the model gets the formatted copy.
    toModelOutput: toLookupModelOutput,
    execute: async ({ query, maxResults = 5 }, options) => {
      if (!isEnabled) {
        return SEARCH_DISABLED;
      }
      const reservation = await reserveLookup(gate, {
        feeUsd: LOOKUP_COST_ESTIMATE_USD,
        resultTokens: Math.ceil(
          (SEARCH_RESULT_ESTIMATE_TOKENS * maxResults) /
            SEARCH_RESULT_ESTIMATE_RESULTS
        ),
      });
      if (!reservation.isAllowed) {
        return SEARCH_REFUSAL;
      }
      let isSuccessful = false;

      try {
        const { response: searchResult, costUsd } = await searchWeb(
          { query, maxResults },
          options?.abortSignal
        );

        // Charge the search's provider cost to the user's balance. A failed
        // charge is reported and never takes the result away.
        await chargeUsageSafe(
          {
            userId: session.user.id,
            usdCost: lookupChargeUsd(costUsd),
            chatId,
            modelId: "web-search",
            description: "Web search",
          },
          "web search"
        );

        isSuccessful = true;
        return {
          query: searchResult.query,
          results: searchResult.results,
          responseTime: searchResult.responseTime,
          cached: false,
          formattedResults: formatSearchResultsForLLM(searchResult),
        };
      } catch (error) {
        // A stopped turn is not a failed search.
        if (options?.abortSignal?.aborted) {
          throw error;
        }
        console.error("Web search error:", describeLookupError(error));
        watchSearchFailure({ error, userId: session.user.id });
        // Never the error's own text: it may be a database's or a library's.
        return { error: SEARCH_FAILED };
      } finally {
        reservation.settle(isSuccessful);
      }
    },
  });
