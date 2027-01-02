import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";

import {
  toAcceptResult,
  toFailedResult,
} from "@/app/account/subscription/_lib/accept-discount-request";

const apiError = (status: number) => new ORPCError("ERROR", { status });

describe("the answer to taking the discount", () => {
  it.each([
    ["accepted", { kind: "accepted", isNew: true, discount: null }],
    ["already_accepted", { kind: "accepted", isNew: false, discount: null }],
    ["not_eligible", { kind: "refused" }],
    ["declined", { kind: "refused" }],
    ["unknown", { kind: "no_answer" }],
    ["something_newer", { kind: "no_answer" }],
  ])("reads %s", (outcome, expected) => {
    expect(toAcceptResult({ outcome, subscription: null })).toEqual(expected);
  });

  it.each([
    ["a network failure", new TypeError("offline"), false, "no_answer"],
    ["a server error", apiError(500), false, "no_answer"],
    ["a refused request", apiError(401), false, "refused"],
    ["a refused repeat", apiError(429), true, "no_answer"],
  ])("reads %s", (_case, error, wasUnanswered, kind) => {
    expect(toFailedResult(error, wasUnanswered)).toEqual({ kind });
  });
});
