import { describe, expect, it, vi } from "vitest";

import { copyWithSelectionIn, writeTextToClipboard } from "../clipboard";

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

describe("copyWithSelectionIn", () => {
  const makeField = () => ({
    value: "",
    style: { position: "", opacity: "" },
    setAttribute: vi.fn(),
    select: vi.fn(),
    remove: vi.fn(),
  });

  it("puts the field inside the given container, not on the body", () => {
    // Arrange
    const field = makeField();
    const append = vi.fn();
    const doc = {
      createElement: vi.fn().mockReturnValue(field),
      execCommand: vi.fn().mockReturnValue(true),
    };

    // Act
    const result = copyWithSelectionIn("sk-gipiti-abc", { append }, doc);

    // Assert
    expect(result).toBe(true);
    expect(append).toHaveBeenCalledWith(field);
    expect(field.value).toBe("sk-gipiti-abc");
    expect(field.select).toHaveBeenCalled();
    expect(doc.execCommand).toHaveBeenCalledWith("copy");
  });

  it("removes the field when the copy fails", () => {
    // Arrange
    const field = makeField();
    const doc = {
      createElement: vi.fn().mockReturnValue(field),
      execCommand: vi.fn().mockReturnValue(false),
    };

    // Act
    const result = copyWithSelectionIn("x", { append: vi.fn() }, doc);

    // Assert
    expect(result).toBe(false);
    expect(field.remove).toHaveBeenCalledTimes(1);
  });

  it("removes the field when the command throws", () => {
    // Arrange
    const field = makeField();
    const doc = {
      createElement: vi.fn().mockReturnValue(field),
      execCommand: vi.fn().mockImplementation(() => {
        throw new Error("blocked");
      }),
    };

    // Act and Assert
    expect(() => copyWithSelectionIn("x", { append: vi.fn() }, doc)).toThrow();
    expect(field.remove).toHaveBeenCalledTimes(1);
  });
});
