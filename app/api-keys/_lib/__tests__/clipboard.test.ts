import { describe, expect, it, vi } from "vitest";

import { writeTextToClipboard } from "../clipboard";

describe("writeTextToClipboard", () => {
  it("is true when the async API writes the text", async () => {
    // Arrange
    const writeText = vi.fn().mockResolvedValue(undefined);
    const copyWithSelection = vi.fn();

    // Act
    const result = await writeTextToClipboard("sk-gipiti-abc", {
      writeText,
      copyWithSelection,
    });

    // Assert
    expect(result).toBe(true);
    expect(writeText).toHaveBeenCalledWith("sk-gipiti-abc");
    expect(copyWithSelection).not.toHaveBeenCalled();
  });

  it("falls back to the selection copy when the async API refuses", async () => {
    // Arrange
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    const copyWithSelection = vi.fn().mockReturnValue(true);

    // Act
    const result = await writeTextToClipboard("text", {
      writeText,
      copyWithSelection,
    });

    // Assert
    expect(result).toBe(true);
    expect(copyWithSelection).toHaveBeenCalledWith("text");
  });

  it("uses the selection copy when there is no async API", async () => {
    // Arrange
    const copyWithSelection = vi.fn().mockReturnValue(true);

    // Act
    const result = await writeTextToClipboard("text", {
      writeText: null,
      copyWithSelection,
    });

    // Assert
    expect(result).toBe(true);
  });

  it("is false when both ways fail", async () => {
    // Arrange
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    const copyWithSelection = vi.fn().mockReturnValue(false);

    // Act
    const result = await writeTextToClipboard("text", {
      writeText,
      copyWithSelection,
    });

    // Assert
    expect(result).toBe(false);
  });

  it("is false, not a throw, when the fallback throws", async () => {
    // Arrange
    const copyWithSelection = vi.fn().mockImplementation(() => {
      throw new Error("no document");
    });

    // Act
    const result = await writeTextToClipboard("text", {
      writeText: null,
      copyWithSelection,
    });

    // Assert
    expect(result).toBe(false);
  });
});
