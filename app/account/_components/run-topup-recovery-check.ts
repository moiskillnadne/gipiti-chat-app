import type { PollResult } from "./top-up-poll-outcome";
import {
  claimStoredTopup,
  clearStoredTopup,
  decideTopupRecovery,
  getStoredTopup,
  isTopupToRemind,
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
  /** No stored payment is left to remind about: a reminder shown is stale. */
  onNothingToRemind?: () => void;
};

/**
 * Looks for a top-up the dialog no longer follows and reports it once it is
 * credited. An entry past its grace is discarded. A payment that is not
 * credited keeps its entry and is reported to `onUnconfirmed` after the last
 * attempt, if the server answered any of them and the entry is still that
 * payment, not muted. `onNothingToRemind` is told when there is no entry, or it
 * was discarded, muted or replaced. A server that was never reached reports
 * neither. While the dialog is open it follows its own payment: nothing is
 * checked, and an answer that arrives after it opened is dropped with the entry
 * kept (the next check, when the dialog closes, picks it up). A success is
 * reported only while the entry is still that payment, and clears it in the same
 * synchronous step, so a payment is recovered at most once.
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
  onNothingToRemind,
}: TopupRecoveryCheckDeps): Promise<void> => {
  if (isDialogOpen()) {
    return;
  }
  const decision = decideTopupRecovery({
    stored: getStoredTopup(),
    now: now(),
  });
  if (decision.action !== "follow") {
    if (decision.action === "discard") {
      clearStoredTopup();
    }
    onNothingToRemind?.();
    return;
  }
  const { entry } = decision;
  // A muted payment is still followed until it is credited.
  if (!isTopupToRemind(entry.intentId, now())) {
    onNothingToRemind?.();
  }
  let hasReachedServer = false;

  for (let attempt = 0; attempt < attempts; attempt++) {
    if (signal.aborted || isDialogOpen()) {
      return;
    }
    const result = await checkStatus(entry.intentId, signal);
    if (signal.aborted || isDialogOpen()) {
      return;
    }
    if (result.kind === "succeeded") {
      // Shown or replaced elsewhere meanwhile: nothing to report.
      if (!claimStoredTopup(entry.intentId)) {
        onNothingToRemind?.();
        return;
      }
      onRecovered({
        amountMajor: entry.amountMajor,
        balanceTotalMinor: result.balanceTotalMinor,
      });
      return;
    }
    hasReachedServer ||=
      result.kind === "unconfirmed" && result.cause === "timeout";
    if (attempt < attempts - 1) {
      await wait(signal);
    }
  }

  if (signal.aborted || isDialogOpen()) {
    return;
  }
  // Read again: muted, replaced or expired meanwhile.
  if (!isTopupToRemind(entry.intentId, now())) {
    onNothingToRemind?.();
    return;
  }
  if (hasReachedServer) {
    onUnconfirmed?.({
      intentId: entry.intentId,
      amountMajor: entry.amountMajor,
    });
  }
};
