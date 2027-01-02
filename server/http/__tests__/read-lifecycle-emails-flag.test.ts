import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isLifecycleEmailsEnabled } from "@/server/flags";
import {
  LIFECYCLE_EMAILS_JOB_FLAG_TIMEOUT_MS,
  readLifecycleEmailsFlag,
  readLifecycleEmailsFlagState,
} from "@/server/http/read-lifecycle-emails-flag";

// The client that decides is the library's own: its evaluation and its idea of
// being connected. Replaced are only the network and the definitions that stand
// in for the ones bundled into a build.
const service = vi.hoisted(() => ({
  /** What the stream sends, or null while the service is unreachable. */
  streamed: null as null | { isOn: boolean; hasFlag: boolean },
  /** What the build was made with, or null when there is nothing. */
  bundled: null as null | { isOn: boolean; hasFlag: boolean },
}));

vi.mock("@vercel/flags-core", async (importOriginal) => {
  const library = await importOriginal<typeof import("@vercel/flags-core")>();

  const toDatafile = ({
    isOn,
    hasFlag,
  }: {
    isOn: boolean;
    hasFlag: boolean;
  }) => ({
    projectId: "prj_test",
    environment: "production",
    configUpdatedAt: 1,
    definitions: Object.fromEntries(
      (hasFlag ? ["isLifecycleEmailsEnabled"] : []).map((key) => [
        key,
        {
          variants: [false, true],
          environments: { production: isOn ? 1 : 0 },
        },
      ])
    ),
  });

  const fakeFetch = (input: string | URL | Request): Promise<Response> => {
    const { streamed } = service;
    if (!(streamed && String(input).endsWith("/v1/stream"))) {
      return Promise.resolve(new Response(null, { status: 503 }));
    }
    const message = { type: "datafile", data: toDatafile(streamed) };
    // Left open: a closed stream would count as a lost connection.
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        controller.enqueue(
          new TextEncoder().encode(`${JSON.stringify(message)}\n`)
        );
      },
    });

    return Promise.resolve(new Response(body));
  };

  return {
    ...library,
    // A new client for each test, built on its first use.
    get flagsClient() {
      clients.current ??= library.createClient("vf_server_test", {
        buildStep: false,
        disableMetrics: true,
        fetch: fakeFetch as typeof fetch,
        stream: { initTimeoutMs: 100 },
        polling: false,
        ...(service.bundled && {
          datafile: toDatafile(service.bundled),
        }),
      });

      return clients.current;
    },
  };
});

const clients = vi.hoisted(() => ({
  current: null as null | { shutdown: () => unknown },
}));

describe("readLifecycleEmailsFlagState", () => {
  beforeEach(() => {
    service.streamed = null;
    service.bundled = null;
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterEach(async () => {
    await clients.current?.shutdown();
    clients.current = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    [true, "on"],
    [false, "off"],
  ])("tells a connected value of %s as %s", async (isOn, state) => {
    service.streamed = { isOn, hasFlag: true };

    await expect(readLifecycleEmailsFlagState("user-1")).resolves.toBe(state);
  });

  // The same definitions as the stream's, so the library keeps serving the ones
  // it started with: only the connection tells that the answer is current.
  it("trusts a live connection over the build's own definitions", async () => {
    service.bundled = { isOn: true, hasFlag: true };
    service.streamed = { isOn: true, hasFlag: true };

    await expect(readLifecycleEmailsFlagState("user-1")).resolves.toBe("on");
  });

  it.each([true, false])(
    "is unknown when only the build's definitions answer (%s)",
    async (isOn) => {
      service.bundled = { isOn, hasFlag: true };

      await expect(readLifecycleEmailsFlagState("user-1")).resolves.toBe(
        "unknown"
      );
    }
  );

  it("is unknown when there is nothing to answer from", async () => {
    await expect(readLifecycleEmailsFlagState("user-1")).resolves.toBe(
      "unknown"
    );
  });

  it("is unknown for a flag that has not been created", async () => {
    service.streamed = { isOn: false, hasFlag: false };

    await expect(readLifecycleEmailsFlagState("user-1")).resolves.toBe(
      "unknown"
    );
  });

  it("is unknown when no answer comes in time", async () => {
    vi.useFakeTimers();
    service.streamed = { isOn: true, hasFlag: true };
    const { flagsClient } = await import("@vercel/flags-core");
    vi.spyOn(flagsClient, "evaluate").mockReturnValue(
      new Promise(() => {
        // Never answers.
      })
    );

    const reading = readLifecycleEmailsFlagState("user-1");
    await vi.advanceTimersByTimeAsync(LIFECYCLE_EMAILS_JOB_FLAG_TIMEOUT_MS);

    await expect(reading).resolves.toBe("unknown");
  });
});

describe("readLifecycleEmailsFlag", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("evaluates the flag for the named account", async () => {
    const run = vi
      .spyOn(isLifecycleEmailsEnabled, "run")
      .mockResolvedValue(true);

    await expect(readLifecycleEmailsFlag("user-1")).resolves.toBe(true);
    expect(run).toHaveBeenCalledWith({ identify: { user: { id: "user-1" } } });
  });

  it("counts a flag that cannot be read as off", async () => {
    vi.spyOn(isLifecycleEmailsEnabled, "run").mockRejectedValue(
      new TypeError("down")
    );

    await expect(readLifecycleEmailsFlag("user-1")).resolves.toBe(false);
  });
});
