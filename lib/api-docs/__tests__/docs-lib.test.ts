import { describe, expect, it } from "vitest";

import type { ApiModelDto } from "@/client/shared/api/types";
import {
  buildCurlSnippet,
  buildSdkSnippet,
} from "@/lib/api-docs/code-snippets";
import { deriveCursorBaseUrl } from "@/lib/api-docs/cursor-base-url";
import { ERROR_ROWS } from "@/lib/api-docs/error-rows";
import messages from "@/messages/ru.server.json" with { type: "json" };
import { PUBLIC_API_ERRORS } from "@/server/modules/public-api/errors";
import { groupModelsByProvider } from "../group-models-by-provider";

const makeModel = (id: string, provider: string | null): ApiModelDto => ({
  id,
  name: id,
  provider,
  inputPricePerMillion: null,
  outputPricePerMillion: null,
});

describe("deriveCursorBaseUrl", () => {
  it.each([
    ["https://api.gipiti.ru/v1", "https://api.gipiti.ru/cursor/v1"],
    ["https://api.gipiti.ru/v1/", "https://api.gipiti.ru/cursor/v1"],
    [
      "http://localhost:3000/api/public/v1",
      "http://localhost:3000/api/public/cursor/v1",
    ],
  ])("turns %s into %s", (baseUrl, expected) => {
    // Act and Assert
    expect(deriveCursorBaseUrl(baseUrl)).toBe(expected);
  });

  it("appends the Cursor path when the address has no /v1", () => {
    // Act and Assert
    expect(deriveCursorBaseUrl("https://api.gipiti.ru/")).toBe(
      "https://api.gipiti.ru/cursor/v1"
    );
  });
});

describe("code snippets", () => {
  it("point the curl call at the base URL with the model and the key variable", () => {
    // Act
    const snippet = buildCurlSnippet("https://api.gipiti.ru/v1", "gpt-6-luna");

    // Assert
    expect(snippet).toContain("curl https://api.gipiti.ru/v1/chat/completions");
    expect(snippet).toContain('"model": "gpt-6-luna"');
    expect(snippet).toContain("$GIPITI_API_KEY");
  });

  it("set baseURL and the model in the SDK snippet and never a key", () => {
    // Act
    const snippet = buildSdkSnippet("https://api.gipiti.ru/v1", "gpt-6-luna");

    // Assert
    expect(snippet).toContain('baseURL: "https://api.gipiti.ru/v1"');
    expect(snippet).toContain('model: "gpt-6-luna"');
    expect(snippet).toContain("process.env.GIPITI_API_KEY");
    expect(snippet).not.toContain("sk-gipiti");
  });
});

describe("groupModelsByProvider", () => {
  const order = ["openai", "google", "anthropic"];

  it("follows the provider order, then unknown providers, then none", () => {
    // Arrange
    const models = [
      makeModel("none-model", null),
      makeModel("zeta-model", "zeta"),
      makeModel("claude", "anthropic"),
      makeModel("gpt", "openai"),
    ];

    // Act
    const groups = groupModelsByProvider(models, order);

    // Assert
    expect(groups.map((group) => group.provider)).toEqual([
      "openai",
      "anthropic",
      "zeta",
      null,
    ]);
  });

  it("sorts the models of a group by name", () => {
    // Arrange
    const models = [makeModel("b", "openai"), makeModel("a", "openai")];

    // Act
    const [group] = groupModelsByProvider(models, order);

    // Assert
    expect(group.models.map((model) => model.id)).toEqual(["a", "b"]);
  });

  it("gives no groups for no models", () => {
    // Act and Assert
    expect(groupModelsByProvider([], order)).toEqual([]);
  });
});

describe("ERROR_ROWS", () => {
  it("has one row per code and a text for every row", () => {
    // Arrange
    const texts = messages.apiKeys.docs.errors.rows as Record<string, string>;
    const codes = ERROR_ROWS.map((row) => row.code).filter(Boolean);

    // Assert
    expect(new Set(codes).size).toBe(codes.length);
    for (const row of ERROR_ROWS) {
      expect(texts[row.messageKey]).toBeTruthy();
    }
  });

  it("names only codes the API has, with the status the API gives them", () => {
    // Arrange
    const table: Record<string, { status: number }> = PUBLIC_API_ERRORS;

    // Act and Assert
    for (const row of ERROR_ROWS) {
      if (row.code === null) {
        continue;
      }
      expect(Object.keys(table), `unknown code ${row.code}`).toContain(
        row.code
      );
      expect(table[row.code].status, `status of ${row.code}`).toBe(row.status);
    }
  });

  it("has a row for every code a client can receive", () => {
    // Arrange: codes the API defines that the table deliberately leaves out.
    // Add a code here only with a reason; a new code fails this test until
    // someone decides between a row and an entry in this list.
    const excludedCodes: readonly string[] = [];
    const documentedCodes = new Set(ERROR_ROWS.map((row) => row.code));

    // Act
    const missingCodes = Object.keys(PUBLIC_API_ERRORS).filter(
      (code) => !(documentedCodes.has(code) || excludedCodes.includes(code))
    );

    // Assert
    expect(missingCodes).toEqual([]);
  });
});
