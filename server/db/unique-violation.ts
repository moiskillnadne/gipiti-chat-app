import type postgres from "postgres";

/** SQLSTATE raised by Postgres when a unique index or constraint rejects a row. */
const UNIQUE_VIOLATION = "23505";

/**
 * How far to follow `.cause` before giving up. Real chains are two links deep;
 * the bound exists so a self-referential cause cannot hang the error handler.
 */
const MAX_CAUSE_DEPTH = 10;

/** The error and its `.cause` chain, bounded so a cycle cannot hang. */
export const causeChain = (error: unknown): postgres.PostgresError[] => {
  const chain: postgres.PostgresError[] = [];
  let current: unknown = error;

  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    if (!(current instanceof Error)) {
      break;
    }
    chain.push(current as postgres.PostgresError);
    current = current.cause;
  }

  return chain;
};

/**
 * Whether a thrown error is a Postgres unique-constraint violation.
 *
 * Drizzle wraps driver failures in a `DrizzleQueryError`, so the SQLSTATE sits
 * on `.cause` rather than on the error itself — reading `.code` off the
 * top-level error always yields undefined and silently misclassifies every
 * duplicate as a generic database failure. Walk the whole chain instead.
 */
export function isUniqueViolation(error: unknown): boolean {
  return causeChain(error).some((link) => link.code === UNIQUE_VIOLATION);
}

/**
 * Whether the violation is of one named unique index. The driver reports the
 * index as `constraint_name`; `constraint` is the older spelling.
 */
export function isUniqueViolationOf(
  error: unknown,
  constraintName: string
): boolean {
  return causeChain(error).some((link) => {
    const { constraint_name: name, constraint } = link as {
      constraint_name?: string;
      constraint?: string;
    };

    return (
      link.code === UNIQUE_VIOLATION &&
      (name === constraintName || constraint === constraintName)
    );
  });
}
