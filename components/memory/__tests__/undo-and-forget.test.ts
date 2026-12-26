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
    const deleteFact = vi.fn().mockResolvedValue(true);
    const facts = createForgottenFacts(deleteFact);
    facts.hide("a");

    const outcomes = await Promise.all([facts.send("a"), facts.send("a")]);

    expect(outcomes).toEqual(["done", "already_sent"]);
    expect(deleteFact).toHaveBeenCalledExactlyOnceWith("a");
    expect([...facts.getSnapshot()]).toEqual(["a"]);
  });

  it.each([
    ["refused", () => Promise.resolve(false)],
    ["lost", () => Promise.reject(new TypeError("offline"))],
  ])("shows the fact again when the delete is %s", async (_name, answer) => {
    const facts = createForgottenFacts(answer);
    facts.hide("a");

    expect(await facts.send("a")).toBe("failed");
    expect([...facts.getSnapshot()]).toEqual([]);
  });
});
