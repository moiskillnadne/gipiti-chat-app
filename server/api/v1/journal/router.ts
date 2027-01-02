import { after } from "next/server";
import { z } from "zod/v4";

import { readAnonymousIdFromCookieHeader } from "@/lib/analytics/anonymous-id-cookie";
import { readClientApp } from "@/server/api/_kit/client-version";
import { withPrincipal } from "@/server/api/_kit/middleware";
import { v1 } from "@/server/api/v1/implementer";
import { getClientIp } from "@/server/http/client-ip";
import {
  checkJournalBrowserRateLimit,
  checkJournalRateLimit,
} from "@/server/http/rate-limit";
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

const INSTALL_ID_HEADER = "x-client-install-id";
const installIdSchema = z.uuid();

/** The random number of one installation of the app, before anyone signs in. */
const readInstallId = (headers: Headers): string | null =>
  installIdSchema.safeParse(headers.get(INSTALL_ID_HEADER)).data ?? null;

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
      const receivedAt = new Date();
      const { headers } = context.request;

      if (readBodySize(headers, input) > JOURNAL_MAX_BYTES) {
        throw errors.PAYLOAD_TOO_LARGE();
      }
      const app = readClientApp(headers);
      // Android's HTTP client calls itself `okhttp`, which reads as a script.
      if (!app && isBotUserAgent(headers.get("user-agent"))) {
        return;
      }

      const anonymousId =
        readAnonymousIdFromCookieHeader(headers.get("cookie")) ??
        (app ? readInstallId(headers) : null);
      const userId = context.principal?.userId ?? null;
      // A browser that loaded a page has the cookie, and the app sends its
      // install id: without either and without an account the batch is nobody's.
      if (anonymousId === null && userId === null) {
        return;
      }

      const rateLimits = await Promise.all([
        checkJournalRateLimit(getClientIp(headers)),
        checkJournalBrowserRateLimit(anonymousId),
      ]);
      if (rateLimits.some((rateLimit) => !rateLimit.success)) {
        console.warn(
          `[journal] rate limited, dropped ${input.events.length} events`
        );
        return;
      }

      const { country } = await getRegistrationGeoFromHeaders(
        async () => headers
      );
      const origin = {
        anonymousId,
        userId,
        country,
        receivedAt,
        app,
      };

      runAfterResponse(() => recordAnalyticsEvents(input, origin));
    }),
};
