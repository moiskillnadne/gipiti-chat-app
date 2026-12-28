import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  openCredentials,
  sealCredentials,
} from "@/server/modules/integrations/credentials";
import { sealSecret } from "@/server/modules/integrations/sealed-secret";

const OWNER = { userId: "user-1", provider: "linear" };
const CONTEXT = "connection|user-1|linear";

/** The shape of every row sealed before a token could be pasted. */
const OLD_SHAPE = {
  accessToken: "access",
  refreshToken: "refresh",
  client: { clientId: "client" },
  tokenEndpoint: "https://mcp.linear.app/token",
};

describe("the stored credentials", () => {
  beforeEach(() => {
    vi.stubEnv(
      "INTEGRATIONS_ENCRYPTION_KEY",
      randomBytes(32).toString("base64")
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("opens a value sealed without a kind as an OAuth one", () => {
    const sealed = sealSecret(JSON.stringify(OLD_SHAPE), CONTEXT);

    const credentials = openCredentials(sealed, OWNER);

    expect(credentials).toEqual(OLD_SHAPE);
    expect(credentials.kind).toBeUndefined();
  });

  it("keeps a pasted token as nothing but the token", () => {
    const stored = { kind: "token", accessToken: "pasted" } as const;

    const credentials = openCredentials(sealCredentials(stored, OWNER), OWNER);

    expect(credentials).toEqual(stored);
  });

  it("refuses a value of an unknown kind", () => {
    const sealed = sealSecret(
      JSON.stringify({ ...OLD_SHAPE, kind: "password" }),
      CONTEXT
    );

    expect(() => openCredentials(sealed, OWNER)).toThrow();
  });
});
