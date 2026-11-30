import { describe, expect, it } from "vitest";

import { toFailureCode } from "@/server/modules/payments/failure-code";

describe("toFailureCode", () => {
  it.each([
    ["Insufficient funds (code: 5051)", "failed", "declined"],
    [
      "Amount mismatch: charged 10000, expected 50000",
      "pending",
      "amount_mismatch",
    ],
    [
      "Amount mismatch: charged 10000, expected 50000",
      "failed",
      "amount_mismatch",
    ],
    ["something nobody wrote", "failed", "unknown"],
    [null, "failed", "unknown"],
    ["something nobody wrote", "pending", "unknown"],
  ] as const)(
    "maps %j on a %s intent to %s",
    (failureReason, status, expected) => {
      // Act
      const code = toFailureCode({ status, failureReason });

      // Assert
      expect(code).toBe(expected);
    }
  );

  it.each([
    ["pending with no reason", "pending", null],
    [
      "succeeded after a late payment",
      "succeeded",
      "Do not honor (code: 5005)",
    ],
    ["expired", "expired", "Do not honor (code: 5005)"],
  ] as const)(
    "gives no code to an intent that is %s",
    (_name, status, failureReason) => {
      // Act
      const code = toFailureCode({ status, failureReason });

      // Assert
      expect(code).toBeNull();
    }
  );
});
