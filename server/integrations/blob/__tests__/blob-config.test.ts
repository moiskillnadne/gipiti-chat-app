import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const silence = (): void => {
  // intentionally empty
};

const loadGetUploadFrontUrl = async () =>
  (await import("@/server/integrations/blob/blob-config")).getUploadFrontUrl;

beforeEach(() => {
  // A fresh module per test resets the warn-once flag.
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("getUploadFrontUrl", () => {
  it.each([
    ["unset", undefined],
    ["blank", "   "],
  ])(
    "is null when the variable is %s, without a warning",
    async (_case, value) => {
      // Arrange
      vi.stubEnv("BLOB_UPLOAD_FRONT_URL", value);
      const warn = vi.spyOn(console, "warn").mockImplementation(silence);
      const getUploadFrontUrl = await loadGetUploadFrontUrl();

      // Act
      const frontUrl = getUploadFrontUrl();

      // Assert
      expect(frontUrl).toBeNull();
      expect(warn).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["https://gipiti.ru/_blob-upload", "https://gipiti.ru/_blob-upload"],
    ["https://gipiti.ru/_blob-upload/", "https://gipiti.ru/_blob-upload"],
    ["https://gipiti.ru/_blob-upload///", "https://gipiti.ru/_blob-upload"],
    ["  https://gipiti.ru/_blob-upload  ", "https://gipiti.ru/_blob-upload"],
    ["https://upload.example.com", "https://upload.example.com"],
    ["https://upload.example.com/", "https://upload.example.com"],
    [
      "https://gipiti.ru:8443/_blob-upload",
      "https://gipiti.ru:8443/_blob-upload",
    ],
    ["HTTPS://GIPITI.RU/_blob-upload", "https://gipiti.ru/_blob-upload"],
  ])("accepts %j as %j", async (value, expected) => {
    // Arrange
    vi.stubEnv("BLOB_UPLOAD_FRONT_URL", value);
    const getUploadFrontUrl = await loadGetUploadFrontUrl();

    // Act
    const frontUrl = getUploadFrontUrl();

    // Assert
    expect(frontUrl).toBe(expected);
  });

  it.each([
    ["an http URL", "http://gipiti.ru/_blob-upload"],
    ["garbage", "not a url"],
    ["a query", "https://gipiti.ru/_blob-upload?x=1"],
    ["a hash", "https://gipiti.ru/_blob-upload#x"],
    ["credentials", "https://user:secret@gipiti.ru/_blob-upload"],
  ])(
    "refuses %s and warns without printing the value",
    async (_case, value) => {
      // Arrange
      vi.stubEnv("BLOB_UPLOAD_FRONT_URL", value);
      const warn = vi.spyOn(console, "warn").mockImplementation(silence);
      const getUploadFrontUrl = await loadGetUploadFrontUrl();

      // Act
      const frontUrl = getUploadFrontUrl();

      // Assert
      expect(frontUrl).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain("[BlobUpload]");
      expect(String(warn.mock.calls[0][0])).not.toContain("secret");
      expect(String(warn.mock.calls[0][0])).not.toContain(value);
    }
  );

  it("warns once per process", async () => {
    // Arrange
    vi.stubEnv("BLOB_UPLOAD_FRONT_URL", "http://gipiti.ru/x");
    const warn = vi.spyOn(console, "warn").mockImplementation(silence);
    const getUploadFrontUrl = await loadGetUploadFrontUrl();

    // Act
    getUploadFrontUrl();
    getUploadFrontUrl();

    // Assert
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
