import { describe, expect, it } from "vitest";

import { MAX_REQUEST_BODY_BYTES } from "@/lib/api-docs/public-api-limits";
import { readRequestBody } from "@/server/modules/public-api/read-request-body";

const post = (body: BodyInit | null, headers: HeadersInit = {}): Request =>
  new Request("https://api.test/v1/chat/completions", {
    method: "POST",
    body,
    headers,
  });

describe("readRequestBody", () => {
  it("returns the object and its model", async () => {
    // Act
    const result = await readRequestBody(
      post(JSON.stringify({ model: "sonnet-5.5", messages: [] }))
    );

    // Assert
    expect(result).toEqual({
      kind: "ok",
      model: "sonnet-5.5",
      body: { model: "sonnet-5.5", messages: [] },
    });
  });

  it("refuses a body that is not JSON", async () => {
    expect(await readRequestBody(post("{nope"))).toMatchObject({
      kind: "refused",
      code: "invalid_json",
    });
    expect(await readRequestBody(post(null))).toMatchObject({
      code: "invalid_json",
    });
  });

  it.each([
    ["an array", "[1]"],
    ["a string", '"text"'],
    ["null", "null"],
    ["no model", '{"messages":[]}'],
    ["a numeric model", '{"model":5}'],
    ["an empty model", '{"model":"  "}'],
  ])("refuses %s as an invalid request", async (_name, text) => {
    expect(await readRequestBody(post(text))).toMatchObject({
      kind: "refused",
      code: "invalid_request",
    });
  });

  it("refuses by Content-Length before reading", async () => {
    // Act
    const result = await readRequestBody(
      post("{}", { "content-length": String(MAX_REQUEST_BODY_BYTES + 1) })
    );

    // Assert
    expect(result).toMatchObject({
      kind: "refused",
      code: "request_too_large",
    });
  });

  it("refuses a body that grows past the cap while being read", async () => {
    // Arrange: no Content-Length, many chunks.
    const chunk = new Uint8Array(1024 * 1024).fill(97);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(chunk);
        if (sent === 6) {
          controller.close();
        }
      },
    });
    const request = new Request("https://api.test/x", {
      method: "POST",
      body,
      // @ts-expect-error duplex is required for stream bodies in Node.
      duplex: "half",
    });

    // Act
    const result = await readRequestBody(request);

    // Assert
    expect(result).toMatchObject({
      kind: "refused",
      code: "request_too_large",
    });
    expect(sent).toBeLessThan(6);
  });

  it("accepts a body just under the cap", async () => {
    // Arrange
    const padding = "a".repeat(MAX_REQUEST_BODY_BYTES - 100);

    // Act
    const result = await readRequestBody(
      post(JSON.stringify({ model: "m", padding }))
    );

    // Assert
    expect(result.kind).toBe("ok");
  });
});
