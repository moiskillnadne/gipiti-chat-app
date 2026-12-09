import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const VARIABLE = "TEST_FRONT_URL";
const OTHER_VARIABLE = "TEST_OTHER_FRONT_URL";

const silence = (): void => {
  // intentionally empty
};

const loadReadFrontUrl = async () =>
  (await import("@/server/http/front-url")).readFrontUrl;

beforeEach(() => {
  // A fresh module per test resets the warn-once memory.
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("readFrontUrl", () => {
  it.each([
    ["unset", undefined],
    ["blank", "   "],
  ])(
    "is null when the variable is %s, without a warning",
    async (_case, value) => {
      // Arrange
      vi.stubEnv(VARIABLE, value);
      const warn = vi.spyOn(console, "warn").mockImplementation(silence);
      const readFrontUrl = await loadReadFrontUrl();

      // Act
      const frontUrl = readFrontUrl(VARIABLE, "[Test]", "it is ignored");

      // Assert
      expect(frontUrl).toBeNull();
      expect(warn).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["https://gipiti.ru/_ai-gateway", "https://gipiti.ru/_ai-gateway"],
    ["https://gipiti.ru/_ai-gateway/", "https://gipiti.ru/_ai-gateway"],
    ["https://gipiti.ru/_ai-gateway///", "https://gipiti.ru/_ai-gateway"],
    ["  https://gipiti.ru/_ai-gateway  ", "https://gipiti.ru/_ai-gateway"],
    ["https://front.example.com/", "https://front.example.com"],
  ])("accepts %j as %j", async (value, expected) => {
    // Arrange
    vi.stubEnv(VARIABLE, value);
    const readFrontUrl = await loadReadFrontUrl();

    // Act
    const frontUrl = readFrontUrl(VARIABLE, "[Test]", "it is ignored");

    // Assert
    expect(frontUrl).toBe(expected);
  });

  it.each([
    ["an http URL", "http://gipiti.ru/_ai-gateway"],
    ["garbage", "not a url"],
    ["a query", "https://gipiti.ru/_ai-gateway?x=1"],
    ["a hash", "https://gipiti.ru/_ai-gateway#x"],
    ["credentials", "https://user:secret@gipiti.ru/_ai-gateway"],
  ])(
    "refuses %s and warns without printing the value",
    async (_case, value) => {
      // Arrange
      vi.stubEnv(VARIABLE, value);
      const warn = vi.spyOn(console, "warn").mockImplementation(silence);
      const readFrontUrl = await loadReadFrontUrl();

      // Act
      const frontUrl = readFrontUrl(VARIABLE, "[Test]", "it is ignored");

      // Assert
      expect(frontUrl).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      const message = String(warn.mock.calls[0][0]);
      expect(message).toContain("[Test]");
      expect(message).toContain(VARIABLE);
      expect(message).not.toContain("secret");
      expect(message).not.toContain(value);
    }
  );

  it("warns once per variable, not once overall", async () => {
    // Arrange
    vi.stubEnv(VARIABLE, "http://gipiti.ru/x");
    vi.stubEnv(OTHER_VARIABLE, "http://gipiti.ru/y");
    const warn = vi.spyOn(console, "warn").mockImplementation(silence);
    const readFrontUrl = await loadReadFrontUrl();

    // Act
    readFrontUrl(VARIABLE, "[Test]", "it is ignored");
    readFrontUrl(VARIABLE, "[Test]", "it is ignored");
    readFrontUrl(OTHER_VARIABLE, "[Test]", "it is ignored");

    // Assert
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
