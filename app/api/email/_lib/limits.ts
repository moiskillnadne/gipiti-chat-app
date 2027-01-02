import { Ratelimit } from "@upstash/ratelimit";

import { getClientIp, toRateLimitIpKey } from "@/server/http/client-ip";
import { getUpstashClient } from "@/server/integrations/redis/client";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { verifyLinkToken } from "@/server/modules/email-preferences/link-token";

// Far above what a mail provider sends from one address (GIPITI sends tens of
// letters a day): the signed token is the protection, this only stops a flood.
const ONE_CLICK_LIMIT = 300;
const ONE_CLICK_WINDOW = "1 m";
// Actions of the pages, per account: a person presses a few times, while each
// of a script's presses could add a row of consent.
const LINK_ACTION_LIMIT = 30;
const LINK_ACTION_WINDOW = "1 h";

const upstashClient = getUpstashClient();
const createLimiter = (
  limit: number,
  window: "1 m" | "1 h",
  prefix: string
): Ratelimit | null =>
  upstashClient
    ? new Ratelimit({
        redis: upstashClient,
        limiter: Ratelimit.slidingWindow(limit, window),
        prefix,
      })
    : null;

const oneClickLimiter = createLimiter(
  ONE_CLICK_LIMIT,
  ONE_CLICK_WINDOW,
  "ratelimit:email-one-click"
);
const linkActionLimiter = createLimiter(
  LINK_ACTION_LIMIT,
  LINK_ACTION_WINDOW,
  "ratelimit:email-link-action"
);

/** Lets the request through whenever the limiter cannot be asked. */
const isOverLimit = async (
  limiter: Ratelimit | null,
  key: string | null
): Promise<boolean> => {
  if (!(limiter && key)) {
    return false;
  }

  try {
    const { success } = await limiter.limit(key);

    return !success;
  } catch (error) {
    // Never the key: it holds an address or an account.
    console.error(
      "[email-link] a limit check failed:",
      describeErrorSafely(error)
    );

    return false;
  }
};

export const isOneClickLimited = (headers: Headers): Promise<boolean> => {
  const address = getClientIp(headers);

  return isOverLimit(
    oneClickLimiter,
    address ? toRateLimitIpKey(address) : null
  );
};

export const isLinkActionLimited = (token: string): Promise<boolean> =>
  isOverLimit(linkActionLimiter, verifyLinkToken(token)?.userId ?? null);
