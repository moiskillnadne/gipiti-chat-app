import type postgres from "postgres";

import { causeChain } from "@/server/db/unique-violation";

/** SQLSTATE raised by Postgres when a foreign key rejects a row. */
const FOREIGN_KEY_VIOLATION = "23503";

const MAX_CAUSE_DEPTH = 10;

/**
 * Whether a thrown error is a Postgres foreign-key violation. Like
 * `isUniqueViolation`, it follows `.cause`: Drizzle wraps the driver error and
 * the SQLSTATE sits on the cause.
 */
export function isForeignKeyViolation(error: unknown): boolean {
  let current: unknown = error;

  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    if (!(current instanceof Error)) {
      return false;
    }

    if ((current as postgres.PostgresError).code === FOREIGN_KEY_VIOLATION) {
      return true;
    }

    current = current.cause;
  }

  return false;
}

/**
 * Whether the violation is of one named foreign key, for a table with several.
 * The driver reports it as `constraint_name`.
 */
export function isForeignKeyViolationOf(
  error: unknown,
  constraintName: string
): boolean {
  return causeChain(error).some((link) => {
    const { constraint_name: name } = link as { constraint_name?: string };

    return link.code === FOREIGN_KEY_VIOLATION && name === constraintName;
  });
}
