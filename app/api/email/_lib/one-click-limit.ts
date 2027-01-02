import { Ratelimit } from "@upstash/ratelimit";

import { getClientIp, toRateLimitIpKey } from "@/server/http/client-ip";
import { getUpstashClient } from "@/server/integrations/redis/client";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";

// Far above what a mail provider sends from one address (GIPITI sends tens of
// letters a day): the signed token is the protection, this only stops a flood.
const ONE_CLICK_LIMIT = 300;
const ONE_CLICK_WINDOW = "1 m";

const upstashClient = getUpstashClient();
const limiter = upstashClient
  ? new Ratelimit({
      redis: upstashClient,
      limiter: Ratelimit.slidingWindow(ONE_CLICK_LIMIT, ONE_CLICK_WINDOW),
      prefix: "ratelimit:email-one-click",
    })
  : null;

/** Lets the request through whenever the limiter cannot be asked. */
export const isOneClickLimited = async (headers: Headers): Promise<boolean> => {
  const address = getClientIp(headers);
  if (!(limiter && address)) {
    return false;
  }

  try {
    const { success } = await limiter.limit(toRateLimitIpKey(address));

    return !success;
  } catch (error) {
    console.error(
      "[email-link] the one-click limit check failed:",
      describeErrorSafely(error)
    );

    return false;
  }
};
