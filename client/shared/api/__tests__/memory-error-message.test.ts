import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";

import { getMemoryErrorMessage } from "@/client/shared/api/memory-error-message";

const conflict = (data: Record<string, unknown>) =>
  new ORPCError("CONFLICT", { status: 409, data });

describe("getMemoryErrorMessage", () => {
  it("names the limit of a full memory", () => {
    expect(
      getMemoryErrorMessage(conflict({ reason: "memory_full", limit: 40 }))
    ).toEqual({ key: "api.memoryFull", values: { limit: "40" } });
  });

  it("says that the fact is already stored", () => {
    expect(getMemoryErrorMessage(conflict({ reason: "fact_exists" }))).toEqual({
      key: "api.factExists",
      values: {},
    });
  });

  it("says that the chosen project is gone", () => {
    const error = new ORPCError("NOT_FOUND", {
      status: 404,
      data: { reason: "project_not_found" },
    });

    expect(getMemoryErrorMessage(error)).toEqual({
      key: "api.memoryProjectGone",
      values: {},
    });
  });

  it("leaves other errors to the caller", () => {
    expect(getMemoryErrorMessage(conflict({ reason: "other" }))).toBeNull();
    expect(getMemoryErrorMessage(new Error("offline"))).toBeNull();
  });
});
