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
    expect(providers).toEqual({ providers: ["yandex"], isOff: false });
    expect(console.error).not.toHaveBeenCalled();
  });

  it("tells services that are off from a read that said nothing", async () => {
    // Arrange
    readProviders.mockResolvedValue([]);

    // Act and assert
    await expect(loadSignInProviders()).resolves.toEqual({
      providers: [],
      isOff: true,
    });
  });

  it("offers none and says so when the read is slow", async () => {
    // Arrange
    readProviders.mockReturnValue(new Promise(vi.fn()));

    // Act
    const loading = loadSignInProviders();
    await vi.advanceTimersByTimeAsync(PROVIDERS_TIMEOUT_MS);

    // Assert
    await expect(loading).resolves.toEqual({ providers: [], isOff: false });
    expect(console.error).toHaveBeenCalledOnce();
  });
});

describe("loadSignInProviders behind the page's own read", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(vi.fn());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    readProviders.mockReset();
  });

  it("starts the limit only after the page stopped waiting", async () => {
    // Arrange
    const page = Promise.withResolvers<void>();
    const read = Promise.withResolvers<["vk"]>();
    readProviders.mockReturnValue(read.promise);
    const loading = loadSignInProviders(page.promise);

    // Act: the page waits far longer than the limit, then the read answers.
    await vi.advanceTimersByTimeAsync(PROVIDERS_TIMEOUT_MS * 4);
    page.resolve();
    await vi.advanceTimersByTimeAsync(PROVIDERS_TIMEOUT_MS - 1);
    read.resolve(["vk"]);

    // Assert
    await expect(loading).resolves.toEqual({
      providers: ["vk"],
      isOff: false,
    });
    expect(console.error).not.toHaveBeenCalled();
  });

  it("leaves no timer when the services answer first", async () => {
    // Arrange
    const page = Promise.withResolvers<void>();
    readProviders.mockResolvedValue(["yandex"]);

    // Act
    const providers = await loadSignInProviders(page.promise);
    page.resolve();
    await vi.advanceTimersByTimeAsync(0);

    // Assert
    expect(providers).toEqual({ providers: ["yandex"], isOff: false });
    expect(vi.getTimerCount()).toBe(0);
  });
});
