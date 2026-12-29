import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { listPublicModelPricesMock } = vi.hoisted(() => ({
  listPublicModelPricesMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("@/server/modules/public-api/list-public-model-prices", () => ({
  listPublicModelPrices: listPublicModelPricesMock,
}));
vi.mock("@/server/api/v1/_mappers/api-model", () => ({
  toApiModelListDto: () => ({ markup: 1.5, items: [{ id: "gpt-6-luna" }] }),
}));

import { loadPublicPrices } from "../load-public-prices";

describe("loadPublicPrices", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("POSTGRES_URL", "postgres://localhost/test");
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the models and the ruble exponent", async () => {
    listPublicModelPricesMock.mockResolvedValue({
      currencyCode: "RUB",
      markup: 1.5,
      rows: [],
    });

    const result = await loadPublicPrices();

    expect(result).toEqual({ models: [{ id: "gpt-6-luna" }], minorUnits: 2 });
  });

  it("returns null without querying when POSTGRES_URL is unset", async () => {
    vi.stubEnv("POSTGRES_URL", "");

    const result = await loadPublicPrices();

    expect(result).toBeNull();
    expect(listPublicModelPricesMock).not.toHaveBeenCalled();
  });

  it("returns null when the list has no prices", async () => {
    listPublicModelPricesMock.mockResolvedValue({
      currencyCode: null,
      markup: 1.5,
      rows: [],
    });

    expect(await loadPublicPrices()).toBeNull();
  });

  it("returns null when the catalog is unreadable", async () => {
    listPublicModelPricesMock.mockResolvedValue(null);

    expect(await loadPublicPrices()).toBeNull();
  });

  it("returns null and logs when reading throws", async () => {
    listPublicModelPricesMock.mockRejectedValue(new Error("boom"));

    const result = await loadPublicPrices();

    expect(result).toBeNull();
    expect(console.error).toHaveBeenCalled();
  });

  it.each([
    ["the read throws", (): Promise<never> => Promise.reject(new Error("x"))],
    ["the catalog is unreadable", (): Promise<null> => Promise.resolve(null)],
  ])("throws while revalidating when %s", async (_label, read) => {
    vi.stubEnv("NODE_ENV", "production");
    listPublicModelPricesMock.mockImplementation(read);

    await expect(loadPublicPrices()).rejects.toThrow(
      "No prices while revalidating"
    );
  });

  it("returns null while building", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    listPublicModelPricesMock.mockResolvedValue(null);

    expect(await loadPublicPrices()).toBeNull();
  });
});
