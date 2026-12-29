import { after } from "next/server";

import { readAnonymousIdFromCookieHeader } from "@/lib/analytics/anonymous-id-cookie";
import { withPrincipal } from "@/server/api/_kit/middleware";
import { v1 } from "@/server/api/v1/implementer";
import { getClientIp } from "@/server/http/client-ip";
import { checkJournalRateLimit } from "@/server/http/rate-limit";
import { isBotUserAgent } from "@/server/modules/analytics/is-bot-user-agent";
import { JOURNAL_MAX_BYTES } from "@/server/modules/analytics/journal-config";
import { recordAnalyticsEvents } from "@/server/modules/analytics/record-analytics-events";
import { getRegistrationGeoFromHeaders } from "@/server/modules/auth/registration-geo";

/** The declared length, and the parsed body's for a request without one. */
const readBodySize = (headers: Headers, input: unknown): number =>
  Math.max(
    Number(headers.get("content-length")) || 0,
    Buffer.byteLength(JSON.stringify(input))
  );

const runAfterResponse = (task: () => Promise<void>): void => {
  try {
    after(task);
  } catch {
    // `after()` throws outside a request scope (a script, a test).
    task();
  }
};

export const journalRouter = {
  write: v1.journal.write
    .use(withPrincipal)
    .handler(async ({ input, context, errors }) => {
      const { headers } = context.request;

      if (readBodySize(headers, input) > JOURNAL_MAX_BYTES) {
        throw errors.PAYLOAD_TOO_LARGE();
      }
      if (isBotUserAgent(headers.get("user-agent"))) {
        return;
      }

      const rateLimit = await checkJournalRateLimit(getClientIp(headers));
      if (!rateLimit.success) {
        console.warn(
          `[journal] rate limited, dropped ${input.events.length} events`
        );
        return;
      }

      const receivedAt = new Date();
      const { country } = await getRegistrationGeoFromHeaders(
        async () => headers
      );
      const origin = {
        anonymousId: readAnonymousIdFromCookieHeader(headers.get("cookie")),
        userId: context.principal?.userId ?? null,
        country,
        receivedAt,
      };

      runAfterResponse(() => recordAnalyticsEvents(input, origin));
    }),
};
