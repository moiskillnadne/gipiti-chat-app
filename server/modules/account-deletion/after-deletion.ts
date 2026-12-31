import { db } from "@/server/db/connection";
import { deleteAccountContent } from "@/server/modules/account-deletion/queries/delete-account-content";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";

/** Long enough for the requests in flight to write; inside the route's limit. */
export const SWEEP_DELAY_MS = 20_000;

const sendLastLetter = async (userId: string, email: string): Promise<void> => {
  try {
    // Loaded on first use: the mail client refuses to load without its key.
    const { sendAccountDeletedEmail } = await import(
      "@/server/modules/email/send-account-deletion"
    );
    const { success } = await sendAccountDeletedEmail({ email });
    if (!success) {
      console.error("[account-deletion] letter not sent", { userId });
    }
  } catch (error) {
    console.error("[account-deletion] letter not sent", {
      userId,
      ...describeErrorSafely(error),
    });
  }
};

/**
 * Takes what a request that was already past sign-in saved after the deletion:
 * a chat, a message, a generated file, an event.
 */
const sweep = async (userId: string): Promise<void> => {
  try {
    await db.transaction((tx) => deleteAccountContent(userId, tx));
  } catch (error) {
    console.error("[account-deletion] sweep failed", {
      userId,
      ...describeErrorSafely(error),
    });
  }
};

/** What follows the deletion, off the response path. Never throws. */
export const finishDeletion = async ({
  userId,
  email,
  sweepDelayMs = SWEEP_DELAY_MS,
}: {
  userId: string;
  /** The address the account had. */
  email: string;
  sweepDelayMs?: number;
}): Promise<void> => {
  await sendLastLetter(userId, email);
  await new Promise((resolve) => setTimeout(resolve, sweepDelayMs));
  await sweep(userId);
};
