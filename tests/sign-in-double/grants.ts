import { createHash, randomBytes } from "node:crypto";

import type { DoubleAnswer, DoubleProfile, DoubleService } from "./types";

export const CODE_TTL_MS = 60_000;
export const TOKEN_TTL_SECONDS = 3600;

/** RFC 7636: 43 to 128 characters of the unreserved set. */
const VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;

/** What an authorization code stands for. */
export type CodeGrant = {
  service: DoubleService;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  scope: string;
  deviceId: string;
  answer: Exclude<DoubleAnswer, { outcome: "cancel" }>;
};

export type TokenGrant = {
  service: DoubleService;
  scope: string;
  profile: DoubleProfile;
  /** The token is good and the profile call that uses it answers 500. */
  isProfileDown: boolean;
};

export const randomValue = (): string => randomBytes(24).toString("base64url");

export const isVerifierOfChallenge = (
  verifier: string,
  challenge: string
): boolean =>
  VERIFIER_PATTERN.test(verifier) &&
  createHash("sha256").update(verifier).digest("base64url") === challenge;

type Expiring<T> = { value: T; expiresAt: number };

/**
 * Codes and tokens of one double, in memory. Each is found only by its own
 * random value, so tests that run in parallel never see each other's.
 */
export const createGrantStore = (now: () => number) => {
  const codes = new Map<string, Expiring<CodeGrant>>();
  const tokens = new Map<string, Expiring<TokenGrant>>();

  const read = <T>(
    map: Map<string, Expiring<T>>,
    key: string
  ): T | undefined => {
    const entry = map.get(key);

    return entry && entry.expiresAt > now() ? entry.value : undefined;
  };

  return {
    issueCode: (grant: CodeGrant): string => {
      const code = randomValue();
      codes.set(code, { value: grant, expiresAt: now() + CODE_TTL_MS });

      return code;
    },
    /** A code is gone once it was asked for, whatever the answer then is. */
    takeCode: (service: DoubleService, code: string): CodeGrant | undefined => {
      const grant = read(codes, code);
      if (grant?.service !== service) {
        return;
      }
      codes.delete(code);

      return grant;
    },
    issueToken: (grant: TokenGrant): string => {
      const token = randomValue();
      tokens.set(token, {
        value: grant,
        expiresAt: now() + TOKEN_TTL_SECONDS * 1000,
      });

      return token;
    },
    readToken: (
      service: DoubleService,
      token: string
    ): TokenGrant | undefined => {
      const grant = read(tokens, token);

      return grant?.service === service ? grant : undefined;
    },
  };
};

export type GrantStore = ReturnType<typeof createGrantStore>;
