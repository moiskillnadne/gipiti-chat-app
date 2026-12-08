/**
 * "Send when the dictation is done": the state of the ↑ button's promise.
 *
 * - `none`: nothing is promised.
 * - `armed`: ↑ was pressed, the final text has not arrived yet.
 * - `waiting`: the final text was merged into the draft as `value`; the
 *   message goes out when the composer's `input` shows exactly that value.
 *
 * Every transition is pure. The caller keeps the state in a ref and must
 * clear it (`clearSendIntent`) on cancel, abandon, error and a new start, so a
 * later manual edit can never trigger a send.
 */
export type VoiceSendIntent =
  | { status: "none" }
  | { status: "armed" }
  | { status: "waiting"; value: string };

export const NO_SEND_INTENT: VoiceSendIntent = { status: "none" };

export const armSendIntent = (): VoiceSendIntent => ({ status: "armed" });

export const clearSendIntent = (): VoiceSendIntent => NO_SEND_INTENT;

/** The final text was merged: an armed intent now waits for that value. */
export const recordSendIntentResult = (
  intent: VoiceSendIntent,
  mergedValue: string
): VoiceSendIntent =>
  intent.status === "armed" && mergedValue.trim().length > 0
    ? { status: "waiting", value: mergedValue }
    : NO_SEND_INTENT;

/** The dictation ended without a result: an armed intent is void. */
export const settleSendIntentWithoutResult = (
  intent: VoiceSendIntent
): VoiceSendIntent => (intent.status === "armed" ? NO_SEND_INTENT : intent);

/**
 * Whether the message should go out now. The intent is spent in the same step
 * (`next` is always `none` when `shouldSend`), so it fires exactly once.
 */
export const resolveSendIntent = (
  intent: VoiceSendIntent,
  input: string
): { next: VoiceSendIntent; shouldSend: boolean } =>
  intent.status === "waiting" && intent.value === input
    ? { next: NO_SEND_INTENT, shouldSend: true }
    : { next: intent, shouldSend: false };

type VoiceSendControllerOptions = {
  /** The message may go out: called once, with the merged text in the input. */
  onSend: () => void;
  /** The final text was cut short, so ↑ inserted it but did not send it. */
  onIncompleteResult: () => void;
};

/** The intent above, held in a closure, with the callbacks it triggers. */
export type VoiceSendController = {
  arm: () => void;
  clear: () => void;
  /** The final text was merged into the draft. */
  recordResult: (mergedValue: string, isComplete: boolean) => void;
  /** The dictation went back to idle: with no result, the promise is void. */
  settleWithoutResult: () => void;
  /** The composer's `input` now shows `input`; sends if it is the awaited value. */
  inputSettled: (input: string) => void;
};

export const createVoiceSendController = ({
  onSend,
  onIncompleteResult,
}: VoiceSendControllerOptions): VoiceSendController => {
  let intent: VoiceSendIntent = NO_SEND_INTENT;

  return {
    arm: () => {
      intent = armSendIntent();
    },
    clear: () => {
      intent = clearSendIntent();
    },
    recordResult: (mergedValue, isComplete) => {
      const wasArmed = intent.status === "armed";
      // Text that may be cut off is never sent (and billed) unseen.
      intent = isComplete
        ? recordSendIntentResult(intent, mergedValue)
        : clearSendIntent();
      if (wasArmed && !isComplete) {
        onIncompleteResult();
      }
    },
    settleWithoutResult: () => {
      intent = settleSendIntentWithoutResult(intent);
    },
    inputSettled: (input) => {
      // Spent before the callback runs, so a re-render cannot send twice.
      const decision = resolveSendIntent(intent, input);
      // A waiting intent is for one value only: a match spends it, any other
      // input voids it, so a later edit can never send.
      if (intent.status === "waiting") {
        intent = NO_SEND_INTENT;
      }
      if (decision.shouldSend) {
        onSend();
      }
    },
  };
};
