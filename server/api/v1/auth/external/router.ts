import { toTokenPairDto } from "@/server/api/v1/_mappers/auth";
import { v1 } from "@/server/api/v1/implementer";
import { loadMe } from "@/server/api/v1/me/load-me";
import { getClientIp } from "@/server/http/client-ip";
import { checkSignInExchangeRateLimit } from "@/server/http/rate-limit";
import { redeemAppTicket } from "@/server/modules/auth/external/tickets";
import {
  assertSessionsCanBeIssued,
  issueTokenPair,
} from "@/server/modules/auth/sessions";

export const externalSignInRouter = {
  exchange: v1.auth.external.exchange.handler(
    async ({ input, context, errors }) => {
      const ip = getClientIp(context.request.headers);
      const limit = await checkSignInExchangeRateLimit(ip);
      if (limit.isUnavailable) {
        throw errors.SERVICE_UNAVAILABLE();
      }
      if (!limit.success) {
        throw errors.TOO_MANY_REQUESTS();
      }
      // Before the code is spent for a session that could not be opened.
      assertSessionsCanBeIssued();

      const account = await redeemAppTicket(input.code, input.codeVerifier);
      const tokens = account
        ? await issueTokenPair({
            userId: account.id,
            tokenVersion: account.tokenVersion,
            client: input.client,
            ip,
          })
        : null;
      const user = account && tokens ? await loadMe(account.id) : null;

      // One answer for every bad code, so that it tells nothing about why.
      if (!(tokens && user)) {
        throw errors.UNAUTHORIZED({ data: { reason: "invalid_code" } });
      }

      return { user, tokens: toTokenPairDto(tokens) };
    }
  ),
};
