import { describe, expect, it, vi } from "vitest";

import {
  extensionForMediaType,
  MAX_UPLOAD_BYTES,
  resolveUploadMediaType,
  shouldNormaliseText,
} from "../upload-policy";

vi.mock("server-only", () => ({}));

const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

describe("the size caps", () => {
  it("allows 10 MB for a chat attachment and 25 MB for a project file", () => {
    // Assert
    expect(MAX_UPLOAD_BYTES).toEqual({
      chat_attachment: 10 * 1024 * 1024,
      project_file: 25 * 1024 * 1024,
    });
  });
});

describe("resolveUploadMediaType", () => {
  it.each([
    ["chat_attachment", "photo.jpg", "image/jpeg"],
    ["chat_attachment", "photo.png", "image/png"],
    ["chat_attachment", "doc.pdf", "application/pdf"],
    ["chat_attachment", "doc.docx", DOCX],
    ["project_file", "doc.pdf", "application/pdf"],
    ["project_file", "doc.docx", DOCX],
  ] as const)(
    "accepts a declared type that %s allows (%s)",
    (purpose, filename, declaredMediaType) => {
      // Act
      const mediaType = resolveUploadMediaType({
        purpose,
        filename,
        declaredMediaType,
      });

      // Assert
      expect(mediaType).toBe(declaredMediaType);
    }
  );

  it("takes a text file's type from its extension, whatever the device says", () => {
    // Act
    const mediaType = resolveUploadMediaType({
      purpose: "chat_attachment",
      filename: "Notes.MD",
      declaredMediaType: "application/octet-stream",
    });

    // Assert
    expect(mediaType).toBe("text/markdown");
  });

  it("refuses an image for a project file, as the legacy route does", () => {
    // Act
    const mediaType = resolveUploadMediaType({
      purpose: "project_file",
      filename: "photo.png",
      declaredMediaType: "image/png",
    });

    // Assert
    expect(mediaType).toBeUndefined();
  });

  it.each(["application/msword", undefined])(
    "refuses a .doc for a project file (declared %s)",
    (declaredMediaType) => {
      // Act
      const mediaType = resolveUploadMediaType({
        purpose: "project_file",
        filename: "old.doc",
        declaredMediaType,
      });

      // Assert
      expect(mediaType).toBeUndefined();
    }
  );

  it("refuses a legacy .doc for a chat attachment", () => {
    // Act
    const mediaType = resolveUploadMediaType({
      purpose: "chat_attachment",
      filename: "old.doc",
      declaredMediaType: "application/msword",
    });

    // Assert
    expect(mediaType).toBeUndefined();
  });

  it("refuses a declared type it does not know, even for a known extension", () => {
    // Act
    const mediaType = resolveUploadMediaType({
      purpose: "chat_attachment",
      filename: "doc.pdf",
      declaredMediaType: "application/zip",
    });

    // Assert
    expect(mediaType).toBeUndefined();
  });

  it("treats application/octet-stream as no type, so a known extension decides", () => {
    // Act
    const mediaType = resolveUploadMediaType({
      purpose: "chat_attachment",
      filename: "contract.DOCX",
      declaredMediaType: "application/octet-stream",
    });

    // Assert
    expect(mediaType).toBe(DOCX);
  });

  it("still refuses application/octet-stream for an unknown extension", () => {
    // Act
    const mediaType = resolveUploadMediaType({
      purpose: "chat_attachment",
      filename: "archive.zip",
      declaredMediaType: "application/octet-stream",
    });

    // Assert
    expect(mediaType).toBeUndefined();
  });

  it("infers a binary type from the extension when none is declared", () => {
    // Act
    const mediaType = resolveUploadMediaType({
      purpose: "chat_attachment",
      filename: "Scan.PDF",
    });

    // Assert
    expect(mediaType).toBe("application/pdf");
  });

  it("does not infer a type the purpose refuses", () => {
    // Act
    const mediaType = resolveUploadMediaType({
      purpose: "project_file",
      filename: "photo.jpeg",
    });

    // Assert
    expect(mediaType).toBeUndefined();
  });

  it("refuses a file with an unknown extension and no type", () => {
    // Act
    const mediaType = resolveUploadMediaType({
      purpose: "chat_attachment",
      filename: "archive.zip",
    });

    // Assert
    expect(mediaType).toBeUndefined();
  });
});

describe("extensionForMediaType", () => {
  it("knows the extension of every type the policy accepts", () => {
    // Assert
    expect(extensionForMediaType("application/pdf")).toBe(".pdf");
    expect(extensionForMediaType("image/jpeg")).toBe(".jpg");
    expect(extensionForMediaType("text/markdown")).toBe(".md");
    expect(extensionForMediaType(DOCX)).toBe(".docx");
    expect(extensionForMediaType("application/zip")).toBe("");
  });
});

describe("shouldNormaliseText", () => {
  it("normalises a text chat attachment only", () => {
    // Assert
    expect(shouldNormaliseText("chat_attachment", "text/csv")).toBe(true);
    expect(shouldNormaliseText("chat_attachment", "application/pdf")).toBe(
      false
    );
    expect(shouldNormaliseText("project_file", "text/csv")).toBe(false);
  });
});

describe("presentations", () => {
  const PPTX =
    "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  const POTX =
    "application/vnd.openxmlformats-officedocument.presentationml.template";

  it.each([
    ["brand.pptx", PPTX, PPTX],
    ["brand.potx", POTX, POTX],
    ["brand.PPTX", "application/octet-stream", PPTX],
    ["brand.potx", undefined, POTX],
    ["old.ppt", "application/vnd.ms-powerpoint", undefined],
    ["old.ppt", undefined, undefined],
    [
      "macros.pptm",
      "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
      undefined,
    ],
    ["show.ppsm", "application/octet-stream", undefined],
  ])("resolves %s declared as %s", (filename, declaredMediaType, expected) => {
    expect(
      resolveUploadMediaType({
        purpose: "chat_attachment",
        filename,
        declaredMediaType,
      })
    ).toBe(expected);
  });

  it("are not project files", () => {
    expect(
      resolveUploadMediaType({
        purpose: "project_file",
        filename: "brand.pptx",
        declaredMediaType: PPTX,
      })
    ).toBeUndefined();
  });
});
