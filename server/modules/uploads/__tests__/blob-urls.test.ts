import { describe, expect, it } from "vitest";

import {
  extractOwnBlobUrls,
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

describe("toReferenceNeedles", () => {
  it("is the folder for anything stored for one upload", () => {
    expect(toReferenceNeedles(url("u/a/b/normalized/notes.txt"))).toEqual([
      "u/a/b/",
    ]);
  });

  it("is the written and the decoded pathname otherwise", () => {
    expect(toReferenceNeedles(url("my%20file-Ab3.txt"))).toEqual([
      "my%20file-Ab3.txt",
      "my file-Ab3.txt",
    ]);
  });
});
