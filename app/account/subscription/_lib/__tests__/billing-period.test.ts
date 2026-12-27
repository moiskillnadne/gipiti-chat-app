import { describe, expect, it } from "vitest";

import { toBillingPeriodKey } from "@/app/account/subscription/_lib/billing-period";

describe("toBillingPeriodKey", () => {
  it("keeps a known period and reads an unknown one as monthly", () => {
    // Arrange / Act / Assert
    expect(toBillingPeriodKey("annual")).toBe("annual");
    expect(toBillingPeriodKey("quarterly")).toBe("monthly");
  });
});
