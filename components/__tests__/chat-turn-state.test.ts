import { afterEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage } from "@/lib/types";

import {
  discardStaleAnswers,
  interpretProbe,
  isRefusedStatus,
  probeTurn,
  readEventData,
  readProbeBody,
} from "../chat-turn-state";

const sse = (...parts: unknown[]) =>
  parts.map((part) => `data: ${JSON.stringify(part)}\n\n`).join("");

const stateEvent = (state: string) => ({
  type: "data-resumeState",
  data: { state },
  transient: true,
});

const answer: ChatMessage = {
  id: "a1",
  role: "assistant",
  parts: [{ type: "text", text: "готово" }],
  metadata: { createdAt: "2026-01-01T00:00:00.000Z" },
};

const appendEvent = (message: unknown) => ({
  type: "data-appendMessage",
  data: JSON.stringify(message),
  transient: true,
});

const probe = (...parts: unknown[]) =>
  interpretProbe(readEventData(sse(...parts)));

describe("readEventData", () => {
  it("returns the data of every complete event", () => {
    expect(readEventData('data: {"a":1}\n\ndata: {"b":2}\n\n')).toEqual([
      '{"a":1}',
      '{"b":2}',
    ]);
  });

  it("drops an event the body was cut inside", () => {
    expect(readEventData('data: {"a":1}\n\ndata: {"b"')).toEqual(['{"a":1}']);
    expect(readEventData('data: {"a":1}\n')).toEqual([]);
  });

  it("skips comments and understands CRLF", () => {
    expect(readEventData(': ping\n\ndata: {"a":1}\r\n\r\n')).toEqual([
      '{"a":1}',
    ]);
  });
});

describe("interpretProbe", () => {
  it.each(["pending", "abandoned", "not_stored", "outdated"] as const)(
    "reads the state %s without append parts",
    (state) => {
      expect(probe(stateEvent(state))).toEqual({
        kind: "state",
        state,
        appended: [],
      });
    }
  );

  it("reads a finished state with its answers, in order", () => {
    const second = { ...answer, id: "a2" };
    expect(
      probe(stateEvent("finished"), appendEvent(answer), appendEvent(second))
    ).toEqual({ kind: "state", state: "finished", appended: [answer, second] });
  });

  it("does not trust a finished state with no readable answer", () => {
    expect(probe(stateEvent("finished"))).toEqual({ kind: "failed" });
    expect(
      probe(stateEvent("finished"), appendEvent({ id: "x", role: "user" }))
    ).toEqual({ kind: "failed" });
  });

  it("reads a truncated body by its complete events only", () => {
    const truncated = `${sse(stateEvent("finished"))}data: {"type":"data-append`;
    expect(interpretProbe(readEventData(truncated))).toEqual({
      kind: "failed",
    });
    const withAnswer = `${sse(stateEvent("finished"), appendEvent(answer))}data: {"ty`;
    expect(interpretProbe(readEventData(withAnswer))).toMatchObject({
      kind: "state",
      state: "finished",
    });
  });

  it("treats a state it does not know as pending", () => {
    expect(probe(stateEvent("someday"))).toEqual({
      kind: "state",
      state: "pending",
      appended: [],
    });
  });

  it("is a live replay when the first event is not a state", () => {
    expect(probe({ type: "start", messageId: "m" })).toEqual({ kind: "live" });
    expect(probe({ type: "data-turnId", data: "t", transient: true })).toEqual({
      kind: "live",
    });
  });

  it("fails on no event, bad JSON or a state without a name", () => {
    expect(interpretProbe([])).toEqual({ kind: "failed" });
    expect(interpretProbe(["{oops"])).toEqual({ kind: "failed" });
    expect(probe({ type: "data-resumeState", data: {} })).toEqual({
      kind: "failed",
    });
  });
});

const bodyOf = (
  ...chunks: (string | Uint8Array)[]
): ReadableStream<Uint8Array> => {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(
          typeof chunk === "string" ? encoder.encode(chunk) : chunk
        );
      }
      controller.close();
    },
  });
};

describe("readProbeBody", () => {
  it("reads a state answer split across chunks", async () => {
    const text = sse(stateEvent("finished"), appendEvent(answer));
    const middle = Math.floor(text.length / 2);
    expect(
      await readProbeBody(bodyOf(text.slice(0, middle), text.slice(middle)))
    ).toMatchObject({ kind: "state", state: "finished" });
  });

  it("reads a multi-byte character split between two chunks", async () => {
    const russian: ChatMessage = {
      ...answer,
      parts: [{ type: "text", text: "готово: ёжик" }],
    };
    const bytes = new TextEncoder().encode(
      sse(stateEvent("finished"), appendEvent(russian))
    );
    // Cut inside the two bytes of a Cyrillic letter.
    const cut = bytes.indexOf(0xd0) + 1;
    const result = await readProbeBody(
      bodyOf(bytes.slice(0, cut), bytes.slice(cut))
    );
    expect(result).toMatchObject({
      kind: "state",
      appended: [{ parts: [{ text: "готово: ёжик" }] }],
    });
  });

  it("reads CRLF line ends", async () => {
    const text = sse(stateEvent("pending")).replaceAll("\n", "\r\n");
    expect(await readProbeBody(bodyOf(text))).toMatchObject({
      kind: "state",
      state: "pending",
    });
  });

  it("treats a data-turnId first event as a live replay (the replay's own part)", async () => {
    expect(
      await readProbeBody(
        bodyOf(sse({ type: "data-turnId", data: "t", transient: true }))
      )
    ).toEqual({ kind: "live" });
  });

  it("treats a keep-alive first event as a live replay too: only data-resumeState is a state", async () => {
    expect(
      await readProbeBody(
        bodyOf(sse({ type: "data-keepalive", data: 1, transient: true }))
      )
    ).toEqual({ kind: "live" });
  });

  it("does not read a live replay to its end", async () => {
    let isCancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(sse({ type: "start" })));
      },
      cancel() {
        isCancelled = true;
      },
    });
    expect(await readProbeBody(endless)).toEqual({ kind: "live" });
    expect(isCancelled).toBe(true);
  });

  it("fails on a body cut inside the first event", async () => {
    expect(await readProbeBody(bodyOf('data: {"type":"data-res'))).toEqual({
      kind: "failed",
    });
  });
});

describe("probeTurn", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const askServer = (signal = new AbortController().signal) =>
    probeTurn({ chatId: "c1", afterMessageId: "m 1", signal });

  it("asks about the user's message by id", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(bodyOf(sse(stateEvent("pending")))));
    await askServer();
    expect(fetchSpy.mock.calls[0][0]).toBe(
      "/api/chat/c1/stream?afterMessageId=m%201"
    );
  });

  it.each([401, 403, 404, 400])("is refused on %s", async (status) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("", { status })
    );
    expect(await askServer()).toEqual({ kind: "refused", status });
  });

  it.each([408, 429, 500, 503])("fails (asks again) on %s", async (status) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("", { status })
    );
    expect(await askServer()).toEqual({ kind: "failed" });
  });

  it("fails when the network does", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new TypeError("Load failed")
    );
    expect(await askServer()).toEqual({ kind: "failed" });
  });

  it("fails when the signal was aborted already, and when it aborts meanwhile", async () => {
    const aborted = new AbortController();
    aborted.abort();
    expect(await askServer(aborted.signal)).toEqual({ kind: "failed" });

    vi.spyOn(globalThis, "fetch").mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError"))
          );
        })
    );
    const controller = new AbortController();
    const pending = askServer(controller.signal);
    controller.abort();
    expect(await pending).toEqual({ kind: "failed" });
  });

  it("gives up on a server that never answers (the timeout)", async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("timeout", "AbortError"))
          );
        })
    );
    const pending = askServer();
    await vi.advanceTimersByTimeAsync(8000);
    expect(await pending).toEqual({ kind: "failed" });
  });
});

describe("isRefusedStatus", () => {
  it("refuses 4xx except the ones worth asking again", () => {
    expect([400, 401, 403, 404, 410].every(isRefusedStatus)).toBe(true);
    expect([200, 408, 429, 500, 503].some(isRefusedStatus)).toBe(false);
  });
});

describe("discardStaleAnswers", () => {
  const finishedWith = (...ids: string[]) =>
    ({
      kind: "state",
      state: "finished",
      appended: ids.map((id) => ({ ...answer, id })),
    }) as const;

  it("treats a finished answer that a regenerate removed as pending", () => {
    expect(discardStaleAnswers(finishedWith("old"), ["old"])).toEqual({
      kind: "state",
      state: "pending",
      appended: [],
    });
  });

  it("keeps a finished answer with anything new in it", () => {
    const result = finishedWith("old", "new");
    expect(discardStaleAnswers(result, ["old"])).toBe(result);
  });

  it("changes nothing without removed answers or for other results", () => {
    const result = finishedWith("a1");
    expect(discardStaleAnswers(result, [])).toBe(result);
    expect(discardStaleAnswers({ kind: "live" }, ["a1"])).toEqual({
      kind: "live",
    });
  });
});
