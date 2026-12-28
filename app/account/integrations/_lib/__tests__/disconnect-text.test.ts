import { describe, expect, it } from "vitest";

import { buildDisconnectText } from "@/app/account/integrations/_lib/disconnect-text";
import type { IntegrationDto } from "@/client/shared/api/types";
import { getTranslations } from "@/lib/i18n/translate";

const t = await getTranslations("integrations");

const LEAVING: IntegrationDto = {
  provider: "mpstats",
  name: "MPStats",
  status: "active",
  accountLabel: null,
  connectedAt: null,
  connectMethod: "token",
  tokenPageUrl: "https://mpstats.io/",
  accessAfterDisconnect: "kept",
};

describe("buildDisconnectText", () => {
  it("says the access stays where only our copy is deleted", () => {
    expect(buildDisconnectText(t, LEAVING)).toBe(
      "Модель больше не сможет обращаться к сервису. То, что уже есть в чатах, останется. Сам доступ останется действовать, пока вы не отзовёте его в MPStats."
    );
  });

  it("says when the access ends while the other Google service stays", () => {
    const text = buildDisconnectText(t, {
      ...LEAVING,
      provider: "gmail",
      name: "Gmail",
      accessAfterDisconnect: "kept_until_other_disconnected",
    });

    expect(text).toContain(
      "Доступ в Google закончится, когда вы отключите и второй сервис Google."
    );
    expect(text).not.toContain("Сам доступ");
  });

  it("says nothing of it where the access is ended", () => {
    const text = buildDisconnectText(t, {
      ...LEAVING,
      accessAfterDisconnect: "ended",
    });

    expect(text).toBe(
      "Модель больше не сможет обращаться к сервису. То, что уже есть в чатах, останется."
    );
  });
});

describe("buildDisconnectText for Yandex Disk", () => {
  it("sends the user to Yandex ID, not to the service", () => {
    const text = buildDisconnectText(t, {
      ...LEAVING,
      provider: "yandex_disk",
      name: "Яндекс Диск",
    });

    expect(text).toContain(
      "Сам доступ останется действовать, пока вы не отзовёте его в Яндекс ID."
    );
    expect(text).not.toContain("в Яндекс Диск");
  });
});
