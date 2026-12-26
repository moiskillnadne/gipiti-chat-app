import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/cron/memory/route";
import { runMemoryPasses } from "@/server/modules/memory/run-memory-passes";

vi.mock("@/server/http/is-memory-enabled", () => ({
  isMemoryEnabledForUser: vi.fn(),
}));
vi.mock("@/server/http/rate-limit", () => ({
  checkMemoryPassRateLimit: vi.fn(),
}));
vi.mock("@/server/modules/memory/extract-memory", () => ({
  extractMemory: vi.fn(),
}));
vi.mock("@/server/modules/memory/run-memory-passes", () => ({
  runMemoryPasses: vi.fn(async () => ({ claimed: 2 })),
}));

const call = (authorization?: string): Promise<Response> =>
  GET(
    new Request("http://localhost/api/cron/memory", {
      headers: authorization ? { authorization } : {},
    })
  );

describe("GET /api/cron/memory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", "cron-secret");
  });

  afterEach(() => vi.unstubAllEnvs());

  it.each([undefined, "Bearer wrong"])("answers 401 for %s", async (header) => {
    const response = await call(header);

    expect(response.status).toBe(401);
    expect(runMemoryPasses).not.toHaveBeenCalled();
  });

  it("runs the passes with the secret", async () => {
    const response = await call("Bearer cron-secret");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ claimed: 2 });
    expect(runMemoryPasses).toHaveBeenCalledOnce();
  });
});
