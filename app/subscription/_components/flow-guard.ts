/**
 * Tells a payment flow that is still wanted from one the user abandoned
 * (the dialog was closed or reset) while a request was in flight.
 *
 * `begin()` starts a flow and returns its token; `cancel()` abandons whatever
 * flow is current; `isCurrent(token)` is false once the flow was cancelled or
 * a newer one began.
 */
export type FlowGuard = {
  begin: () => number;
  cancel: () => void;
  isCurrent: (token: number) => boolean;
};

export const createFlowGuard = (): FlowGuard => {
  let currentToken = 0;

  return {
    begin: () => {
      currentToken += 1;
      return currentToken;
    },
    cancel: () => {
      currentToken += 1;
    },
    isCurrent: (token) => token === currentToken,
  };
};
