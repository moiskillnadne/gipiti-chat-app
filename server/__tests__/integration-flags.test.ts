import { describe, expect, it, vi } from "vitest";

import { INTEGRATION_FLAGS } from "@/server/flags";

vi.mock("server-only", () => ({}));
vi.mock("@flags-sdk/vercel", () => ({
  createVercelAdapter: () => () => ({ decide: vi.fn() }),
  vercelAdapter: () => ({ decide: vi.fn() }),
}));

describe("INTEGRATION_FLAGS", () => {
  it.each([
    ["gmail", "isGmailIntegrationEnabled"],
    ["google_calendar", "isGoogleCalendarIntegrationEnabled"],
    ["linear", "isLinearIntegrationEnabled"],
    ["yougile", "isYougileIntegrationEnabled"],
    ["kaiten", "isKaitenIntegrationEnabled"],
    ["planfix", "isPlanfixIntegrationEnabled"],
    ["bitrix24", "isBitrix24IntegrationEnabled"],
    ["mpstats", "isMpstatsIntegrationEnabled"],
    ["yandex_disk", "isYandexDiskIntegrationEnabled"],
  ] as const)(
    "switches %s by the Vercel key %s, off by default",
    (provider, key) => {
      const integrationFlag = INTEGRATION_FLAGS[provider];

      expect(integrationFlag.key).toBe(key);
      expect(integrationFlag.defaultValue).toBe(false);
    }
  );
});
