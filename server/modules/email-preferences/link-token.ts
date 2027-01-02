import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

import { getAuthSecret } from "@/server/modules/auth/secret";

/** What a link of a letter may do. */
export type LinkPurpose = "unsubscribe" | "subscribe";

export type LinkClaims = { userId: string; purpose: LinkPurpose };

const TOKEN_VERSION = 1;
const PURPOSE_BYTES: Record<LinkPurpose, number> = {
  unsubscribe: 1,
  subscribe: 2,
};
const KEY_INFO = "gipiti:email-link";
const USER_ID_BYTES = 16;
/** Version, purpose, user id. */
const PAYLOAD_BYTES = 2 + USER_ID_BYTES;
const MAC_BYTES = 32;
const TOKEN_BYTES = PAYLOAD_BYTES + MAC_BYTES;
const UUID_PATTERN = /^(.{8})(.{4})(.{4})(.{4})(.{12})$/;

/** A key of its own, so that a token can stand for nothing else. */
const signPayload = (payload: Buffer): Buffer => {
  const key = hkdfSync("sha256", getAuthSecret(), "", KEY_INFO, MAC_BYTES);

  return createHmac("sha256", Buffer.from(key)).update(payload).digest();
};

/**
 * A token carries the user id and no address, and never expires: a link of an
 * old letter must still unsubscribe.
 */
export const createLinkToken = ({ userId, purpose }: LinkClaims): string => {
  const id = Buffer.from(userId.replaceAll("-", ""), "hex");
  if (id.length !== USER_ID_BYTES) {
    throw new Error("A link token needs a user id that is a UUID");
  }

  const payload = Buffer.concat([
    Buffer.from([TOKEN_VERSION, PURPOSE_BYTES[purpose]]),
    id,
  ]);

  return Buffer.concat([payload, signPayload(payload)]).toString("base64url");
};

/** What a token says, or null when we did not make it exactly so. */
export const verifyLinkToken = (token: string): LinkClaims | null => {
  const bytes = Buffer.from(token, "base64url");
  // The decoder skips what it does not know, so compare the way back too.
  if (bytes.length !== TOKEN_BYTES || bytes.toString("base64url") !== token) {
    return null;
  }

  const payload = bytes.subarray(0, PAYLOAD_BYTES);
  const isSigned = timingSafeEqual(
    bytes.subarray(PAYLOAD_BYTES),
    signPayload(payload)
  );
  if (!isSigned || payload[0] !== TOKEN_VERSION) {
    return null;
  }

  const purpose = (Object.keys(PURPOSE_BYTES) as LinkPurpose[]).find(
    (name) => PURPOSE_BYTES[name] === payload[1]
  );
  if (!purpose) {
    return null;
  }

  const userId = payload
    .subarray(2)
    .toString("hex")
    .replace(UUID_PATTERN, "$1-$2-$3-$4-$5");

  return { userId, purpose };
};
