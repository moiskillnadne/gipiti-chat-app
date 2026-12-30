import { describe, expect, it } from "vitest";

import type { SignInMethodsDto } from "@/client/shared/api/types";
import { buildMethodsView, listRemainingMethods } from "../sign-in-methods";

const connected = (provider: string): SignInMethodsDto["services"][number] => ({
  provider,
  email: `${provider}@example.com`,
  connectedAt: "2026-01-01T00:00:00.000Z",
});

const methods = (
  overrides: Partial<SignInMethodsDto> = {}
): SignInMethodsDto => ({
  hasPassword: true,
  email: "a@example.com",
  isEmailVerified: true,
  services: [],
  availableProviders: [],
  ...overrides,
});

describe("buildMethodsView", () => {
  it("leaves the screen as it was with a password and nothing to connect", () => {
    expect(buildMethodsView(methods()).isShown).toBe(false);
  });

  it("is shown for an account without a password", () => {
    expect(buildMethodsView(methods({ hasPassword: false })).isShown).toBe(
      true
    );
  });

  it("keeps a connected service that is switched off", () => {
    const view = buildMethodsView(methods({ services: [connected("vk")] }));

    expect(view.services).toMatchObject([
      { provider: "vk", isConnected: true, isAvailable: false },
    ]);
    expect(view.note).toEqual({ kind: "several" });
  });

  it("orders the rows and asks for no second way when there are two", () => {
    const view = buildMethodsView(
      methods({
        services: [connected("yandex")],
        availableProviders: ["vk", "yandex"],
      })
    );

    expect(view.services.map((row) => row.provider)).toEqual(["yandex", "vk"]);
    expect(view.note).toEqual({ kind: "several" });
  });

  it("marks the only way in and names the other service", () => {
    const view = buildMethodsView(
      methods({
        hasPassword: false,
        services: [connected("vk")],
        availableProviders: ["yandex", "vk"],
      })
    );

    expect(view.services[1].isLastMethod).toBe(true);
    expect(view.note).toEqual({
      kind: "last",
      provider: "vk",
      other: "yandex",
    });
  });

  it("skips an unknown service but counts it as a way in", () => {
    const view = buildMethodsView(
      methods({
        hasPassword: false,
        services: [connected("vk"), connected("mail")],
        availableProviders: ["mail"],
      })
    );

    expect(view.services).toHaveLength(1);
    expect(view.services[0].isLastMethod).toBe(false);
  });

  it.each([
    ["the password alone", true, [], "add"],
    ["the password and one service", true, ["yandex"], "several"],
    ["both services without a password", false, ["yandex", "vk"], "several"],
    ["one service alone", false, ["yandex"], "last"],
  ])("words the note for %s", (_, hasPassword, providers, kind) => {
    const view = buildMethodsView(
      methods({
        hasPassword,
        services: providers.map(connected),
        availableProviders: ["yandex", "vk"],
      })
    );

    expect(view.note?.kind).toBe(kind);
  });

  it("has no note without rows", () => {
    expect(buildMethodsView(methods()).note).toBeNull();
  });

  it("lists what stays after a disconnect", () => {
    const view = buildMethodsView(
      methods({ services: [connected("yandex"), connected("vk")] })
    );

    expect(listRemainingMethods(view, "vk")).toEqual(["password", "yandex"]);
  });
});
