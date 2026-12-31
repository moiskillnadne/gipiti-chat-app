import { tool } from "ai";
import type { Session } from "next-auth";
import { z } from "zod";
import {
  EXTRACT_CHARS_PER_TOKEN,
  LOOKUP_COST_ESTIMATE_USD,
} from "@/lib/billing/constants";
import { formatExtractedContentForLLM } from "@/lib/search/format-lookup-results";
import { watchSearchFailure } from "@/lib/search/watch-search-health";
import { describeLookupError } from "@/server/integrations/web-search/describe-lookup-error";
import { lookupChargeUsd } from "@/server/integrations/web-search/lookup-charge-usd";
import { readPages } from "@/server/integrations/web-search/read-pages";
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
        feeUsd: urls.length * LOOKUP_COST_ESTIMATE_USD,
        resultTokens: Math.ceil(
          (urls.length * maxContentLength) / EXTRACT_CHARS_PER_TOKEN
        ),
      });
      if (!reservation.isAllowed) {
        return { ...SEARCH_REFUSAL, results: [] };
      }
      let isSuccessful = false;

      try {
        const { response: extractResult, costsUsd } = await readPages(
          { urls, maxContentLength },
          options?.abortSignal
        );

        // One debit for the pages that were read; the others are free. A
        // failed charge is reported and never takes the result away.
        if (costsUsd.length > 0) {
          await chargeUsageSafe(
            {
              userId: session.user.id,
              usdCost: costsUsd.reduce<number>(
                (sum, costUsd) => sum + lookupChargeUsd(costUsd),
                0
              ),
              chatId,
              modelId: "page-read",
              description: "URL extraction",
            },
            "URL extraction"
          );
        }

        isSuccessful = costsUsd.length > 0;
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
        console.error("URL extraction error:", describeLookupError(error));
        watchSearchFailure({
          error,
          userId: session.user.id,
          isPageRead: true,
        });
        // Never the error's own text: it may be a database's or a library's.
        return { error: EXTRACT_FAILED, results: [] };
      } finally {
        reservation.settle(isSuccessful);
      }
    },
  });
