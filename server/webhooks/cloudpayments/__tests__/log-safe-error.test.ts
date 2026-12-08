import { inspect } from "node:util";

import { describe, expect, it } from "vitest";

import { toLogSafeError } from "../log-safe-error";

const CARD_TOKEN = "tk_0123456789abcdef0123456789abcdef";
const CARD_MASK = "Visa ****4242";
const INSERT_SQL =
  'insert into "UserSubscription" ("user_id", "card_token", "card_mask") values ($1, $2, $3)';
const QUERY_PARAMS = [
  "0b8f3c1e-6a0d-4c57-9d0e-2f1a5b7c9d11",
  CARD_TOKEN,
  CARD_MASK,
];

/** Stand-in for drizzle-orm's DrizzleQueryError: same message, same fields. */
class FakeDrizzleQueryError extends Error {
  readonly query: string;
  readonly params: unknown[];

  constructor(query: string, params: unknown[], cause?: unknown) {
    super(`Failed query: ${query}\nparams: ${params}`);
    this.name = "DrizzleQueryError";
    this.query = query;
    this.params = params;
    this.cause = cause;
  }
}

const createDriverError = (): Error =>
  Object.assign(
    new Error(
      'duplicate key value violates unique constraint "user_subscription_active_user_idx"'
    ),
    { code: "23505" }
  );

describe("toLogSafeError", () => {
  it("reduces a failed query to its SQL, SQLSTATE and driver message", () => {
    const queryError = new FakeDrizzleQueryError(
      INSERT_SQL,
      QUERY_PARAMS,
      createDriverError()
    );

    expect(toLogSafeError(queryError)).toEqual({
      name: "DrizzleQueryError",
      message:
        'duplicate key value violates unique constraint "user_subscription_active_user_idx"',
      code: "23505",
      query: INSERT_SQL,
    });
  });

  it("writes none of the bound values of a failed query", () => {
    const queryError = new FakeDrizzleQueryError(
      INSERT_SQL,
      QUERY_PARAMS,
      createDriverError()
    );

    // console.error prints an object argument through util.inspect.
    const logLine = inspect(toLogSafeError(queryError), { depth: null });

    expect(queryError.message).toContain(CARD_TOKEN);
    expect(logLine).not.toContain(CARD_TOKEN);
    expect(logLine).not.toContain(CARD_MASK);
  });

  it("finds a failed query wrapped in another error", () => {
    const wrappedError = new Error("Could not save the subscription", {
      cause: new FakeDrizzleQueryError(INSERT_SQL, QUERY_PARAMS),
    });

    const logSafeError = toLogSafeError(wrappedError);

    expect(logSafeError).toEqual({
      name: "DrizzleQueryError",
      message: "Database query failed",
      code: undefined,
      query: INSERT_SQL,
    });
  });

  it("keeps the name, message and stack of any other error", () => {
    const rangeError = new RangeError("Invalid time value");

    expect(toLogSafeError(rangeError)).toEqual({
      name: "RangeError",
      message: "Invalid time value",
      stack: rangeError.stack,
    });
  });

  it("describes a thrown value that is not an error without printing it", () => {
    expect(toLogSafeError(CARD_TOKEN)).toEqual({
      name: "NonErrorThrown",
      message: "A value of type string was thrown",
    });
  });

  it("stops on a cause chain that loops back on itself", () => {
    const loopingError = new Error("loop");
    loopingError.cause = loopingError;

    expect(toLogSafeError(loopingError).name).toBe("Error");
  });
});
