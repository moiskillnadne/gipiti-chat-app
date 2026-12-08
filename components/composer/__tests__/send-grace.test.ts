import { describe, expect, it } from "vitest";

import {
  createSendGraceState,
  isInSendGrace,
  SEND_GRACE_AFTER_STOP_MS,
  type SendGraceState,
  withStopRequested,
  withStreamingChange,
} from "../send-grace";

const ENDED_AT_MS = 1000;

/** An answer that streams and then ends at `ENDED_AT_MS`, with or without a press of stop. */
const endAnswer = ({
  hasStopPress,
}: {
  hasStopPress: boolean;
}): SendGraceState => {
  const streaming = withStreamingChange(createSendGraceState(false), true, 100);
  const beforeEnd = hasStopPress ? withStopRequested(streaming) : streaming;

  return withStreamingChange(beforeEnd, false, ENDED_AT_MS);
};

describe("isInSendGrace", () => {
  it("ignores a click right after the slot switched", () => {
    const readyAtMs = 1000 + SEND_GRACE_AFTER_STOP_MS;

    expect(isInSendGrace(1150, readyAtMs)).toBe(true);
  });

  it("allows a click once the grace period has passed", () => {
    const readyAtMs = 1000 + SEND_GRACE_AFTER_STOP_MS;

    expect(isInSendGrace(readyAtMs, readyAtMs)).toBe(false);
    expect(isInSendGrace(readyAtMs + 1, readyAtMs)).toBe(false);
  });

  it("is open when no stop ever happened", () => {
    expect(isInSendGrace(5, 0)).toBe(false);
  });
});

describe("send grace state", () => {
  it("starts the grace when the answer ends after the user pressed stop", () => {
    const state = endAnswer({ hasStopPress: true });

    expect(state.readyAtMs).toBe(ENDED_AT_MS + SEND_GRACE_AFTER_STOP_MS);
    expect(isInSendGrace(ENDED_AT_MS + 1, state.readyAtMs)).toBe(true);
  });

  it("starts no grace when the answer ends by itself or with an error", () => {
    const state = endAnswer({ hasStopPress: false });

    expect(state.readyAtMs).toBe(0);
    expect(isInSendGrace(ENDED_AT_MS + 1, state.readyAtMs)).toBe(false);
  });

  it("counts the grace from the end of the answer, not from the press", () => {
    const streaming = withStreamingChange(
      createSendGraceState(false),
      true,
      100
    );
    const pressed = withStopRequested(streaming);

    // The press alone changes nothing: stop is still in the slot.
    expect(pressed.readyAtMs).toBe(0);

    const ended = withStreamingChange(pressed, false, 4000);

    expect(ended.readyAtMs).toBe(4000 + SEND_GRACE_AFTER_STOP_MS);
  });

  it("spends the press: the next answer that ends by itself starts no new grace", () => {
    const stopped = endAnswer({ hasStopPress: true });
    const nextStreaming = withStreamingChange(stopped, true, 5000);

    const nextEnded = withStreamingChange(nextStreaming, false, 9000);

    expect(nextEnded.readyAtMs).toBe(stopped.readyAtMs);
    expect(isInSendGrace(9001, nextEnded.readyAtMs)).toBe(false);
  });

  it("forgets a press that arrived while nothing was streaming", () => {
    const idleWithPress = withStopRequested(createSendGraceState(false));
    const streaming = withStreamingChange(idleWithPress, true, 100);

    const ended = withStreamingChange(streaming, false, ENDED_AT_MS);

    expect(ended.readyAtMs).toBe(0);
  });

  it("covers a stop pressed in a composer that mounted mid-answer", () => {
    const mountedStreaming = createSendGraceState(true);

    const ended = withStreamingChange(
      withStopRequested(mountedStreaming),
      false,
      ENDED_AT_MS
    );

    expect(ended.readyAtMs).toBe(ENDED_AT_MS + SEND_GRACE_AFTER_STOP_MS);
  });

  it("returns the same state when streaming did not change", () => {
    const state = createSendGraceState(false);

    expect(withStreamingChange(state, false, 50)).toBe(state);
  });
});
