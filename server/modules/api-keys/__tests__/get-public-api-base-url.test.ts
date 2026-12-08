import { afterEach, describe, expect, it, vi } from "vitest";

import { getPublicApiBaseUrl } from "@/server/modules/api-keys/get-public-api-base-url";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getPublicApiBaseUrl", () => {
  it("uses PUBLIC_API_BASE_URL when it is set, without a trailing slash", () => {
    // Arrange
    vi.stubEnv("PUBLIC_API_BASE_URL", "https://api.gipiti.ru/v1/");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://gipiti.ru");

    // Act / Assert
    expect(getPublicApiBaseUrl()).toBe("https://api.gipiti.ru/v1");
  });

  it("falls back to the app URL plus the public API path", () => {
    // Arrange
    vi.stubEnv("PUBLIC_API_BASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://preview.gipiti.test/");

    // Act / Assert
    expect(getPublicApiBaseUrl()).toBe(
      "https://preview.gipiti.test/api/public/v1"
    );
  });

  it("falls back to the production site when neither is set", () => {
    // Arrange
    vi.stubEnv("PUBLIC_API_BASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");

    // Act / Assert
    expect(getPublicApiBaseUrl()).toBe("https://gipiti.ru/api/public/v1");
  });
});
