import { describe, expect, it } from "vitest";

import { isRolledBackByServer } from "@/server/db/server-rejected-error";

const serverError = (code: string): Error =>
  Object.assign(new Error("server said no"), {
    name: "PostgresError",
    severity: "ERROR",
    code,
  });

describe("isRolledBackByServer", () => {
  it.each([
    ["a deadlock", "40P01"],
    ["a lock timeout", "55P03"],
    ["a serialization failure", "40001"],
  ])("is true for %s", (_name, code) => {
    expect(isRolledBackByServer(serverError(code))).toBe(true);
  });

  it("is false for a connection exception (class 08)", () => {
    expect(isRolledBackByServer(serverError("08006"))).toBe(false);
  });

  it("is false for Node's EPIPE, whose code also has five characters", () => {
    expect(
      isRolledBackByServer(Object.assign(new Error("write"), { code: "EPIPE" }))
    ).toBe(false);
  });

  it("is false for a plain error and for a non-error", () => {
    expect(isRolledBackByServer(new Error("boom"))).toBe(false);
    expect(isRolledBackByServer("40P01")).toBe(false);
  });

  it("is true for a server error wrapped by drizzle", () => {
    expect(
      isRolledBackByServer(
        new Error("Failed query", { cause: serverError("40P01") })
      )
    ).toBe(true);
  });
});
