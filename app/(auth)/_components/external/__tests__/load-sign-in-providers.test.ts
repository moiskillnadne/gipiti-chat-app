import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  loadSignInProviders,
  PROVIDERS_TIMEOUT_MS,
} from "@/app/(auth)/_components/external/load-sign-in-providers";
import { getAvailableExternalProviders } from "@/server/modules/auth/external/configuration";

vi.mock("@/server/modules/auth/external/configuration", () => ({
  getAvailableExternalProviders: vi.fn(),
}));

const readProviders = vi.mocked(getAvailableExternalProviders);

describe("loadSignInProviders", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(vi.fn());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    readProviders.mockReset();
  });

  it("offers the services that are on", async () => {
    // Arrange
    readProviders.mockResolvedValue(["yandex"]);

    // Act
    const providers = await loadSignInProviders();

    // Assert
    expect(providers).toEqual(["yandex"]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("offers none and says so when the read is slow", async () => {
    // Arrange
    readProviders.mockReturnValue(new Promise(vi.fn()));

    // Act
    const loading = loadSignInProviders();
    await vi.advanceTimersByTimeAsync(PROVIDERS_TIMEOUT_MS);

    // Assert
    await expect(loading).resolves.toEqual([]);
    expect(console.error).toHaveBeenCalledOnce();
  });
});
