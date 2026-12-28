import { beforeEach, describe, expect, it, vi } from "vitest";

import { addIntegrationRequest } from "@/server/modules/integrations/queries/requests";
import {
  normalizeServiceName,
  requestIntegration,
} from "@/server/modules/integrations/request-integration";

vi.mock("server-only", () => ({}));
vi.mock("@/server/modules/integrations/queries/requests", () => ({
  addIntegrationRequest: vi.fn(),
}));

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("normalizeServiceName", () => {
  it.each([
    ["spaces at the ends and in a run", "  amo   CRM  ", "amo CRM"],
    [
      "line breaks and tabs",
      "1С\r\nБух\tгалтерия\rОблако",
      "1С Бух галтерия Облако",
    ],
    ["invisible characters", "amo\u200BCRM\u202E\u0000", "amoCRM"],
    ["digits only", "1", "1"],
  ])("cleans %s", (_case, raw, expected) => {
    expect(normalizeServiceName(raw)).toBe(expected);
  });

  it.each([
    ["an empty string", ""],
    ["whitespace", " \n\t "],
    ["invisible characters alone", "\u200B\u2060"],
    ["punctuation alone", "?!. - ..."],
    ["a name over 120 characters", "a".repeat(121)],
  ])("refuses %s", (_case, raw) => {
    expect(normalizeServiceName(raw)).toBeNull();
  });

  it("counts characters, not UTF-16 units, up to 120", () => {
    const name = `${"𝔸".repeat(119)}a`;

    expect(normalizeServiceName(`  ${name}  `)).toBe(name);
  });
});

describe("requestIntegration", () => {
  it("stores the cleaned name", async () => {
    const result = await requestIntegration({
      userId: USER_ID,
      serviceName: " amoCRM\n",
      isWithinLimit: async () => true,
    });

    expect(result).toEqual({ kind: "recorded" });
    expect(addIntegrationRequest).toHaveBeenCalledWith(USER_ID, "amoCRM");
  });

  it("spends no attempt on a name it refuses", async () => {
    const isWithinLimit = vi.fn(async () => true);

    const result = await requestIntegration({
      userId: USER_ID,
      serviceName: "...",
      isWithinLimit,
    });

    expect(result).toEqual({ kind: "invalid_name" });
    expect(isWithinLimit).not.toHaveBeenCalled();
    expect(addIntegrationRequest).not.toHaveBeenCalled();
  });

  it("stores nothing past the limit", async () => {
    const result = await requestIntegration({
      userId: USER_ID,
      serviceName: "amoCRM",
      isWithinLimit: async () => false,
    });

    expect(result).toEqual({ kind: "rate_limited" });
    expect(addIntegrationRequest).not.toHaveBeenCalled();
  });
});
