import { describe, expect, it, vi } from "vitest";

import { OutboundTimeoutError } from "@/server/http/fetch-with-deadline";
import {
  cancelSubscription,
  getSubscription,
} from "@/server/integrations/cloudpayments/cloudpayments";
import { stopProviderCharges } from "@/server/modules/subscription/stop-provider-charges";

vi.mock("@/server/integrations/cloudpayments/cloudpayments", () => ({
  cancelSubscription: vi.fn(),
  getSubscription: vi.fn(),
}));

const timeout = new OutboundTimeoutError("CloudPayments", 1);

describe("stopProviderCharges", () => {
  it.each([
    [
      "the cancel",
      () => vi.mocked(cancelSubscription).mockRejectedValue(timeout),
    ],
    [
      "the status read",
      () => {
        vi.mocked(cancelSubscription).mockResolvedValue({
          Success: true,
        } as never);
        vi.mocked(getSubscription).mockRejectedValue(timeout);
      },
    ],
  ])("never reads a timeout of %s as stopped", async (_call, arrange) => {
    // Arrange
    arrange();

    // Act
    const result = await stopProviderCharges("sc_1");

    // Assert
    expect(result).toEqual({ kind: "provider_error", error: timeout });
  });
});
