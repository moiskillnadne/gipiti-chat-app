import { beforeEach, describe, expect, it, vi } from "vitest";

const { getGatewayCatalogMock, getLatestFxRateMock, listModelPricesMock } =
  vi.hoisted(() => ({
    getGatewayCatalogMock: vi.fn(),
    getLatestFxRateMock: vi.fn(),
    listModelPricesMock: vi.fn(),
  }));

vi.mock("@/server/integrations/ai-gateway/catalog", () => ({
  getGatewayCatalog: getGatewayCatalogMock,
}));
vi.mock("@/server/modules/billing/fx", () => ({
  getLatestFxRate: getLatestFxRateMock,
}));
vi.mock("@/server/modules/public-api/list-model-prices", () => ({
  listModelPrices: listModelPricesMock,
}));

import { listPublicModelPrices } from "../list-public-model-prices";

describe("listPublicModelPrices", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("prices the catalog in rubles with the cached rate", async () => {
    const catalog = { models: [] };
    const priceList = { currencyCode: "RUB", markup: 1.5, rows: [] };
    getGatewayCatalogMock.mockResolvedValue(catalog);
    getLatestFxRateMock.mockResolvedValue(95);
    listModelPricesMock.mockReturnValue(priceList);

    const result = await listPublicModelPrices();

    expect(getLatestFxRateMock).toHaveBeenCalledWith("RUB");
    expect(listModelPricesMock).toHaveBeenCalledWith({
      catalog,
      currencyCode: "RUB",
      pricing: { minorUnits: 2, fxRate: 95 },
    });
    expect(result).toBe(priceList);
  });

  it("returns null when the catalog cannot be read", async () => {
    getGatewayCatalogMock.mockResolvedValue(null);
    getLatestFxRateMock.mockResolvedValue(95);

    const result = await listPublicModelPrices();

    expect(result).toBeNull();
    expect(listModelPricesMock).not.toHaveBeenCalled();
  });

  it("lets an error through", async () => {
    getGatewayCatalogMock.mockResolvedValue({});
    getLatestFxRateMock.mockRejectedValue(new Error("db down"));

    await expect(listPublicModelPrices()).rejects.toThrow("db down");
  });
});
