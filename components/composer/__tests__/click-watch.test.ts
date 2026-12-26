import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CLICK_WAIT_MS,
  type ClickWatch,
  createClickWatch,
} from "@/components/composer/click-watch";

describe("createClickWatch", () => {
  let target: EventTarget;
  let watch: ClickWatch;
  const task = vi.fn();
  const send = (type: string): void => {
    target.dispatchEvent(new Event(type));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    task.mockReset();
    target = new EventTarget();
    watch = createClickWatch(target);
  });

  afterEach(() => {
    watch.stop();
    vi.useRealTimers();
  });

  it("waits for a click that comes well after the release", () => {
    send("pointerdown");
    watch.schedule(task);
    send("pointerup");
    vi.advanceTimersByTime(CLICK_WAIT_MS - 1);
    expect(task).not.toHaveBeenCalled();

    send("click");
    expect(task).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);

    expect(task).toHaveBeenCalledOnce();
  });

  it("waits for the click when scheduled between the release and the click", () => {
    send("pointerdown");
    send("pointerup");
    watch.schedule(task);
    vi.advanceTimersByTime(CLICK_WAIT_MS - 1);
    expect(task).not.toHaveBeenCalled();

    send("click");
    vi.advanceTimersByTime(0);

    expect(task).toHaveBeenCalledOnce();
  });

  it("runs without a click after a long press", () => {
    send("pointerdown");
    watch.schedule(task);
    send("pointerup");
    vi.advanceTimersByTime(CLICK_WAIT_MS + 1);

    expect(task).toHaveBeenCalledOnce();
  });

  it("runs at once when the press became a scroll", () => {
    send("pointerdown");
    watch.schedule(task);
    send("pointercancel");
    vi.advanceTimersByTime(0);

    expect(task).toHaveBeenCalledOnce();
  });

  it("runs at once with no press under way", () => {
    watch.schedule(task);
    vi.advanceTimersByTime(0);

    expect(task).toHaveBeenCalledOnce();
  });

  it("does not end a new press with the wait of the last one", () => {
    send("pointerdown");
    send("pointerup");
    vi.advanceTimersByTime(CLICK_WAIT_MS - 10);
    send("pointerdown");
    watch.schedule(task);
    vi.advanceTimersByTime(50);

    expect(task).not.toHaveBeenCalled();
  });

  it("keeps only the last task and forgets a cancelled one", () => {
    const first = vi.fn();
    send("pointerdown");
    watch.schedule(first);
    watch.schedule(task);
    watch.cancel();
    send("click");
    vi.advanceTimersByTime(CLICK_WAIT_MS);

    expect(first).not.toHaveBeenCalled();
    expect(task).not.toHaveBeenCalled();
  });
});
