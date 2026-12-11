import { beforeEach, describe, expect, it, vi } from "vitest";

const { listPublicModelPricesMock } = vi.hoisted(() => ({
  listPublicModelPricesMock: vi.fn(),
}));

vi.mock("@/server/modules/public-api/list-public-model-prices", () => ({
  listPublicModelPrices: listPublicModelPricesMock,
}));

import {
  buildDevelopersDocsMarkdown,
  buildDevelopersMarkdown,
} from "../developers";

describe("buildDevelopersMarkdown", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("POSTGRES_URL", "");
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("renders the hub with its FAQ and a link to the docs", async () => {
    const markdown = await buildDevelopersMarkdown();

    expect(markdown).toContain("# API нейросетей в России");
    expect(markdown).toContain("Нужен ли VPN");
    expect(markdown).toContain("https://gipiti.ru/developers/docs");
  });

  it("uses the first featured model and no table without prices", async () => {
    const markdown = await buildDevelopersMarkdown();

    expect(markdown).toContain('"model": "gpt-6.2-sol"');
    expect(markdown).not.toContain("| Идентификатор |");
  });

  it("adds the featured price table and the sample model with prices", async () => {
    vi.stubEnv("POSTGRES_URL", "postgres://localhost/test");
    listPublicModelPricesMock.mockResolvedValue({
      currencyCode: "RUB",
      markup: 1.5,
      rows: [
        {
          model: {
            id: "gpt-6.2-sol",
            provider: "openai",
            nameKey: "gpt-6.2-sol",
          },
          inputPerMillionMinor: 10_000,
          outputPerMillionMinor: 20_000,
        },
      ],
    });

    const markdown = await buildDevelopersMarkdown();

    expect(markdown).toContain('"model": "gpt-6.2-sol"');
    expect(markdown).toContain("| `gpt-6.2-sol` |");
  });
});

describe("buildDevelopersDocsMarkdown", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("POSTGRES_URL", "");
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("skips the price query without POSTGRES_URL and links to the page", async () => {
    const markdown = await buildDevelopersDocsMarkdown();

    expect(listPublicModelPricesMock).not.toHaveBeenCalled();
    expect(markdown).toContain("Цены временно недоступны");
    expect(markdown).toContain("insufficient_balance");
  });

  it("falls back to the link when reading the prices throws", async () => {
    vi.stubEnv("POSTGRES_URL", "postgres://localhost/test");
    listPublicModelPricesMock.mockRejectedValue(new Error("down"));

    const markdown = await buildDevelopersDocsMarkdown();

    expect(markdown).toContain("Цены временно недоступны");
  });
});
