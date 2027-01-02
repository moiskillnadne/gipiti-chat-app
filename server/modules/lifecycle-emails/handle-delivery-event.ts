import type { EmailStopReason } from "@/server/db/schema";
import { extractEmailAddress } from "@/server/modules/email/extract-email-address";
import { stopEmails } from "@/server/modules/email-preferences/stop-emails";
import {
  findUserIdByAddress,
  findUserIdByResendId,
} from "@/server/modules/lifecycle-emails/queries/recipients";

/** What we read of a Resend event about a letter we sent. */
export type DeliveryEvent = {
  type: string;
  data?: {
    email_id?: string;
    to?: string[];
    bounce?: { type?: string };
  };
};

/** A full mailbox or a temporary refusal is not a reason to stop. */
const readStopReason = ({
  type,
  data,
}: DeliveryEvent): EmailStopReason | null => {
  if (type === "email.complained") {
    return "complaint";
  }
  // Suppressed: Resend will not send to this address any more.
  if (type === "email.suppressed") {
    return "bounce";
  }

  return type === "email.bounced" && data?.bounce?.type === "Permanent"
    ? "bounce"
    : null;
};

const findRecipients = async ({
  email_id: resendId,
  to = [],
}: NonNullable<DeliveryEvent["data"]>): Promise<string[]> => {
  const bySend = resendId && (await findUserIdByResendId(resendId));
  if (bySend) {
    return [bySend];
  }
  const found: string[] = [];
  for (const address of to) {
    const userId = await findUserIdByAddress(extractEmailAddress(address));
    if (userId) {
      found.push(userId);
    }
  }

  return found;
};

/**
 * Stops letters 2-5 after a spam complaint or a dead address. Anything else,
 * and an address that is no account's, does nothing. A repeat is harmless.
 * Throws when a write fails, so that the event is delivered again.
 */
export const handleDeliveryEvent = async (
  event: DeliveryEvent
): Promise<void> => {
  const reason = readStopReason(event);
  if (!(reason && event.data)) {
    return;
  }
  for (const userId of await findRecipients(event.data)) {
    await stopEmails({ userId, reason });
    console.info("[lifecycle-emails] letters stopped", { userId, reason });
  }
};
