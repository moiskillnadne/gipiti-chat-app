import type { PaymentStatus } from "@/lib/types";

/** The `code` of a plan from `GET /plans`; the catalogue is data, not a closed set. */
export type PlanType = string;

/**
 * What a screen shows. `unconfirmed` is not a failure: the money may have been
 * taken, so no screen offers to pay again.
 */
export type PaymentPhase =
  | "idle"
  | "creating"
  | "create_failed"
  | "waiting"
  | "declined"
  | "unconfirmed"
  | "succeeded";

/** A server's status, or the client's own "no confirmation". */
export type PaymentViewStatus = PaymentStatus | "unconfirmed";

export type PaymentState = {
  phase: PaymentPhase;
  isLoading: boolean;
  status: PaymentViewStatus | null;
  error: string | null;
  /** The widget reported a payment, so the wait may be stopped. */
  isPaidInWidget: boolean;
  /** «Проверить оплату» is asking the server. */
  isChecking: boolean;
  /** It asked at least once and the payment is still unconfirmed. */
  hasRechecked: boolean;
};

export type PaymentAction =
  | { type: "START_PAYMENT" }
  | { type: "WIDGET_OPENED" }
  | { type: "WIDGET_SUCCEEDED" }
  | { type: "FOLLOW_STARTED" }
  | { type: "SET_STATUS"; status: PaymentStatus }
  | { type: "CREATE_FAILED"; error: string }
  | { type: "PAYMENT_FAILED"; error: string }
  | { type: "PAYMENT_SUCCEEDED" }
  | { type: "PAYMENT_UNCONFIRMED" }
  | { type: "CHECK_STARTED" }
  | { type: "CHECK_FINISHED" }
  | { type: "WIDGET_CLOSED" }
  | { type: "RESET" };

export const initialPaymentState: PaymentState = {
  phase: "idle",
  isLoading: false,
  status: null,
  error: null,
  isPaidInWidget: false,
  isChecking: false,
  hasRechecked: false,
};

/** A payment under way: the wait is on screen. */
const waitingState: PaymentState = {
  ...initialPaymentState,
  phase: "waiting",
  isLoading: true,
  status: "processing",
};

const failedState = (
  phase: "create_failed" | "declined",
  error: string
): PaymentState => ({
  ...initialPaymentState,
  phase,
  status: "failed",
  error,
});

export function paymentReducer(
  state: PaymentState,
  action: PaymentAction
): PaymentState {
  switch (action.type) {
    case "START_PAYMENT": {
      return { ...waitingState, phase: "creating" };
    }

    case "WIDGET_OPENED": {
      // The widget may have reported an outcome already.
      return state.phase === "creating"
        ? { ...state, phase: "waiting" }
        : state;
    }

    case "WIDGET_SUCCEEDED": {
      return { ...waitingState, isPaidInWidget: true };
    }

    case "FOLLOW_STARTED": {
      return { ...waitingState, isPaidInWidget: state.isPaidInWidget };
    }

    case "SET_STATUS": {
      return { ...state, phase: "waiting", status: action.status };
    }

    case "CREATE_FAILED": {
      return failedState("create_failed", action.error);
    }

    case "PAYMENT_FAILED": {
      return failedState("declined", action.error);
    }

    case "PAYMENT_SUCCEEDED": {
      return { ...state, phase: "succeeded", status: "succeeded" };
    }

    case "PAYMENT_UNCONFIRMED": {
      return {
        ...initialPaymentState,
        phase: "unconfirmed",
        status: "unconfirmed",
      };
    }

    case "CHECK_STARTED": {
      return { ...state, isChecking: true };
    }

    case "CHECK_FINISHED": {
      return { ...state, isChecking: false, hasRechecked: true };
    }

    case "WIDGET_CLOSED": {
      // A declined payment keeps its text after the widget is closed, and
      // closing it takes nothing back from an outcome already shown.
      return state.phase === "declined" ||
        state.phase === "unconfirmed" ||
        state.phase === "succeeded"
        ? state
        : initialPaymentState;
    }

    case "RESET": {
      return initialPaymentState;
    }

    default: {
      return state;
    }
  }
}
