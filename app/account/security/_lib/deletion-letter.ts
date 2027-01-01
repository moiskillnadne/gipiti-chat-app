import { readErrorDataNumber } from "@/client/shared/api/error-message";
import { getApiErrorCode } from "@/client/shared/api/errors";

/**
 * What this dialog knows about the mailed code. Two rules decide every doubt:
 * never claim a letter that may not have left, and never hide the boxes from a
 * person who may hold a valid code.
 * - `none`: nothing asked for yet;
 * - `sent`: a send succeeded here;
 * - `failed`: the first send of this opening failed;
 * - `unknown`: anything unclear, so a code may exist.
 *
 * Which refusals leave an earlier code alive (`requestDeletionCode`): the
 * minute's wait, which says its seconds, does. A 429 without seconds does when
 * the attempt's or the sender's limit refused, but not when the mailbox's did:
 * that one answers after the new code replaced the old one, and drops it. The
 * two look the same here, and so does a lost answer, so neither keeps `sent`.
 */
export type DeletionLetter = "none" | "sent" | "failed" | "unknown";

/**
 * - `send_failed`: 503;
 * - `wait`: 429 with the seconds until the next letter;
 * - `refused`: 429 without them;
 * - `lost`: no answer that says whether a letter left;
 * - `have_code`: the person says they already hold a code;
 * - `closed`: the dialog was closed.
 */
export type DeletionLetterEvent =
  | "sent"
  | "send_failed"
  | "wait"
  | "refused"
  | "lost"
  | "have_code"
  | "closed";

/** What a failed request for the letter says of it; null when nothing. */
export const toLetterEvent = (error: unknown): DeletionLetterEvent | null => {
  switch (getApiErrorCode(error)) {
    case "SERVICE_UNAVAILABLE":
      return "send_failed";
    case "TOO_MANY_REQUESTS":
      return readErrorDataNumber(error, "retryAfterSeconds") === undefined
        ? "refused"
        : "wait";
    // Refused before any letter was thought of.
    case "UNAUTHORIZED":
    case "FORBIDDEN":
    case "CONFLICT":
    case "BAD_REQUEST":
      return null;
    default:
      return "lost";
  }
};

export const toDeletionLetter = (
  letter: DeletionLetter,
  event: DeletionLetterEvent
): DeletionLetter => {
  const mayHoldCode = letter === "sent" || letter === "unknown";

  switch (event) {
    case "sent":
      return "sent";
    // The new code may have replaced the old one before the send failed.
    case "send_failed":
      return mayHoldCode ? "unknown" : "failed";
    case "wait":
      if (letter === "sent" || letter === "failed") {
        return letter;
      }
      return "unknown";
    case "refused":
      return letter === "failed" ? "failed" : "unknown";
    case "lost":
      return "unknown";
    // Shows the boxes; whether a letter left is still not known here.
    case "have_code":
      return mayHoldCode ? letter : "unknown";
    // The failure was this opening's.
    case "closed":
      return letter === "failed" ? "none" : letter;
    default: {
      const unhandled: never = event;
      throw new Error(`Unhandled event: ${String(unhandled)}`);
    }
  }
};

/** Whether there is a code to type, or may be. */
export const hasCodeStep = (letter: DeletionLetter): boolean =>
  letter === "sent" || letter === "unknown";
