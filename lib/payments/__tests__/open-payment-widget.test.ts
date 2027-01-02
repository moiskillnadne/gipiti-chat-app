import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CloudPaymentsWidgetDto } from "@/client/shared/api/types";
import {
  openPaymentWidget,
  selectAlternativeMethods,
} from "@/lib/payments/open-payment-widget";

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

const TOPUP: CloudPaymentsWidgetDto = {
  ...CLOUDPAYMENTS,
  data: {
    kind: "topup",
    sessionId: "ps_top",
    CloudPayments: { CustomerReceipt: { Items: [] } },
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

  it("builds the widget with exactly these options when the flag is off", () => {
    // Act
    openPaymentWidget({ cloudpayments: TOPUP, callbacks });

    // Assert
    expect(constructorSpy).toHaveBeenCalledWith({
      language: "ru",
      email: "user@example.com",
      applePaySupport: false,
      googlePaySupport: false,
      yandexPaySupport: false,
      masterPassSupport: false,
      tinkoffInstallmentSupport: false,
      loanSupport: false,
      dolyameSupport: false,
      mirPaySupport: true,
      speiSupport: false,
      cashSupport: false,
      cardInstallmentSupport: false,
      foreignSupport: false,
      sbpSupport: false,
      sberPaySupport: false,
      tinkoffPaySupport: false,
    });
  });

  it("keeps SBP, T-Pay and SberPay off by default", () => {
    // Act
    openPaymentWidget({ cloudpayments: TOPUP, callbacks });

    // Assert
    expect(constructorSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        sbpSupport: false,
        sberPaySupport: false,
        tinkoffPaySupport: false,
      })
    );
  });

  it("turns the alternative methods on for a top-up when asked", () => {
    // Act
    openPaymentWidget({
      cloudpayments: TOPUP,
      callbacks,
      hasAlternativeMethods: true,
    });

    // Assert
    expect(constructorSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        sbpSupport: true,
        sberPaySupport: true,
        tinkoffPaySupport: true,
        mirPaySupport: true,
      })
    );
  });

  it("keeps a subscription on cards when only the top-up flag is on", () => {
    // Act
    openPaymentWidget({
      cloudpayments: CLOUDPAYMENTS,
      callbacks,
      hasAlternativeMethods: true,
    });

    // Assert
    expect(constructorSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        sbpSupport: false,
        sberPaySupport: false,
        tinkoffPaySupport: false,
      })
    );
  });

  it("offers a subscription SBP and T-Pay, never SberPay, with its flag", () => {
    // Act
    openPaymentWidget({
      cloudpayments: CLOUDPAYMENTS,
      callbacks,
      hasSubscriptionAlternativeMethods: true,
    });

    // Assert
    expect(constructorSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        sbpSupport: true,
        sberPaySupport: false,
        tinkoffPaySupport: true,
      })
    );
  });

  it("keeps a top-up on cards when only the subscription flag is on", () => {
    // Act
    openPaymentWidget({
      cloudpayments: TOPUP,
      callbacks,
      hasSubscriptionAlternativeMethods: true,
    });

    // Assert
    expect(constructorSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        sbpSupport: false,
        sberPaySupport: false,
        tinkoffPaySupport: false,
      })
    );
  });
});

describe("selectAlternativeMethods", () => {
  const ALL_ON = { isTopupEnabled: true, isSubscriptionEnabled: true };
  const ALL_OFF = { isTopupEnabled: false, isSubscriptionEnabled: false };

  it.each([
    ["a top-up", TOPUP],
    ["a subscription", CLOUDPAYMENTS],
  ])("offers nothing for %s with the flags off", (_name, cloudpayments) => {
    expect(selectAlternativeMethods(cloudpayments, ALL_OFF)).toEqual([]);
  });

  it("offers a top-up all three", () => {
    expect(selectAlternativeMethods(TOPUP, ALL_ON)).toEqual([
      "sbp",
      "tPay",
      "sberPay",
    ]);
  });

  it("offers a subscription SBP and T-Pay", () => {
    expect(selectAlternativeMethods(CLOUDPAYMENTS, ALL_ON)).toEqual([
      "sbp",
      "tPay",
    ]);
  });

  it.each([
    ["null data", null],
    ["string data", "text"],
    ["array data", []],
    ["data without kind or recurrent", { sessionId: "x", CloudPayments: {} }],
    ["a recurrent that is no object", { CloudPayments: { recurrent: "x" } }],
    [
      "an unknown kind",
      { kind: "subscription", CloudPayments: { recurrent: {} } },
    ],
    [
      "top-up kind with a recurrent block",
      { kind: "topup", CloudPayments: { recurrent: { interval: "Month" } } },
    ],
  ])("refuses %s", (_name, data) => {
    // The wire type says `data` is an object; a newer server may break that.
    const unexpected = { ...TOPUP, data } as unknown as CloudPaymentsWidgetDto;

    expect(selectAlternativeMethods(unexpected, ALL_ON)).toEqual([]);
  });

  it("accepts a top-up whose CloudPayments is not an object", () => {
    const topup = { ...TOPUP, data: { kind: "topup", CloudPayments: "x" } };

    expect(selectAlternativeMethods(topup, ALL_ON)).toHaveLength(3);
  });
});
