/**
 * A report could not be stored. It carries no cause on purpose: the database's
 * message lists the bound values, and one of them is the user's comment.
 */
export class MessageReportStorageError extends Error {
  constructor() {
    super("The report on a message could not be stored");
    this.name = "MessageReportStorageError";
  }
}
