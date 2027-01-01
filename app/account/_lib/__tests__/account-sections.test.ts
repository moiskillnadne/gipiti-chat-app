import { describe, expect, it } from "vitest";

import {
  type AccountSectionContext,
  buildAccountSectionGroups,
  type IntegrationsRowData,
  type MemoryRowData,
} from "@/app/account/_lib/account-sections";
import type { ApiCardData } from "@/app/account/_lib/load-api-card-data";
import type { SubscriptionDto } from "@/client/shared/api/types";
import { createTranslator } from "@/lib/i18n/format";
import messages from "@/messages/ru.json" with { type: "json" };

const t = createTranslator(messages, "account");

const subscriptionIn = (state: string): SubscriptionDto =>
  ({
    state,
    currentPeriodEnd: "2027-01-14T09:00:00.000Z",
  }) as SubscriptionDto;

const apiKeysWith = (overrides: Partial<ApiCardData>): ApiCardData => ({
  activeKeyCount: 2,
  unmetThresholdText: null,
  ...overrides,
});

const rowsFor = (context: Partial<AccountSectionContext>) =>
  buildAccountSectionGroups({
    subscription: null,
    apiKeys: null,
    spending: null,
    memory: { memories: null },
    integrations: null,
    isInviteEnabled: false,
    isAppPageOffered: false,
    now: new Date("2026-12-26T09:00:00.000Z"),
    t,
    ...context,
  });

const rowOf = (context: Partial<AccountSectionContext>, id: string) =>
  rowsFor(context)
    .flat()
    .find((row) => row.id === id);

describe("buildAccountSectionGroups", () => {
  it("groups the rows and hides API keys when they are off", () => {
    // Act
    const ids = rowsFor({}).map((group) => group.map(({ id }) => id));

    // Assert
    expect(ids).toEqual([
      ["subscription", "spending"],
      ["memory"],
      ["security", "help"],
    ]);
  });

  it("shows the app's row between sign-in and help when the page is offered", () => {
    // Act
    const group = rowsFor({ isAppPageOffered: true }).at(-1) ?? [];

    // Assert
    expect(group.map(({ id }) => id)).toEqual(["security", "app", "help"]);
    expect(group[1]).toMatchObject({
      href: "/app",
      value: { text: "для Android" },
    });
  });

  it("shows API keys in their own group when they are on", () => {
    // Act
    const ids = rowsFor({ apiKeys: apiKeysWith({}) }).map((group) =>
      group.map(({ id }) => id)
    );

    // Assert
    expect(ids).toEqual([
      ["subscription", "spending"],
      ["memory", "apiKeys"],
      ["security", "help"],
    ]);
  });

  it("puts the invite row after spending when the program is on", () => {
    // Act
    const groups = rowsFor({ isInviteEnabled: true });
    const row = rowOf({ isInviteEnabled: true }, "invite");

    // Assert
    expect(groups[0]?.map(({ id }) => id)).toEqual([
      "subscription",
      "spending",
      "invite",
    ]);
    expect(row).toMatchObject({
      href: "/account/invite",
      segment: "invite",
      value: { text: "по 15%" },
    });
  });

  it("leads to the API keys page of the account", () => {
    // Act
    const row = rowOf({ apiKeys: apiKeysWith({}) }, "apiKeys");

    // Assert
    expect(row?.href).toBe("/account/api-keys");
  });

  it.each([
    ["active", "продлится 14 января", "14 января"],
    ["cancelled", "доступ до 14 января", undefined],
    ["past_due", "платёж не прошёл", undefined],
    ["none", "не подключена", undefined],
    ["a_new_state", "не подключена", undefined],
  ])("describes a %s subscription", (state, text, shortText) => {
    // Act
    const row = rowOf({ subscription: subscriptionIn(state) }, "subscription");

    // Assert
    expect(row?.value?.text).toBe(text);
    expect(row?.value?.shortText).toBe(shortText);
    expect(row?.href).toBe("/account/subscription");
  });

  it("announces no date in the past for a late renewal", () => {
    // Act
    const row = rowOf(
      {
        subscription: subscriptionIn("active"),
        now: new Date("2027-01-15T00:00:00.000Z"),
      },
      "subscription"
    );

    // Assert
    expect(row?.value).toEqual({ text: "ждём продления" });
  });

  it("marks a failed payment as danger", () => {
    // Act
    const row = rowOf(
      { subscription: subscriptionIn("past_due") },
      "subscription"
    );

    // Assert
    expect(row?.value?.tone).toBe("danger");
  });

  it.each([
    [0, "нет ключей"],
    [1, "1 активный"],
    [2, "2 активных"],
    [5, "5 активных"],
    [11, "11 активных"],
    [21, "21 активный"],
  ])("counts %i active keys in Russian", (count, text) => {
    // Act
    const row = rowOf(
      { apiKeys: apiKeysWith({ activeKeyCount: count }) },
      "apiKeys"
    );

    // Assert
    expect(row?.value?.text).toBe(text);
  });

  it("names the payment threshold while it is not met", () => {
    // Arrange: no purchase progress, as for an unverified email.
    const apiKeys = apiKeysWith({
      activeKeyCount: 0,
      unmetThresholdText: "500 ₽",
    });

    // Act
    const row = rowOf({ apiKeys }, "apiKeys");

    // Assert
    expect(row?.value?.text).toBe("после оплат от 500 ₽");
  });

  it.each([
    ["active", "продлится 1 января"],
    ["cancelled", "доступ до 1 января"],
  ])("dates a %s subscription in Moscow", (state, text) => {
    // Arrange
    const subscription = {
      state,
      currentPeriodEnd: "2029-12-31T22:00:00.000Z",
    } as SubscriptionDto;

    // Act
    const row = rowOf({ subscription }, "subscription");

    // Assert
    expect(row?.value?.text).toBe(text);
  });

  const memoryWith = (
    accountCount: number,
    projectCounts: number[] = [],
    isEnabled = true
  ): MemoryRowData => ({
    memories: {
      account: { isEnabled, factCount: accountCount },
      projects: projectCounts.map((factCount, index) => ({
        projectId: `project-${index}`,
        isEnabled: true,
        factCount,
      })),
    },
  });

  it("puts memory above API keys and leads to its section", () => {
    // Act
    const groups = rowsFor({
      memory: memoryWith(0),
      apiKeys: apiKeysWith({}),
    });

    // Assert
    expect(groups[1]?.map(({ id }) => id)).toEqual(["memory", "apiKeys"]);
    expect(groups[1]?.[0]?.href).toBe("/account/memory");
    expect(groups[1]?.[0]?.segment).toBe("memory");
  });

  it.each([
    [memoryWith(0), "пока пусто"],
    [memoryWith(0, [], false), "выключена"],
    [memoryWith(1, [], false), "1 факт"],
    [memoryWith(1, [1]), "2 факта"],
    [memoryWith(0, [3, 2]), "5 фактов"],
    [memoryWith(10, [1]), "11 фактов"],
    [memoryWith(12), "12 фактов"],
    [memoryWith(20, [1]), "21 факт"],
  ])("counts the facts of every memory (%#)", (memory, text) => {
    // Act
    const row = rowOf({ memory }, "memory");

    // Assert
    expect(row?.value?.text).toBe(text);
  });

  it("keeps the memory row when its list could not be read", () => {
    // Act
    const row = rowOf({ memory: { memories: null } }, "memory");

    // Assert
    expect(row?.value).toBeNull();
  });

  const integrationsWith = (
    statuses: string[],
    state = "available"
  ): IntegrationsRowData => ({
    integrations: {
      items: statuses.map((status, index) => ({
        provider: `service-${index}`,
        status,
      })),
      access: { state },
    } as NonNullable<IntegrationsRowData["integrations"]>,
  });

  it("has no integrations row while they are off for the user", () => {
    // Act
    const row = rowOf({ integrations: null }, "integrations");

    // Assert
    expect(row).toBeUndefined();
  });

  it("puts integrations between memory and API keys", () => {
    // Act
    const groups = rowsFor({
      memory: memoryWith(0),
      integrations: integrationsWith([]),
      apiKeys: apiKeysWith({}),
    });

    // Assert
    expect(groups[1]?.map(({ id }) => id)).toEqual([
      "memory",
      "integrations",
      "apiKeys",
    ]);
    expect(groups[1]?.[1]?.href).toBe("/account/integrations");
    expect(groups[1]?.[1]?.segment).toBe("integrations");
  });

  it.each([
    [[], "available", "не подключены"],
    [["not_connected"], "available", "не подключены"],
    [["not_connected"], "purchase_required", "после первой оплаты"],
    [["connected"], "purchase_required", "1 подключён"],
    [["connected", "not_connected"], "available", "1 подключён"],
    [["connected", "connected"], "available", "2 подключены"],
    [new Array(5).fill("connected"), "available", "5 подключено"],
    [new Array(11).fill("connected"), "available", "11 подключено"],
    [new Array(21).fill("connected"), "available", "21 подключён"],
  ])("says what is connected (%#)", (statuses, state, text) => {
    // Arrange
    const integrations = integrationsWith(statuses, state);

    // Act
    const row = rowOf({ integrations }, "integrations");

    // Assert
    expect(row?.value).toEqual({ text });
  });

  it("says that access ended before counting what still works", () => {
    // Arrange
    const integrations = integrationsWith(["connected", "needs_reauth"]);

    // Act
    const row = rowOf({ integrations }, "integrations");

    // Assert
    expect(row?.value).toEqual({
      text: "доступ закончился",
      tone: "danger",
    });
  });

  it("keeps the integrations row when its list could not be read", () => {
    // Act
    const row = rowOf({ integrations: { integrations: null } }, "integrations");

    // Assert
    expect(row?.value).toBeNull();
  });

  it("leaves a value that could not be read empty", () => {
    // Act
    const context = { apiKeys: apiKeysWith({ activeKeyCount: null }) };

    // Assert
    expect(rowOf(context, "apiKeys")?.value).toBeNull();
    expect(rowOf(context, "spending")?.value).toBeNull();
  });
});
