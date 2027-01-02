import { describe, expect, it } from "vitest";
import {
  initialPaymentState,
  type PaymentAction,
  type PaymentState,
  paymentReducer,
} from "../payment-reducer";

const run = (...actions: PaymentAction[]): PaymentState =>
  actions.reduce(paymentReducer, initialPaymentState);

const START: PaymentAction = { type: "START_PAYMENT" };
const UNCONFIRMED: PaymentAction = { type: "PAYMENT_UNCONFIRMED" };

describe("paymentReducer phases", () => {
  it("goes from making the intent to waiting", () => {
    expect(run(START).phase).toBe("creating");
    expect(run(START, { type: "WIDGET_OPENED" }).phase).toBe("waiting");
  });

  it("tells a failed create from a declined payment", () => {
    const createFailed = run(START, { type: "CREATE_FAILED", error: "a" });
    const declined = run(START, { type: "PAYMENT_FAILED", error: "b" });

    expect(createFailed).toMatchObject({ phase: "create_failed", error: "a" });
    expect(declined).toMatchObject({ phase: "declined", error: "b" });
  });

  it("keeps a declined payment and its text when the widget closes", () => {
    const state = run(
      START,
      { type: "PAYMENT_FAILED", error: "declined" },
      { type: "WIDGET_CLOSED" }
    );

    expect(state).toMatchObject({ phase: "declined", error: "declined" });
  });

  it("goes back to idle when the widget closes with no outcome", () => {
    const state = run(
      START,
      { type: "WIDGET_OPENED" },
      { type: "WIDGET_CLOSED" }
    );

    expect(state).toEqual(initialPaymentState);
  });

  it("shows unconfirmed without a loader and survives a widget close", () => {
    const state = run(START, UNCONFIRMED, { type: "WIDGET_CLOSED" });

    expect(state).toMatchObject({
      phase: "unconfirmed",
      status: "unconfirmed",
      isLoading: false,
    });
  });

  it("marks a recheck and remembers that it was made", () => {
    const checking = run(START, UNCONFIRMED, { type: "CHECK_STARTED" });
    const checked = paymentReducer(checking, { type: "CHECK_FINISHED" });

    expect(checking.isChecking).toBe(true);
    expect(checked).toMatchObject({
      phase: "unconfirmed",
      isChecking: false,
      hasRechecked: true,
    });
  });
});
