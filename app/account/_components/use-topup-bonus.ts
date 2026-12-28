"use client";

import { useReducer } from "react";

import {
  INITIAL_TOPUP_BONUS,
  quoteTopupBonus,
  reduceTopupBonus,
} from "./top-up-bonus";

export type TopupBonus = {
  /** What a top-up of this many rubles would earn now; 0 for none. */
  quoteMinor: (amountMajor: number) => number;
  /** What was promised for the payment the dialog is following. */
  promisedMinor: number;
  promise: (amountMajor: number) => void;
  forget: () => void;
};

/**
 * The invited friend's bonus in the top-up dialog. The promise is taken at
 * submit, because the page re-reads the account as soon as the payment lands.
 * After a success the dialog promises nothing again, whatever the page has
 * read so far.
 */
export const useTopupBonus = ({
  isOffered,
  isPaid,
}: {
  isOffered: boolean;
  isPaid: boolean;
}): TopupBonus => {
  const [state, dispatch] = useReducer(reduceTopupBonus, INITIAL_TOPUP_BONUS);
  if (isPaid && !state.hasPaid) {
    dispatch({ type: "paid" });
  }

  return {
    quoteMinor: (amountMajor) =>
      quoteTopupBonus(state, { isOffered, amountMajor }),
    promisedMinor: state.promisedMinor,
    promise: (amountMajor) =>
      dispatch({ type: "promise", isOffered, amountMajor }),
    forget: () => dispatch({ type: "forget" }),
  };
};
