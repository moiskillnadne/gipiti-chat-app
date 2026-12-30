import { createHash, randomBytes } from "node:crypto";

import {
  openSecret,
  sealSecret,
} from "@/server/modules/integrations/sealed-secret";

const SECRET_BYTES = 32;
/** 32 bytes in base64url. */
const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** A state, a browser secret, a PKCE verifier or a ticket. */
export const createSecret = (): string =>
  randomBytes(SECRET_BYTES).toString("base64url");

/** Whether a value from outside can be one of ours, before any query. */
export const isSecretShaped = (value: unknown): value is string =>
  typeof value === "string" && SECRET_PATTERN.test(value);

export const toCodeChallenge = (codeVerifier: string): string =>
  createHash("sha256").update(codeVerifier).digest("base64url");

const contextOf = (stateHash: string): string => `sign-in-state|${stateHash}`;

export const sealVerifier = (codeVerifier: string, stateHash: string): string =>
  sealSecret(codeVerifier, contextOf(stateHash));

export const openVerifier = (sealed: string, stateHash: string): string =>
  openSecret(sealed, contextOf(stateHash));
