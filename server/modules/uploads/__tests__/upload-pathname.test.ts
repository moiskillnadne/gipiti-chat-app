import { describe, expect, it } from "vitest";

import {
  buildNormalisedPathname,
  buildUploadPathname,
  MAX_PATHNAME_LENGTH,
  toSafeFileName,
} from "../upload-pathname";

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const SAFE_NAME_PATTERN = /^[A-Za-z0-9._-]+$/;
const UPLOAD_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";

describe("toSafeFileName", () => {
  it.each([
    ["report.pdf", "report.pdf"],
    ["My Report (final).PDF", "My_Report_final.pdf"],
    ["Отчёт за год.docx", "file.docx"],
    ["Отчёт report.pdf", "report.pdf"],
    ["../../etc/passwd", "etc_passwd"],
    ["a\\b/c.txt", "a_b_c.txt"],
    ["...", "file"],
    [".hidden", "file.hidden"],
    ["noextension", "noextension"],
    ["###.md", "file.md"],
    ["file.", "file"],
  ])("turns %j into %j", (filename, expected) => {
    // Act / Assert
    expect(toSafeFileName(filename)).toBe(expected);
  });

  it("keeps only ASCII letters, digits, dot, underscore and hyphen", () => {
    // Act
    const safeName = toSafeFileName("a b\tc\u0000d\n😀é/ü?*|.txt");

    // Assert
    expect(safeName).toMatch(SAFE_NAME_PATTERN);
    expect(safeName.endsWith(".txt")).toBe(true);
  });

  it("shortens a very long name and keeps the extension", () => {
    // Act
    const safeName = toSafeFileName(`${"a".repeat(1000)}.pdf`);

    // Assert
    expect(safeName).toBe(`${"a".repeat(100)}.pdf`);
  });

  it("treats a long dotted suffix as part of the name, not an extension", () => {
    // Act
    const safeName = toSafeFileName("archive.verylongextension");

    // Assert
    expect(safeName).toBe("archive.verylongextension".slice(0, 100));
  });
});

describe("toSafeFileName with a fallback extension", () => {
  it.each([
    ["scan", ".pdf", "scan.pdf"],
    ["Отчёт", ".docx", "file.docx"],
    ["file.", ".pdf", "file.pdf"],
    ["scan.pdf", ".docx", "scan.pdf"],
    ["scan", "", "scan"],
  ])("turns %j with %j into %j", (filename, fallbackExtension, expected) => {
    // Act / Assert
    expect(toSafeFileName(filename, fallbackExtension)).toBe(expected);
  });
});

describe("buildUploadPathname", () => {
  it("puts the file in the folder of its user and upload", () => {
    // Act
    const pathname = buildUploadPathname({
      userId: USER_ID,
      uploadId: UPLOAD_ID,
      filename: "Отчёт.pdf",
    });

    // Assert
    expect(pathname).toBe(`u/${USER_ID}/${UPLOAD_ID}/file.pdf`);
  });

  it("appends the extension of the resolved type to a name without one", () => {
    // Act
    const pathname = buildUploadPathname({
      userId: USER_ID,
      uploadId: UPLOAD_ID,
      filename: "scan",
      fallbackExtension: ".pdf",
    });

    // Assert
    expect(pathname).toBe(`u/${USER_ID}/${UPLOAD_ID}/scan.pdf`);
  });

  it("stays well under the store's pathname limit for the longest name", () => {
    // Act
    const pathname = buildNormalisedPathname(
      buildUploadPathname({
        userId: USER_ID,
        uploadId: UPLOAD_ID,
        filename: `${"x".repeat(255)}.markdown`,
      })
    );

    // Assert
    expect(pathname.length).toBeLessThan(MAX_PATHNAME_LENGTH);
  });
});

describe("buildNormalisedPathname", () => {
  it("is a new pathname in the same folder", () => {
    // Arrange
    const pathname = `u/${USER_ID}/${UPLOAD_ID}/data.csv`;

    // Act
    const normalised = buildNormalisedPathname(pathname);

    // Assert
    expect(normalised).toBe(`u/${USER_ID}/${UPLOAD_ID}/normalized/data.csv`);
    expect(normalised).not.toBe(pathname);
  });
});
