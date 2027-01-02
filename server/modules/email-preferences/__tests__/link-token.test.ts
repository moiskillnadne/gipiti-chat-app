import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createLinkToken,
  verifyLinkToken,
} from "@/server/modules/email-preferences/link-token";

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const BASE64_URL = /^[A-Za-z0-9_-]+$/;

const secret = vi.hoisted(() => ({ value: "first-secret" }));

vi.mock("@/server/modules/auth/secret", () => ({
  getAuthSecret: () => secret.value,
}));

const unsubscribeToken = (): string =>
  createLinkToken({ userId: USER_ID, purpose: "unsubscribe" });

describe("link tokens", () => {
  afterEach(() => {
    secret.value = "first-secret";
  });

  it.each(["unsubscribe", "subscribe"] as const)(
    "reads back the user and the purpose %s",
    (purpose) => {
      const token = createLinkToken({ userId: USER_ID, purpose });

      expect(verifyLinkToken(token)).toEqual({ userId: USER_ID, purpose });
      expect(token).toMatch(BASE64_URL);
    }
  );

  it("refuses a token with any byte changed", () => {
    const bytes = Buffer.from(unsubscribeToken(), "base64url");

    const accepted = [...bytes.keys()].filter((index) => {
      const tampered = Buffer.from(bytes);
      tampered[index] ^= 1;
      return verifyLinkToken(tampered.toString("base64url")) !== null;
    });

    expect(accepted).toEqual([]);
  });

  it("refuses a purpose rewritten to the other one", () => {
    const bytes = Buffer.from(unsubscribeToken(), "base64url");
    bytes[1] = 2;

    expect(verifyLinkToken(bytes.toString("base64url"))).toBeNull();
  });

  it("refuses a token signed with another secret", () => {
    const token = unsubscribeToken();
    secret.value = "second-secret";

    expect(verifyLinkToken(token)).toBeNull();
  });

  it.each([
    ["nothing", ""],
    ["garbage", "not a token"],
    ["a short string", "AAAA"],
    ["zeros of the right length", Buffer.alloc(50).toString("base64url")],
  ])("refuses %s", (_name, token) => {
    expect(verifyLinkToken(token)).toBeNull();
  });

  it("refuses characters the decoder would skip", () => {
    expect(verifyLinkToken(`${unsubscribeToken()}!`)).toBeNull();
  });

  it("does not make a token for something that is not a user id", () => {
    expect(() =>
      createLinkToken({ userId: "someone", purpose: "subscribe" })
    ).toThrow();
  });
});
