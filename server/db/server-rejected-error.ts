import { causeChain } from "@/server/db/unique-violation";

/** SQLSTATE class of connection exceptions: the outcome of the statement is unknown. */
const CONNECTION_EXCEPTION_CLASS = "08";
const SQLSTATE_LENGTH = 5;

/**
 * Whether a database failure was reported by the Postgres server itself, so
 * the transaction was rolled back and nothing it wrote is committed (a
 * deadlock `40P01`, a serialization failure `40001`, a lock timeout `55P03`).
 * Retrying it cannot write twice.
 *
 * A server error is the driver's `PostgresError`, which carries a `severity`
 * next to the five-character SQLSTATE `code`. A bare five-character `code` is
 * not enough: Node's `EPIPE` has five. A failure with no SQLSTATE (a lost
 * connection, a driver timeout, `ECONNRESET`) may have committed before the
 * answer was lost, and class `08` says the connection failed, so neither
 * counts. Drizzle wraps the driver's error, so the whole `.cause` chain is read.
 */
export const isRolledBackByServer = (error: unknown): boolean =>
  causeChain(error).some((link) => {
    const { name, severity, code } = link as {
      name?: unknown;
      severity?: unknown;
      code?: unknown;
    };

    return (
      name === "PostgresError" &&
      typeof severity === "string" &&
      typeof code === "string" &&
      code.length === SQLSTATE_LENGTH &&
      !code.startsWith(CONNECTION_EXCEPTION_CLASS)
    );
  });
