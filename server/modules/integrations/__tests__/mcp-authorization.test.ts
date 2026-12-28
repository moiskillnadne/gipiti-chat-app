import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getIntegrationProvider,
  toMcpTarget,
} from "@/server/modules/integrations/catalog";
import { listMcpTools } from "@/server/modules/integrations/mcp-client";

const fetchMock = vi.fn<typeof fetch>();

const readSentAuthorization = async (
  target: Parameters<typeof listMcpTools>[0]
): Promise<string | null> => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", fetchMock);
  await listMcpTools(target).catch(() => null);
  const [input, init] = fetchMock.mock.calls[0] ?? [];

  return new Request(input as string, init).headers.get("authorization");
};

describe("how a service is authorised", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(["linear", "gmail", "mpstats"] as const)(
    "sends %s a bearer token",
    async (id) => {
      const target = toMcpTarget(getIntegrationProvider(id), "abc");

      expect(await readSentAuthorization(target)).toBe("Bearer abc");
    }
  );

  it("sends the scheme the service asks for", async () => {
    const provider = getIntegrationProvider("mpstats");
    const target = toMcpTarget(
      {
        ...provider,
        auth: {
          kind: "token",
          scheme: "OAuth",
          tokenPageUrl: "https://x.test",
        },
      },
      "abc"
    );

    expect(await readSentAuthorization(target)).toBe("OAuth abc");
  });
});
