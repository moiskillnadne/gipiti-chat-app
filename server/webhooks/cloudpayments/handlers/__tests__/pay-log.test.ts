import { afterEach, describe, expect, it, vi } from "vitest";

import type { CloudPaymentsPayWebhook } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { handlePayWebhook } from "@/server/webhooks/cloudpayments/handlers/pay";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));

const TOKEN = "tk_0123456789abcdef";

describe("the pay webhook's log line", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows the method and what arrived, never the token or digits", async () => {
    const logged = vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);

    // Without an AccountId the handler stops right after the log line.
    await handlePayWebhook({
      PaymentMethod: "Sbp",
      Token: TOKEN,
    } as unknown as CloudPaymentsPayWebhook);

    const line = String(logged.mock.calls[0]?.[1]);
    expect(JSON.parse(line)).toMatchObject({
      PaymentMethod: "Sbp",
      hasToken: true,
      hasCardLastFour: false,
    });
    expect(line).not.toContain(TOKEN);
  });
});
