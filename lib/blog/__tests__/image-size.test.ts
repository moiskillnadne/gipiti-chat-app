import { describe, expect, it, vi } from "vitest";
import { readImageSize } from "@/lib/blog/image-size";

vi.mock("server-only", () => ({}));

describe("readImageSize", () => {
  it("reads the real size of a body image", async () => {
    // Act
    const size = await readImageSize("/images/blog/referat/image1.jpeg");

    // Assert
    expect(size?.width).toBeGreaterThan(0);
    expect(size?.height).toBeGreaterThan(0);
  });

  it("reads a file whose address is percent-encoded", async () => {
    // Act
    const size = await readImageSize("/images/blog/referat/%69mage1.jpeg");

    // Assert
    expect(size?.width).toBeGreaterThan(0);
  });

  it.each([
    "/images/blog/no-such-file.png",
    "/images/blog/..%2f..%2ficons/icon-256.png",
    "/images/blog/%zz.png",
    "/images/blog/../../icons/icon-256.png",
    "/icons/icon-256.png",
  ])("answers null for %s", async (src) => {
    // Arrange
    vi.spyOn(console, "warn").mockImplementation(() => {
      // The warning is expected here.
    });

    // Act
    const size = await readImageSize(src);

    // Assert
    expect(size).toBeNull();
  });
});
