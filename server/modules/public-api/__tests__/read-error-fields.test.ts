import { describe, expect, it } from "vitest";

import { readErrorFields } from "@/server/modules/public-api/read-error-fields";

const errorResponse = (body: unknown, status = 400): Response =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("readErrorFields", () => {
  it("reads the code and param of an OpenAI-shaped error", async () => {
    // Arrange
    const response = errorResponse({
      error: {
        message: "secret text",
        code: "invalid_request",
        param: "tools[1]",
      },
    });

    // Act
    const fields = await readErrorFields(response);

    // Assert
    expect(fields).toEqual({
      errorCode: "invalid_request",
      errorParam: "tools[1]",
    });
  });

  it("leaves the answer readable for the client", async () => {
    // Arrange
    const response = errorResponse({ error: { code: "x" } });

    // Act
    await readErrorFields(response);

    // Assert
    expect(await response.json()).toEqual({ error: { code: "x" } });
  });

  it("drops a value that is not a short identifier", async () => {
    // Arrange
    const response = errorResponse({
      error: { code: "has a space", param: "<b>user text</b>" },
    });

    // Act + Assert
    expect(await readErrorFields(response)).toEqual({
      errorCode: null,
      errorParam: null,
    });
  });

  it.each([
    ["a body that is not JSON", "upstream exploded"],
    ["a body with no error object", { message: "x" }],
    ["a null body", "null"],
  ])("returns nothing for %s", async (_label, body) => {
    // Act + Assert
    expect(await readErrorFields(errorResponse(body))).toEqual({
      errorCode: null,
      errorParam: null,
    });
  });

  it("reads nothing from a success", async () => {
    // Act + Assert
    expect(
      await readErrorFields(errorResponse({ error: { code: "x" } }, 200))
    ).toEqual({ errorCode: null, errorParam: null });
  });
});
