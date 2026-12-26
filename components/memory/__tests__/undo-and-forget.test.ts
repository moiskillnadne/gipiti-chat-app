import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createForgottenFacts } from "../model/forgotten-facts";
import { createUndoToastStore } from "../model/undo-toast";

const DELAY = 6000;

const entry = (message = "Forgotten") => ({
  message,
  undo: vi.fn(),
  commit: vi.fn(),
});

describe("the toast with undo", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("commits once when its time is over", async () => {
    const store = createUndoToastStore(DELAY);
    const shown = entry();
    store.show(shown);

    await vi.advanceTimersByTimeAsync(DELAY - 1);
    expect(shown.commit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await store.commit();

    expect(shown.commit).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBeNull();
  });

  it("commits the one before when another is shown", async () => {
    const store = createUndoToastStore(DELAY);
    const first = entry("first");
    const second = entry("second");

    store.show(first);
    store.show(second);
    expect(first.commit).toHaveBeenCalledTimes(1);
    expect(second.commit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(DELAY);

    expect(first.commit).toHaveBeenCalledTimes(1);
    expect(second.commit).toHaveBeenCalledTimes(1);
  });

  it("never commits after undo", async () => {
    const store = createUndoToastStore(DELAY);
    const shown = entry();
    store.show(shown);

    store.undo();
    await vi.advanceTimersByTimeAsync(DELAY);
    await store.commit();

    expect(shown.undo).toHaveBeenCalledTimes(1);
    expect(shown.commit).not.toHaveBeenCalled();
  });

  it("waits while it is pointed at or focused", async () => {
    const store = createUndoToastStore(DELAY);
    const shown = entry();
    store.show(shown);

    store.hold("hover");
    store.hold("focus");
    await vi.advanceTimersByTimeAsync(DELAY * 10);
    store.release("hover");
    await vi.advanceTimersByTimeAsync(DELAY * 10);
    expect(shown.commit).not.toHaveBeenCalled();
    store.release("focus");
    await vi.advanceTimersByTimeAsync(DELAY);

    expect(shown.commit).toHaveBeenCalledTimes(1);
  });

  it("stays held when another entry takes the place under the pointer", async () => {
    const store = createUndoToastStore(DELAY);
    const second = entry("second");
    store.show(entry("first"));
    store.hold("hover");

    store.show(second);
    await vi.advanceTimersByTimeAsync(DELAY * 10);
    expect(second.commit).not.toHaveBeenCalled();
    store.release("hover");
    await vi.advanceTimersByTimeAsync(DELAY);

    expect(second.commit).toHaveBeenCalledTimes(1);
  });

  it("is not done while a commit that the timer started is still running", async () => {
    const store = createUndoToastStore(DELAY);
    let finish: () => void = vi.fn();
    store.show({
      ...entry(),
      commit: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    await vi.advanceTimersByTimeAsync(DELAY);
    let isDone = false;

    const committed = store.commit().then(() => {
      isDone = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(isDone).toBe(false);
    finish();
    await committed;

    expect(isDone).toBe(true);
  });

  it("tells its readers", () => {
    const store = createUndoToastStore(DELAY);
    const listener = vi.fn();
    store.subscribe(listener);

    store.show(entry());
    store.undo();

    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("the forgotten facts", () => {
  it("hides a fact and brings it back", () => {
    const facts = createForgottenFacts(vi.fn());

    facts.hide("a");
    expect([...facts.getSnapshot()]).toEqual(["a"]);
    facts.restore("a");

    expect([...facts.getSnapshot()]).toEqual([]);
  });

  it("sends one delete per fact and keeps it hidden after", async () => {
    const deleteFact = vi.fn().mockResolvedValue(undefined);
    const facts = createForgottenFacts(deleteFact);
    facts.hide("a");

    const outcomes = await Promise.all([facts.send("a"), facts.send("a")]);

    expect(outcomes).toEqual([{ status: "done" }, { status: "already_sent" }]);
    expect(deleteFact).toHaveBeenCalledExactlyOnceWith("a");
    expect([...facts.getSnapshot()]).toEqual(["a"]);
  });

  it("shows the fact again, with the reason, when the delete fails", async () => {
    const offline = new TypeError("offline");
    const facts = createForgottenFacts(() => Promise.reject(offline));
    facts.hide("a");

    expect(await facts.send("a")).toEqual({
      status: "failed",
      error: offline,
    });
    expect([...facts.getSnapshot()]).toEqual([]);
  });
});
