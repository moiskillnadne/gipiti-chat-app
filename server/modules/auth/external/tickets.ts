import type { DatabaseExecutor } from "@/server/db/connection";
import { TICKET_TTL_MS } from "@/server/modules/auth/external/attempt-policy";
import {
  spendTicket,
  type TicketAccount,
  writeTicket,
} from "@/server/modules/auth/external/queries/sign-in-tickets";
import {
  createSecret,
  isSecretShaped,
} from "@/server/modules/auth/external/secrets";
import { hashToken } from "@/server/modules/auth/reset-token";

/**
 * Makes the one-time ticket of an attempt. `tokenVersion` must have been read
 * together with the account the ticket opens. The plain ticket stays on the
 * server: it goes only into `signIn("external-identity", …)`.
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

/** The account a ticket opens, or null. A ticket works once. */
export const redeemTicket = async (
  ticket: unknown
): Promise<TicketAccount | null> =>
  isSecretShaped(ticket)
    ? await spendTicket(hashToken(ticket), new Date())
    : null;
