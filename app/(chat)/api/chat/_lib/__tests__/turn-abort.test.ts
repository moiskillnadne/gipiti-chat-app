import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTurnAbort,
  DEADLINE_MARGIN_MS,
  DEADLINE_STOP_LEAD_MS,
  DEFERRAL_CAP_MS,
} from "../turn-abort";

const MAX_DURATION_MS = 800_000;
const DEADLINE_STOP_AT_MS =
  MAX_DURATION_MS - DEADLINE_MARGIN_MS - DEADLINE_STOP_LEAD_MS;

describe("turn abort deadline", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const createArmed = () => {
    const turnAbort = createTurnAbort({
      startedAt: Date.now(),
      maxDurationMs: MAX_DURATION_MS,
    });
    turnAbort.armDeadline();
    return turnAbort;
  };

  it("stops with the time limit reason at 755 s of an 800 s route", () => {
    const turnAbort = createArmed();

    vi.advanceTimersByTime(DEADLINE_STOP_AT_MS - 1);
    expect(turnAbort.signal.aborted).toBe(false);

    vi.advanceTimersByTime(1);
    expect(DEADLINE_STOP_AT_MS).toBe(755_000);
    expect(turnAbort.signal.aborted).toBe(true);
    expect(turnAbort.stopReason).toBe("time_limit");
    expect(turnAbort.requestedAt).toBeDefined();
  });

  it("keeps the user reason when the user stopped first", () => {
    const turnAbort = createArmed();

    vi.advanceTimersByTime(10_000);
    turnAbort.requestAbort();
    expect(turnAbort.stopReason).toBe("user");

    vi.advanceTimersByTime(MAX_DURATION_MS);
    expect(turnAbort.stopReason).toBe("user");
  });

  it("counts requestAbort passed by reference as a user stop", () => {
    const turnAbort = createTurnAbort();
    const listener = turnAbort.requestAbort;

    listener();

    expect(turnAbort.stopReason).toBe("user");
    expect(turnAbort.signal.aborted).toBe(true);
  });

  it("records the first reason of requestStop", () => {
    const turnAbort = createTurnAbort();

    turnAbort.requestStop("stalled");
    turnAbort.requestStop("time_limit");

    expect(turnAbort.stopReason).toBe("stalled");
  });

  it("aborts at the 770 s force cap while a tool keeps the gate closed", () => {
    const turnAbort = createArmed();
    turnAbort.setAbortGate(() => false);
    turnAbort.setLongToolCheck(() => true);
    const onForced = vi.fn();
    turnAbort.onForcedAbort(onForced);

    vi.advanceTimersByTime(DEADLINE_STOP_AT_MS);
    expect(turnAbort.stopReason).toBe("time_limit");
    expect(turnAbort.signal.aborted).toBe(false);

    vi.advanceTimersByTime(
      MAX_DURATION_MS - DEADLINE_MARGIN_MS - DEADLINE_STOP_AT_MS - 1
    );
    expect(turnAbort.signal.aborted).toBe(false);

    vi.advanceTimersByTime(1);
    expect(turnAbort.signal.aborted).toBe(true);
    expect(onForced).toHaveBeenCalledOnce();
  });

  it("leaves a persist budget after the worst-case forced abort", () => {
    // Mirrors SETTLEMENT_TIMEOUT_MS in route.ts: the longest persisting waits
    // for the charge.
    const settlementTimeoutMs = 15_000;
    const turnAbort = createArmed();
    turnAbort.setAbortGate(() => false);
    turnAbort.setLongToolCheck(() => true);

    vi.advanceTimersByTime(MAX_DURATION_MS - DEADLINE_MARGIN_MS);

    expect(turnAbort.signal.aborted).toBe(true);
    expect(MAX_DURATION_MS - (MAX_DURATION_MS - DEADLINE_MARGIN_MS)).toBe(
      DEADLINE_MARGIN_MS
    );
    expect(DEADLINE_MARGIN_MS - settlementTimeoutMs).toBeGreaterThan(0);
  });

  it("forces a deferred stop at the cap when no long tool runs", () => {
    const turnAbort = createArmed();
    turnAbort.setAbortGate(() => false);

    vi.advanceTimersByTime(DEADLINE_STOP_AT_MS);
    expect(turnAbort.signal.aborted).toBe(false);

    const forceAt = Math.min(
      DEADLINE_STOP_AT_MS + DEFERRAL_CAP_MS,
      MAX_DURATION_MS - DEADLINE_MARGIN_MS
    );
    vi.advanceTimersByTime(forceAt - DEADLINE_STOP_AT_MS - 1);
    expect(turnAbort.signal.aborted).toBe(false);

    vi.advanceTimersByTime(1);
    expect(turnAbort.signal.aborted).toBe(true);
    // 755 s + 45 s would pass the 770 s deadline, so the deadline wins.
    expect(forceAt).toBe(MAX_DURATION_MS - DEADLINE_MARGIN_MS);
  });

  it("forces a deferred stop after the cap when it ends before the deadline", () => {
    const deferralCapMs = 5000;
    const turnAbort = createTurnAbort({
      startedAt: Date.now(),
      maxDurationMs: MAX_DURATION_MS,
      deferralCapMs,
    });
    turnAbort.armDeadline();
    turnAbort.setAbortGate(() => false);

    vi.advanceTimersByTime(DEADLINE_STOP_AT_MS + deferralCapMs - 1);
    expect(turnAbort.signal.aborted).toBe(false);

    vi.advanceTimersByTime(1);
    expect(turnAbort.signal.aborted).toBe(true);
  });

  it("clears the pending deadline timer when a user stop aborts", () => {
    const turnAbort = createArmed();
    expect(vi.getTimerCount()).toBe(1);

    turnAbort.requestAbort();

    expect(turnAbort.signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("dispose cancels the deadline timer", () => {
    const turnAbort = createArmed();

    turnAbort.dispose();
    vi.advanceTimersByTime(MAX_DURATION_MS);

    expect(turnAbort.signal.aborted).toBe(false);
    expect(turnAbort.stopReason).toBeUndefined();
  });

  it("stops at once when the deadline is already past", () => {
    const turnAbort = createTurnAbort({
      startedAt: Date.now() - MAX_DURATION_MS,
      maxDurationMs: MAX_DURATION_MS,
    });

    turnAbort.armDeadline();

    expect(turnAbort.signal.aborted).toBe(true);
    expect(turnAbort.stopReason).toBe("time_limit");
  });

  it("does nothing without maxDurationMs", () => {
    const turnAbort = createTurnAbort();

    turnAbort.armDeadline();
    vi.advanceTimersByTime(10 * MAX_DURATION_MS);

    expect(vi.getTimerCount()).toBe(0);
    expect(turnAbort.signal.aborted).toBe(false);
  });
});
