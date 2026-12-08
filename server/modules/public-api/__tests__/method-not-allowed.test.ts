import { describe, expect, it } from "vitest";

import { rejectMethod } from "../method-not-allowed";

describe("rejectMethod", () => {
  it("answers 405 in OpenAI's error format, naming the allowed method", async () => {
    // Act
    const response = rejectMethod("GET")();

    // Assert
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(await response.json()).toEqual({
      error: {
        message: "Метод не поддерживается. / Method not allowed.",
        type: "invalid_request_error",
        code: "method_not_allowed",
        param: null,
      },
    });
  });

  it("takes the allowed method of the route that uses it", () => {
    expect(rejectMethod("POST")().headers.get("allow")).toBe("POST");
  });
});
