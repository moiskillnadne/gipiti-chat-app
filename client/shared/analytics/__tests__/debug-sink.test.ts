import { afterEach, describe, expect, it, vi } from "vitest";
import { createDebugSink } from "@/client/shared/analytics/sinks/debug-sink";

const context = {
  flags: {},
  buildId: null,
  viewport: null,
  utm: null,
  referrerHost: null,
  entryPath: null,
  experiments: {},
  sequence: 1,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("debug sink", () => {
  it("pushes typed entries into window.__gipitiAnalytics when it is an array", () => {
    const log: unknown[] = [];
    vi.stubGlobal("window", { __gipitiAnalytics: log });
    const sink = createDebugSink();

    sink.track({
      id: "1",
      name: "signup_completed",
      props: {},
      context,
      path: "/register",
      sessionId: null,
      occurredAt: 1,
    });
    sink.page?.({
      path: "/chat",
      referrerPath: null,
      isInitial: true,
      context,
      sessionId: null,
      occurredAt: 2,
    });
    sink.identify?.({ userId: "u1", flags: {} });

    expect(log).toEqual([
      expect.objectContaining({ type: "track", name: "signup_completed" }),
      expect.objectContaining({ type: "page", path: "/chat" }),
      expect.objectContaining({ type: "identify", userId: "u1" }),
    ]);
  });

  it("does nothing when the array does not exist", () => {
    vi.stubGlobal("window", {});
    const sink = createDebugSink();

    expect(() => sink.identify?.({ userId: null, flags: {} })).not.toThrow();
  });

  it("does nothing on the server", () => {
    const sink = createDebugSink();

    expect(() => sink.identify?.({ userId: null, flags: {} })).not.toThrow();
  });
});
