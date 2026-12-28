import { describe, expect, it } from "vitest";

import {
  extractOwnBlobUrls,
  MAX_BLOB_URL_LENGTH,
  toCanonicalBlobUrl,
  toReferenceNeedles,
} from "@/server/modules/uploads/blob-urls";

const HOST = "store1.public.blob.vercel-storage.com";
const url = (pathname: string): string => `https://${HOST}/${pathname}`;

describe("extractOwnBlobUrls", () => {
  it.each([
    ["an uploaded file part", { type: "file", url: url("u/a/b/photo.png") }],
    [
      "an image tool output",
      {
        type: "tool-generateImage",
        output: { imageUrl: url("u/a/b/photo.png") },
      },
    ],
    [
      "a document tool output",
      {
        type: "tool-generatePptx",
        output: { pptxUrl: url("u/a/b/photo.png") },
      },
    ],
    [
      "a media card",
      { type: "data-mediaGeneration", data: { url: url("u/a/b/photo.png") } },
    ],
    ["an attachment", [{ name: "x", url: url("u/a/b/photo.png") }]],
    [
      "a markdown image",
      { type: "text", text: `see ![cat](${url("u/a/b/photo.png")}).` },
    ],
    [
      "a bare link ending a sentence",
      { type: "text", text: `Here: ${url("u/a/b/photo.png")}.` },
    ],
    [
      "a download link",
      { type: "text", text: `[file](${url("u/a/b/photo.png")}?download=1)` },
    ],
    ["a bold link", { type: "text", text: `**${url("u/a/b/photo.png")}**` }],
  ])("finds the file of %s", (_case, value) => {
    expect(extractOwnBlobUrls(value, HOST)).toEqual([url("u/a/b/photo.png")]);
  });

  it("keeps brackets that belong to the file name", () => {
    const text = `[doc](${url("photo%20(1)-Ab3.png")})`;

    expect(extractOwnBlobUrls(text, HOST)).toEqual([
      url("photo%20(1)-Ab3.png"),
    ]);
  });

  it("ignores other hosts and the bare store address", () => {
    const value = {
      text: `https://example.test/a.png https://other.public.blob.vercel-storage.com/a.png https://${HOST}/`,
    };

    expect(extractOwnBlobUrls(value, HOST)).toEqual([]);
  });

  it("names a file once", () => {
    const value = [url("a.png"), { text: url("a.png") }];

    expect(extractOwnBlobUrls(value, HOST)).toEqual([url("a.png")]);
  });
});

describe("extractOwnBlobUrls with control characters", () => {
  it("ends a URL at a NUL and other control characters", () => {
    const text = `${url("a.png")}\u0000tail ${url("b.png")}\u0007x`;

    expect(extractOwnBlobUrls(text, HOST)).toEqual([
      url("a.png"),
      url("b.png"),
    ]);
  });
});

describe("toCanonicalBlobUrl", () => {
  it.each([
    ["lower-case escapes", "%d0%b0.png"],
    ["upper-case escapes", "%D0%B0.png"],
  ])("spells %s one way", (_case, pathname) => {
    expect(toCanonicalBlobUrl(url(pathname))).toBe(url("%D0%B0.png"));
  });

  it("reads an escaped letter as the letter", () => {
    expect(toCanonicalBlobUrl(url("%61-%62.png"))).toBe(url("a-b.png"));
  });

  it("resolves an escaped slash before anyone judges the owner", () => {
    expect(toCanonicalBlobUrl(url("u%2Fyou/up/a.png"))).toBe(
      url("u/you/up/a.png")
    );
  });

  it.each([
    ["a malformed escape", url("a%zz.png")],
    ["a half of a character", url("a%D0.png")],
    ["an escaped NUL", url("a%00.png")],
    ["a URL that is too long", url("a".repeat(MAX_BLOB_URL_LENGTH))],
    ["something that is no URL", "not a url"],
  ])("refuses %s", (_case, value) => {
    expect(toCanonicalBlobUrl(value)).toBeNull();
  });
});

describe("toReferenceNeedles", () => {
  const SUFFIX = "Ab3dE6gH9jK2mN5pQ8sT1vW4yZ7aBc";

  it.each([true, false])(
    "is the random suffix of a name (owner proven: %s)",
    (isOwnerProven) => {
      expect(
        toReferenceNeedles(url(`my%20file-${SUFFIX}.txt`), { isOwnerProven })
      ).toEqual([SUFFIX]);
    }
  );

  it("is the upload id for anything stored for one upload", () => {
    expect(
      toReferenceNeedles(url("u/a/b/normalized/notes.txt"), {
        isOwnerProven: true,
      })
    ).toEqual(["b"]);
  });

  it.each([".c++", ".pdf%20(1)", ""])(
    "takes the suffix whatever follows it: %s",
    (extension) => {
      expect(
        toReferenceNeedles(url(`a-${SUFFIX}${extension}`), {
          isOwnerProven: false,
        })
      ).toEqual([SUFFIX]);
    }
  );

  it("is empty for a file of nobody known with no suffix", () => {
    expect(
      toReferenceNeedles(url("my-report.txt"), { isOwnerProven: false })
    ).toEqual([]);
  });

  it("is the pathname for a proven file with no suffix", () => {
    expect(
      toReferenceNeedles(url("my%20file.txt"), { isOwnerProven: true })
    ).toEqual(["my%20file.txt", "my file.txt"]);
  });
});

describe("a long tail", () => {
  it("is trimmed in one pass, keeping the brackets of the name", () => {
    const text = `(${url("a%20(1).png")}${").]".repeat(500)}`;

    expect(extractOwnBlobUrls(text, HOST)).toEqual([url("a%20(1).png")]);
  });

  it("is dropped unread above the length limit", () => {
    const text = `${url("a")}${")".repeat(200_000)}`;
    const startedAt = Date.now();

    expect(extractOwnBlobUrls(text, HOST)).toEqual([]);
    expect(Date.now() - startedAt).toBeLessThan(2000);
  });
});
