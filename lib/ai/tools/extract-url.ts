import { tool } from "ai";
import type { Session } from "next-auth";
import { z } from "zod";
import {
  EXTRACT_CHARS_PER_TOKEN,
  SEARCH_COST_USD,
} from "@/lib/billing/constants";
import {
  extractUrlWithTavily,
  formatExtractedContentForLLM,
} from "@/lib/search/tavily-client";
import { watchSearchFailure } from "@/lib/search/watch-search-health";
import { chargeUsageSafe } from "@/server/modules/billing/charge-usage-safe";
import { isOutboundUrlAllowed } from "../outbound-url-policy";
import { toLookupModelOutput } from "./lookup-model-output";
import { reserveLookup, SEARCH_REFUSAL, type SearchGate } from "./search-gate";

/** The tool output when the chat holds private data; see `outbound-url-policy.ts`. */
const URL_REFUSAL = {
  error:
    "Not opened: this chat has data from the user's connected services, so only links the user typed can be opened. Nothing was requested or charged. If the page is needed, ask the user to send the link themselves.",
  results: [],
};

const EXTRACT_FAILED = "Reading the pages failed. Nothing was charged for it.";

export const extractUrl = ({
  session,
  chatId,
  gate,
}: {
  session: Session;
  chatId: string;
  /** Absent: no limit. */
  gate?: SearchGate;
}) =>
  tool({
    description: `Extract and read content from URLs. Use this tool when:
- User provides a URL and asks questions about it
- User wants to analyze documentation from a link
- User needs content from a specific webpage
- User asks to read/summarize/explain content from a URL
- User provides links to articles, blog posts, or documentation

Do NOT use this tool for:
- General web searches (use webSearch instead)
- URLs that are just mentioned without needing content extraction
- Image URLs or media files`,
    inputSchema: z.object({
      urls: z
        .array(z.string().url())
        .min(1)
        .max(3)
        .describe("Array of URLs to extract content from (max 3)"),
      maxContentLength: z
        .number()
        .int()
        .min(1000)
        .max(10_000)
        .optional()
        .default(5000)
        .describe("Maximum content length per URL in characters"),
    }),
    // The result holds the text twice; the model gets the formatted copy.
    toModelOutput: toLookupModelOutput,
    execute: async ({ urls, maxContentLength = 5000 }, options) => {
      if (!urls.every(isOutboundUrlAllowed)) {
        return URL_REFUSAL;
      }
      const reservation = await reserveLookup(gate, {
        feeUsd: SEARCH_COST_USD.basic,
        resultTokens: Math.ceil(
          (urls.length * maxContentLength) / EXTRACT_CHARS_PER_TOKEN
        ),
      });
      if (!reservation.isAllowed) {
        return { ...SEARCH_REFUSAL, results: [] };
      }
      let isSuccessful = false;

      try {
        const extractResult = await extractUrlWithTavily(
          { urls, maxContentLength },
          options?.abortSignal
        );

        // Charge the URL extraction's provider cost to the user's balance. A
        // failed charge is reported and never takes the result away.
        await chargeUsageSafe(
          {
            userId: session.user.id,
            usdCost: SEARCH_COST_USD.basic,
            chatId,
            modelId: "tavily-extract",
            description: "URL extraction",
          },
          "URL extraction"
        );

        isSuccessful = true;
        return {
          results: extractResult.results,
          successCount: extractResult.successCount,
          failedCount: extractResult.failedCount,
          responseTime: extractResult.responseTime,
          formattedContent: formatExtractedContentForLLM(extractResult),
        };
      } catch (error) {
        // A stopped turn is not a failed extraction.
        if (options?.abortSignal?.aborted) {
          throw error;
        }
        console.error("URL extraction error:", error);
        watchSearchFailure({ error, userId: session.user.id });
        // Never the error's own text: it may be a database's or a library's.
        return { error: EXTRACT_FAILED, results: [] };
      } finally {
        reservation.settle(isSuccessful);
      }
    },
  });
