import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPacer, MIN_TEXT_MS } from "../create-pacer";

type Text = { key: string; note?: string };

const buildPacer = (initial: string | null = null) => {
  const onShow = vi.fn<(value: Text | null) => void>();
  const pacer = createPacer<Text>({
    getKey: (value) => value.key,
    onShow,
    initial: initial ? { value: { key: initial }, since: Date.now() } : null,
  });
  const shown = () => onShow.mock.calls.map(([value]) => value?.key ?? null);

  return { pacer, onShow, shown };
};

describe("createPacer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("holds the next text until the shown one has had its minimum time", () => {
    const { pacer, shown } = buildPacer("thinking");

    pacer.push({ key: "search" });
    vi.advanceTimersByTime(MIN_TEXT_MS - 1);
    expect(shown()).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(shown()).toEqual(["search"]);
  });

  it("shows only the latest of the texts that came meanwhile", () => {
    const { pacer, shown } = buildPacer("thinking");

    pacer.push({ key: "search" });
    vi.advanceTimersByTime(300);
    pacer.push({ key: "page" });
    vi.advanceTimersByTime(MIN_TEXT_MS);

    expect(shown()).toEqual(["page"]);
  });

  it("swaps at once after the minimum time", () => {
    const { pacer, shown } = buildPacer("thinking");
    vi.advanceTimersByTime(MIN_TEXT_MS);

    pacer.push({ key: "search" });

    expect(shown()).toEqual(["search"]);
  });

  it("does not restart the time when the same text is pushed again", () => {
    const { pacer, shown } = buildPacer("thinking");
    vi.advanceTimersByTime(600);
    pacer.push({ key: "thinking", note: "fresh" });

    pacer.push({ key: "search" });
    vi.advanceTimersByTime(MIN_TEXT_MS - 600);

    expect(shown()).toEqual(["thinking", "search"]);
  });

  it("removes the text at once and drops what was waiting", () => {
    const { pacer, shown } = buildPacer("thinking");
    pacer.push({ key: "search" });

    pacer.push(null);
    vi.advanceTimersByTime(MIN_TEXT_MS * 2);

    expect(shown()).toEqual([null]);
  });

  it("leaves no timer behind after dispose", () => {
    const { pacer } = buildPacer("thinking");
    pacer.push({ key: "search" });

    pacer.dispose();

    expect(vi.getTimerCount()).toBe(0);
  });
});
