import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runTopupRecoveryCheck } from "../run-topup-recovery-check";
import type { PollResult } from "../top-up-poll-outcome";
import {
  getStoredTopup,
  muteStoredTopupOf,
  storeTopup,
} from "../top-up-recovery";

const ENTRY = {
  intentId: "7f0c1b9e-3d1a-4c55-9a52-0d6f3b1c2e44",
  expiresAt: "2030-01-01T12:30:00.000Z",
  amountMajor: 1500,
};
const NOW = new Date("2030-01-01T12:10:00.000Z");
const LONG_AFTER = new Date("2030-01-02T12:00:00.000Z");

const SUCCEEDED: PollResult = { kind: "succeeded", balanceTotalMinor: 250_000 };
const PENDING: PollResult = { kind: "unconfirmed", cause: "timeout" };
const UNREACHABLE: PollResult = { kind: "unconfirmed", cause: "unreachable" };

const stubLocalStorage = (): void => {
  const entries = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  });
};

const setup = (
  answers: PollResult[],
  overrides: {
    isDialogOpen?: () => boolean;
    signal?: AbortSignal;
    now?: Date;
    attempts?: number;
  } = {}
) => {
  const checkStatus = vi.fn<() => Promise<PollResult>>();
  for (const answer of answers) {
    checkStatus.mockResolvedValueOnce(answer);
  }
  const onRecovered = vi.fn();
  const onUnconfirmed = vi.fn();
  const onNothingToRemind = vi.fn();
  const run = () =>
    runTopupRecoveryCheck({
      attempts: overrides.attempts ?? 5,
      signal: overrides.signal ?? new AbortController().signal,
      isDialogOpen: overrides.isDialogOpen ?? (() => false),
      checkStatus,
      wait: () => Promise.resolve(),
      now: () => overrides.now ?? NOW,
      onRecovered,
      onUnconfirmed,
      onNothingToRemind,
    });

  return {
    checkStatus,
    onRecovered,
    onUnconfirmed,
    onNothingToRemind,
    run,
  };
};

describe("runTopupRecoveryCheck", () => {
  beforeEach(() => {
    stubLocalStorage();
    storeTopup(ENTRY);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports a payment credited on the first answer and clears the entry", async () => {
    const { checkStatus, onRecovered, run } = setup([SUCCEEDED]);

    await run();

    expect(checkStatus).toHaveBeenCalledTimes(1);
    expect(onRecovered).toHaveBeenCalledExactlyOnceWith({
      amountMajor: 1500,
      balanceTotalMinor: 250_000,
    });
    expect(getStoredTopup()).toBeNull();
  });

  it("keeps asking and reports a payment credited on the third answer", async () => {
    const { checkStatus, onRecovered, run } = setup([
      PENDING,
      UNREACHABLE,
      SUCCEEDED,
    ]);

    await run();

    expect(checkStatus).toHaveBeenCalledTimes(3);
    expect(onRecovered).toHaveBeenCalledOnce();
  });

  it("asks exactly `attempts` times for a payment never credited and keeps the entry", async () => {
    const { checkStatus, onRecovered, run } = setup(
      [PENDING, UNREACHABLE, PENDING],
      { attempts: 3 }
    );

    await run();

    expect(checkStatus).toHaveBeenCalledTimes(3);
    expect(onRecovered).not.toHaveBeenCalled();
    expect(getStoredTopup()).toEqual(ENTRY);
  });

  it("checks nothing while the dialog is open", async () => {
    const { checkStatus, onRecovered, run } = setup([SUCCEEDED], {
      isDialogOpen: () => true,
    });

    await run();

    expect(checkStatus).not.toHaveBeenCalled();
    expect(onRecovered).not.toHaveBeenCalled();
  });

  it("drops an answer that arrives after the dialog opened and keeps the entry", async () => {
    let isOpen = false;
    const { checkStatus, onRecovered, run } = setup([], {
      isDialogOpen: () => isOpen,
    });
    checkStatus.mockImplementationOnce(() => {
      isOpen = true;
      return Promise.resolve(SUCCEEDED);
    });

    await run();

    expect(onRecovered).not.toHaveBeenCalled();
    expect(getStoredTopup()).toEqual(ENTRY);
  });

  it("discards an expired entry without checking", async () => {
    const { checkStatus, run } = setup([SUCCEEDED], { now: LONG_AFTER });

    await run();

    expect(checkStatus).not.toHaveBeenCalled();
    expect(getStoredTopup()).toBeNull();
  });

  it("checks nothing when nothing is stored", async () => {
    localStorage.removeItem("topup_intent_id");
    const { checkStatus, run } = setup([SUCCEEDED]);

    await run();

    expect(checkStatus).not.toHaveBeenCalled();
  });

  it("reports nothing and keeps the entry once aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const { checkStatus, onRecovered, run } = setup([SUCCEEDED], {
      signal: controller.signal,
    });

    await run();

    expect(checkStatus).not.toHaveBeenCalled();
    expect(onRecovered).not.toHaveBeenCalled();
    expect(getStoredTopup()).toEqual(ENTRY);
  });

  it("treats unreachable answers as not credited", async () => {
    const { onRecovered, run } = setup([UNREACHABLE, UNREACHABLE], {
      attempts: 2,
    });

    await run();

    expect(onRecovered).not.toHaveBeenCalled();
    expect(getStoredTopup()).toEqual(ENTRY);
  });

  it("reports a payment the server still calls unpaid after the last attempt", async () => {
    const { onUnconfirmed, run } = setup([UNREACHABLE, PENDING], {
      attempts: 2,
    });

    await run();

    expect(onUnconfirmed).toHaveBeenCalledExactlyOnceWith({
      intentId: ENTRY.intentId,
      amountMajor: 1500,
    });
    expect(getStoredTopup()).toEqual(ENTRY);
  });

  it("reports a payment answered earlier though the last attempt failed", async () => {
    const { onUnconfirmed, run } = setup([PENDING, UNREACHABLE], {
      attempts: 2,
    });

    await run();

    expect(onUnconfirmed).toHaveBeenCalledOnce();
  });

  it("says neither for a server never reached, so a card stays", async () => {
    const { onUnconfirmed, onNothingToRemind, run } = setup(
      [UNREACHABLE, UNREACHABLE],
      { attempts: 2 }
    );

    await run();

    expect(onUnconfirmed).not.toHaveBeenCalled();
    expect(onNothingToRemind).not.toHaveBeenCalled();
  });

  it.each([
    ["cleared elsewhere", () => localStorage.removeItem("topup_intent_id")],
    ["muted elsewhere", () => muteStoredTopupOf(ENTRY.intentId)],
  ])("withdraws the reminder of a payment %s", async (_, change) => {
    change();
    const { onUnconfirmed, onNothingToRemind, run } = setup([PENDING], {
      attempts: 1,
    });

    await run();

    expect(onNothingToRemind).toHaveBeenCalled();
    expect(onUnconfirmed).not.toHaveBeenCalled();
  });

  it("withdraws the reminder of an entry that expired while shown", async () => {
    const { onNothingToRemind, run } = setup([PENDING], { now: LONG_AFTER });

    await run();

    expect(onNothingToRemind).toHaveBeenCalledOnce();
  });

  it("does not report a muted payment but still recovers it", async () => {
    muteStoredTopupOf(ENTRY.intentId);
    const unpaid = setup([PENDING], { attempts: 1 });

    await unpaid.run();
    const paid = setup([SUCCEEDED]);
    await paid.run();

    expect(unpaid.onUnconfirmed).not.toHaveBeenCalled();
    expect(paid.onRecovered).toHaveBeenCalledOnce();
  });

  it("does not report a payment once the dialog opened", async () => {
    let isOpen = false;
    const { checkStatus, onUnconfirmed, run } = setup([], {
      attempts: 1,
      isDialogOpen: () => isOpen,
    });
    checkStatus.mockImplementationOnce(() => {
      isOpen = true;
      return Promise.resolve(PENDING);
    });

    await run();

    expect(onUnconfirmed).not.toHaveBeenCalled();
  });

  it("does not report a credited payment as unpaid", async () => {
    const { onUnconfirmed, run } = setup([SUCCEEDED]);

    await run();

    expect(onUnconfirmed).not.toHaveBeenCalled();
  });

  it("does not report a payment replaced by a newer one meanwhile", async () => {
    const newer = {
      ...ENTRY,
      intentId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
    };
    const { checkStatus, onUnconfirmed, onNothingToRemind, run } = setup([], {
      attempts: 1,
    });
    checkStatus.mockImplementationOnce(() => {
      storeTopup(newer);
      return Promise.resolve(PENDING);
    });

    await run();

    expect(onUnconfirmed).not.toHaveBeenCalled();
    expect(onNothingToRemind).toHaveBeenCalledOnce();
    expect(getStoredTopup()).toEqual(newer);
  });

  it("reports no success once the entry was taken elsewhere", async () => {
    const { checkStatus, onRecovered, run } = setup([]);
    checkStatus.mockImplementationOnce(() => {
      localStorage.removeItem("topup_intent_id");
      return Promise.resolve(SUCCEEDED);
    });

    await run();

    expect(onRecovered).not.toHaveBeenCalled();
  });
});
