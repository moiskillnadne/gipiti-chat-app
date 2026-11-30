import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getTransactionsWithChats: vi.fn(),
  getUsageSummary: vi.fn(),
  recordLegacyHit: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/modules/auth/next-auth", () => ({ auth: mocks.auth }));
vi.mock("@/server/http/legacy-hit", () => ({
  recordLegacyHit: mocks.recordLegacyHit,
}));
vi.mock("@/server/modules/billing/queries/transactions", () => ({
  getTransactionsWithChats: mocks.getTransactionsWithChats,
  getUsageSummary: mocks.getUsageSummary,
}));

import { GET } from "../route";

const createRequest = (): Request =>
  new Request("http://localhost/api/transactions?limit=20&offset=0");

describe("GET /api/transactions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue(null);
    mocks.getTransactionsWithChats.mockResolvedValue({
      transactions: [],
      total: 0,
    });
    mocks.getUsageSummary.mockResolvedValue(null);
  });

  it("counts a signed-in call as one legacy hit", async () => {
    // Arrange
    mocks.auth.mockResolvedValue({ user: { id: "user-1" } });

    // Act
    const response = await GET(createRequest());

    // Assert
    expect(response.status).toBe(200);
    expect(mocks.recordLegacyHit).toHaveBeenCalledExactlyOnceWith(
      "GET /api/transactions"
    );
  });

  it("does not count a signed-out call", async () => {
    // Act
    const response = await GET(createRequest());

    // Assert
    expect(response.status).toBe(401);
    expect(mocks.recordLegacyHit).not.toHaveBeenCalled();
  });
});
