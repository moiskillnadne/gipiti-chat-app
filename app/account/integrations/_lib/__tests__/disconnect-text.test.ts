import { describe, expect, it } from "vitest";

import { buildDisconnectText } from "@/app/account/integrations/_lib/disconnect-text";
import type { IntegrationDto } from "@/client/shared/api/types";
import { getTranslations } from "@/lib/i18n/translate";
import {
  getIntegrationProvider,
  isAccessKeptAfterDisconnect,
} from "@/server/modules/integrations/catalog";

const t = await getTranslations("integrations");

const LEAVING: IntegrationDto = {
  provider: "mpstats",
  name: "MPStats",
  status: "active",
  accountLabel: null,
  connectedAt: null,
  connectMethod: "token",
  tokenPageUrl: "https://mpstats.io/",
  isAccessKeptAfterDisconnect: true,
};

describe("buildDisconnectText", () => {
  it("says the access stays where only our copy is deleted", () => {
    expect(buildDisconnectText(t, LEAVING)).toBe(
      "Модель больше не сможет обращаться к сервису. То, что уже есть в чатах, останется. Сам доступ останется действовать, пока вы не отзовёте его в MPStats."
    );
  });

  it("says nothing of it where the access is ended", () => {
    const text = buildDisconnectText(t, {
      ...LEAVING,
      isAccessKeptAfterDisconnect: false,
    });

    expect(text).not.toContain("Сам доступ");
  });

  it.each([
    ["mpstats", true],
    ["kaiten", true],
    ["bitrix24", true],
    ["linear", false],
    ["yougile", false],
    ["planfix", false],
    ["gmail", false],
    ["google_calendar", false],
  ] as const)("knows that %s keeps the access: %s", (id, isKept) => {
    expect(isAccessKeptAfterDisconnect(getIntegrationProvider(id))).toBe(
      isKept
    );
  });
});
