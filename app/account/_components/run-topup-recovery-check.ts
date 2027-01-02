import type { PollResult } from "./top-up-poll-outcome";
import {
  clearStoredTopup,
  clearStoredTopupOf,
  decideTopupRecovery,
  getStoredTopup,
  isTopupMuted,
} from "./top-up-recovery";

export type RecoveredTopup = {
  amountMajor: number;
  balanceTotalMinor: number;
};

/** A payment the server knows about and has not credited. */
export type UnconfirmedTopup = {
  intentId: string;
  amountMajor: number;
};

export type TopupRecoveryCheckDeps = {
  /** How many times the payment is asked about. */
  attempts: number;
  signal: AbortSignal;
  /** Read fresh each time: the dialog may open while a check is awaited. */
  isDialogOpen: () => boolean;
  checkStatus: (intentId: string, signal: AbortSignal) => Promise<PollResult>;
  /** Pause between two checks; resolves early when the signal aborts. */
  wait: (signal: AbortSignal) => Promise<void>;
  now: () => Date;
  onRecovered: (recovered: RecoveredTopup) => void;
  onUnconfirmed?: (unconfirmed: UnconfirmedTopup) => void;
};

/**
 * Looks for a top-up the dialog no longer follows and reports it once it is
 * credited. An entry past its grace is discarded. A payment that is not
 * credited keeps its entry and is reported to `onUnconfirmed`, if given, after
 * the last attempt: only when the server gave that last answer and the stored
 * entry is still that payment, not muted. While the dialog is open it
 * follows its own payment: nothing is checked, and an answer that arrives
 * after it opened is dropped with the entry kept (the next check, when the
 * dialog closes, picks it up). The entry is cleared in the same synchronous
 * step that reports the success, so a payment is recovered at most once.
 */
export const runTopupRecoveryCheck = async ({
  attempts,
  signal,
  isDialogOpen,
  checkStatus,
  wait,
  now,
  onRecovered,
  onUnconfirmed,
}: TopupRecoveryCheckDeps): Promise<void> => {
  if (isDialogOpen()) {
    return;
  }
  const decision = decideTopupRecovery({
    stored: getStoredTopup(),
    now: now(),
  });
  if (decision.action === "discard") {
    clearStoredTopup();
    return;
  }
  if (decision.action === "ignore") {
    return;
  }
  const { entry } = decision;
  let lastResult: PollResult | null = null;

  for (let attempt = 0; attempt < attempts; attempt++) {
    if (signal.aborted || isDialogOpen()) {
      return;
    }
    const result = await checkStatus(entry.intentId, signal);
    lastResult = result;
    if (signal.aborted || isDialogOpen()) {
      return;
    }
    if (result.kind === "succeeded") {
      clearStoredTopupOf(entry.intentId);
      onRecovered({
        amountMajor: entry.amountMajor,
        balanceTotalMinor: result.balanceTotalMinor,
      });
      return;
    }
    if (attempt < attempts - 1) {
      await wait(signal);
    }
  }

  const isStillUnpaid =
    lastResult?.kind === "unconfirmed" &&
    lastResult.cause === "timeout" &&
    !signal.aborted &&
    !isDialogOpen() &&
    // Read again: a newer payment may have replaced it meanwhile.
    getStoredTopup()?.intentId === entry.intentId &&
    !isTopupMuted(entry.intentId);
  if (isStillUnpaid) {
    onUnconfirmed?.({
      intentId: entry.intentId,
      amountMajor: entry.amountMajor,
    });
  }
};
