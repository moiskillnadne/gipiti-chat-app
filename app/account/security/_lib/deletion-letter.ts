/**
 * What this dialog knows about the mailed code. A wait alone proves no letter:
 * it follows a failed send too.
 * - `sent`: a send succeeded here;
 * - `failed`: a send failed, and none has succeeded;
 * - `unknown`: told to wait with nothing seen, so a code may exist.
 */
export type DeletionLetter = "none" | "sent" | "failed" | "unknown";

export type DeletionLetterEvent = "sent" | "send_failed" | "wait" | "closed";

export const toDeletionLetter = (
  letter: DeletionLetter,
  event: DeletionLetterEvent
): DeletionLetter => {
  // A letter that left stays known for as long as the page does.
  if (event === "sent" || letter === "sent") {
    return "sent";
  }
  if (event === "send_failed") {
    return "failed";
  }
  if (event === "wait") {
    return letter === "failed" ? "failed" : "unknown";
  }

  // Closed: the failure was this opening's.
  return letter === "failed" ? "none" : letter;
};

/** Whether there is a code to type, or may be. */
export const hasCodeStep = (letter: DeletionLetter): boolean =>
  letter === "sent" || letter === "unknown";
