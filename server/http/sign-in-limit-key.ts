import { createHmac } from "node:crypto";

import { getAuthSecret } from "@/server/modules/auth/secret";

/** Keeps these hashes apart from anything else the secret is used for. */
const PURPOSE_LABEL = "sign-in-rate-limit-key";

/**
 * What the limiters of the sign-in through a service are keyed by. Redis must
 * not hold an address or a service id: the policy says such data goes within
 * hours and on disconnect, and a counter lives for up to two days. A keyed
 * hash, because a plain one of an address can be guessed back.
 */
export const toSignInLimitKey = (value: string): string =>
  createHmac("sha256", getAuthSecret())
    .update(`${PURPOSE_LABEL}\0${value}`)
    .digest("base64url");
