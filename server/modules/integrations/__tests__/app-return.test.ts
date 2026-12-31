import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attemptKindOf,
  buildAppReturnUrl,
  openAppReturn,
  readAppReturnAddress,
  toAppStatePrefix,
} from "@/server/modules/integrations/app-return";
import { sealSecret } from "@/server/modules/integrations/sealed-secret";

const ADDRESS = "gipiti://integration";
const URL_SAFE_PATTERN = /^gipiti:\/\/integration\?code=v1\.[A-Za-z0-9_-]+$/;
const ANSWER = {
  state: "app.integration.random",
  code: "4/0Ab+c/d=",
  error: null,
  issuer: "https://accounts.google.com",
};

const readCode = (address: string): string =>
  new URL(address).searchParams.get("code") ?? "";

beforeEach(() => {
  vi.stubEnv("INTEGRATIONS_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("toAppStatePrefix", () => {
  it("gives the prefix of an address on the list", () => {
    expect(toAppStatePrefix(ADDRESS)).toBe("app.integration.");
  });

  it.each([
    `${ADDRESS}/`,
    `${ADDRESS}-evil`,
    `${ADDRESS}?next=1`,
    "gipiti://integratio",
    "GIPITI://INTEGRATION",
    "gipiti://sign-in",
    "https://gipiti.ru/integration",
    "",
  ])("refuses %j", (address) => {
    expect(toAppStatePrefix(address)).toBeNull();
  });
});

describe("readAppReturnAddress", () => {
  it("reads the address an app's state names", () => {
    expect(readAppReturnAddress("app.integration.random")).toBe(ADDRESS);
    expect(attemptKindOf("app.integration.random")).toBe("app");
  });

  it.each([
    null,
    "",
    "A_website-state",
    "app",
    "app.unknown.random",
    "app.constructor.random",
    "app.__proto__.random",
    "App.integration.random",
    "application.integration.random",
  ])("takes %j for a website's", (state) => {
    expect(readAppReturnAddress(state)).toBeNull();
    expect(attemptKindOf(state)).toBe("website");
  });
});

describe("buildAppReturnUrl", () => {
  it("seals the answer into a URL-safe code that opens again", () => {
    const address = buildAppReturnUrl(ADDRESS, ANSWER);

    expect(address).toMatch(URL_SAFE_PATTERN);
    expect(address).not.toContain("random");
    expect(openAppReturn(readCode(address))).toEqual(ANSWER);
  });

  it("answers unavailable to an answer that is too large", () => {
    const address = buildAppReturnUrl(ADDRESS, {
      ...ANSWER,
      code: "c".repeat(7000),
    });

    expect(address).toBe(`${ADDRESS}?error=unavailable`);
  });

  it("answers unavailable when nothing can be sealed", () => {
    vi.stubEnv("INTEGRATIONS_ENCRYPTION_KEY", "");

    expect(buildAppReturnUrl(ADDRESS, ANSWER)).toBe(
      `${ADDRESS}?error=unavailable`
    );
  });
});

describe("openAppReturn", () => {
  it("refuses a changed, a made up and a foreign value", () => {
    const code = readCode(buildAppReturnUrl(ADDRESS, ANSWER));
    const damaged = `${code.slice(0, 40)}${code[40] === "A" ? "B" : "A"}${code.slice(41)}`;

    expect(openAppReturn(damaged)).toBeNull();
    expect(openAppReturn(code.slice(0, 30))).toBeNull();
    expect(openAppReturn("v1.made-up")).toBeNull();
    expect(openAppReturn("made-up")).toBeNull();
    // Sealed by us, for another purpose.
    expect(
      openAppReturn(sealSecret(JSON.stringify(ANSWER), "oauth-state|hash"))
    ).toBeNull();
  });
});
