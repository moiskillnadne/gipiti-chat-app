import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";

import {
  toAcceptResult,
  toFailedResult,
} from "@/app/account/subscription/_lib/accept-discount-request";
import type { SubscriptionDto } from "@/client/shared/api/types";

const apiError = (status: number) => new ORPCError("ERROR", { status });

describe("the answer to taking the discount", () => {
  it.each([
    ["accepted", { kind: "accepted", isNew: true, discount: null }],
    ["already_accepted", { kind: "accepted", isNew: false, discount: null }],
    ["not_eligible", { kind: "refused", subscription: null }],
    ["declined", { kind: "refused", subscription: null }],
    ["unknown", { kind: "no_answer" }],
    ["something_newer", { kind: "no_answer" }],
  ])("reads %s", (outcome, expected) => {
    expect(toAcceptResult({ outcome, subscription: null })).toEqual(expected);
  });

  it("keeps the subscription of a refusal, such as a cancelled one", () => {
    const subscription = {
      nextPayment: null,
      discount: null,
    } as SubscriptionDto;

    expect(toAcceptResult({ outcome: "not_eligible", subscription })).toEqual({
      kind: "refused",
      subscription,
    });
  });

  it("is no answer for a refusal while the discount is pending", () => {
    const subscription = {
      discount: { status: "pending" },
    } as SubscriptionDto;

    expect(toAcceptResult({ outcome: "declined", subscription })).toEqual({
      kind: "no_answer",
    });
  });

  it.each([
    ["a network failure", new TypeError("offline"), false, "no_answer"],
    ["a server error", apiError(500), false, "no_answer"],
    ["a refused request", apiError(401), false, "refused"],
    ["a refused repeat", apiError(429), true, "no_answer"],
  ])("reads %s", (_case, error, wasUnanswered, kind) => {
    expect(toFailedResult(error, wasUnanswered).kind).toBe(kind);
  });
});
