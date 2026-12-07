import { describe, expect, it, vi } from "vitest";

import {
  armSendIntent,
  clearSendIntent,
  createVoiceSendController,
  NO_SEND_INTENT,
  recordSendIntentResult,
  resolveSendIntent,
  settleSendIntentWithoutResult,
} from "../voice-send-intent";

describe("voice send intent", () => {
  it("sends exactly once after the final text lands", () => {
    const armed = armSendIntent();
    const waiting = recordSendIntentResult(armed, "hello world");

    const first = resolveSendIntent(waiting, "hello world");
    const second = resolveSendIntent(first.next, "hello world");

    expect(first.shouldSend).toBe(true);
    expect(second.shouldSend).toBe(false);
  });

  it("does not send before the merged value is in the input", () => {
    const waiting = recordSendIntentResult(armSendIntent(), "hello world");

    const result = resolveSendIntent(waiting, "hello");

    expect(result.shouldSend).toBe(false);
    expect(result.next).toEqual(waiting);
  });

  it("does not send when cancel cleared the intent during finalizing", () => {
    const cleared = clearSendIntent();
    const recorded = recordSendIntentResult(cleared, "hello");

    expect(resolveSendIntent(recorded, "hello").shouldSend).toBe(false);
  });

  it("does not send an abandoned run", () => {
    const cleared = clearSendIntent();

    expect(resolveSendIntent(cleared, "draft").shouldSend).toBe(false);
  });

  it("does not send when the result is empty", () => {
    const armed = armSendIntent();

    expect(recordSendIntentResult(armed, "  ")).toEqual(NO_SEND_INTENT);
    expect(settleSendIntentWithoutResult(armed)).toEqual(NO_SEND_INTENT);
  });

  it("does not send a plain finish that was never armed", () => {
    const recorded = recordSendIntentResult(NO_SEND_INTENT, "hello");

    expect(resolveSendIntent(recorded, "hello").shouldSend).toBe(false);
  });

  it("never sends on a later manual edit", () => {
    const waiting = recordSendIntentResult(armSendIntent(), "hello");
    const sent = resolveSendIntent(waiting, "hello");

    expect(resolveSendIntent(sent.next, "hello there").shouldSend).toBe(false);
    expect(resolveSendIntent(sent.next, "hello").shouldSend).toBe(false);
  });

  it("keeps a waiting intent when settling without a result", () => {
    const waiting = recordSendIntentResult(armSendIntent(), "hello");

    expect(settleSendIntentWithoutResult(waiting)).toEqual(waiting);
  });
});

describe("voice send controller", () => {
  const setup = () => {
    const onSend = vi.fn();
    const onIncompleteResult = vi.fn();
    const controller = createVoiceSendController({
      onSend,
      onIncompleteResult,
    });

    return { controller, onSend, onIncompleteResult };
  };

  it("sends exactly once after arming and a complete result", () => {
    const { controller, onSend } = setup();

    controller.arm();
    controller.recordResult("hello", true);
    controller.inputSettled("hello");
    controller.inputSettled("hello");

    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("does not send when the phase goes idle without a result", () => {
    const { controller, onSend } = setup();

    controller.arm();
    controller.settleWithoutResult();
    controller.recordResult("late", true);
    controller.inputSettled("late");

    expect(onSend).not.toHaveBeenCalled();
  });

  it("does not send an incomplete result and reports it", () => {
    const { controller, onSend, onIncompleteResult } = setup();

    controller.arm();
    controller.recordResult("cut off", false);
    controller.inputSettled("cut off");

    expect(onSend).not.toHaveBeenCalled();
    expect(onIncompleteResult).toHaveBeenCalledTimes(1);
  });

  it("stays silent about an incomplete result of a plain finish", () => {
    const { controller, onIncompleteResult } = setup();

    controller.recordResult("cut off", false);

    expect(onIncompleteResult).not.toHaveBeenCalled();
  });

  it("never sends on a later edit, even one that matches again", () => {
    const { controller, onSend } = setup();

    controller.arm();
    controller.recordResult("hello", true);
    controller.inputSettled("hello!");
    controller.inputSettled("hello");

    expect(onSend).not.toHaveBeenCalled();
  });

  it("does not send after clear", () => {
    const { controller, onSend } = setup();

    controller.arm();
    controller.clear();
    controller.recordResult("hello", true);
    controller.inputSettled("hello");

    expect(onSend).not.toHaveBeenCalled();
  });
});
