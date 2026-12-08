import type { PaymentStatus } from "@/lib/types";

/** The `code` of a plan from `GET /plans`; the catalogue is data, not a closed set. */
export type PlanType = string;

export type PaymentState = {
  isLoading: boolean;
  status: PaymentStatus | null;
  error: string | null;
};

export type PaymentAction =
  | { type: "START_PAYMENT" }
  | { type: "SET_STATUS"; status: PaymentStatus }
  | { type: "PAYMENT_FAILED"; error: string | null }
  | { type: "PAYMENT_SUCCEEDED" }
  | { type: "WIDGET_CLOSED" }
  | { type: "RESET" };

export const initialPaymentState: PaymentState = {
  isLoading: false,
  status: null,
  error: null,
};

export function paymentReducer(
  state: PaymentState,
  action: PaymentAction
): PaymentState {
  switch (action.type) {
    case "START_PAYMENT": {
      return {
        ...state,
        isLoading: true,
        status: "processing",
        error: null,
      };
    }

    case "SET_STATUS": {
      return {
        ...state,
        status: action.status,
      };
    }

    case "PAYMENT_FAILED": {
      return {
        ...state,
        isLoading: false,
        status: "failed",
        error: action.error,
      };
    }

    case "PAYMENT_SUCCEEDED": {
      return {
        ...state,
        status: "succeeded",
      };
    }

    case "WIDGET_CLOSED": {
      return {
        ...state,
        isLoading: false,
        status: null,
      };
    }

    case "RESET": {
      return initialPaymentState;
    }

    default: {
      return state;
    }
  }
}
