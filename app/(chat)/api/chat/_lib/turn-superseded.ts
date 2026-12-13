/**
 * True when the user message a turn answered is gone or was re-saved since the
 * turn stored it: an edit deletes the message (and everything after it) and
 * re-sends it with a new timestamp (the retry under a failed turn does the
 * same). The answer of such a turn, whether it completed, failed or was
 * stopped, must not be persisted: after a reload it would appear in the wrong
 * place of the edited conversation and be sent to the model as history.
 *
 * Deliberately only the turn's OWN message is looked at: a newer message sent
 * right after a stop does not make the stopped answer stale (it is stored with
 * the stop time, so it sorts before that message), and a regenerate keeps the
 * stored row (and timestamp) it started from.
 */
export function isTurnSuperseded(
  turnMessageCreatedAt: Date,
  storedCreatedAt: Date | undefined
): boolean {
  return (
    storedCreatedAt === undefined ||
    storedCreatedAt.getTime() !== turnMessageCreatedAt.getTime()
  );
}

/**
 * The timestamp that identifies a turn's user message, taken once when the
 * turn starts and compared by `isTurnSuperseded` when it ends. Every saved
 * text answer depends on it: a regenerate re-sends a stored message (the
 * insert is then a no-op), so the STORED timestamp counts; a new message is
 * stored with exactly `insertedCreatedAt`, the value given to `saveMessages`.
 */
export function resolveUserMessageCreatedAt(
  storedMessages: { id: string; createdAt: Date }[],
  messageId: string,
  insertedCreatedAt: Date
): Date {
  return (
    storedMessages.find((stored) => stored.id === messageId)?.createdAt ??
    insertedCreatedAt
  );
}

/**
 * True when the turn's user message was stored BEFORE this request, that is,
 * a regenerate. "The id is in the history read" is not enough: that read runs
 * in parallel with the insert of a new message and can already contain the row
 * this request has just written. That row carries exactly `insertedCreatedAt`,
 * so only a stored timestamp that differs from it proves an earlier row. An
 * edit deletes the message and re-sends it with a new timestamp, so it looks
 * like a new message here.
 */
export function isStoredUserMessage(
  userMessageCreatedAt: Date,
  insertedCreatedAt: Date
): boolean {
  return userMessageCreatedAt.getTime() !== insertedCreatedAt.getTime();
}
