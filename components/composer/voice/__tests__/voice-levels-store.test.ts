import { describe, expect, it, vi } from "vitest";
import {
  createVoiceLevelsStore,
  VOICE_LEVEL_BAR_COUNT,
} from "../voice-levels-store";

describe("createVoiceLevelsStore", () => {
  it("starts with silent bars of a fixed count", () => {
    const store = createVoiceLevelsStore();

    expect(store.getSnapshot()).toHaveLength(VOICE_LEVEL_BAR_COUNT);
    expect(store.getSnapshot().every((level) => level === 0)).toBe(true);
  });

  it("scrolls: a new level goes last and the oldest drops out", () => {
    const store = createVoiceLevelsStore();

    store.push(0.25);
    const levels = store.getSnapshot();

    expect(levels).toHaveLength(VOICE_LEVEL_BAR_COUNT);
    expect(levels.at(-1)).toBeGreaterThan(0);
  });

  it("notifies subscribers until they unsubscribe", () => {
    const store = createVoiceLevelsStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.push(0.1);
    unsubscribe();
    store.push(0.1);

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("gives the same snapshot until something changes", () => {
    const store = createVoiceLevelsStore();

    expect(store.getSnapshot()).toBe(store.getSnapshot());
  });
});
