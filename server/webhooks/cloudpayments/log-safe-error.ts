/**
 * How far to follow `.cause` before giving up. Real chains are two links deep;
 * the bound exists so a self-referential cause cannot hang the error handler.
 */
const MAX_CAUSE_DEPTH = 10;

const FAILED_QUERY_MESSAGE = "Database query failed";

export type LogSafeError = {
  name: string;
  message: string;
  /** Postgres SQLSTATE, when the failure came from the database. */
  code?: string;
  /** SQL text with `$n` placeholders, never the values bound to them. */
  query?: string;
  stack?: string;
};

type QueryError = Error & { query: string; params: unknown };

/**
 * Drizzle's `DrizzleQueryError`, recognised by shape: its message is
 * `Failed query: <sql>\nparams: <every bound value>`.
 */
const isQueryError = (error: Error): error is QueryError =>
  "query" in error && typeof error.query === "string" && "params" in error;

const findQueryError = (error: Error): QueryError | null => {
  let current: unknown = error;

  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    if (!(current instanceof Error)) {
      return null;
    }

    if (isQueryError(current)) {
      return current;
    }

    current = current.cause;
  }

  return null;
};

const readSqlState = (cause: unknown): string | undefined => {
  if (!(cause instanceof Error && "code" in cause)) {
    return;
  }

  return typeof cause.code === "string" ? cause.code : undefined;
};

/**
 * What may be logged from an error caught in a webhook handler.
 *
 * A failed Drizzle query puts every bound value into its message and stack.
 * For the pay webhook those values include the card token used for recurring
 * charges and the card mask, so such an error is reduced to the SQL text, the
 * SQLSTATE and the driver's own message. Any other error keeps its name,
 * message and stack.
 */
export const toLogSafeError = (error: unknown): LogSafeError => {
  if (!(error instanceof Error)) {
    return {
      name: "NonErrorThrown",
      message: `A value of type ${typeof error} was thrown`,
    };
  }

  const queryError = findQueryError(error);

  if (queryError === null) {
    return { name: error.name, message: error.message, stack: error.stack };
  }

  const { cause } = queryError;

  return {
    name: queryError.name,
    message: cause instanceof Error ? cause.message : FAILED_QUERY_MESSAGE,
    code: readSqlState(cause),
    query: queryError.query,
  };
};
