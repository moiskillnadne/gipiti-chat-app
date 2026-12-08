import { describe, expect, it, vi } from "vitest";

import {
  isPassThroughStatus,
  refuseForUpstream,
  relayClientError,
} from "@/server/modules/public-api/upstream-refusal";

const json = (status: number, body: unknown): Response =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
  });

describe("isPassThroughStatus", () => {
  it.each([400, 404, 413, 422])("passes %s through", (status) => {
    expect(isPassThroughStatus(status)).toBe(true);
  });

  it.each([401, 402, 403, 408, 409, 429, 500, 502, 503])(
    "does not pass %s",
    (status) => {
      expect(isPassThroughStatus(status)).toBe(false);
    }
  );
});

describe("relayClientError", () => {
  it("passes the JSON error body and status, sanitised", async () => {
    // Arrange
    const upstreamBody = {
      error: {
        message: "bad tools",
        type: "invalid_request_error",
        param: "tools.0",
      },
      usage: { prompt_tokens: 1, cost: 0.1 },
    };

    // Act
    const response = await relayClientError(json(400, upstreamBody));

    // Assert
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: upstreamBody.error,
      usage: { prompt_tokens: 1 },
    });
  });

  it("replaces a body that is not a JSON object with the generic error", async () => {
    // Act
    const response = await relayClientError(json(400, "<html>oops</html>"));

    // Assert
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("invalid_request");
  });

  it("uses model_not_found for an unreadable 404", async () => {
    expect(
      (await (await relayClientError(json(404, "x"))).json()).error.code
    ).toBe("model_not_found");
  });
});

describe("refuseForUpstream", () => {
  const refuse = (status: number) =>
    refuseForUpstream({
      upstream: json(status, { error: { message: "secret gateway detail" } }),
      apiKeyId: "key-1",
      modelId: "sonnet-5.5",
    });

  it.each([401, 402, 403, 500, 502, 504])(
    "answers 502 for upstream %s",
    async (status) => {
      // Arrange
      vi.spyOn(console, "error").mockReturnValue(undefined);

      // Act
      const response = await refuse(status);

      // Assert
      expect(response.status).toBe(502);
      expect(JSON.stringify(await response.json())).not.toContain("secret");
    }
  );

  it("answers 503 with Retry-After for upstream 429 and logs no body", async () => {
    // Arrange
    const error = vi.spyOn(console, "error").mockReturnValue(undefined);

    // Act
    const response = await refuse(429);

    // Assert
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("5");
    expect(error).toHaveBeenCalledWith("[public-api] upstream refused", {
      status: 429,
      apiKeyId: "key-1",
      modelId: "sonnet-5.5",
    });
  });
});
