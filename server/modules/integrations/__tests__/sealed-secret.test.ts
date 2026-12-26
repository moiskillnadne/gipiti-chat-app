import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isSealingConfigured,
  openSecret,
  SealedSecretError,
  sealSecret,
} from "@/server/modules/integrations/sealed-secret";

describe("sealed secrets", () => {
  beforeEach(() => {
    vi.stubEnv(
      "INTEGRATIONS_ENCRYPTION_KEY",
      randomBytes(32).toString("base64")
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("opens what it sealed and never stores the text itself", () => {
    const sealed = sealSecret("refresh-token", "user-1|gmail");

    expect(sealed).not.toContain("refresh-token");
    expect(openSecret(sealed, "user-1|gmail")).toBe("refresh-token");
  });

  it("does not open in another user's row", () => {
    const sealed = sealSecret("refresh-token", "user-1|gmail");

    expect(() => openSecret(sealed, "user-2|gmail")).toThrow(SealedSecretError);
  });

  it("does not open after a change", () => {
    const sealed = sealSecret("refresh-token", "user-1|gmail");
    const bytes = Buffer.from(sealed.slice(3), "base64");
    bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) === 0 ? 1 : 0;

    expect(() =>
      openSecret(`v1.${bytes.toString("base64")}`, "user-1|gmail")
    ).toThrow(SealedSecretError);
  });

  it.each(["", "short", Buffer.alloc(16).toString("base64")])(
    "refuses to work with the key %j",
    (key) => {
      vi.stubEnv("INTEGRATIONS_ENCRYPTION_KEY", key);

      expect(isSealingConfigured()).toBe(false);
      expect(() => sealSecret("text", "context")).toThrow(SealedSecretError);
    }
  );
});
