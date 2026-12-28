import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IntegrationConnection } from "@/server/db/schema";
import { refreshAccessToken } from "@/server/modules/integrations/access-token";

const mocks = vi.hoisted(() => ({
  markNeedsReauth: vi.fn(),
  releaseRefreshLease: vi.fn(),
}));

vi.mock("@/server/modules/integrations/queries/connections", () => ({
  commitRefreshedTokens: vi.fn(),
  getConnectionOfUser: vi.fn(),
  markNeedsReauth: mocks.markNeedsReauth,
  releaseRefreshLease: mocks.releaseRefreshLease,
  takeRefreshLease: vi.fn(() => Promise.resolve(true)),
}));
vi.mock("@/server/modules/integrations/credentials", () => ({
  openCredentials: () => ({
    accessToken: "old-access",
    refreshToken: "refresh",
    client: { clientId: "id" },
    tokenEndpoint: "https://auth.example.test/token",
  }),
  sealCredentials: vi.fn(),
}));

const connectionOf = (
  provider: IntegrationConnection["provider"]
): IntegrationConnection =>
  ({ id: "connection-1", provider, tokenVersion: 3 }) as IntegrationConnection;

const fetchMock = vi.fn<typeof fetch>();

describe.each(["invalid_client", "unauthorized_client"])(
  "a refresh answered with %s",
  (oauthError) => {
    beforeEach(() => {
      vi.clearAllMocks();
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ error: oauthError }), { status: 401 })
      );
      vi.stubGlobal("fetch", fetchMock);
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it.each(["linear", "yougile", "kaiten", "planfix", "bitrix24"] as const)(
      "asks to connect %s again, as our registered client is refused",
      async (provider) => {
        await expect(
          refreshAccessToken(connectionOf(provider))
        ).rejects.toMatchObject({ code: "needs_reauth" });
        expect(mocks.markNeedsReauth).toHaveBeenCalledWith("connection-1", 3);
      }
    );

    it.each(["gmail", "google_calendar"] as const)(
      "keeps %s connected, as our configuration is what is wrong",
      async (provider) => {
        await expect(
          refreshAccessToken(connectionOf(provider))
        ).rejects.toMatchObject({ code: "unavailable" });
        expect(mocks.markNeedsReauth).not.toHaveBeenCalled();
        expect(mocks.releaseRefreshLease).toHaveBeenCalledWith("connection-1");
      }
    );
  }
);
