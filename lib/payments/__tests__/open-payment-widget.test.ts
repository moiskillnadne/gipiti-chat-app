import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CloudPaymentsWidgetDto } from "@/client/shared/api/types";
import { openPaymentWidget } from "@/lib/payments/open-payment-widget";

const CLOUDPAYMENTS: CloudPaymentsWidgetDto = {
  publicId: "pk_test",
  scheme: "charge",
  accountId: "user-1",
  email: "user@example.com",
  description: "Standard",
  amount: 999,
  currency: "RUB",
  skin: "classic",
  data: {
    sessionId: "ps_abc",
    CloudPayments: { recurrent: { interval: "Month", period: 1 } },
  },
};

const callbacks = { onSuccess: vi.fn() };

describe("openPaymentWidget", () => {
  const pay = vi.fn();
  const constructorSpy = vi.fn();

  beforeEach(() => {
    pay.mockReset();
    constructorSpy.mockReset();
    class FakeWidget {
      pay = pay;
      constructor(options: unknown) {
        constructorSpy(options);
      }
    }
    vi.stubGlobal("window", { cp: { CloudPayments: FakeWidget } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gives the widget the scheme and options the server built, untouched", () => {
    // Act
    openPaymentWidget({ cloudpayments: CLOUDPAYMENTS, callbacks });

    // Assert
    const { scheme, ...serverOptions } = CLOUDPAYMENTS;
    expect(pay).toHaveBeenCalledOnce();
    expect(pay).toHaveBeenCalledWith(scheme, serverOptions, callbacks);
  });

  it("adds only the return URL for redirect-based methods", () => {
    // Act
    openPaymentWidget({
      cloudpayments: CLOUDPAYMENTS,
      callbacks,
      returnUrl: "https://example.com/manage-subscription?intentId=x",
    });

    // Assert
    const { scheme, ...serverOptions } = CLOUDPAYMENTS;
    expect(pay).toHaveBeenCalledWith(
      scheme,
      {
        ...serverOptions,
        jsonData: {
          returnUrl: "https://example.com/manage-subscription?intentId=x",
        },
      },
      callbacks
    );
  });

  it("builds the widget with the intent's email and the client-side display options", () => {
    // Act
    openPaymentWidget({ cloudpayments: CLOUDPAYMENTS, callbacks });

    // Assert
    expect(constructorSpy).toHaveBeenCalledWith(
      expect.objectContaining({ email: "user@example.com", language: "ru" })
    );
  });

  it("refuses a scheme this client does not know, before opening anything", () => {
    // Arrange
    const unknownScheme = { ...CLOUDPAYMENTS, scheme: "future" };

    // Act and Assert
    expect(() =>
      openPaymentWidget({ cloudpayments: unknownScheme, callbacks })
    ).toThrow("Unsupported CloudPayments scheme");
    expect(pay).not.toHaveBeenCalled();
  });
});
