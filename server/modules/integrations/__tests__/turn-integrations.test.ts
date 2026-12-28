import { beforeEach, describe, expect, it, vi } from "vitest";

import type { IntegrationProviderId } from "@/server/modules/integrations/catalog";
import { listTurnIntegrations } from "@/server/modules/integrations/turn-integrations";

const mocks = vi.hoisted(() => ({
  listConnections: vi.fn(),
  getAccess: vi.fn(),
}));

vi.mock("@/server/modules/integrations/queries/connections", () => ({
  listConnectionsOfUser: mocks.listConnections,
}));
vi.mock("@/server/modules/integrations/get-integration-access", () => ({
  getIntegrationAccess: mocks.getAccess,
}));

const listWith = (enabled: IntegrationProviderId[]) =>
  listTurnIntegrations({
    userId: "user-1",
    enabledProviders: new Set(enabled),
  });

describe("listTurnIntegrations", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.listConnections.mockResolvedValue([
      { provider: "gmail" },
      { provider: "linear" },
    ]);
    mocks.getAccess.mockResolvedValue("available");
  });

  it("leaves out a connected service that is switched off", async () => {
    // Act
    const services = await listWith(["linear", "google_calendar"]);

    // Assert
    expect(services.map(({ provider }) => provider)).toEqual(["linear"]);
  });

  it("reads nothing when no service is enabled", async () => {
    // Act
    const services = await listWith([]);

    // Assert
    expect(services).toEqual([]);
    expect(mocks.listConnections).not.toHaveBeenCalled();
  });

  it("asks nothing about access when only switched-off services are connected", async () => {
    // Act
    const services = await listWith(["google_calendar"]);

    // Assert
    expect(services).toEqual([]);
    expect(mocks.getAccess).not.toHaveBeenCalled();
  });
});
