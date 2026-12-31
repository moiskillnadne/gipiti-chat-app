import { z } from "zod/v4";
import type { CallbackParams } from "@/server/modules/integrations/finish-connection";
import {
  isSealingConfigured,
  openSecret,
  sealSecret,
} from "@/server/modules/integrations/sealed-secret";

// A connection started by the mobile app. Its `state` says so, and names the
// address the service's answer goes back to. The answer is sealed and handed to
// the browser that gave the consent: the server keeps none of it.

/**
 * The only addresses an answer is sent to; compared whole, never by prefix.
 * The key is a part of the `state` and must not contain a dot.
 */
const APP_RETURNS: ReadonlyMap<string, string> = new Map([
  ["integration", "gipiti://integration"],
]);

const STATE_MARKER = "app";

/** What the sealed answer of a service may take, in bytes of its JSON. */
const MAX_RETURN_BYTES = 6000;

const SEAL_CONTEXT = "integration-app-return";

export type AttemptKind = "website" | "app";

const returnSchema = z.object({
  state: z.string(),
  code: z.string().nullable(),
  error: z.string().nullable(),
  issuer: z.string().nullable(),
});

/** What an app's attempt starts its `state` with; null for an unknown address. */
export const toAppStatePrefix = (address: string): string | null => {
  const entry = [...APP_RETURNS].find(([, allowed]) => allowed === address);

  return entry ? `${STATE_MARKER}.${entry[0]}.` : null;
};

/** Where the app's attempt returns; null for any other `state`. */
export const readAppReturnAddress = (state: string | null): string | null => {
  const [marker, key = ""] = state?.split(".") ?? [];

  return marker === STATE_MARKER ? (APP_RETURNS.get(key) ?? null) : null;
};

export const attemptKindOf = (state: string | null): AttemptKind =>
  readAppReturnAddress(state) === null ? "website" : "app";

/** Base64url, so that the value goes into an address as it is. */
const toUrlSafe = (sealed: string): string =>
  sealed.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

/** Null when the answer is too large or nothing can be sealed here. */
const sealAppReturn = (params: CallbackParams): string | null => {
  const answer = JSON.stringify(params);
  if (Buffer.byteLength(answer) > MAX_RETURN_BYTES || !isSealingConfigured()) {
    return null;
  }

  return toUrlSafe(sealSecret(answer, SEAL_CONTEXT));
};

/**
 * Null for a value that is not ours or was changed on the way.
 *
 * The seal hides the answer; it does not prove where it came from, because
 * anyone can have the callback seal values. What decides is the stored attempt
 * and the user of the access token.
 */
export const openAppReturn = (sealed: string): CallbackParams | null => {
  try {
    const answer: unknown = JSON.parse(openSecret(sealed, SEAL_CONTEXT));
    const parsed = returnSchema.safeParse(answer);

    return parsed.success ? parsed.data : null;
  } catch {
    // The caller logs the refusal; the error may quote the value.
    return null;
  }
};

/** `address` must come from `readAppReturnAddress`. */
export const buildAppReturnUrl = (
  address: string,
  params: CallbackParams
): string => {
  const code = sealAppReturn(params);
  const result = new URLSearchParams(
    code ? { code } : { error: "unavailable" }
  );

  return `${address}?${result.toString()}`;
};
