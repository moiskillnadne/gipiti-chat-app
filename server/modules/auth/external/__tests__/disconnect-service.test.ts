import { beforeEach, describe, expect, it, vi } from "vitest";

import { disconnectService } from "@/server/modules/auth/external/account/disconnect-service";

const { rows, deleteIdentities } = vi.hoisted(() => ({
  rows: { account: {} as object, connected: [] as object[] },
  deleteIdentities: vi.fn(),
}));

vi.mock("@/server/modules/auth/external/queries/user-identities", () => ({
  deleteIdentities,
}));
// The account is read `for update`, the identities without.
vi.mock("@/server/db/connection", () => ({
  db: {
    transaction: (work: (tx: unknown) => unknown) =>
      work({
        select: () => ({
          from: () => ({
            where: () =>
              Object.assign(Promise.resolve(rows.connected), {
                for: () => Promise.resolve([rows.account]),
              }),
          }),
        }),
      }),
  },
}));

beforeEach(() => vi.clearAllMocks());

describe("disconnectService", () => {
  it.each([
    ["the only service and no password", null, ["vk"], "last_method"],
    ["the only service beside a password", "hash", ["vk"], "disconnected"],
    ["one of two services", null, ["vk", "yandex"], "disconnected"],
    ["a service that is not connected", null, ["yandex"], "disconnected"],
  ])("with %s answers %#", async (_case, password, providers, status) => {
    rows.account = { password };
    rows.connected = providers.map((provider) => ({ provider }));

    expect(await disconnectService("user-1", "vk")).toEqual({ status });
    expect(deleteIdentities).toHaveBeenCalledTimes(
      status === "disconnected" && providers.includes("vk") ? 1 : 0
    );
  });

  it("knows no other service", async () => {
    expect(await disconnectService("user-1", "google")).toEqual({
      status: "unknown_service",
    });
  });
});
