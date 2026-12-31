import { timingSafeEqual } from "node:crypto";

import type { DatabaseExecutor } from "@/server/db/connection";
import { TICKET_TTL_MS } from "@/server/modules/auth/external/attempt-policy";
import {
  spendAppTicket,
  spendTicket,
  type TicketAccount,
  writeTicket,
} from "@/server/modules/auth/external/queries/sign-in-tickets";
import {
  createSecret,
  isSecretShaped,
  toCodeChallenge,
} from "@/server/modules/auth/external/secrets";
import { hashToken } from "@/server/modules/auth/reset-token";

/**
 * Makes the one-time ticket of an attempt. `tokenVersion` must have been read
 * together with the account the ticket opens. A website's plain ticket stays
 * on the server: it goes only into `signIn("external-identity", …)`. The
 * mobile app's is the one-time code of its return address.
 */
export const issueTicket = async (
  executor: DatabaseExecutor,
  {
    attemptId,
    userId,
    tokenVersion,
  }: { attemptId: string; userId: string; tokenVersion: number }
): Promise<string> => {
  const ticket = createSecret();
  await writeTicket(executor, {
    attemptId,
    userId,
    accountTokenVersion: tokenVersion,
    ticketHash: hashToken(ticket),
    ticketExpiresAt: new Date(Date.now() + TICKET_TTL_MS),
  });

  return ticket;
};

/** The account a website's ticket opens, or null. A ticket works once. */
export const redeemTicket = async (
  ticket: unknown
): Promise<TicketAccount | null> =>
  isSecretShaped(ticket)
    ? await spendTicket(hashToken(ticket), new Date())
    : null;

/** Compares in constant time. */
const isVerifierOf = (codeVerifier: string, challenge: string): boolean => {
  const actual = Buffer.from(toCodeChallenge(codeVerifier));
  const expected = Buffer.from(challenge);

  return actual.length === expected.length && timingSafeEqual(actual, expected);
};

/**
 * The account the mobile app's one-time code opens, or null. The code is spent
 * by the first try, whether or not the PKCE verifier is right.
 */
export const redeemAppTicket = async (
  code: string,
  codeVerifier: string
): Promise<TicketAccount | null> => {
  if (!isSecretShaped(code)) {
    return null;
  }
  const spent = await spendAppTicket(hashToken(code), new Date());
  if (!spent?.appChallenge) {
    return null;
  }
  const { appChallenge, ...account } = spent;

  return isVerifierOf(codeVerifier, appChallenge) ? account : null;
};
