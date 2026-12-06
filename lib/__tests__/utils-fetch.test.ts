import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatSDKError } from "../errors";
import { HttpResponseError } from "../http-response-error";
import {
  fetcher,
  fetchWithErrorHandlers,
  getErrorResponseStatus,
} from "../utils";

const stubFetch = (response: Response): void => {
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
};

describe("fetchWithErrorHandlers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("throws HttpResponseError with the status for an HTML body", async () => {
    stubFetch(new Response("<html>Gateway Timeout</html>", { status: 504 }));

    const failure = await fetchWithErrorHandlers("/api/chat").catch((e) => e);

    expect(failure).toBeInstanceOf(HttpResponseError);
    expect(failure.status).toBe(504);
  });

  it("throws HttpResponseError for JSON without a code", async () => {
    stubFetch(Response.json({ error: "nope" }, { status: 502 }));

    const failure = await fetchWithErrorHandlers("/api/chat").catch((e) => e);

    expect(failure).toBeInstanceOf(HttpResponseError);
    expect(failure.status).toBe(502);
  });

  it("throws HttpResponseError for the database-error body with an empty code", async () => {
    stubFetch(
      Response.json(
        { code: "", message: "Something went wrong. Please try again later." },
        { status: 500 }
      )
    );

    const failure = await fetchWithErrorHandlers("/api/chat").catch((e) => e);

    expect(failure).toBeInstanceOf(HttpResponseError);
    expect(failure.status).toBe(500);
  });

  it("throws ChatSDKError for JSON with a code", async () => {
    stubFetch(
      Response.json(
        { code: "rate_limit:chat", message: "Слишком часто" },
        { status: 429 }
      )
    );

    const failure = await fetchWithErrorHandlers("/api/chat").catch((e) => e);

    expect(failure).toBeInstanceOf(ChatSDKError);
    expect(failure.type).toBe("rate_limit");
    expect(failure.message).toBe("Слишком часто");
  });

  it("remembers the response status of an error, and null without a response", async () => {
    stubFetch(Response.json({ code: "offline:chat" }, { status: 503 }));
    const refused = await fetchWithErrorHandlers("/api/chat").catch((e) => e);
    expect(getErrorResponseStatus(refused)).toBe(503);

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("x")));
    const dropped = await fetchWithErrorHandlers("/api/chat").catch((e) => e);
    expect(getErrorResponseStatus(dropped)).toBeNull();
  });

  it("returns the response when it is ok", async () => {
    const response = new Response("ok", { status: 200 });
    stubFetch(response);

    await expect(fetchWithErrorHandlers("/api/chat")).resolves.toBe(response);
  });

  it("throws the offline ChatSDKError when the browser is offline", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("x")));

    const failure = await fetchWithErrorHandlers("/api/chat").catch((e) => e);

    expect(failure).toBeInstanceOf(ChatSDKError);
    expect(failure.type).toBe("offline");
  });

  it("rethrows a network TypeError when the browser reports online", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("x")));

    await expect(fetchWithErrorHandlers("/api/chat")).rejects.toBeInstanceOf(
      TypeError
    );
  });
});

describe("fetcher", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("throws HttpResponseError for a non-JSON error body", async () => {
    stubFetch(new Response("Bad Gateway", { status: 502 }));

    await expect(fetcher("/api/x")).rejects.toBeInstanceOf(HttpResponseError);
  });
});
