import { describe, expect, it } from "vitest";
import { INTEGRATION_BALANCE_ERROR } from "@/lib/ai/tools/integration-balance-error";

describe("INTEGRATION_BALANCE_ERROR", () => {
  // The model reads these bytes, and stored messages are recognised by them.
  it("is not reworded", () => {
    expect(INTEGRATION_BALANCE_ERROR).toBe(
      "Not done: the user's balance does not cover more calls to services. Answer with what you already have and tell the user, in the language of their request, that the balance can be topped up at /account."
    );
  });
});
